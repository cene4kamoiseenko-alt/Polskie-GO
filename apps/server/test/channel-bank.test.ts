/**
 * Запас канала @polskigoo (1.0, этап 4): лимиты Telegram, форма вариантов, украинский без русских букв, разметка HTML,
 * распределение уровней и рубрик, тесты не повторяют вопросы бота.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ART_FOR_SCENE, CHANNEL_ART, CHANNEL_ART_LABELS, CHANNEL_ART_MANUAL, CHANNEL_ITEMS, CHANNEL_POSTS, CHANNEL_RUBRICS, CHANNEL_TESTS, captionLength, isChannelArt, pollOf } from '../src/channel/bank';
import { contentOf } from '../src/channel/content';
import { QUIZ_QUESTIONS, polishPhrases } from '../src/bot/quiz/questions';
import { QUIZ_SCENES } from '../src/bot/quiz/scenes';

const POST_ART = resolve(__dirname, '../../web/public/channel/posts');

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/[«»"'„”.,!?…:;()\[\]—–\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const endKind = (s: string) => (/[.]$/.test(s) ? '.' : /[?]$/.test(s) ? '?' : /[!]$/.test(s) ? '!' : 'other');
const firstCase = (s: string) => (/^\p{Lu}/u.test(s) ? 'upper' : /^\p{Ll}/u.test(s) ? 'lower' : 'none');
/** Русские буквы, которых нет в украинском. */
const RUSSIAN = /[ыэъёЫЭЪЁ]/;
/** Слово, в котором смешаны латиница и кириллица (теги HTML не в счёт). */
const mixedWord = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .split(/[\s«»()\[\]"',.;:!?—–/…]+/)
    .find((w) => /[A-Za-z]/.test(w) && /[\u0400-\u04FF]/.test(w)) ?? null;
/** Теги, которые принимает Telegram в parse_mode HTML. */
const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'a', 'code', 'pre', 'tg-spoiler', 'blockquote']);
const RATIO_FLOOR = 6;

describe('запас канала', () => {
  it('на 4 месяца: 120 тестов A2–B1, 120 тестов B2–C1, 120 постов; id уникальны', () => {
    expect(CHANNEL_TESTS.filter((t) => t.level === 'A2-B1').length).toBeGreaterThanOrEqual(120);
    expect(CHANNEL_TESTS.filter((t) => t.level === 'B2-C1').length).toBeGreaterThanOrEqual(120);
    expect(CHANNEL_POSTS.length).toBeGreaterThanOrEqual(120);
    const ids = CHANNEL_ITEMS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of CHANNEL_TESTS) expect(t.id).toMatch(/^ch-t-[a-z0-9-]+$/);
    for (const p of CHANNEL_POSTS) expect(p.id).toMatch(/^ch-p-[a-z0-9-]+$/);
  });

  it('тест: лимиты Telegram, 2–4 разных варианта одного вида, длины похожи', () => {
    for (const t of CHANNEL_TESTS) {
      expect(t.question.length, t.id).toBeLessThanOrEqual(300);
      expect(t.explanation.length, t.id).toBeLessThanOrEqual(200);
      expect(t.explanation.length, t.id).toBeGreaterThan(20);
      expect(t.options.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.options.length, t.id).toBeLessThanOrEqual(4);
      expect(new Set(t.options.map((o) => o.trim().toLowerCase())).size, t.id).toBe(t.options.length);
      for (const o of t.options) {
        expect(o.length, `${t.id}: ${o}`).toBeLessThanOrEqual(100);
        expect(o.trim().length, t.id).toBeGreaterThan(0);
      }
      expect(new Set(t.options.map(endKind)).size, `${t.id}: знак в конце`).toBe(1);
      expect(new Set(t.options.map(firstCase)).size, `${t.id}: регистр`).toBe(1);
      const lens = t.options.map((o) => o.length);
      const max = Math.max(...lens);
      if (!t.lengthNote && max > RATIO_FLOOR) expect(max / Math.min(...lens), `${t.id}: длины ${lens.join('/')}`).toBeLessThanOrEqual(1.6);
    }
  });

  it('верный вариант строго самый длинный — не больше чем в половине тестов; в канале он стоит на разных местах', () => {
    const longest = CHANNEL_TESTS.filter((t) => t.options.slice(1).every((o) => o.length < t.options[0].length)).length;
    expect(longest / CHANNEL_TESTS.length).toBeLessThanOrEqual(0.5);
    const places = new Set(CHANNEL_TESTS.filter((t) => t.options.length === 4).map((t) => pollOf(t).correct));
    expect(places.size).toBe(4);
    for (const t of CHANNEL_TESTS) {
      const poll = pollOf(t);
      expect(poll.options[poll.correct], t.id).toBe(t.options[0]);
      expect([...poll.options].sort(), t.id).toEqual([...t.options].sort());
    }
  });

  it('украинский без русских букв, без слов из смеси латиницы и кириллицы', () => {
    const texts = [
      ...CHANNEL_TESTS.flatMap((t) => [t.question, t.explanation, ...t.options].map((s) => [t.id, s] as const)),
      ...CHANNEL_POSTS.map((p) => [p.id, p.html] as const),
    ];
    for (const [id, s] of texts) {
      expect(RUSSIAN.test(s), `${id}: ${s}`).toBe(false);
      expect(mixedWord(s), id).toBeNull();
    }
  });

  it('пост: картинка из набора канала, подпись ≤ 1024 знаков, только теги Telegram, теги закрыты, рубрики все и по 4+', () => {
    for (const p of CHANNEL_POSTS) {
      expect(isChannelArt(p.image), p.id).toBe(true);
      expect(captionLength(p.html), p.id).toBeLessThanOrEqual(1024);
      expect(captionLength(p.html), p.id).toBeGreaterThan(200);
      const stack: string[] = [];
      for (const m of p.html.matchAll(/<(\/?)([a-z-]+)[^>]*>/g)) {
        expect(TAGS.has(m[2]), `${p.id}: <${m[2]}>`).toBe(true);
        if (m[1]) expect(stack.pop(), `${p.id}: </${m[2]}>`).toBe(m[2]);
        else stack.push(m[2]);
      }
      expect(stack, p.id).toEqual([]);
      expect(p.html.replace(/<[^>]+>/g, ''), `${p.id}: «<» или «&» без экранирования`).not.toMatch(/<|&(?!(amp|lt|gt|quot);)/);
    }
    for (const r of CHANNEL_RUBRICS) expect(CHANNEL_POSTS.filter((p) => p.rubric === r).length, r).toBeGreaterThanOrEqual(4);
  });

  it('тесты и посты не повторяют друг друга и вопросы бота', () => {
    const bot = new Set(QUIZ_QUESTIONS.flatMap((q) => polishPhrases(q)).map(norm).filter((p) => p.split(' ').length >= 3));
    const seen = new Map<string, string>();
    for (const t of CHANNEL_TESTS) {
      for (const m of t.question.matchAll(/«([^»]+)»/g)) {
        const p = norm(m[1]);
        if (p.split(' ').length < 3) continue;
        expect(bot.has(p), `${t.id}: «${m[1]}» уже есть в боте`).toBe(false);
        expect(seen.get(p), `${t.id}: «${m[1]}»`).toBeUndefined();
        seen.set(p, t.id);
      }
    }
    const questions = CHANNEL_TESTS.map((t) => norm(t.question));
    expect(new Set(questions).size).toBe(questions.length);
  });

  it('картинки постов (стиль 2026-12-16): файлы есть, подписи есть, сцена — у 2–6 постов, карточка «Міні-правило» — у своего одного', () => {
    for (const a of CHANNEL_ART) {
      expect(existsSync(resolve(POST_ART, `${a}.jpg`)), a).toBe(true);
      expect(CHANNEL_ART_LABELS[a], a).toBeTruthy();
    }
    const used = new Map<string, number>();
    for (const p of CHANNEL_POSTS) used.set(p.image, (used.get(p.image) ?? 0) + 1);
    for (const a of CHANNEL_ART) {
      if (a.startsWith('mini-')) {
        expect(CHANNEL_ART_MANUAL.has(a), a).toBe(true);
        expect(used.get(a), a).toBe(1);
        continue;
      }
      if (CHANNEL_ART_MANUAL.has(a)) continue;
      expect(used.get(a) ?? 0, a).toBeGreaterThanOrEqual(2);
      expect(used.get(a) ?? 0, a).toBeLessThanOrEqual(6);
    }
    expect(CHANNEL_ART_MANUAL.has('jarmark')).toBe(true);
    // Каток на ярмарке — зимний: только у своих зимних постов, и они `soon` — выходят зимой, а не летом.
    expect(CHANNEL_ART_MANUAL.has('lodowisko')).toBe(true);
    const rink = CHANNEL_POSTS.filter((p) => p.image === 'lodowisko');
    expect(rink.length).toBeGreaterThanOrEqual(2);
    for (const p of rink) expect(p.soon, p.id).toBe(true);
    // Имена не совпадают со сценами бота: по ним старые правки (сцена бота) отличаются от новых.
    for (const s of QUIZ_SCENES) expect(isChannelArt(s), s).toBe(false);
  });

  it('пост к карточке «Міні-правило»: те же польские примеры, что на картинке; к сезону (soon)', () => {
    const card: Record<string, string[]> = {
      'mini-byc': ['Jestem w pracy.', 'Jesteś w domu?', 'On jest zmęczony.', 'Jesteśmy w Polsce.'],
      'mini-miec': ['Mam czas.', 'Masz pytanie?', 'Ma nową pracę.', 'Mamy bilet.'],
      'mini-musze-moge-chce': ['Muszę iść do pracy.', 'Mogę zapłacić kartą?', 'Chcę zamówić kawę.', 'Nie mogę dziś przyjść.'],
      'mini-gdzie-dokad': ['Gdzie jest apteka?', 'Gdzie pracujesz?', 'Dokąd jedziesz?', 'Dokąd idziesz po pracy?'],
    };
    for (const [art, lines] of Object.entries(card)) {
      const post = CHANNEL_POSTS.find((p) => p.image === art)!;
      expect(post, art).toBeTruthy();
      expect(post.soon, art).toBe(true);
      for (const l of lines) expect(post.html, `${art}: ${l}`).toContain(`<b>${l}</b>`);
    }
    // К сезону — только зимние картинки: карточки «Міні-правило» и каток на ярмарке.
    for (const p of CHANNEL_POSTS.filter((x) => x.soon)) expect(p.image.startsWith('mini-') || p.image === 'lodowisko', p.id).toBe(true);
  });

  it('старые правки со сценой бота: у поста из запаса — его новая картинка, у своего поста — ближайшая из набора', () => {
    const post = CHANNEL_POSTS[0];
    expect(contentOf(post.id, { image: 'urzad' })).toMatchObject({ kind: 'post', image: post.image });
    expect(contentOf(post.id, { image: 'kino' })).toMatchObject({ image: 'kino' });
    const html = '<b>Свій пост</b>\n\nТекст';
    expect(contentOf('own-1', { kind: 'post', html, image: 'urzad' })).toMatchObject({ image: 'urzad-miasta' });
    expect(contentOf('own-2', { kind: 'post', html, image: 'poczta' })).toMatchObject({ image: 'poczta' });
    expect(contentOf('own-3', { kind: 'post', html, image: 'нет такой' })).toBeNull();
    for (const s of QUIZ_SCENES) expect(isChannelArt(ART_FOR_SCENE[s]), s).toBe(true);
  });
});
