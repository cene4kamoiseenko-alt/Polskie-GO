/**
 * Первый урок прямо в чате (docs/CHAT_LESSON_RU.md) целиком через webhook: настоящая база (Miniflare), Bot API подменён.
 * /start → уровень → шпаргалка → разговор из пяти реплик (слова, цифры, развилка) → итог; вторая попытка, быстрые и двойные
 * нажатия, сбои Telegram, чат без голосовых, XP до и после знакомства, ссылка на пост канала, выключатель, удаление, отчёт.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, like } from 'drizzle-orm';
import { audioNorm, type UiLang } from '@polski-go/shared';
import { bindDb, db } from '../src/db';
import { botLessons, channelPosts, playerProgress, users, userSettings, xpEvents } from '../src/db/schema';
import { audioId, audioObjectKey } from '../src/services/audio-catalog';
import { writeEngageState } from '../src/bot/engage/state';
import { cardView } from '../src/bot/engage/views';
import { LESSON_COPY } from '../src/bot/lesson/copy';
import { LESSON_SCENES, SCENE_BY_ID } from '../src/bot/lesson/scenes';
import { lessonSummary } from '../src/bot/lesson/stats';
import { allDoneView, doneView, finishView, introView, levelCard, moveView, replySound, welcomeCard } from '../src/bot/lesson/views';
import { LESSON_LEVELS, tilesOf } from '../src/bot/lesson/types';
import { disposeEnv, getEnv, login, request } from './helpers';
import { fakeTelegram, tgError, type TgCall } from './tg-fake';

const BASE = 'https://polski.example/app/?v=1';
const VOICE = 'voice-lesson-test';
/** 16 000 байт при 64 кбит/с — ровно две секунды. */
const MP3 = new Uint8Array(16_000).fill(1);

beforeAll(async () => {
  const { env } = await getEnv();
  env.WEB_APP_URL = BASE;
  env.TELEGRAM_BOT_USERNAME = 'Polski_Go_Bot';
  env.ELEVENLABS_VOICE_ID = VOICE;
  const phrases = LESSON_SCENES.flatMap((s) => [...s.phrases.map((x) => x.pl), ...s.moves.flatMap((m) => [m.line.pl, replySound(m) ?? m.line.pl])]);
  for (const pl of new Set(phrases)) await env.AUDIO!.put(audioObjectKey(audioId(audioNorm(pl)), VOICE), MP3);
});
afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());

type Btn = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
type Script = Parameters<typeof fakeTelegram>[0];
let upd = 700_000;
let tg = 9_800_000;
beforeEach(() => void (tg += 1));

const hook = (body: unknown) => request('POST', '/telegram/webhook', body, { 'x-telegram-bot-api-secret-token': 'hook-secret' });
const rows = (c: TgCall) => (c.params.reply_markup?.inline_keyboard ?? []) as Btn[][];
const buttons = (c: TgCall) => rows(c).flat();
const textOf = (c: TgCall) => String(c.params.caption ?? c.params.text ?? '');
const SENDS = ['sendPhoto', 'sendVoice', 'sendMessage'];
const sent = (calls: TgCall[]) => calls.filter((c) => SENDS.includes(c.method));
const toast = (calls: TgCall[]) => calls.find((c) => c.method === 'answerCallbackQuery')?.params.text as string | undefined;

async function say(id: number, text: string, opts: { lang?: string; type?: string; script?: Script } = {}) {
  const calls = fakeTelegram(opts.script);
  const res = await hook({ update_id: ++upd, message: { message_id: upd, chat: { id: opts.type ? -100500 : id, type: opts.type ?? 'private' }, from: { id, first_name: 'Оля', language_code: opts.lang ?? 'ru' }, text } });
  return { calls, res };
}
async function press(id: number, data: string, opts: { markup?: Btn[][]; messageId?: number; script?: Script; lang?: string; updateId?: number } = {}) {
  const calls = fakeTelegram(opts.script);
  const update = {
    update_id: opts.updateId ?? ++upd,
    callback_query: { id: `cb${upd}`, from: { id, first_name: 'Оля', language_code: opts.lang ?? 'ru' }, message: { message_id: opts.messageId ?? 55, chat: { id, type: 'private' }, ...(opts.markup ? { reply_markup: { inline_keyboard: opts.markup } } : {}) }, data },
  };
  return { calls, res: await hook(update), update };
}
const lessonOf = async (id: number) => (await db.select().from(botLessons).where(eq(botLessons.telegramId, id)).orderBy(botLessons.startedAt)).at(-1)!;
const edits = (calls: TgCall[]) => calls.filter((c) => c.method === 'editMessageCaption' || c.method === 'editMessageText');
const RIGHT = (move: ReturnType<typeof moveNow>) => (move.kind === 'build' ? move.tiles.map((_, i) => i) : move.kind === 'dial' ? [...move.digits].map(Number) : []);
const moveNow = (l: { scene: string; step: number }) => SCENE_BY_ID.get(l.scene)!.moves[l.step - 1];

/** Разговор с выбранного уровня до первой реплики. Пауза «двойного нажатия» обходится сдвигом начала. */
async function start(id: number, level = 'A1', lang = 'ru') {
  await db.update(botLessons).set({ startedAt: new Date(Date.now() - 60_000) }).where(eq(botLessons.telegramId, id));
  await press(id, `fl:lv:${level}`, { lang });
  const l = await lessonOf(id);
  const q = await press(id, `fl:go:${l.id}`, { lang });
  return { id: l.id, scene: SCENE_BY_ID.get(l.scene)!, first: q.calls };
}
/** Нажать плитки или цифры по одной. Возвращает вызовы последнего нажатия. */
async function type(id: number, line: number[]) {
  const l = await lessonOf(id);
  const key = moveNow(l).kind === 'dial' ? 'd' : 't';
  let calls: TgCall[] = [];
  for (const x of line) calls = (await press(id, `fl:${key}:${l.id}:${l.step}:${x}`)).calls;
  return calls;
}
/** «Сказать» или ✅. */
async function speak(id: number, opts: Parameters<typeof press>[2] = {}) {
  const l = await lessonOf(id);
  return press(id, `fl:k:${l.id}:${l.step}:${l.draft?.tries ?? 0}`, opts);
}
/** Ответить на текущий ход: с первого раза, со второго или никак. */
async function reply(id: number, how: 'first' | 'second' | 'miss', opts: Parameters<typeof press>[2] = {}) {
  const l = await lessonOf(id);
  const move = moveNow(l);
  if (move.kind === 'fork') return press(id, `fl:a:${l.id}:${l.step}:${l.optionOrder!.indexOf(how === 'miss' ? 1 : 0)}`, opts);
  const wrong = move.kind === 'dial' ? [...move.digits].map(() => 7) : [tilesOf(move).length - 1];
  if (how !== 'first') {
    await type(id, wrong);
    await speak(id);
  }
  const left = (await lessonOf(id)).draft!.line.length;
  await type(id, how === 'miss' ? wrong : RIGHT(move).slice(left));
  return speak(id, opts);
}
async function next(id: number, opts: Parameters<typeof press>[2] = {}) {
  const l = await lessonOf(id);
  return press(id, `fl:n:${l.id}:${l.step}`, opts);
}
/** Весь разговор по ходам. Возвращает вызовы финала. */
async function play(id: number, hows: ('first' | 'second' | 'miss')[], level = 'A1') {
  await start(id, level);
  let last: TgCall[] = [];
  for (const how of hows) {
    await reply(id, how);
    last = (await next(id)).calls;
  }
  return last;
}
const ALL = ['first', 'first', 'first', 'first', 'first'] as const;

describe('/start новичку: сама игра и разговор в чате', () => {
  it('приветствие: картинка с картой игры, «Открыть игру» и «Поговорить в чате», следом — меню внизу; записи в базе ещё нет', async () => {
    const { calls } = await say(tg, '/start');
    expect(calls.map((c) => c.method)).toEqual(['sendPhoto', 'sendMessage']);
    // Меню — сразу, а не после разговора: кто не договорил, тоже остаётся с кнопками (2026-12-22).
    expect(textOf(calls[1])).toBe('🔕 Сам пишу редко — не чаще раза в три дня, и только по делу. Быстрое меню всегда внизу 👇');
    expect(calls[1].params.reply_markup).toMatchObject({ is_persistent: true, resize_keyboard: true });
    expect(textOf(calls[0])).toBe(
      '🇵🇱 Cześć, Оля! Я Бобек 🦫\n\n<b>Polski Go</b> — игра, где ты учишь польский, путешествуя по Польше: карта городов, уроки, миссии и костюмы.\n\nОткрой её сразу или сначала попробуй поговорить по-польски прямо здесь.',
    );
    expect(calls[0].params.photo).toContain('/bot/welcome/ru.jpg?v=');
    expect(rows(calls[0])).toEqual([[{ text: '🚀 Открыть игру', web_app: { url: BASE } }], [{ text: '🗣 Поговорить в чате, 2 минуты', callback_data: 'fl:open' }]]);
    expect(await lessonOf(tg)).toBeUndefined();
  });

  it('язык Telegram: украинский и английский', async () => {
    const uk = (await say(tg, '/start', { lang: 'uk' })).calls;
    expect(textOf(uk[0])).toContain('гра, де ти вчиш польську');
    expect(uk[0].params.photo).toContain('/bot/welcome/uk.jpg');
    expect(buttons(uk[0]).map((b) => b.text)).toEqual(['🚀 Відкрити гру', '🗣 Поговорити в чаті, 2 хвилини']);
    expect(textOf(uk[1])).toContain('не частіше ніж раз на три дні');
    const en = (await say(tg, '/start', { lang: 'en' })).calls;
    expect(textOf(en[0])).toContain('a game where you learn Polish');
    expect(en[0].params.photo).toContain('/bot/welcome/en.jpg');
    expect(buttons(en[0]).map((b) => b.text)).toEqual(['🚀 Open the game', '🗣 Talk in the chat, 2 minutes']);
    expect(textOf(en[1])).toContain('at most once every three days');
  });

  it('меню не отправилось — приветствие не повторяется', async () => {
    const { calls, res } = await say(tg, '/start', { script: (c) => (c.method === 'sendMessage' ? tgError(502, 'Bad Gateway') : undefined) });
    expect(res.status).toBe(200);
    expect(calls.filter((c) => c.method === 'sendPhoto')).toHaveLength(1);
  });

  it('метка ссылки остаётся у кнопки приложения', async () => {
    const { calls } = await say(tg, '/start promo-2026_A');
    expect(buttons(calls[0])[0].web_app!.url).toBe(`${BASE}&startapp=promo-2026_A`);
  });

  it('приглашение друга: реферер записан, метка — у кнопки игры', async () => {
    const inviter = await login();
    const { calls } = await say(tg, `/start ref_${inviter.user.referralCode}`);
    expect((await db.query.users.findFirst({ where: eq(users.telegramId, tg) }))?.referredById).toBe(inviter.user.id);
    expect(buttons(calls[0])[0].web_app!.url).toContain(`startapp=ref_${inviter.user.referralCode}`);
    expect(buttons(calls[0])[1].callback_data).toBe('fl:open');
  });

  it('игрок после знакомства видит возвращение; по ссылке ?start=lekcja — выбор уровня', async () => {
    const u = await login();
    await db.update(users).set({ onboardedAt: new Date() }).where(eq(users.id, u.user.id));
    await db.update(userSettings).set({ uiLanguage: 'ru' }).where(eq(userSettings.userId, u.user.id));
    expect(textOf((await say(u.telegramId, '/start')).calls[0])).toContain('Witaj z powrotem');
    const { calls } = await say(u.telegramId, '/start lekcja');
    expect(textOf(calls[0])).toContain('Разговор прямо в чате');
    expect(buttons(calls[0])[0].callback_data).toBe('fl:lv:A1');
    // Меню у игрока уже есть — второй раз не ставим.
    expect(sent(calls)).toHaveLength(1);
    // Новичок по этой же ссылке пришёл поговорить — ему тоже сразу уровень, и меню внизу.
    const fresh = (await say(tg, '/start lekcja')).calls;
    expect(buttons(fresh[0]).map((b) => b.callback_data ?? 'app')).toEqual(['fl:lv:A1', 'fl:lv:A2', 'fl:lv:B1', 'app']);
    expect(sent(fresh)).toHaveLength(2);
  });

  it('группа, выключатель и сбой базы — прежнее приветствие', async () => {
    const group = await say(tg, '/start', { type: 'supergroup' });
    expect(buttons(group.calls[0]).some((b) => b.callback_data)).toBe(false);

    await writeEngageState({ lesson: false });
    try {
      const off = await say(tg, '/start');
      expect(off.calls.map((c) => c.method)).toEqual(['sendPhoto', 'sendMessage']);
      expect(buttons(off.calls[0])[0].text).toBe('🚀 Начать путешествие');
    } finally {
      await writeEngageState({ lesson: true });
    }
  });

  it('«📚 Урок»: у игрока и новичка есть кнопка «Разговор в чате»; в группе и с выключенным разговором её нет', async () => {
    const u = await login();
    await db.update(users).set({ onboardedAt: new Date() }).where(eq(users.id, u.user.id));
    await db.update(userSettings).set({ uiLanguage: 'ru' }).where(eq(userSettings.userId, u.user.id));
    const talk = (c: TgCall) => buttons(c).find((b) => b.callback_data === 'fl:open')?.text;
    for (const [id, text] of [[u.telegramId, '/lesson'], [u.telegramId, '📚 Урок'], [tg, '/lesson']] as const) {
      const { calls } = await say(id, text);
      expect(calls.map((c) => c.method)).toEqual(['sendPhoto']);
      expect(buttons(calls[0]).map((b) => b.text)).toEqual(['▶️ Продолжить обучение', '🗣 Разговор в чате', '🗺 Выбрать город', '📖 Повторить слова']);
    }
    expect(talk((await say(tg, '/lesson', { lang: 'uk' })).calls[0])).toBe('🗣 Розмова в чаті');
    expect(talk((await say(tg, '/lesson', { lang: 'en' })).calls[0])).toBe('🗣 Talk in the chat');
    // Нажал — выбор уровня без приветствия новичка.
    const open = await press(u.telegramId, 'fl:open');
    expect(textOf(sent(open.calls)[0])).toContain('Разговор прямо в чате');

    expect(talk((await say(tg, '/lesson', { type: 'supergroup' })).calls[0])).toBeUndefined();
    await writeEngageState({ lesson: false });
    try {
      expect(talk((await say(u.telegramId, '/lesson')).calls[0])).toBeUndefined();
    } finally {
      await writeEngageState({ lesson: true });
    }
  });

  it('кнопка «Поговорить» в приветствии и в карточке бота открывает выбор уровня', async () => {
    const card = cardView({ kind: 'start' }, 'ru');
    const btn = card.keyboard.inline_keyboard.flat().find((b) => 'callback_data' in b && b.callback_data === 'fl:open');
    expect(btn?.text).toBe('🗣 Поговорить прямо в чате');
    const { calls } = await press(tg, 'fl:open');
    expect(buttons(sent(calls)[0]).map((b) => b.callback_data ?? 'app')).toEqual(['fl:lv:A1', 'fl:lv:A2', 'fl:lv:B1', 'app']);
  });
});

describe('ход разговора', () => {
  it('уровень → сведения и шпаргалка; кнопки уровней исчезают, вход в приложение остаётся', async () => {
    const open = sent((await press(tg, 'fl:open')).calls)[0];
    const { calls } = await press(tg, 'fl:lv:A1', { markup: rows(open) });
    expect(await lessonOf(tg)).toMatchObject({ scene: 'kawiarnia', level: 'A1', lang: 'ru', source: 'start', step: 0, phase: 'INTRO' });
    const intro = sent(calls)[0];
    expect(intro.method).toBe('sendPhoto');
    expect(intro.params.photo).toContain('/quiz/stop-cafe.jpg');
    expect(textOf(intro)).toContain('📋 <b>Что известно:</b> кофе с молоком и пирог · с собой · карта');
    for (const x of SCENE_BY_ID.get('kawiarnia')!.phrases) expect(textOf(intro)).toContain(`<b>${x.pl}</b>`);
    expect(rows(intro).map((r) => r.map((b) => b.text))).toEqual([['🔊 1', '🔊 2', '🔊 3', '🔊 4'], ['🗣 Начать разговор']]);
    const edit = calls.find((c) => c.method === 'editMessageReplyMarkup')!;
    expect(buttons(edit)).toEqual([{ text: '🚀 Сразу в приложение', web_app: { url: BASE } }]);
  });

  it('🔊 у фразы — голосовое файлом MP3 с длительностью, тихо, с переводом', async () => {
    await press(tg, 'fl:lv:A1');
    const l = await lessonOf(tg);
    const { calls } = await press(tg, `fl:p:${l.id}:1`);
    const v = sent(calls)[0];
    expect(v.method).toBe('sendVoice');
    expect(v.params).toMatchObject({ chat_id: String(tg), caption: '<b>Na miejscu czy na wynos?</b> — Здесь или с собой?', duration: '2', disable_notification: 'true', voice: { file: 'bobek.mp3', type: 'audio/mpeg', size: 16_000 } });
  });

  it('первая реплика: картинка, слова собеседника, плитки вместо вариантов ответа', async () => {
    const { id, scene, first } = await start(tg);
    const q = sent(first)[0];
    expect(q.method).toBe('sendPhoto');
    expect(q.params.photo).toContain('/quiz/cukiernia.jpg');
    expect(textOf(q)).toContain('☕ В кафе · реплика 1 из 5\n⬜⬜⬜⬜⬜');
    expect(textOf(q)).toContain('🧑‍🍳 <b>Бариста:</b> «Dzień dobry! Co podać?»');
    expect(textOf(q)).toContain('🎯 Закажи кофе с молоком и пирог.');
    expect(textOf(q)).toContain('🦫 <b>Ты:</b> ▁');
    const move = scene.moves[0];
    if (move.kind !== 'build') throw new Error('build expected');
    const tiles = buttons(q).filter((b) => b.callback_data!.startsWith('fl:t:'));
    expect(tiles.map((b) => b.text).sort()).toEqual(tilesOf(move).sort());
    expect(rows(q).at(-1)!.map((b) => b.text)).toEqual(['🔊 Бариста', '⌫', '🗣 Сказать']);
    // Готового ответа ни в тексте, ни в кнопках нет.
    expect(textOf(q)).not.toContain('Poproszę');
    expect(sent((await press(tg, `fl:h:${id}:1`)).calls)[0].params.caption).toBe('«Dzień dobry! Co podać?»');
    expect(toast((await press(tg, `fl:s:${id}:1`)).calls)).toBe(LESSON_COPY.ru.soundOff);
  });

  it('плитки складываются в реплику: нажатая исчезает, ⌫ возвращает, порядок остальных не прыгает', async () => {
    const { id, first } = await start(tg);
    const before = rows(sent(first)[0]);
    const calls = await type(tg, [0, 6]);
    const e = edits(calls)[0];
    expect(e.method).toBe('editMessageCaption');
    expect(textOf(e)).toContain('🦫 <b>Ты:</b> <b>poproszę kawa</b> ▁');
    const after = rows(e);
    expect(after.map((r) => r.length)).toEqual(before.map((r) => r.length));
    expect(after.flat().filter((b) => b.text === '·')).toHaveLength(2);
    before.flat().forEach((b, i) => expect([b.text, '·']).toContain(after.flat()[i].text));
    // Та же плитка второй раз и пустое место ничего не меняют.
    const rev = (await lessonOf(tg)).rev;
    expect(edits((await press(tg, `fl:t:${id}:1:6`)).calls)).toHaveLength(0);
    expect((await press(tg, 'fl:x')).calls.map((c) => c.method)).toEqual(['answerCallbackQuery']);
    expect((await lessonOf(tg)).rev).toBe(rev);
    expect(textOf(edits((await press(tg, `fl:b:${id}:1`)).calls)[0])).toContain('<b>poproszę</b> ▁');
    expect((await lessonOf(tg)).draft).toEqual({ line: [0], tries: 0 });
  });

  it('верно с первого раза: перевод реплики собеседника, своя реплика, пояснение, 🔊 и «Дальше»', async () => {
    const { id } = await start(tg);
    const { calls } = await reply(tg, 'first', { messageId: 77 });
    expect(toast(calls)).toBe('✅ Поняли!');
    const e = edits(calls)[0];
    expect(e.params).toMatchObject({ chat_id: tg, message_id: 77 });
    expect(textOf(e)).toContain('🟩⬜⬜⬜⬜');
    expect(textOf(e)).toContain('«Dzień dobry! Co podać?»\n<i>Здравствуйте! Что вам подать?</i>');
    expect(textOf(e)).toContain('Тебя поняли с первого раза!');
    expect(textOf(e)).toContain('🦫 <b>Poproszę kawę z mlekiem i ciasto.</b> — Кофе с молоком и пирог, пожалуйста.');
    expect(rows(e).map((r) => r.map((b) => b.text))).toEqual([['🔊 Послушать ответ'], ['Дальше ▶️']]);
    expect(await lessonOf(tg)).toMatchObject({ step: 1, phase: 'SHOWN', score: 3, answers: [{ q: 'kawiarnia-1', pts: 3 }] });
    expect(sent((await press(tg, `fl:s:${id}:1`)).calls)[0].params.caption).toBe('🦫 <b>Poproszę kawę z mlekiem i ciasto.</b>');
  });

  it('другой верный порядок слов принят', async () => {
    await start(tg);
    await type(tg, [0, 5, 4, 1, 2, 3]); // poproszę ciasto i kawę z mlekiem
    expect(toast((await speak(tg)).calls)).toBe('✅ Поняли!');
  });

  it('первая ошибка — переспросили, верное начало осталось; со второго раза 🟨', async () => {
    await start(tg);
    await type(tg, [0, 6, 2]); // poproszę kawa z
    const { calls } = await speak(tg);
    expect(toast(calls)).toBe('🤨 Słucham?');
    expect(textOf(edits(calls)[0])).toContain('🤨 Бариста переспрашивает: «Słucham?» Начало верное, дальше — иначе.');
    expect(textOf(edits(calls)[0])).toContain('<b>poproszę</b> ▁');
    expect(await lessonOf(tg)).toMatchObject({ phase: 'ASK', draft: { line: [0], tries: 1, kept: 1 }, answers: [] });
    await type(tg, [1, 2, 3, 4, 5]);
    const e = edits((await speak(tg)).calls)[0];
    expect(textOf(e)).toContain('🟨⬜⬜⬜⬜');
    expect(textOf(e)).toContain('Со второй попытки — поняли!');
    expect(await lessonOf(tg)).toMatchObject({ phase: 'SHOWN', score: 2 });
  });

  it('вторая ошибка — ответ показан без упрёка; двойное «Сказать» второй ошибкой не считается', async () => {
    const { id } = await start(tg);
    await type(tg, [6]);
    await press(tg, `fl:k:${id}:1:0`);
    const double = await press(tg, `fl:k:${id}:1:0`);
    expect(double.calls.map((c) => c.method)).toEqual(['answerCallbackQuery']);
    expect(await lessonOf(tg)).toMatchObject({ phase: 'ASK', draft: { line: [], tries: 1, kept: 0 } });
    // Пустую реплику сказать нельзя, попытка не тратится.
    expect(toast((await speak(tg)).calls)).toBe('Сначала собери ответ из слов');
    const e = edits(await type(tg, [7]))[0];
    expect(textOf(e)).toContain('Попробуй начать иначе.');
    const { calls } = await speak(tg);
    expect(toast(calls)).toBe('Смотри, как это сказать');
    expect(textOf(edits(calls)[0])).toContain('<b>🟥 Почти. Вот как это сказать:</b>\n🦫 <b>Poproszę kawę z mlekiem i ciasto.</b>');
    expect(await lessonOf(tg)).toMatchObject({ phase: 'SHOWN', score: 0, answers: [{ q: 'kawiarnia-1', pts: 0 }] });
  });

  it('развилка: реплика собеседника только голосом; неверный ответ уводит разговор в сторону и показывает, что было нужно', async () => {
    await start(tg);
    await reply(tg, 'first');
    const { calls } = await next(tg);
    const q = sent(calls)[0];
    expect(q.method).toBe('sendVoice');
    expect(textOf(q)).toContain('🧑‍🍳 <b>Бариста:</b> 🎧');
    expect(textOf(q)).toContain('📋 кофе с молоком и пирог · с собой · карта');
    expect(textOf(q)).not.toContain('Na miejscu czy');
    expect(buttons(q).map((b) => b.text).sort()).toEqual(['Kartą, proszę.', 'Na miejscu, proszę.', 'Na wynos, proszę.', 'Z mlekiem, proszę.']);
    const e = edits((await reply(tg, 'miss')).calls)[0];
    expect(e.method).toBe('editMessageCaption');
    expect(textOf(e)).toContain('«Na miejscu czy na wynos?»');
    expect(textOf(e)).toContain('🟥 Разговор свернул не туда.');
    expect(textOf(e)).toContain('🦫 Na miejscu, proszę. — Здесь, пожалуйста.\n➡️ Бариста ставит чашку');
    expect(textOf(e)).toContain('Нужно было: <b>Na wynos, proszę.</b> — С собой, пожалуйста.');
    expect(await lessonOf(tg)).toMatchObject({ answers: [{ pts: 3 }, { q: 'kawiarnia-2', pts: 0, pick: 1 }], score: 3 });
  });

  it('число на слух: клавиатура, цифры встают на места, лишняя не влезает; ошибка — послушать ещё раз', async () => {
    const { id } = await start(tg);
    for (let i = 0; i < 3; i++) {
      await reply(tg, 'first');
      if (i < 2) await next(tg);
    }
    const q = sent((await next(tg)).calls)[0];
    expect(q.method).toBe('sendVoice');
    expect(textOf(q)).toContain('🔢 <code>__ zł</code>');
    expect(textOf(q)).not.toMatch(/18|osiemna/);
    expect(rows(q).map((r) => r.map((b) => b.text))).toEqual([['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['⌫', '0', '✅']]);
    expect(textOf(edits(await type(tg, [8]))[0])).toContain('<code>8_ zł</code>');
    expect(toast((await speak(tg)).calls)).toBe('Сначала набери все цифры');
    await type(tg, [0, 5]);
    expect((await lessonOf(tg)).draft).toEqual({ line: [8, 0], tries: 0 });
    const again = edits((await speak(tg)).calls)[0];
    expect(textOf(again)).toContain('🤨 Не совпало. Послушай ещё раз');
    expect(textOf(again)).toContain('<code>__ zł</code>');
    await type(tg, [1, 8]);
    const e = edits((await speak(tg)).calls)[0];
    expect(textOf(e)).toContain('🟩🟩🟩🟨⬜');
    expect(textOf(e)).toContain('🦫 <b>18 zł</b>');
    // Число говорил собеседник — своей озвучки у него нет.
    expect(buttons(e)).toEqual([{ text: 'Дальше ▶️', callback_data: `fl:n:${id}:4` }]);
  });

  it('быстрые нажатия приходят вместе: ни одна плитка не теряется и не удваивается', async () => {
    const { id } = await start(tg);
    fakeTelegram();
    const body = (data: string) => ({ update_id: ++upd, callback_query: { id: `cb${upd}`, from: { id: tg, first_name: 'Оля', language_code: 'ru' }, message: { message_id: 55, chat: { id: tg, type: 'private' } }, data } });
    const res = await Promise.all([0, 1, 2].map((i) => hook(body(`fl:t:${id}:1:${i}`))));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
    expect([...(await lessonOf(tg)).draft!.line].sort()).toEqual([0, 1, 2]);
  });

  it('двойные нажатия ничего не удваивают: уровень, «Начать», «Дальше»; старая плитка после ответа', async () => {
    await press(tg, 'fl:lv:A1');
    expect(sent((await press(tg, 'fl:lv:B1')).calls)).toHaveLength(0);
    expect(await db.select().from(botLessons).where(eq(botLessons.telegramId, tg))).toHaveLength(1);
    const l = await lessonOf(tg);
    expect(sent((await press(tg, `fl:go:${l.id}`)).calls)).toHaveLength(1);
    expect(sent((await press(tg, `fl:go:${l.id}`)).calls)).toHaveLength(0);
    await reply(tg, 'first');
    expect(toast((await press(tg, `fl:t:${l.id}:1:6`)).calls)).toBe('Эта реплика уже позади');
    expect(sent((await press(tg, `fl:n:${l.id}:1`)).calls)).toHaveLength(1);
    expect(sent((await press(tg, `fl:n:${l.id}:1`)).calls)).toHaveLength(0);
    expect(await lessonOf(tg)).toMatchObject({ step: 2, phase: 'ASK', score: 3 });
  });

  it('чужой разговор и старая кнопка: подсказка вместо ответа', async () => {
    const { id } = await start(tg);
    expect(toast((await press(tg + 500_000, `fl:t:${id}:1:0`)).calls)).toBe(LESSON_COPY.ru.expired);
    expect(toast((await press(tg, 'fl:zzz')).calls)).toBe(LESSON_COPY.ru.expired);
    // Плитки с таким номером нет; цифра в ходе со словами.
    expect(edits((await press(tg, `fl:t:${id}:1:42`)).calls)).toHaveLength(0);
    expect(edits((await press(tg, `fl:d:${id}:1:4`)).calls)).toHaveLength(0);
    expect(await lessonOf(tg)).toMatchObject({ step: 1, phase: 'ASK', draft: { line: [], tries: 0 } });
  });

  it('правка не прошла (лимит, сбой): плитка сохранена, повтора от Telegram не просим', async () => {
    const { id } = await start(tg);
    const { res } = await press(tg, `fl:t:${id}:1:0`, { script: (c) => (c.method === 'editMessageCaption' ? tgError(502, 'Bad Gateway') : undefined) });
    expect(res.status).toBe(200);
    expect((await lessonOf(tg)).draft!.line).toEqual([0]);
    let n = 0;
    const limited = await press(tg, `fl:t:${id}:1:1`, { script: (c) => (c.method === 'editMessageCaption' && !n++ ? tgError(429, 'Too Many Requests', 1) : undefined) });
    expect(textOf(edits(limited.calls).at(-1)!)).toContain('<b>poproszę kawę</b> ▁');
  });

  it('Telegram не принял ход (502): шаг возвращается, повтор обновления доставляет его', async () => {
    await press(tg, 'fl:lv:A1');
    const l = await lessonOf(tg);
    const fail = await press(tg, `fl:go:${l.id}`, { script: (c) => (c.method === 'sendPhoto' ? tgError(502, 'Bad Gateway') : undefined) });
    expect(fail.res.status).toBe(503);
    expect(await lessonOf(tg)).toMatchObject({ step: 0, phase: 'INTRO' });
    const calls = fakeTelegram();
    expect((await hook(fail.update)).status).toBe(200);
    expect(sent(calls)[0].method).toBe('sendPhoto');
    expect(await lessonOf(tg)).toMatchObject({ step: 1, phase: 'ASK' });
  });

  it('голосовые запрещены: реплика собеседника текстом, итог правит текст', async () => {
    await start(tg);
    await reply(tg, 'first');
    const { calls } = await next(tg, { script: (c) => (c.method === 'sendVoice' ? tgError(400, 'Bad Request: VOICE_MESSAGES_FORBIDDEN') : undefined) });
    const q = calls.find((c) => c.method === 'sendMessage')!;
    expect(textOf(q)).toContain('«Na miejscu czy na wynos?»');
    expect(buttons(q)).toHaveLength(4);
    expect((await reply(tg, 'first')).calls.map((c) => c.method)).toEqual(['answerCallbackQuery', 'editMessageText']);
  });

  it('звука нет совсем: ни одной кнопки 🔊, разговор идёт текстом', async () => {
    const { env } = await getEnv();
    env.ELEVENLABS_VOICE_ID = '';
    try {
      const { calls } = await press(tg, 'fl:lv:A1');
      expect(rows(sent(calls)[0]).map((r) => r.map((b) => b.text))).toEqual([['🗣 Начать разговор']]);
      const l = await lessonOf(tg);
      expect(rows(sent((await press(tg, `fl:go:${l.id}`)).calls)[0]).at(-1)!.map((b) => b.text)).toEqual(['⌫', '🗣 Сказать']);
      expect(rows(edits((await reply(tg, 'first')).calls)[0])).toHaveLength(1);
      expect(sent((await next(tg)).calls)[0].method).toBe('sendMessage');
    } finally {
      env.ELEVENLABS_VOICE_ID = VOICE;
    }
  });

  it('база не ответила на нажатие: понятная подсказка', async () => {
    const { env } = await getEnv();
    const real = env.DB;
    env.DB = new Proxy({}, { get: () => () => { throw new Error('D1 is down'); } }) as never;
    try {
      expect(toast((await press(tg, 'fl:lv:A1')).calls)).toBe(LESSON_COPY.ru.failed);
    } finally {
      env.DB = real;
      bindDb(real);
    }
  });
});

describe('финал, XP и следующая сценка', () => {
  it('новичок: первый разговор целиком, XP ждут в приложении, меню второй раз не приходит; после знакомства XP начислены один раз', async () => {
    const calls = await play(tg, ['first', 'first', 'second', 'first', 'miss']);
    expect(sent(calls)).toHaveLength(1);
    const [card] = sent(calls);
    expect(card.params.photo).toContain('/channel/brawo-1.jpg');
    expect(textOf(card)).toMatch(/^🏆 <b>Твой первый разговор по-польски!<\/b>/);
    expect(textOf(card)).toContain('☕ В кафе: 🟩🟩🟨🟩🟥 11 из 15');
    expect(textOf(card)).toContain('<b>Весь разговор:</b>\n🧑‍🍳 Dzień dobry! Co podać?\n🦫 <b>Poproszę kawę z mlekiem i ciasto.</b>\n🧑‍🍳 Na miejscu czy na wynos?\n🦫 <b>Na wynos, proszę.</b>');
    expect(textOf(card)).toContain('🧑‍🍳 Razem osiemnaście złotych.\n🦫 <b>18 zł</b>');
    expect(textOf(card)).toContain('⭐ 11 XP уже ждут тебя в приложении.');
    expect(buttons(card).map((b) => b.text)).toEqual(['🚀 Забрать 11 XP и играть', '🎬 Ещё сценка: Новый друг', '📣 Тесты и правила — в канале']);
    expect(await lessonOf(tg)).toMatchObject({ phase: 'DONE', score: 11, xp: 0 });

    // Вошёл в приложение тот же человек: helper сам выдаёт Telegram ID, поэтому разговор переписан на него.
    const u = await login();
    await db.update(botLessons).set({ telegramId: u.telegramId }).where(eq(botLessons.telegramId, tg));
    const xpBefore = (await db.select().from(playerProgress).where(eq(playerProgress.userId, u.user.id)))[0].xpTotal;
    const onboard = () => u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A1', learningGoal: 'life', dailyGoalMinutes: 5, reminderHour: null });
    expect((await onboard()).status).toBe(200);
    await onboard();
    expect((await db.select().from(playerProgress).where(eq(playerProgress.userId, u.user.id)))[0].xpTotal - xpBefore).toBe(11);
    expect(await db.select().from(xpEvents).where(and(eq(xpEvents.userId, u.user.id), like(xpEvents.idempotencyKey, 'quiz:lesson:%')))).toHaveLength(1);
    expect(await lessonOf(u.telegramId)).toMatchObject({ xp: 11 });
  });

  it('игрок: XP сразу, «Продолжить обучение», без нового быстрого меню; ни разу не переспросили — сценка посложнее', async () => {
    const u = await login();
    await db.update(users).set({ onboardedAt: new Date() }).where(eq(users.id, u.user.id));
    await db.update(userSettings).set({ uiLanguage: 'ru' }).where(eq(userSettings.userId, u.user.id));
    const calls = await play(u.telegramId, [...ALL]);
    expect(sent(calls)).toHaveLength(1);
    expect(textOf(sent(calls)[0])).toContain('⭐ +15 XP');
    expect(textOf(sent(calls)[0])).toContain('Ни разу не переспросили! Следующую сценку возьму посложнее.');
    expect(buttons(sent(calls)[0]).map((b) => b.text)).toEqual(['▶️ Продолжить обучение', '🎬 Ещё сценка: На вокзале', '📣 Тесты и правила — в канале']);
    expect((await db.select().from(playerProgress).where(eq(playerProgress.userId, u.user.id)))[0].xpTotal).toBe(15);
    // «Ещё сценка»: следующая — уровнем выше, прежняя не повторяется.
    await db.update(botLessons).set({ startedAt: new Date(Date.now() - 60_000) }).where(eq(botLessons.telegramId, u.telegramId));
    await press(u.telegramId, 'fl:more');
    expect(await lessonOf(u.telegramId)).toMatchObject({ scene: 'dworzec', level: 'A2', source: 'more' });
  });

  it('связка с каналом: если пост на тему сценки уже вышел, кнопка ведёт на него', async () => {
    const day = '2031-01-0';
    await db.insert(channelPosts).values([
      { day: `${day}1`, slot: 'post', itemId: 'ch-p-ff-ciasto', status: 'published', channelMessageId: 41, publishedAt: new Date(1_000) },
      { day: `${day}2`, slot: 'post', itemId: 'ch-p-native-prosby', status: 'published', channelMessageId: 57, publishedAt: new Date(2_000) },
      { day: `${day}3`, slot: 'post', itemId: 'ch-p-niche-restauracja', status: 'planned' },
    ]);
    try {
      const card = sent(await play(tg, [...ALL]))[0];
      expect(buttons(card).at(-1)).toEqual({ text: '📣 Слова по этой теме — в канале', url: 'https://t.me/polskigoo/57' });
    } finally {
      await db.delete(channelPosts).where(like(channelPosts.day, `${day}%`));
    }
  });

  it('мало верных: без «победы» и без упрёка; ничего не вышло — без обещания XP', async () => {
    const low = sent(await play(tg, ['first', 'miss', 'miss', 'miss', 'miss']))[0];
    expect(textOf(low)).toMatch(/^🎬 <b>Первый разговор позади!<\/b>/);
    const zero = sent(await play(tg, ['miss', 'miss', 'miss', 'miss', 'miss']))[0];
    expect(textOf(zero)).toMatch(/^🎬 <b>Разговор позади!<\/b>/);
    expect(textOf(zero)).not.toContain('XP');
    expect(buttons(zero)[0].text).toBe('🚀 Открыть POLSKI GO');
  });

  it('финал не ушёл (429): разговор не закрыт, повтор досылает итог', async () => {
    await start(tg);
    for (let i = 0; i < 5; i++) {
      await reply(tg, 'first');
      if (i < 4) await next(tg);
    }
    const fail = await next(tg, { script: (c) => (c.method === 'sendPhoto' ? tgError(429, 'Too Many Requests', 3) : undefined) });
    expect(fail.res.status).toBe(503);
    expect(await lessonOf(tg)).toMatchObject({ phase: 'SHOWN', finishedAt: null });
    const calls = fakeTelegram();
    await hook(fail.update);
    expect(textOf(sent(calls)[0])).toContain('Твой первый разговор по-польски!');
  });

  it.each(['A2', 'B1'])('сценки уровня %s проходятся до конца', async (level) => {
    expect(textOf(sent(await play(tg, [...ALL], level))[0])).toContain('15 из 15');
  });

  it('все сценки сыграны: дальше — приложение и канал', async () => {
    const now = new Date(Date.now() - 60_000);
    for (const s of LESSON_SCENES) await db.insert(botLessons).values({ telegramId: tg, chatId: tg, scene: s.id, level: s.level, lang: 'ru', source: 'more', step: 5, phase: 'DONE' as const, answers: [], score: 9, startedAt: now, updatedAt: now, finishedAt: now });
    const { calls } = await press(tg, 'fl:lv:A1');
    expect(textOf(sent(calls)[0])).toContain('Все сценки в чате сыграны');
    expect(await db.select().from(botLessons).where(eq(botLessons.telegramId, tg))).toHaveLength(LESSON_SCENES.length);
  });

  it('удаление аккаунта стирает разговоры в чате', async () => {
    const u = await login();
    await press(u.telegramId, 'fl:lv:A1');
    expect(await lessonOf(u.telegramId)).toBeDefined();
    expect((await u.call('DELETE', '/api/me', { confirm: 'DELETE' })).status).toBe(200);
    expect(await lessonOf(u.telegramId)).toBeUndefined();
  });
});

describe('тексты и отчёт', () => {
  /** Telegram считает видимые знаки: без тегов и с раскрытыми &amp;. */
  const visible = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp|quot);/g, 'x').length;
  it('все сообщения всех сценок на трёх языках помещаются в подпись, кнопки не обрезаются, данные кнопки ≤ 64 байт', () => {
    const id = 'f'.repeat(32);
    const views: { text: string; keyboard: { inline_keyboard: unknown[][] } }[] = [];
    const full: string[] = [];
    for (const lang of ['ru', 'uk', 'en'] as UiLang[]) {
      for (const scene of LESSON_SCENES) {
        views.push(introView(scene, lang, id, true), introView(scene, lang, id, false));
        scene.moves.forEach((move, i) => {
          const n = move.kind === 'build' ? tilesOf(move).length : 4;
          const line = move.kind === 'build' ? tilesOf(move).map((_, k) => k) : move.kind === 'dial' ? [...move.digits].map(Number) : [];
          const t = { lessonId: id, scene, move, step: i + 1, order: Array.from({ length: n }, (_, k) => n - 1 - k), lang, draft: { line: [], tries: 0 }, answers: scene.moves.slice(0, i).map((m) => ({ q: m.id, pts: 2 })) };
          for (const media of ['voice', 'photo', 'text'] as const) views.push(moveView(t, media, true), moveView({ ...t, draft: { line, tries: 1, kept: 1 } }, media, true));
          for (const pts of [3, 2, 0]) for (const pick of [0, 1, 2, 3]) views.push(doneView({ ...t, answers: [...t.answers, { q: move.id, pts, pick }] }, true));
        });
        const answers = scene.moves.map((m) => ({ q: m.id, pts: 3 }));
        for (const player of [true, false]) {
          const v = finishView({ scene, answers, lang, first: true, player, next: LESSON_SCENES[8], post: 12_345 });
          views.push(v);
          if (v.text.includes(LESSON_COPY[lang].talk)) full.push(scene.id);
        }
      }
      views.push(allDoneView(lang, true));
      const vars = { name: 'Ж'.repeat(64), word: { pl: 'przedsiębiorstwo', tr: 'предприятие', total: 1500 } };
      expect(visible(welcomeCard(vars, lang).text)).toBeLessThanOrEqual(1024);
      const card = levelCard(vars, lang);
      expect(visible(card.text)).toBeLessThanOrEqual(1024);
      expect(LESSON_LEVELS.every((lv) => card.buttons.some((b) => 'data' in b && b.data === `fl:lv:${lv}`))).toBe(true);
    }
    for (const v of views) {
      expect(visible(v.text), v.text).toBeLessThanOrEqual(1024);
      for (const row of v.keyboard.inline_keyboard as Btn[][]) {
        expect(row.length).toBeGreaterThan(0);
        for (const b of row) {
          expect(b.text.length, b.text).toBeLessThanOrEqual(40);
          if (b.callback_data) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
        }
      }
    }
    // Разговор целиком показан у всех сценок: ни одна не урезана до своих реплик.
    expect(new Set(full).size).toBe(LESSON_SCENES.length);
  });

  it('отчёт: путь новичков по людям и реплики, которые пора править', async () => {
    const since = new Date(Date.now() + 86_400_000);
    const at = (n: number) => new Date(since.getTime() + n);
    for (let i = 0; i < 24; i++) {
      const done = i < 20;
      await db.insert(botLessons).values({
        telegramId: 9_900_000 + i, chatId: 1, scene: 'kawiarnia', level: 'A1', lang: 'ru', source: 'start', step: done ? 5 : 0, phase: done ? 'DONE' : 'INTRO',
        answers: done ? [{ q: 'kawiarnia-1', pts: 3 }, { q: 'kawiarnia-2', pts: i % 2 ? 0 : 3, pick: i % 2 }, { q: 'kawiarnia-3', pts: i % 2 ? 2 : 3 }] : [],
        score: done ? 9 : 0, startedAt: at(i), updatedAt: at(i), finishedAt: done ? at(i + 1) : null,
      });
    }
    const s = await lessonSummary(since);
    expect(s.people).toEqual({ started: 24, asked: 20, finished: 20, entered: 0, finishedEntered: 0 });
    expect(s.lessons).toEqual({ started: 24, finished: 20, avgScore: 9, perfect: 0, max: 15 });
    expect(s.moves.map((q) => [q.id, q.verdict, q.first, q.failed])).toEqual([['kawiarnia-1', 'easy', 1, 0], ['kawiarnia-2', 'hard', 0.5, 0.5]]);
    expect(s.scenes.find((x) => x.id === 'kawiarnia')).toMatchObject({ started: 24, finished: 20 });
  });
});
