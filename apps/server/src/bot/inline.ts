/**
 * Слово в любом чате (inline-режим, 2026-12-19). Человек пишет в любой переписке «@Polski_Go_Bot слово» — над клавиатурой
 * варианты из словаря приложения; запрос польский (буквы ą, ł… можно не ставить), украинский, русский или английский.
 * Отправляется аудио с озвучкой из библиотеки и подписью: слово, прочтение кириллицей (IPA для en), перевод, пример.
 * MP3 по ссылке Telegram показывает аудиофайлом с названием (голосовое по ссылке он принимает только в OGG);
 * готового звука нет — текстовая карточка. Платного синтеза и перевода здесь нет: только словарь и готовые файлы.
 * Кнопка под карточкой ведёт в бота с меткой w_<код слова>: приветствие называет присланное слово, в «Источниках» — inline.
 * Включается владельцем один раз: @BotFather → /setinline; счётчик отправленных карточек — /setinlinefeedback.
 */
import { audioNorm, polishCyrillic, polishIpa, type I18n, type UiLang } from '@polski-go/shared';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { appState, botInlineStats } from '../db/schema';
import { config } from '../env';
import { botApi } from '../lib/telegram';
import { VOCAB, type VocabSeed } from '../content/vocab';
import { audioId } from '../services/audio-catalog';
import { libraryFingerprint, libraryVoice, readyUnits } from '../services/audio-library';
import { warsawDay } from './daily/state';
import { findBotUser, pickLang } from './data';
import { escapeHtml as h } from './html';

export type InlineQuery = { id: string; from: { id: number; is_bot?: boolean; language_code?: string }; query: string; chat_type?: string };
export type ChosenInlineResult = { result_id: string; from: { id: number }; query: string };

/** Метка источника для всех карточек: в «Источниках» одна строка, а не 1500 кодов слов. */
export const INLINE_SOURCE = 'inline';
const MAX_RESULTS = 10;
const MAX_WORDS = 8;

// ── Словарь: код слова и поиск ──

/** Короткий стабильный код слова для ссылки t.me/<бот>?start=w_<код> (FNV-1a от «pl|pos», base36). */
export function inlineCode(w: Pick<VocabSeed, 'pl' | 'pos'>): string {
  let x = 0x811c9dc5;
  const s = `${w.pl}|${w.pos}`;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  return x.toString(36);
}

const PL_FOLD: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z', ё: 'е', ґ: 'г' };
/** Для сравнения: нижний регистр, без польских знаков, ё → е, ґ → г, без апострофов и знаков препинания. */
export function fold(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[ąćęłńóśźżёґ]/g, (c) => PL_FOLD[c])
    .replace(/[’'ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

type Indexed = { w: VocabSeed; code: string; pl: string; tr: Record<'uk' | 'ru' | 'en', string[]> };
let index: Indexed[] | null = null;
let byCode: Map<string, VocabSeed> | null = null;
/** Значения перевода: «привіт; бувай», «карта побиту (посвідка на проживання)» → отдельные варианты. */
const segments = (s: string) => s.split(/[;,()/]|\s[—–-]\s/).map(fold).filter(Boolean);
function vocabIndex(): Indexed[] {
  index ??= VOCAB.map((w) => ({ w, code: inlineCode(w), pl: fold(w.pl), tr: { uk: segments(w.tr.uk), ru: segments(w.tr.ru ?? ''), en: segments(w.tr.en ?? '') } }));
  return index;
}

/** Слово по коду из ссылки w_<код> или null. */
export function wordByCode(code: string): VocabSeed | null {
  byCode ??= new Map(vocabIndex().map((x) => [x.code, x.w]));
  return byCode.get(code) ?? null;
}

const CEFR_RANK: Record<string, number> = { A0: 0, A1: 1, A2: 2, B1: 3, B2: 4, C1: 5 };
const wordStarts = (hay: string, q: string) => hay === q || hay.startsWith(q) || hay.includes(` ${q}`);

function score(x: Indexed, q: string, lang: UiLang): number {
  let best = 0;
  if (x.pl === q) best = 100;
  else if (x.pl.startsWith(q)) best = 60;
  else if (x.pl.includes(` ${q}`)) best = 45;
  else if (q.length >= 3 && x.pl.includes(q)) best = 20;
  for (const key of ['uk', 'ru', 'en'] as const) {
    const own = key === lang ? 5 : 0;
    for (const s of x.tr[key]) {
      const v = s === q ? 90 : s.startsWith(q) ? 50 : q.length >= 2 && wordStarts(s, q) ? 35 : q.length >= 4 && s.includes(q) ? 15 : 0;
      if (v) best = Math.max(best, v + own);
    }
  }
  return best;
}

/** Без запроса — самые нужные фразы. */
const STARTERS = ['dziękuję', 'cześć', 'dzień dobry', 'przepraszam', 'proszę', 'do widzenia', 'tak', 'nie'];

/** Слова словаря по запросу: лучшие совпадения, при равенстве — проще уровень и короче слово. */
export function searchVocab(query: string, lang: UiLang, limit = MAX_WORDS): VocabSeed[] {
  const q = fold(query).slice(0, 64);
  const all = vocabIndex();
  if (!q) return STARTERS.map((pl) => all.find((x) => x.w.pl === pl)?.w).filter((w): w is VocabSeed => !!w).slice(0, limit);
  return all
    .map((x) => ({ x, s: score(x, q, lang) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || (CEFR_RANK[a.x.w.cefr] ?? 9) - (CEFR_RANK[b.x.w.cefr] ?? 9) || a.x.w.pl.length - b.x.w.pl.length || a.x.w.pl.localeCompare(b.x.w.pl))
    .slice(0, limit)
    .map((r) => r.x.w);
}

// ── Карточки ──

const COPY: Record<UiLang, { button: string; notFound: (q: string) => string; empty: string; example: string; noAudio: string }> = {
  uk: { button: '🦫 Вчи польську з Бобеком', notFound: (q) => `Не знайшов «${q}» — спитай Бобека`, empty: '🦫 Вчи польську з Бобеком', example: 'приклад', noAudio: 'без озвучки' },
  ru: { button: '🦫 Учи польский с Бобеком', notFound: (q) => `Не нашёл «${q}» — спроси Бобека`, empty: '🦫 Учи польский с Бобеком', example: 'пример', noAudio: 'без озвучки' },
  en: { button: '🦫 Learn Polish with Bobek', notFound: (q) => `No “${q}” yet — ask Bobek`, empty: '🦫 Learn Polish with Bobek', example: 'example', noAudio: 'no audio' },
};

/** Прочтение для подписи: кириллица для uk/ru, IPA для en. */
export const pronFor = (pl: string, lang: UiLang) => (lang === 'en' ? polishIpa(pl) : polishCyrillic(pl, lang));
const trOf = (tr: I18n, lang: UiLang) => tr[lang] || tr.uk;
const clip = (s: string, n: number) => (Array.from(s).length > n ? `${Array.from(s).slice(0, n - 1).join('')}…` : s);

export type InlineItem = { id: string; code: string; pl: string; tr: string; kind: 'word' | 'example'; caption: string };

/** Варианты для ответа: найденные слова, а за лучшим — до двух его примеров. */
export function inlineItems(query: string, lang: UiLang): InlineItem[] {
  const words = searchVocab(query, lang);
  const items: InlineItem[] = [];
  words.forEach((w, wi) => {
    const code = inlineCode(w);
    const tr = trOf(w.tr, lang);
    const ex = w.examples?.[0];
    items.push({
      id: `w:${code}`, code, pl: w.pl, tr, kind: 'word',
      caption: [`🇵🇱 <b>${h(w.pl)}</b> [${h(pronFor(w.pl, lang))}] — ${h(tr)}`, ex && `<i>${h(ex.pl)}</i> — ${h(trOf(ex.tr, lang))}`].filter(Boolean).join('\n'),
    });
    if (wi === 0 && fold(query)) {
      (w.examples ?? []).slice(0, 2).forEach((e, i) => {
        const etr = trOf(e.tr, lang);
        items.push({ id: `e:${code}:${i}`, code, pl: e.pl, tr: etr, kind: 'example', caption: `🇵🇱 <b>${h(e.pl)}</b> — ${h(etr)}\n[${h(pronFor(e.pl, lang))}]` });
      });
    }
  });
  return items.slice(0, MAX_RESULTS);
}

const origin = () => new URL(config.webAppUrl).origin;
const startLink = (code: string) => `https://t.me/${config.botUsername}?start=w_${code}`;

/** Результаты answerInlineQuery: аудио, если звук готов, иначе текстовая карточка. ready — audio_id готовых файлов. */
export function inlineResults(items: InlineItem[], lang: UiLang, audio: { base: string; ready: Set<string> } | null): Record<string, unknown>[] {
  const c = COPY[lang];
  return items.map((it) => {
    const reply_markup = { inline_keyboard: [[{ text: c.button, url: startLink(it.code) }]] };
    const title = clip(`${it.pl} — ${it.tr}`, 64);
    const pron = `[${pronFor(it.pl, lang)}]`;
    const id = audioId(audioNorm(it.pl));
    if (audio?.ready.has(id)) {
      return {
        type: 'audio', id: it.id, audio_url: `${audio.base}${id}.mp3`, title,
        performer: clip(it.kind === 'example' ? `${c.example} · Polski Go` : `${pron} · Polski Go`, 64),
        caption: it.caption, parse_mode: 'HTML', reply_markup,
      };
    }
    return {
      type: 'article', id: it.id, title, description: clip(`${it.kind === 'example' ? c.example : pron} · ${c.noAudio}`, 120),
      thumbnail_url: `${origin()}/icons/icon-192.png`, thumbnail_width: 192, thumbnail_height: 192,
      input_message_content: { message_text: it.caption, parse_mode: 'HTML', link_preview_options: { is_disabled: true } },
      reply_markup,
    };
  });
}

/** Готовые файлы библиотеки для этих фраз. Сбой базы или нет голоса — все карточки текстовые. */
async function readyAudio(items: InlineItem[]): Promise<{ base: string; ready: Set<string> } | null> {
  const voice = libraryVoice();
  if (!voice || !items.length) return null;
  try {
    const ready = await readyUnits(items.map((it) => audioId(audioNorm(it.pl))), voice);
    return { base: `${origin()}/api/audio/${libraryFingerprint(voice)}/`, ready: new Set(ready) };
  } catch (e) {
    console.warn('bot: inline audio lookup failed', (e as Error).message);
    return null;
  }
}

// ── Учёт ──

/** +1 к счётчику дня. Сбой учёта не мешает ответу. */
export async function countInline(kind: 'query' | 'pick', word = '', now = new Date()) {
  try {
    await db
      .insert(botInlineStats)
      .values({ day: warsawDay(now), kind, word, n: 1 })
      .onConflictDoUpdate({ target: [botInlineStats.day, botInlineStats.kind, botInlineStats.word], set: { n: sql`${botInlineStats.n} + 1` } });
  } catch (e) {
    console.warn('bot: inline not counted', (e as Error).message);
  }
}

const STATE_KEY = 'bot_inline';
let enabledCache: { at: number; on: boolean } | null = null;
/**
 * Inline-режим включён в BotFather: пришёл хотя бы один запрос (отметка в app_state). До этого /help о нём молчит —
 * иначе человек наберёт «@бот слово», а Telegram ничего не покажет.
 */
export async function inlineEnabled(now = Date.now()): Promise<boolean> {
  if (enabledCache && now - enabledCache.at < 10 * 60_000) return enabledCache.on;
  try {
    const row = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, STATE_KEY)).get();
    enabledCache = { at: now, on: !!row?.value?.firstQueryAt };
  } catch {
    return false;
  }
  return enabledCache.on;
}
async function markEnabled(now: Date) {
  if (enabledCache?.on) return;
  try {
    await db.insert(appState).values({ key: STATE_KEY, value: { firstQueryAt: now.getTime() } }).onConflictDoNothing();
    enabledCache = { at: now.getTime(), on: true };
  } catch (e) {
    console.warn('bot: inline flag not saved', (e as Error).message);
  }
}
/** Для тестов: забыть кеш отметки. */
export const resetInlineCache = () => {
  enabledCache = null;
};

// ── Обработчики обновлений ──

/** inline_query: ответ вариантами из словаря. Заблокированному — пустой список. */
export async function handleInlineQuery(q: InlineQuery, now = new Date()): Promise<'answered' | 'banned' | 'bot'> {
  if (q.from.is_bot) return 'bot';
  const user = await findBotUser(q.from.id).catch(() => null);
  const query = String(q.query ?? '').slice(0, 64);
  if (user?.banned) {
    await botApi('answerInlineQuery', { inline_query_id: q.id, results: [], cache_time: 300, is_personal: true });
    return 'banned';
  }
  const lang = pickLang(user?.lang, q.from.language_code);
  const items = inlineItems(query, lang);
  const results = inlineResults(items, lang, await readyAudio(items));
  const c = COPY[lang];
  const shown = clip(query.trim(), 24);
  const button = !results.length ? { text: c.notFound(shown), start_parameter: INLINE_SOURCE } : !fold(query) ? { text: c.empty, start_parameter: INLINE_SOURCE } : undefined;
  await botApi('answerInlineQuery', { inline_query_id: q.id, results, cache_time: 300, is_personal: true, ...(button ? { button } : {}) });
  await Promise.all([markEnabled(now), fold(query) ? countInline('query', '', now) : undefined]);
  return 'answered';
}

/** chosen_inline_result (если включён /setinlinefeedback): человек отправил карточку — +1 слову. */
export async function handleChosenInline(r: ChosenInlineResult, now = new Date()): Promise<string | null> {
  const code = /^[we]:([0-9a-z]{1,8})(?::\d)?$/.exec(r.result_id)?.[1];
  if (!code || !wordByCode(code)) return null;
  await countInline('pick', code, now);
  return code;
}

/** Ссылка из карточки: «w_<код>» → слово (для приветствия) или null. */
export function wordFromStart(arg: string): VocabSeed | null {
  const code = /^w_([0-9a-z]{1,8})$/.exec(arg)?.[1];
  return code ? wordByCode(code) : null;
}

/** Сводка для админки за последние days дней: запросы, отправленные карточки, самые отправляемые слова. */
export async function inlineSummary(now: Date, days = 30) {
  const since = warsawDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const rows = await db
    .select({ kind: botInlineStats.kind, word: botInlineStats.word, n: sql<number>`sum(${botInlineStats.n})` })
    .from(botInlineStats)
    .where(sql`${botInlineStats.day} >= ${since}`)
    .groupBy(botInlineStats.kind, botInlineStats.word);
  const queries = rows.filter((r) => r.kind === 'query').reduce((s, r) => s + Number(r.n), 0);
  const picks = rows.filter((r) => r.kind === 'pick');
  const top = picks
    .map((r) => ({ pl: wordByCode(r.word)?.pl ?? r.word, n: Number(r.n) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 5);
  return { days, queries, picks: picks.reduce((s, r) => s + Number(r.n), 0), top, enabled: await inlineEnabled(now.getTime()) };
}
