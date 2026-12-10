// Ужимает собранный Worker перед выкладкой (2026-12-10): wrangler (esbuild) пишет каждую букву кириллицы, польские буквы и эмодзи
// как escape-последовательность `\u0436` (ж) / `\xF3` (ó) (6 и 4 байта вместо 2), а бандл — это в основном тексты уроков, миссий и канала.
// Здесь те же escape-последовательности заменяются самими символами (UTF-8): поведение кода не меняется, сжатый размер — на ~10 %
// меньше, несжатый — почти вдвое (лимит бесплатного плана Cloudflare — 3 МБ в сжатом виде).
//
// Как пользоваться (это делает `npm run deploy:cf`):
//   wrangler deploy --dry-run --outdir .wrangler/deploy   — та же сборка, что сделала бы `wrangler deploy`;
//   node scripts/worker-utf8.mjs .wrangler/deploy/worker.js — замена и проверка;
//   wrangler deploy .wrangler/deploy/worker.js --no-bundle — выкладка готового файла.
//
// Проверка: esbuild перепечатывает исходный и новый файл (строки и шаблоны он печатает одинаково, как бы они ни были записаны).
// Различаться могут только регулярные выражения — их esbuild печатает как есть; поэтому к перепечатке исходного применяется та же
// замена, и результат обязан совпасть с перепечаткой нового до байта. Не совпало — скрипт падает, выкладка останавливается до миграций.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { transform } from 'esbuild';

/** Заменить `\uXXXX`, `\u{X…}` и `\xXX` (только символы от U+00A0, кроме разделителей строк U+2028/2029 и BOM) на сами символы. */
export function unescapeNonAscii(code) {
  const keep = (cp) => cp < 0xa0 || cp === 0x2028 || cp === 0x2029 || cp === 0xfeff || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff;
  // Нечётное число обратных косых перед u/x — это escape; чётное — буквальная косая черта, её не трогаем.
  return code.replace(/(\\+)(?:u([0-9a-fA-F]{4})(?:\\u([0-9a-fA-F]{4}))?|u\{([0-9a-fA-F]{1,6})\}|x([0-9a-fA-F]{2}))/g, (m, slashes, u4, low, ucp, x2) => {
    if (slashes.length % 2 === 0) return m;
    const lead = slashes.slice(0, -1);
    if (u4) {
      const hi = parseInt(u4, 16);
      // Пара суррогатов `🦫` → один символ (эмодзи).
      if (low && hi >= 0xd800 && hi <= 0xdbff) {
        const lo = parseInt(low, 16);
        if (lo >= 0xdc00 && lo <= 0xdfff) return lead + String.fromCodePoint(0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00));
      }
      const head = keep(hi) ? m.slice(0, slashes.length + 5) : lead + String.fromCodePoint(hi);
      if (!low) return head;
      // Второй `\uXXXX` захвачен впустую (не пара): обрабатываем его отдельно.
      const lo = parseInt(low, 16);
      return head + (keep(lo) ? `\\u${low}` : String.fromCodePoint(lo));
    }
    const cp = parseInt(ucp ?? x2, 16);
    return keep(cp) ? m : lead + String.fromCodePoint(cp);
  });
}

const reprint = async (code) => (await transform(code, { format: 'esm', charset: 'utf8', legalComments: 'none', minifyWhitespace: true })).code;

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('usage: node scripts/worker-utf8.mjs <worker.js>');
  const before = readFileSync(file, 'utf8');
  const after = unescapeNonAscii(before);
  if (unescapeNonAscii(await reprint(before)) !== (await reprint(after))) throw new Error('worker-utf8: код после замены отличается от исходного — выкладка остановлена');
  writeFileSync(file, after);
  // Рядом с файлом — только он сам: при --no-bundle wrangler подбирает соседние модули.
  for (const name of readdirSync(dirname(file))) if (name !== basename(file)) rmSync(join(dirname(file), name), { recursive: true, force: true });
  const kb = (s) => Math.round(gzipSync(Buffer.from(s, 'utf8')).length / 1024);
  const mb = (s) => (Buffer.byteLength(s) / 1048576).toFixed(1);
  console.log(`worker-utf8: ${mb(before)} → ${mb(after)} МБ, gzip ${kb(before)} → ${kb(after)} КБ; код совпадает`);
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  main().catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  });
}
