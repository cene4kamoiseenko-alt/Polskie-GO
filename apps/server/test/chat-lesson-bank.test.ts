/**
 * База разговора в чате (docs/CHAT_LESSON_RU.md). Владелец: «без возможности угадать, исключая варианты» и «механика должна отличаться
 * от тестов в канале». Проверяется, что в сценке действительно говорят (а не выбирают из четырёх), что реплику можно собрать, что
 * наугад не пройти, и что всё это уже озвучено.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UI_LANGS, audioNorm } from '@polski-go/shared';
import { audioId } from '../src/services/audio-catalog';
import { CHANNEL_POSTS } from '../src/channel/bank';
import { LESSON_MOVES, LESSON_SCENES, nextScene } from '../src/bot/lesson/scenes';
import { accepted, flat, goodPrefix, LESSON_LEVELS, tilesOf, type BuildMove, type DialMove, type ForkMove } from '../src/bot/lesson/types';

const WEB = new URL('../../web/public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('../../../assets/audio/AUDIO_MANIFEST.json', import.meta.url), 'utf8')) as { units: { id: string }[] };
const recorded = new Set(manifest.units.map((u) => u.id));

const builds = LESSON_MOVES.filter((m): m is BuildMove => m.kind === 'build');
const dials = LESSON_MOVES.filter((m): m is DialMove => m.kind === 'dial');
const forks = LESSON_MOVES.filter((m): m is ForkMove => m.kind === 'fork');
/** Сколькими плитками складывается фраза (или null, если не складывается). */
function pieces(tiles: string[], text: string): number[] | null {
  if (!text) return [];
  for (let i = 0; i < tiles.length; i++) {
    const t = flat(tiles[i]);
    if (text !== t && !text.startsWith(`${t} `)) continue;
    const rest = pieces(tiles.map((x, j) => (j === i ? '\u0000' : x)), text.slice(t.length + 1));
    if (rest) return [i, ...rest];
  }
  return null;
}

describe('разговор в чате: сцены', () => {
  it('девять сцен — по три на уровень; в каждой три реплики из слов, одно число на слух и одна развилка', () => {
    for (const lv of LESSON_LEVELS) expect(LESSON_SCENES.filter((s) => s.level === lv), lv).toHaveLength(3);
    for (const s of LESSON_SCENES) {
      expect(s.phrases, s.id).toHaveLength(4);
      expect(s.moves.map((m) => m.kind).sort(), s.id).toEqual(['build', 'build', 'build', 'dial', 'fork']);
      s.moves.forEach((m, i) => expect(m.id).toBe(`${s.id}-${i + 1}`));
      // Начинают с реплики, собранной из слов: первый ход — уже разговор, а не выбор из четырёх.
      expect(s.moves[0].kind, s.id).toBe('build');
    }
    expect(new Set(LESSON_SCENES.map((s) => s.id)).size).toBe(LESSON_SCENES.length);
  });

  it('картинки готовы: файл есть, адрес с версией; внутри сцены кадры не повторяются', () => {
    const versions = JSON.parse(readFileSync(new URL('../src/bot/image-versions.json', import.meta.url), 'utf8')) as Record<string, string>;
    for (const s of LESSON_SCENES) {
      const files = [s.image, ...s.moves.flatMap((m) => (m.kind === 'build' && m.image) || [])];
      expect(new Set(files).size, s.id).toBe(files.length);
      for (const f of files) {
        expect(existsSync(new URL(f.startsWith('channel/') ? f : `bot/${f}`, WEB)), f).toBe(true);
        expect(versions[f], f).toMatch(/^[0-9a-f]{10}$/);
      }
    }
  });

  it('всё уже озвучено: шпаргалка, каждая реплика собеседника и каждая собранная реплика — платный синтез не нужен', () => {
    const lines = [...LESSON_SCENES.flatMap((s) => s.phrases.map((x) => x.pl)), ...LESSON_MOVES.map((m) => m.line.pl), ...builds.map((m) => m.reply.pl), ...forks.flatMap((m) => m.say ?? [])];
    expect(lines.filter((pl) => !recorded.has(audioId(audioNorm(pl))))).toEqual([]);
  });

  it('посты канала на ту же тему существуют: у каждой сцены свои, по одному не повторяются', () => {
    const ids = LESSON_SCENES.flatMap((s) => s.posts);
    expect(LESSON_SCENES.every((s) => s.posts.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    // Ссылка ведёт на пост со словами и правилами, а не на тест.
    const posts = new Set(CHANNEL_POSTS.map((x) => x.id));
    for (const id of ids) expect(posts.has(id), id).toBe(true);
  });

  it('следующая сцена: свой уровень, без ошибок — сразу выше, сыгранное не повторяется, в конце null', () => {
    expect(nextScene('A1', new Set())!.id).toBe('kawiarnia');
    expect(nextScene('A1', new Set(['kawiarnia']))!.id).toBe('znajomosc');
    expect(nextScene('A1', new Set(['kawiarnia']), true)!.level).toBe('A2');
    expect(nextScene('B1', new Set(['wynajem', 'praca', 'urzad']))!.level).toBe('A1');
    expect(nextScene('B1', new Set(['wynajem']), true)!.level).toBe('B1');
    expect(nextScene('A2', new Set(LESSON_SCENES.map((s) => s.id)))).toBeNull();
  });
});

describe('разговор в чате: реплика из слов', () => {
  it('плитки складываются ровно в озвученную реплику; каждый другой верный ответ тоже собирается', () => {
    for (const m of builds) {
      expect(flat(m.tiles.join(' ')), m.id).toBe(flat(m.reply.pl));
      for (const x of accepted(m)) expect(pieces(tilesOf(m), x), `${m.id}: ${x}`).not.toBeNull();
      expect(new Set(m.also ?? []).size, m.id).toBe((m.also ?? []).length);
      // Другой верный ответ — другой, а не копия основного.
      for (const x of m.also ?? []) expect(flat(x), m.id).not.toBe(flat(m.reply.pl));
    }
  });

  it('лишних плиток не меньше трёх, все плитки разные, число плиток удобно для телефона', () => {
    for (const m of builds) {
      const all = tilesOf(m).map(flat);
      expect(m.extra.length, m.id).toBeGreaterThanOrEqual(3);
      expect(new Set(all).size, m.id).toBe(all.length);
      expect(all.length, m.id).toBeLessThanOrEqual(12);
      for (const t of tilesOf(m)) expect(t.length, `${m.id} ${t}`).toBeLessThanOrEqual(18);
      // Первое слово не выдаёт себя заглавной буквой: с большой — только имена и названия.
      expect(m.tiles[0], m.id).toBe(m.tiles[0].toLowerCase());
    }
  });

  it('лишняя плитка — не случайная: она похожа на верную (форма, приставка, созвучие) или отвечает на тот же вопрос', () => {
    const near = (a: string, b: string) => {
      const x = flat(a), y = flat(b);
      let k = 0;
      while (k < Math.min(x.length, y.length) && x[k] === y[k]) k++;
      return k >= Math.min(3, x.length, y.length) || x.slice(-3) === y.slice(-3) || Math.abs(x.length - y.length) <= 2;
    };
    const odd = builds.flatMap((m) => m.extra.filter((e) => !m.tiles.some((t) => near(e, t))).map((e) => `${m.id}: ${e}`));
    expect(odd).toEqual([]);
  });

  it('наугад реплику не собрать: шанс даже при угаданной длине — не больше 5 %', () => {
    for (const m of builds) {
      const n = tilesOf(m).length;
      const byLen = new Map<number, number>();
      for (const x of accepted(m)) {
        const len = pieces(tilesOf(m), x)!.length;
        byLen.set(len, (byLen.get(len) ?? 0) + 1);
      }
      for (const [len, k] of byLen) {
        let ways = 1;
        for (let i = 0; i < len; i++) ways *= n - i;
        expect(k / ways, `${m.id}, ${len} плитки из ${n}`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it('верная реплика не лежит готовой в шпаргалке', () => {
    for (const s of LESSON_SCENES) {
      const sheet = s.phrases.map((x) => flat(x.pl));
      for (const m of s.moves) if (m.kind === 'build') expect(sheet, m.id).not.toContain(flat(m.reply.pl));
      for (const m of s.moves) if (m.kind === 'fork') expect(sheet, m.id).not.toContain(flat(m.options[0].pl));
    }
  });

  it('после первой ошибки остаётся верное начало', () => {
    const m = builds.find((x) => x.id === 'kawiarnia-1')!;
    // poproszę · kawę · z · mlekiem · i · ciasto | kawa · mleko · ciastem
    expect(goodPrefix(m, [0, 1, 2, 7])).toBe(3);
    expect(goodPrefix(m, [6, 0])).toBe(0);
    // Другой порядок тоже верный: «poproszę ciasto i kawę…».
    expect(goodPrefix(m, [0, 5, 4, 6])).toBe(3);
    // «z» — начало слова «zbliżeniowo», но не начало реплики.
    expect(accepted(builds.find((x) => x.id === 'sklep-5')!)).toContain('mogę zapłacić kartą');
  });
});

describe('разговор в чате: число на слух и развилка', () => {
  it('число: мест столько же, сколько цифр, и не меньше двух — случайно не набрать', () => {
    for (const m of dials) {
      expect(m.digits, m.id).toMatch(/^\d{2,4}$/);
      expect(m.mask.match(/_/g)!.length, m.id).toBe(m.digits.length);
      expect(m.digits[0], m.id).not.toBe('0');
      // В задании и сведениях о сцене числа нет: его можно только услышать.
      const s = LESSON_SCENES.find((x) => x.moves.includes(m))!;
      for (const lang of UI_LANGS) expect(`${m.task[lang]} ${s.facts[lang]} ${s.intro[lang]}`.replace(/\D+/g, ' '), m.id).not.toContain(m.digits);
    }
    expect(new Set(dials.map((m) => m.digits)).size).toBe(dials.length);
  });

  it('развилка: четыре живые реплики, у каждой свой перевод и своё продолжение; длина не выдаёт верную', () => {
    for (const m of forks) {
      expect(m.options, m.id).toHaveLength(4);
      expect(new Set(m.options.map((x) => flat(x.pl))).size, m.id).toBe(4);
      for (const lang of UI_LANGS) {
        expect(new Set(m.options.map((x) => x.tr[lang])).size, `${m.id} ${lang}`).toBe(4);
        expect(new Set(m.options.map((x) => x.then[lang])).size, `${m.id} ${lang}`).toBe(4);
      }
      const lens = m.options.map((x) => x.pl.length);
      expect(Math.max(...lens) / Math.min(...lens), m.id).toBeLessThanOrEqual(1.9);
      expect(m.options.every((x) => x.pl.endsWith('.')) || m.options.every((x) => /[.?]$/.test(x.pl)), m.id).toBe(true);
    }
    const longest = forks.filter((m) => m.options.slice(1).every((x) => x.pl.length < m.options[0].pl.length)).length;
    const shortest = forks.filter((m) => m.options.slice(1).every((x) => x.pl.length > m.options[0].pl.length)).length;
    expect(longest).toBeLessThanOrEqual(2);
    expect(shortest).toBeLessThanOrEqual(2);
  });

  it('развилка: слово из вопроса собеседника не указывает на верную реплику', () => {
    const words = (s: string) => new Set(flat(s).split(' ').filter((w) => w.length >= 4));
    for (const m of forks) {
      const line = words(m.line.pl);
      const hits = m.options.map((x) => [...words(x.pl)].filter((w) => line.has(w)).length);
      expect(hits[0] > 0 && hits.slice(1).every((n) => n === 0), `${m.id}: ${hits}`).toBe(false);
    }
  });
});

describe('разговор в чате: тексты', () => {
  const texts = LESSON_SCENES.flatMap((s) => [
    ...[s.title, s.intro, s.facts, s.partner.name].map((t) => ({ id: s.id, t })),
    ...s.phrases.map((x) => ({ id: s.id, t: x.tr })),
    ...s.moves.flatMap((m) => [
      { id: m.id, t: m.task }, { id: m.id, t: m.explain }, { id: m.id, t: m.line.tr }, ...(m.who ? [{ id: m.id, t: m.who.name }] : []),
      ...(m.kind === 'build' ? [{ id: m.id, t: m.reply.tr }] : []),
      ...(m.kind === 'fork' ? m.options.flatMap((x) => [{ id: m.id, t: x.tr }, { id: m.id, t: x.then }]) : []),
    ]),
  ]);

  it('три языка заполнены и не смешаны, обращение не выдаёт пол человека', () => {
    for (const { id, t } of texts) {
      for (const lang of UI_LANGS) expect(t[lang].trim(), `${id} ${lang}`).not.toBe('');
      expect(t.uk, id).not.toMatch(/[ыэъё]/i);
      expect(t.ru, id).not.toMatch(/[іїєґ]/i);
      expect(t.en, id).not.toMatch(/[а-яіїєґ]/i);
      expect(t.ru, id).not.toMatch(/(^|\s)ты \p{L}+(л|ла)(?=[\s,.?!])/iu);
      expect(t.uk, id).not.toMatch(/(^|\s)ти \p{L}+(в|ла)(?=[\s,.?!])/iu);
    }
  });

  it('задание не подсказывает польских слов ответа', () => {
    for (const m of builds) {
      const key = m.tiles.map(flat).filter((x) => x.length >= 5 && x !== 'bobek' && x !== 'wi-fi');
      for (const lang of UI_LANGS) for (const w of key) expect(flat(m.task[lang]).split(' '), `${m.id} ${lang}`).not.toContain(w);
    }
  });
});
