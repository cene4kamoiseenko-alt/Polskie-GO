/**
 * Ужатие Worker перед выкладкой (scripts/worker-utf8.mjs, 2026-12-10): escape-последовательности букв и эмодзи заменяются самими
 * символами, а поведение кода остаётся тем же. Здесь — крайние случаи замены; на настоящей сборке скрипт сам сверяет код через esbuild.
 */
import { describe, expect, it } from 'vitest';
import { unescapeNonAscii } from '../../../scripts/worker-utf8.mjs';

/** Значение выражения JS из исходного текста. */
const run = (code: string) => new Function(`return (${code});`)();

describe('worker-utf8: замена escape-последовательностей', () => {
  it('буквы, польские знаки и эмодзи становятся символами; значения строк те же', () => {
    const cases = [
      String.raw`"Привіт"`,
      String.raw`"Cześć, miło mi"`,
      String.raw`"p\xF3ł kilo"`,
      String.raw`"Bobek \u{1F9AB}"`,
      String.raw`"🦫 para"`,
      String.raw`${'`'}Жовтий ${'${'}1 + 1}${'`'}`,
    ];
    for (const src of cases) {
      const out = unescapeNonAscii(src);
      expect(out).not.toMatch(/\\[ux]/);
      expect(run(out)).toBe(run(src));
    }
    expect(unescapeNonAscii(String.raw`"Ж"`)).toBe('"Ж"');
  });

  it('буквальная обратная косая (чётное число косых) не трогается', () => {
    const src = String.raw`["\\u0416", "\\Ж", "\\\\u0416", '\\xF3']`;
    const out = unescapeNonAscii(src);
    expect(out).toBe(String.raw`["\\u0416", "\\Ж", "\\\\u0416", '\\xF3']`);
    expect(run(out)).toEqual(run(src));
  });

  it('ASCII, управляющие символы, разделители строк, BOM и одиночные суррогаты остаются escape-последовательностями', () => {
    const src = String.raw`["A", "\x0A", " ", " ", "﻿", "\uD83E", "\uDDAB", "\x9F", "\u{41}"]`;
    expect(unescapeNonAscii(src)).toBe(src);
  });

  it('регулярные выражения работают так же', () => {
    const cases: [string, string[]][] = [
      [String.raw`/['’]/g`, ["it's", 'it’s', 'its']],
      [String.raw`/^[Ѐ-ӿ]+$/`, ['Привіт', 'Cześć', 'abc']],
      [String.raw`/[ąę\xF3]/i`, ['ą', 'Ó', 'o']],
      [String.raw`/\u{1F9AB}/u`, ['🦫', 'b']],
    ];
    for (const [src, inputs] of cases) {
      const a = run(src) as RegExp;
      const b = run(unescapeNonAscii(src)) as RegExp;
      for (const s of inputs) expect(b.test(s)).toBe(a.test(s));
    }
  });
});
