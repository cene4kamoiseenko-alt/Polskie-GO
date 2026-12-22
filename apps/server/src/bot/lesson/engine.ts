/**
 * Первый урок прямо в чате (2026-12-21, docs/CHAT_LESSON_RU.md): /start → уровень → шпаргалка со звуком → разговор из пяти реплик → итог.
 *
 * Правила:
 *  • человек говорит за Бобека: собирает реплику из слов, набирает услышанное число или отвечает на развилке (types.ts);
 *  • первая ошибка — собеседник переспрашивает, верное начало остаётся; вторая — показан ответ. Времени никто не считает;
 *  • строку меняет только условный UPDATE по номеру изменения (rev): плитки жмут быстро, и нажатия приходят параллельно;
 *  • перерисовка во время набора не обязана удаться (лимит Telegram): набранное уже в базе, следующее нажатие покажет всё;
 *  • ход не ушёл (сбой Telegram) — шаг возвращается, и повтор обновления отправит его снова;
 *  • звука нет (файл, запрет голосовых в чате) — реплика собеседника текстом, разговор не прерывается;
 *  • XP = очки сценки (до 15), один раз за сцену. Игроку — сразу, новичку — после знакомства в приложении (`grantLessonXp`).
 */
import { and, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import { shuffle, type UiLang } from '@polski-go/shared';
import { db } from '../../db';
import { botLessons, channelPosts, newId, type ChatLessonAnswer, type ChatLessonDraft } from '../../db/schema';
import { botApi, botUpload, TelegramError } from '../../lib/telegram';
import { libraryAudio, libraryAvailable } from '../../services/audio-library';
import type { Vars } from '../copy';
import type { BotUser } from '../data';
import { escapeHtml as h } from '../html';
import { awardXp, sendWithPhoto, showResult, type CallbackQuery, type InlineKeyboard } from '../quiz/engine';
import { sendCard } from '../send';
import { commandImage, welcomeImage } from '../catalog';
import { LESSON_COPY } from './copy';
import { nextScene, SCENE_BY_ID } from './scenes';
import { accepted, flat, goodPrefix, LESSON_LEVELS, LESSON_OPEN, said, tilesOf, type LessonLevel, type LessonMove, type LessonScene } from './types';
import { allDoneView, doneView, FINISH_IMAGE, finishView, FULL, HALF, introView, LESSON_MAX, LESSON_STEPS, levelCard, moveView, replySound, welcomeCard, type LessonView, type Media, type Turn } from './views';

/** Два разговора подряд быстрее четырёх секунд — двойное нажатие. */
const START_GAP_MS = 4_000;
/** Лимит Telegram на правки: если просит подождать не дольше — перерисовать ещё раз. */
const REDRAW_WAIT_S = 2;

type Lesson = typeof botLessons.$inferSelect;
type Patch = Partial<typeof botLessons.$inferInsert>;
type Who = { telegramId: number; chatId: number; lang: UiLang; user: BotUser | null };

// ───────────────────────────── Звук ─────────────────────────────

/** Голосовое из библиотеки звука. false — файла нет или чат не принимает голосовые: звать запасной вариант. */
async function sendVoice(chatId: number, pl: string, caption: string, opts: { keyboard?: InlineKeyboard; silent?: boolean } = {}): Promise<boolean> {
  let bytes: ArrayBuffer;
  try {
    const audio = await libraryAudio(pl);
    if (!audio) return false;
    bytes = await new Response(audio.body).arrayBuffer();
  } catch (e) {
    console.warn('chat lesson: audio not read', (e as Error).message);
    return false;
  }
  try {
    await botUpload(
      'sendVoice',
      {
        chat_id: chatId, caption, parse_mode: 'HTML', reply_markup: opts.keyboard, disable_notification: opts.silent || undefined,
        // Библиотека — MP3 64 кбит/с: длительность для полоски голосового, Telegram сам её из MP3 не считает.
        duration: Math.max(1, Math.round((bytes.byteLength * 8) / 64_000)),
      },
      // Имя файла нейтральное: по нему нельзя узнать реплику.
      { field: 'voice', name: 'bobek.mp3', type: 'audio/mpeg', bytes },
    );
    return true;
  } catch (e) {
    // 400 — например, человек с Telegram Premium запретил голосовые (VOICE_MESSAGES_FORBIDDEN).
    if (!(e instanceof TelegramError) || e.code !== 400) throw e;
    console.warn('chat lesson: voice rejected', e.description);
    return false;
  }
}

// ───────────────────────────── Ход разговора ─────────────────────────────

const doneScenes = async (telegramId: number) =>
  db.select({ scene: botLessons.scene, score: botLessons.score, level: botLessons.level }).from(botLessons)
    .where(and(eq(botLessons.telegramId, telegramId), eq(botLessons.phase, 'DONE'))).orderBy(botLessons.finishedAt);

const read = (id: string) => db.select().from(botLessons).where(eq(botLessons.id, id)).get();

/** Записать поверх того, что прочитано; null — строку уже изменило другое нажатие. */
async function write(l: Lesson, patch: Patch): Promise<Lesson | null> {
  const rows = await db.update(botLessons).set({ ...patch, rev: l.rev + 1 }).where(and(eq(botLessons.id, l.id), eq(botLessons.rev, l.rev))).returning();
  return rows[0] ?? null;
}

/** Приветствие новичка: картинка с картой игры, «Открыть игру» и «Поговорить в чате». */
export async function sendWelcomeCard(target: { chatId: number; startapp?: string }, vars: Vars, lang: UiLang) {
  return sendCard({ ...target, chatType: 'private' }, welcomeCard(vars, lang), welcomeImage(lang));
}

/** Карточка выбора уровня (кнопка разговора в приветствии и карточках, ссылка ?start=lekcja). */
export async function sendLevelCard(target: { chatId: number; startapp?: string }, vars: Vars, lang: UiLang) {
  return sendCard({ ...target, chatType: 'private' }, levelCard(vars, lang), commandImage('lesson', lang));
}

/** Начать сцену: строка разговора (одна на двойное нажатие) и вступление со шпаргалкой. */
async function begin(who: Who, scene: LessonScene, source: 'start' | 'more', now: Date): Promise<string> {
  const id = newId();
  const ms = now.getTime();
  const made = await db.all<{ id: string }>(sql`
    INSERT INTO bot_lessons (id, telegram_id, chat_id, scene, level, lang, source, step, phase, answers, score, rev, xp, started_at, updated_at)
    SELECT ${id}, ${who.telegramId}, ${who.chatId}, ${scene.id}, ${scene.level}, ${who.lang}, ${source}, 0, 'INTRO', '[]', 0, 0, 0, ${ms}, ${ms}
    WHERE NOT EXISTS (SELECT 1 FROM bot_lessons WHERE telegram_id = ${who.telegramId} AND started_at > ${ms - START_GAP_MS})
    RETURNING id`);
  if (!made.length) return 'busy';
  try {
    const view = introView(scene, who.lang, id, libraryAvailable());
    await sendWithPhoto(who.chatId, view.text, view.keyboard, scene.image);
  } catch (e) {
    await db.delete(botLessons).where(eq(botLessons.id, id)).catch(() => {});
    throw e;
  }
  return 'started';
}

const EMPTY: ChatLessonDraft = { line: [], tries: 0 };
const moveOf = (l: Lesson, scene: LessonScene): LessonMove => scene.moves[l.step - 1];
const turnOf = (l: Lesson, scene: LessonScene): Turn => ({ lessonId: l.id, scene, move: moveOf(l, scene), step: l.step, order: l.optionOrder ?? [], draft: l.draft ?? EMPTY, answers: l.answers, lang: l.lang as UiLang });
const places = (m: LessonMove) => (m.kind === 'build' ? tilesOf(m).length : m.kind === 'fork' ? m.options.length : 0);

/** Отправить ход: картинкой, если она есть, иначе голосом собеседника. Возвращает, чем он ушёл. */
async function sendMove(l: Lesson, scene: LessonScene): Promise<Media> {
  const t = turnOf(l, scene);
  const sound = libraryAvailable();
  const image = t.move.kind === 'build' ? t.move.image : undefined;
  if (!image) {
    const view = moveView(t, 'voice', sound);
    if (await sendVoice(l.chatId, t.move.line.pl, view.text, { keyboard: view.keyboard })) return 'voice';
  }
  const view = moveView(t, image ? 'photo' : 'text', sound && !!image);
  const sent = await sendWithPhoto(l.chatId, view.text, view.keyboard, image ?? null);
  return sent.photo ? 'photo' : 'text';
}

/** Перейти к следующему ходу; false — это уже сделало другое нажатие. */
async function advance(l: Lesson, scene: LessonScene, now: Date): Promise<boolean> {
  const step = l.step + 1;
  const order = shuffle(Array.from({ length: places(scene.moves[step - 1]) }, (_, i) => i));
  const moved = await write(l, { step, phase: 'ASK', optionOrder: order, draft: EMPTY, media: null, updatedAt: now });
  if (!moved) return false;
  try {
    const media = await sendMove(moved, scene);
    // Не через rev: пока ход отправлялся, человек уже мог нажать первую плитку.
    await db.update(botLessons).set({ media }).where(and(eq(botLessons.id, l.id), eq(botLessons.step, step)));
  } catch (e) {
    await write(moved, { step: l.step, phase: l.phase, optionOrder: l.optionOrder, draft: l.draft, media: l.media }).catch(() => {});
    throw e;
  }
  return true;
}

/**
 * XP за сыгранные в чате сцены, ещё не начисленные: игроку — на финише, новичку — сразу после знакомства в приложении.
 * Ключ — человек и сцена, поэтому повтор и пересечение вызовов второй раз не начислят. Возвращает сумму.
 */
export async function grantLessonXp(userId: string, telegramId: number, now = new Date()): Promise<number> {
  const due = await db.select({ id: botLessons.id, scene: botLessons.scene, score: botLessons.score }).from(botLessons)
    .where(and(eq(botLessons.telegramId, telegramId), eq(botLessons.phase, 'DONE'), eq(botLessons.xp, 0), gt(botLessons.score, 0)));
  let total = 0;
  for (const l of due) {
    const xp = await awardXp(userId, `lesson:${telegramId}:${l.scene}`, now, l.score);
    if (xp) await db.update(botLessons).set({ xp }).where(eq(botLessons.id, l.id));
    total += xp;
  }
  return total;
}

/** Последний вышедший в канале пост на тему сценки: канал — слова и правила, бот — разговор. Сбой — просто ссылка на канал. */
async function channelPostFor(scene: LessonScene): Promise<number | null> {
  try {
    const row = await db.select({ id: channelPosts.channelMessageId }).from(channelPosts)
      .where(and(inArray(channelPosts.itemId, scene.posts), eq(channelPosts.status, 'published'), isNotNull(channelPosts.channelMessageId)))
      .orderBy(desc(channelPosts.publishedAt)).limit(1).get();
    return row?.id ?? null;
  } catch (e) {
    console.warn('chat lesson: channel post not found', (e as Error).message);
    return null;
  }
}

async function finish(l: Lesson, scene: LessonScene, who: Who, now: Date): Promise<boolean> {
  const closed = await write(l, { phase: 'DONE', finishedAt: now, updatedAt: now });
  if (!closed) return false;
  const lang = l.lang as UiLang;
  const player = !!who.user?.onboarded;
  try {
    const done = await doneScenes(l.telegramId);
    const first = done.length <= 1;
    if (player) await grantLessonXp(who.user!.id, l.telegramId, now).catch((e) => console.warn('chat lesson: xp not granted', (e as Error).message));
    const next = nextScene(scene.level, new Set(done.map((d) => d.scene)), l.score === LESSON_MAX);
    const view = finishView({ scene, answers: l.answers, lang, first, player, next, post: await channelPostFor(scene) });
    await sendWithPhoto(l.chatId, view.text, view.keyboard, FINISH_IMAGE);
  } catch (e) {
    await write(closed, { phase: 'SHOWN', finishedAt: null }).catch(() => {});
    throw e;
  }
  return true;
}

// ───────────────────────────── Нажатия ─────────────────────────────

async function toast(cb: CallbackQuery, text?: string) {
  try {
    await botApi('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text } : {}) });
  } catch (e) {
    console.warn('chat lesson: callback answer failed', (e as Error).message);
  }
}

/** Убрать из сообщения отработавшие кнопки (уровни, «Дальше», «Начать»); остальные остаются. Сбой ничего не ломает. */
async function dropButtons(cb: CallbackQuery, used: (data: string) => boolean) {
  const msg = cb.message as (CallbackQuery['message'] & { reply_markup?: InlineKeyboard }) | undefined;
  const rows = msg?.reply_markup?.inline_keyboard;
  if (!msg || !rows?.length) return;
  const left = rows.map((r) => r.filter((b) => !('callback_data' in b && used(b.callback_data)))).filter((r) => r.length);
  await botApi('editMessageReplyMarkup', { chat_id: msg.chat.id, message_id: msg.message_id, reply_markup: { inline_keyboard: left } }).catch(() => {});
}

/** Кнопки разговора `fl:*`; null — нажатие не наше. */
export async function handleLessonCallback(cb: CallbackQuery, user: BotUser | null, lang: UiLang, now = new Date()): Promise<string | null> {
  if (!cb.data?.startsWith('fl:')) return null;
  try {
    return await press(cb, cb.data, user, lang, now);
  } catch (e) {
    // База не ответила: человек видит подсказку, а не вечные «часики». Сбой Telegram уходит выше — он пришлёт нажатие ещё раз.
    if (!(e instanceof TelegramError)) await toast(cb, LESSON_COPY[lang].failed);
    throw e;
  }
}

async function press(cb: CallbackQuery, data: string, user: BotUser | null, lang: UiLang, now: Date): Promise<string> {
  const c = LESSON_COPY[lang];
  const chat = cb.message?.chat;
  if (!chat || (chat.type && chat.type !== 'private')) {
    await toast(cb, c.expired);
    return 'lesson_expired';
  }
  const who: Who = { telegramId: cb.from.id, chatId: chat.id, lang, user };

  // Место использованной плитки.
  if (data === 'fl:x') {
    await toast(cb);
    return 'lesson_blank';
  }
  if (data === LESSON_OPEN) {
    await toast(cb);
    await sendLevelCard({ chatId: chat.id }, { name: cb.from.first_name ?? user?.firstName ?? '' }, lang);
    return 'lesson_open';
  }

  const level = /^fl:lv:(A1|A2|B1)$/.exec(data)?.[1] as LessonLevel | undefined;
  if (level || data === 'fl:more') {
    const done = await doneScenes(cb.from.id);
    const last = done[done.length - 1];
    const lv = level ?? ((LESSON_LEVELS as readonly string[]).includes(last?.level ?? '') ? (last.level as LessonLevel) : 'A1');
    const scene = nextScene(lv, new Set(done.map((d) => d.scene)), !level && last?.score === LESSON_MAX);
    await toast(cb);
    if (!scene) {
      const view = allDoneView(lang, !!user?.onboarded);
      await sendWithPhoto(chat.id, view.text, view.keyboard, null);
      return 'lesson_all_done';
    }
    const res = await begin(who, scene, level ? 'start' : 'more', now);
    if (res === 'started') await dropButtons(cb, (d) => d.startsWith('fl:lv:') || d === 'fl:more');
    return `lesson_${res}`;
  }

  const m = /^fl:(go|p|h|t|d|b|k|a|s|n):([0-9a-f]{32})(?::(\d))?(?::(\d{1,2}))?$/.exec(data);
  const lesson = m ? await db.select().from(botLessons).where(and(eq(botLessons.id, m[2]), eq(botLessons.telegramId, cb.from.id))).get() : undefined;
  const scene = lesson ? SCENE_BY_ID.get(lesson.scene) : undefined;
  if (!m || !lesson || !scene) {
    await toast(cb, c.expired);
    return 'lesson_expired';
  }
  const lc = LESSON_COPY[lesson.lang as UiLang] ?? c;
  const n = Number(m[3]);
  const play = async (pl: string | undefined, caption: string) => {
    const ok = !!pl && (await sendVoice(chat.id, pl, caption, { silent: true }));
    await toast(cb, ok ? undefined : lc.soundOff);
    return ok ? 'lesson_sound' : 'lesson_no_sound';
  };

  switch (m[1]) {
    case 'p': {
      const x = scene.phrases[n];
      return play(x?.pl, x ? `<b>${h(x.pl)}</b> — ${h(x.tr[lesson.lang as UiLang])}` : '');
    }
    case 'h': {
      // Реплика собеседника: её текст и так на экране. У хода на слух кнопки нет — там голосовое и есть ход.
      const x = scene.moves[n - 1];
      return play(x?.kind === 'build' ? x.line.pl : undefined, x ? `«${h(x.line.pl)}»` : '');
    }
    case 's': {
      // Верная реплика — только после своего ответа.
      const pl = lesson.answers.length >= n && scene.moves[n - 1] ? replySound(scene.moves[n - 1]) : undefined;
      return play(pl, pl ? `🦫 <b>${h(pl)}</b>` : '');
    }
    case 'go': {
      await toast(cb);
      if (lesson.phase !== 'INTRO' || !(await advance(lesson, scene, now))) return 'lesson_already';
      await dropButtons(cb, (d) => d.startsWith('fl:go:'));
      return 'lesson_move';
    }
    case 'n': {
      if (lesson.step !== n || lesson.phase !== 'SHOWN') {
        await toast(cb, lc.already);
        return 'lesson_already';
      }
      await toast(cb);
      const last = n >= LESSON_STEPS;
      if (!(last ? await finish(lesson, scene, who, now) : await advance(lesson, scene, now))) return 'lesson_already';
      await dropButtons(cb, (d) => d.startsWith('fl:n:'));
      return last ? 'lesson_done' : 'lesson_move';
    }
    case 'k':
    case 'a':
      return answer(cb, lesson, scene, n, m[1], Number(m[4]), now);
    default:
      return edit(cb, lesson, scene, n, m[1] as 't' | 'd' | 'b', Number(m[4]), now);
  }
}

const place = (l: Lesson, cb: CallbackQuery) => ({ chatId: l.chatId, messageId: cb.message!.message_id, hasPhoto: l.media !== 'text' });

/** Перерисовать ход. Сбой не страшен: набранное уже в базе. Пока шла правка, могли нажать ещё — тогда показать свежее. */
async function redraw(cb: CallbackQuery, l: Lesson, scene: LessonScene): Promise<void> {
  let now: Lesson | undefined = l;
  for (let i = 0; i < 3 && now?.phase === 'ASK' && now.step === l.step; i++) {
    const shown: number = now.rev;
    const media = (now.media ?? (moveOf(now, scene).kind === 'build' ? 'photo' : 'voice')) as Media;
    const view = moveView(turnOf(now, scene), media, libraryAvailable() && media === 'photo');
    const at = place(now, cb);
    try {
      await botApi(at.hasPhoto ? 'editMessageCaption' : 'editMessageText', {
        chat_id: at.chatId, message_id: at.messageId, ...(at.hasPhoto ? { caption: view.text } : { text: view.text }), parse_mode: 'HTML', reply_markup: view.keyboard,
      });
    } catch (e) {
      if (!(e instanceof TelegramError)) throw e;
      if (e.code === 429 && e.retryAfter !== null && e.retryAfter <= REDRAW_WAIT_S) {
        await new Promise((r) => setTimeout(r, e.retryAfter! * 1000));
        now = await read(l.id);
        continue;
      }
      if (!/not modified/i.test(e.description)) console.warn('chat lesson: redraw failed', e.description);
      return;
    }
    now = await read(l.id);
    if (now?.rev === shown) return;
  }
}

/** Плитка, цифра или ⌫. Повтор той же плитки и лишняя цифра ничего не меняют. */
async function edit(cb: CallbackQuery, first: Lesson, scene: LessonScene, step: number, action: 't' | 'd' | 'b', value: number, now: Date): Promise<string> {
  const c = LESSON_COPY[first.lang as UiLang];
  let l: Lesson | undefined = first;
  for (let i = 0; i < 4; i++) {
    if (!l || l.step !== step || l.phase !== 'ASK') {
      await toast(cb, c.already);
      return 'lesson_already';
    }
    const move = moveOf(l, scene);
    const draft = l.draft ?? EMPTY;
    let line: number[] | null = null;
    if (action === 'b') line = draft.line.length ? draft.line.slice(0, -1) : null;
    else if (action === 't' && move.kind === 'build' && value < places(move) && !draft.line.includes(value)) line = [...draft.line, value];
    else if (action === 'd' && move.kind === 'dial' && value <= 9 && draft.line.length < move.digits.length) line = [...draft.line, value];
    if (!line) {
      await toast(cb);
      return 'lesson_same';
    }
    const saved = await write(l, { draft: { ...draft, line }, updatedAt: now });
    if (saved) {
      await toast(cb);
      await redraw(cb, saved, scene);
      return 'lesson_typed';
    }
    l = await read(first.id);
  }
  await toast(cb);
  return 'lesson_busy';
}

const isRight = (m: LessonMove, line: number[]) => (m.kind === 'build' ? accepted(m).includes(flat(said(m, line))) : m.kind === 'dial' && line.join('') === m.digits);

/** «Сказать», ✅ или реплика развилки. value — для «сказать» номер попытки: второе нажатие подряд не станет второй ошибкой. */
async function answer(cb: CallbackQuery, l: Lesson, scene: LessonScene, step: number, action: 'k' | 'a', value: number, now: Date, again = 0): Promise<string> {
  const c = LESSON_COPY[l.lang as UiLang];
  const show = (x: Lesson) => showResult(place(x, cb), doneView(turnOf(x, scene), libraryAvailable()) as LessonView);
  if (l.step !== step || (l.phase !== 'ASK' && l.phase !== 'SHOWN')) {
    await toast(cb, c.already);
    return 'lesson_already';
  }
  if (l.phase === 'SHOWN') {
    // Повторное нажатие или повтор доставки: итог тот же, ответ не меняется.
    await toast(cb, c.already);
    await show(l);
    return 'lesson_already';
  }
  const move = moveOf(l, scene);
  const draft = l.draft ?? EMPTY;
  // Последняя плитка и «Сказать» пришли вместе: судить по свежей строке, а не по той, где плитки ещё нет.
  const retry = async () => {
    const fresh = again < 3 ? await read(l.id) : undefined;
    if (fresh) return answer(cb, fresh, scene, step, action, value, now, again + 1);
    await toast(cb);
    return 'lesson_busy';
  };
  let pts: number;
  let pick: number | undefined;

  if (action === 'a') {
    pick = move.kind === 'fork' ? l.optionOrder?.[value] : undefined;
    if (pick === undefined) {
      await toast(cb, c.expired);
      return 'lesson_expired';
    }
    pts = pick === 0 ? FULL : 0;
  } else {
    if (move.kind === 'fork' || value !== draft.tries) {
      await toast(cb);
      return 'lesson_same';
    }
    if (move.kind === 'dial' ? draft.line.length < move.digits.length : !draft.line.length) {
      await toast(cb, move.kind === 'dial' ? c.emptyDigits : c.emptyWords);
      return 'lesson_empty';
    }
    const ok = isRight(move, draft.line);
    if (!ok && draft.tries === 0) {
      const kept = move.kind === 'build' ? goodPrefix(move, draft.line) : 0;
      const saved = await write(l, { draft: { line: draft.line.slice(0, kept), tries: 1, kept }, updatedAt: now });
      if (!saved) return retry();
      await toast(cb, c.toastAgain);
      await redraw(cb, saved, scene);
      return 'lesson_again';
    }
    pts = ok ? (draft.tries ? HALF : FULL) : 0;
  }

  const answers: ChatLessonAnswer[] = [...l.answers.slice(0, step - 1), { q: move.id, pts, ...(pick === undefined ? {} : { pick }) }];
  const saved = await write(l, { phase: 'SHOWN', answers, score: answers.reduce((n, a) => n + a.pts, 0), updatedAt: now });
  if (!saved) return retry();
  await toast(cb, pts ? c.toastRight : c.toastShown);
  await show(saved);
  return pts ? 'lesson_right' : 'lesson_wrong';
}
