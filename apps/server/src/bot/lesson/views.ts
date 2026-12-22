/** Сообщения разговора в чате: выбор уровня, вступление, ход, итог хода и финал. Чистые функции — без базы и сети. */
import { SOCIAL_LINKS, type UiLang } from '@polski-go/shared';
import type { ChatLessonAnswer, ChatLessonDraft } from '../../db/schema';
import type { Card, Vars } from '../copy';
import { escapeHtml as h, safeName } from '../html';
import { pronFor } from '../inline';
import type { InlineKeyboard } from '../quiz/engine';
import { BUTTON_TEXT_MAX, LETTERS } from '../quiz/layout';
import { screenUrl } from '../send';
import { LESSON_COPY } from './copy';
import { LESSON_LEVELS, LESSON_OPEN, said, tilesOf, type DialMove, type LessonMove, type LessonScene, type Partner } from './types';

export const LESSON_STEPS = 5;
/** С первого раза, со второго. Не вышло — ноль, ответ показан. */
export const FULL = 3;
export const HALF = 2;
/** Очки сценки — они же XP. */
export const LESSON_MAX = LESSON_STEPS * FULL;
export const LESSON_WIN = 9;
/** Подпись к картинке — не длиннее 1024 видимых знаков. */
export const CAPTION_MAX = 1024;

export type LessonView = { text: string; keyboard: InlineKeyboard };
type Row = InlineKeyboard['inline_keyboard'][number];

/** Приветствие новичка: сначала сама игра, вторым — разговор в чате (владелец 2026-12-22: продукт должен быть виден сразу). */
export function welcomeCard(vars: Vars, lang: UiLang): Card {
  const c = LESSON_COPY[lang];
  const n = safeName(vars.name);
  const word = vars.word ? c.word(h(vars.word.pl), h(vars.word.tr), vars.word.total) : null;
  return { text: c.hello(n && `, ${n}`, word), buttons: [{ label: c.openGame, screen: 'home' }, { label: c.tryTalk, data: LESSON_OPEN }] };
}

/** Выбор уровня перед разговором. */
export function levelCard(vars: Vars, lang: UiLang): Card {
  const c = LESSON_COPY[lang];
  const n = safeName(vars.name);
  return {
    text: c.again(n && `, ${n}`),
    buttons: [...LESSON_LEVELS.map((lv) => ({ label: c.levels[lv], data: `fl:lv:${lv}` })), { label: c.app, screen: 'home' as const }],
  };
}

export function introView(scene: LessonScene, lang: UiLang, lessonId: string, sound: boolean): LessonView {
  const c = LESSON_COPY[lang];
  const text = [
    `${scene.emoji} <b>${h(scene.title[lang])}</b> · ${scene.level}`,
    '',
    h(scene.intro[lang]),
    `📋 <b>${h(c.facts)}:</b> ${h(scene.facts[lang])}`,
    '',
    `<b>${h(c.sheet)}</b>`,
    // Транскрипция нужна тем, кто ещё не читает по-польски; с B1 она только удлиняет сообщение.
    ...scene.phrases.map((x, i) => `${i + 1}. <b>${h(x.pl)}</b>${scene.level === 'B1' ? '' : ` <i>[${h(pronFor(x.pl, lang))}]</i>`}\n    ${h(x.tr[lang])}`),
    '',
    h(sound ? c.introHint : c.noSound),
  ].join('\n');
  const rows: Row[] = [[{ text: c.go, callback_data: `fl:go:${lessonId}` }]];
  if (sound) rows.unshift(scene.phrases.map((_, i) => ({ text: `🔊 ${i + 1}`, callback_data: `fl:p:${lessonId}:${i}` })));
  return { text, keyboard: { inline_keyboard: rows } };
}

const mark = (pts: number) => (pts === FULL ? '🟩' : pts > 0 ? '🟨' : '🟥');
/** «🟩🟨⬜⬜⬜»: что уже сказано и сколько осталось. */
const progress = (answers: ChatLessonAnswer[]) => Array.from({ length: LESSON_STEPS }, (_, i) => (answers[i] ? mark(answers[i].pts) : '⬜')).join('');

export type Turn = { lessonId: string; scene: LessonScene; move: LessonMove; step: number; order: number[]; draft: ChatLessonDraft; answers: ChatLessonAnswer[]; lang: UiLang };

const head = (t: Turn) => `${t.scene.emoji} ${h(LESSON_COPY[t.lang].header(t.scene.title[t.lang], t.step, LESSON_STEPS))}\n${progress(t.answers)}`;
const whoOf = (t: { scene: LessonScene; move: LessonMove }): Partner => t.move.who ?? t.scene.partner;
/** Первое слово имени: «Куба, друг из Гданьска» → «Куба». */
const short = (who: Partner, lang: UiLang) => who.name[lang].split(',')[0];

/** Набранные цифры на своих местах: «14:1_». */
export function dialed(m: DialMove, line: number[]): string {
  let i = 0;
  return m.mask.replace(/_/g, () => (i < line.length ? String(line[i++]) : '_'));
}

/** Плитки по рядам: ширина телефона — около 26 знаков, не больше трёх в ряд. Место использованной плитки не сдвигается. */
function tileRows(t: Turn, tiles: string[]): Row[] {
  const rows: Row[] = [];
  let width = 0;
  for (const i of t.order) {
    const label = tiles[i];
    const row = rows[rows.length - 1];
    if (!row || row.length === 3 || width + label.length > 24) {
      rows.push([]);
      width = 0;
    }
    width += label.length + 2;
    rows[rows.length - 1].push(t.draft.line.includes(i) ? { text: '·', callback_data: 'fl:x' } : { text: label, callback_data: `fl:t:${t.lessonId}:${t.step}:${i}` });
  }
  return rows;
}

const KEYPAD = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];

export type Media = 'voice' | 'photo' | 'text';

/** Ход. Голосовое не ушло (media не voice) — реплика собеседника показана текстом, ход тот же. sound — есть библиотека звука. */
export function moveView(t: Turn, media: Media, sound: boolean): LessonView {
  const voiced = media === 'voice';
  const c = LESSON_COPY[t.lang];
  const m = t.move;
  const who = whoOf(t);
  const at = (action: string) => `fl:${action}:${t.lessonId}:${t.step}`;
  const again = t.draft.tries > 0;
  const speaker = `${who.emoji} <b>${h(who.name[t.lang])}:</b>`;
  const spoken = (pl: string) => `${speaker} «${h(pl)}»`;
  const lines = [head(t), ''];
  let rows: Row[];

  if (m.kind === 'build') {
    const line = said(m, t.draft.line);
    lines.push(spoken(m.line.pl), '', `🎯 ${h(m.task[t.lang])}`);
    if (again) lines.push('', `🤨 ${h((t.draft.kept ? c.againPart : c.againNone)(short(who, t.lang)))}`);
    lines.push('', `🦫 <b>${h(c.you)}:</b> ${line ? `<b>${h(line)}</b> ` : ''}▁`, '', `<i>${h(c.tapWords)}</i>`);
    rows = [
      ...tileRows(t, tilesOf(m)),
      [
        ...(voiced || !sound ? [] : [{ text: c.hear(short(who, t.lang)), callback_data: at('h') }]),
        { text: '⌫', callback_data: at('b') },
        { text: c.sayIt, callback_data: `${at('k')}:${t.draft.tries}` },
      ],
    ];
  } else if (m.kind === 'dial') {
    lines.push(voiced ? `${speaker} 🎧` : spoken(m.line.pl), '', `🎯 ${h(m.task[t.lang])}`);
    if (again) lines.push('', `🤨 ${h(c.againDial)}`);
    lines.push('', `🔢 <code>${h(dialed(m, t.draft.line))}</code>`, '', `<i>${h(c.tapDigits)}</i>`);
    const digit = (n: number) => ({ text: String(n), callback_data: `${at('d')}:${n}` });
    rows = [...KEYPAD.map((r) => r.map(digit)), [{ text: '⌫', callback_data: at('b') }, digit(0), { text: '✅', callback_data: `${at('k')}:${t.draft.tries}` }]];
  } else {
    const shown = t.order.map((i) => m.options[i].pl);
    const fits = shown.every((x) => x.length <= BUTTON_TEXT_MAX);
    lines.push(voiced ? `${speaker} 🎧` : spoken(m.line.pl), '', `🎯 ${h(m.task[t.lang])}`, `📋 ${h(t.scene.facts[t.lang])}`);
    if (!fits) lines.push('', ...shown.map((x, i) => `<b>${LETTERS[i]}</b> — ${h(x)}`));
    const buttons = shown.map((x, i) => ({ text: fits ? x : LETTERS[i], callback_data: `${at('a')}:${i}` }));
    rows = fits ? buttons.map((b) => [b]) : [buttons];
  }
  return { text: lines.join('\n'), keyboard: { inline_keyboard: rows } };
}

/** Реплика Бобека в этом ходе: фраза, число или выбранный ответ. */
export function replyOf(m: LessonMove): { pl: string; tr: (lang: UiLang) => string | null } {
  if (m.kind === 'dial') return { pl: dialed(m, [...m.digits].map(Number)), tr: () => null };
  const x = m.kind === 'build' ? m.reply : m.options[0];
  return { pl: x.pl, tr: (lang) => x.tr[lang] };
}
/** Готовая озвучка верной реплики: у числа её нет — его говорил собеседник. */
export const replySound = (m: LessonMove): string | undefined => (m.kind === 'build' ? m.reply.pl : m.kind === 'fork' ? m.say : undefined);

/** Итог хода: реплика собеседника с переводом, верный ответ, что вышло и почему так. */
export function doneView(t: Turn, sound: boolean): LessonView {
  const c = LESSON_COPY[t.lang];
  const m = t.move;
  const mine = t.answers[t.step - 1];
  const who = whoOf(t);
  const reply = replyOf(m);
  const ok = mine.pts > 0;
  const tr = reply.tr(t.lang);
  const answer = `🦫 <b>${h(reply.pl)}</b>${tr ? ` — ${h(tr)}` : ''}`;
  const lines = [head(t), '', `${who.emoji} «${h(m.line.pl)}»\n<i>${h(m.line.tr[t.lang])}</i>`, ''];
  if (m.kind === 'fork') {
    const pick = m.options[mine.pick ?? 0];
    lines.push(`<b>${mark(mine.pts)} ${h(ok ? c.forkRight : c.forkWrong)}</b>`);
    if (!ok) lines.push(`🦫 ${h(pick.pl)} — ${h(pick.tr[t.lang])}`);
    lines.push(`➡️ ${h(pick.then[t.lang])}`, '', ok ? answer : `${h(c.right)}: <b>${h(reply.pl)}</b> — ${h(tr!)}`);
  } else {
    lines.push(`<b>${mark(mine.pts)} ${h(mine.pts === FULL ? c.first : ok ? c.second : c.shown)}</b>`, answer);
  }
  lines.push('', `💡 ${h(m.explain[t.lang])}`);
  const next = { text: t.step < LESSON_STEPS ? c.next : c.finish, callback_data: `fl:n:${t.lessonId}:${t.step}` };
  const listen: Row = sound && replySound(m) ? [{ text: c.listen, callback_data: `fl:s:${t.lessonId}:${t.step}` }] : [];
  return { text: lines.join('\n'), keyboard: { inline_keyboard: [...(listen.length ? [listen] : []), [next]] } };
}

export const FINISH_IMAGE = 'channel/brawo-1.jpg';
const learnRow = (lang: UiLang): Row => [{ text: LESSON_COPY[lang].learn, web_app: { url: screenUrl('learn') } }];
/** post — номер вышедшего поста канала на тему сценки. */
const channelRow = (lang: UiLang, post: number | null): Row => [
  post ? { text: LESSON_COPY[lang].channelPost, url: `${SOCIAL_LINKS.telegram}/${post}` } : { text: LESSON_COPY[lang].channel, url: SOCIAL_LINKS.telegram },
];

export type Finish = {
  scene: LessonScene;
  answers: ChatLessonAnswer[];
  lang: UiLang;
  /** Первый сыгранный разговор. */
  first: boolean;
  /** Прошёл знакомство в приложении: XP уже начислены; иначе они ждут входа. */
  player: boolean;
  next: LessonScene | null;
  post: number | null;
};

/** Видимая длина: Telegram считает знаки без тегов. */
const visible = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp|quot);/g, 'x').length;

export function finishView(f: Finish): LessonView {
  const c = LESSON_COPY[f.lang];
  const score = f.answers.reduce((n, a) => n + a.pts, 0);
  const win = score >= LESSON_WIN;
  const perfect = score === LESSON_MAX;
  const harder = perfect && f.next && LESSON_LEVELS.indexOf(f.next.level) > LESSON_LEVELS.indexOf(f.scene.level);
  const render = (full: boolean) => [
    `${win ? '🏆' : '🎬'} <b>${h(win ? (f.first ? c.winFirst : c.winMore) : f.first ? c.doneFirst : c.doneMore)}</b>`,
    '',
    `${f.scene.emoji} ${h(f.scene.title[f.lang])}: ${progress(f.answers)} ${h(c.score(score, LESSON_MAX))}`,
    h([perfect ? c.perfect : win ? c.good : c.low, harder && c.harder].filter(Boolean).join(' ')),
    '',
    `<b>${h(full ? c.talk : c.talkMine)}</b>`,
    ...f.scene.moves.flatMap((m) => [
      ...(full ? [`${(m.who ?? f.scene.partner).emoji} ${h(m.line.pl)}`] : []),
      `🦫 <b>${h(replyOf(m).pl)}</b>`,
    ]),
    ...(score > 0 ? ['', h(f.player ? c.xp(score) : c.xpWaits(score))] : []),
  ].join('\n');
  const full = render(true);
  const main: Row = f.player ? learnRow(f.lang) : [{ text: score > 0 ? c.claim(score) : c.open, web_app: { url: screenUrl('home') } }];
  return {
    text: visible(full) <= CAPTION_MAX ? full : render(false),
    keyboard: { inline_keyboard: [main, ...(f.next ? [[{ text: c.more(f.next.title[f.lang]), callback_data: 'fl:more' }]] : []), channelRow(f.lang, f.post)] },
  };
}

export function allDoneView(lang: UiLang, player: boolean): LessonView {
  const c = LESSON_COPY[lang];
  return { text: c.allDone, keyboard: { inline_keyboard: [player ? learnRow(lang) : [{ text: c.open, web_app: { url: screenUrl('home') } }], channelRow(lang, null)] } };
}
