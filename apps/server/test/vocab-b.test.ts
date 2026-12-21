/** Словарь B1–B2 (vocab-b-*.ts): без повторов, с живым примером на трёх языках, формами глагола и известной темой. */
import { describe, expect, it } from 'vitest';
import { LIFE_B_VOCAB } from '../src/content/vocab-b-life';
import { PEOPLE_B_VOCAB } from '../src/content/vocab-b-people';
import { WORK_B_VOCAB } from '../src/content/vocab-b-work';
import { WORLD_B_VOCAB } from '../src/content/vocab-b-world';
import { TOPICS, VOCAB } from '../src/content/vocab';

const B = [...PEOPLE_B_VOCAB, ...WORK_B_VOCAB, ...LIFE_B_VOCAB, ...WORLD_B_VOCAB];
const fold = (s: string) => s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '');
const words = (s: string): string[] => fold(s).match(/\p{L}+/gu) ?? [];

/** Служебные слова записи, которых в примере нет: stać kogoś na → nie stać mnie na. */
const FILLER = new Set(['kogos', 'miec', 'sie', 'sobie']);
/** Слово (в любой форме) звучит в примере: первые три буквы каждого значимого слова записи. */
const used = (pl: string, forms: Record<string, string> | undefined, example: string) => {
  const ex = words(example);
  const has = (w: string) => ex.some((x) => x.startsWith(w.slice(0, 3)));
  return words(pl).filter((w) => w.length > 2 && !FILLER.has(w)).every(has) || Object.values(forms ?? {}).some((f) => words(f).some((w) => ex.includes(w)));
};

describe('словарь B1–B2', () => {
  it('не меньше 390 слов, только B1 и B2; вместе со старыми B1–B2 — не меньше 760', () => {
    expect(B.length).toBeGreaterThanOrEqual(390);
    expect(B.filter((v) => v.cefr !== 'B1' && v.cefr !== 'B2').map((v) => v.pl)).toEqual([]);
    expect(VOCAB.filter((v) => v.cefr === 'B1' || v.cefr === 'B2').length).toBeGreaterThanOrEqual(760);
  });

  it('ни одно слово не повторяет уже имеющееся в словаре', () => {
    const count = new Map<string, number>();
    for (const v of VOCAB) count.set(v.pl.toLowerCase(), (count.get(v.pl.toLowerCase()) ?? 0) + 1);
    expect(B.filter((v) => count.get(v.pl.toLowerCase())! > 1).map((v) => v.pl)).toEqual([]);
  });

  it('переводы, прочтение и пример на трёх языках заполнены; темы есть в фильтре словаря', () => {
    const bad = B.filter((v) => {
      const e = v.examples?.[0];
      return !v.tr.uk || !v.tr.ru || !v.tr.en || !v.pron || !e?.pl || !e.tr.uk || !e.tr.ru || !e.tr.en || !v.topics.length || v.topics.some((x) => !(x in TOPICS));
    });
    expect(bad.map((v) => v.pl)).toEqual([]);
  });

  it('языки не перепутаны: в украинском нет ы, э, ё, ъ, в русском — і, ї, є, ґ, в английском — кириллицы', () => {
    const bad = B.filter((v) => [v.tr, v.examples![0].tr].some((x) => /[ыэёъ]/i.test(x.uk!) || /[іїєґ]/i.test(x.ru!) || /\p{Script=Cyrillic}/u.test(x.en!)));
    expect(bad.map((v) => v.pl)).toEqual([]);
  });

  it('слово звучит в своём примере, пример короткий и закончен', () => {
    expect(B.filter((v) => !used(v.pl, v.forms, v.examples![0].pl)).map((v) => `${v.pl}: ${v.examples![0].pl}`)).toEqual([]);
    expect(B.filter((v) => v.examples![0].pl.length > 75 || !/[.!?]$/.test(v.examples![0].pl)).map((v) => v.pl)).toEqual([]);
  });

  it('у глаголов есть формы, у прилагательных — женский род', () => {
    expect(B.filter((v) => v.pos === 'verb' && !v.forms?.['on/ona']).map((v) => v.pl)).toEqual([]);
    expect(B.filter((v) => v.pos === 'adj' && !v.forms?.f).map((v) => v.pl)).toEqual([]);
  });
});
