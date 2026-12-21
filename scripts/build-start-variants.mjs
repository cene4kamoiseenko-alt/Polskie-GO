/**
 * Узкие варианты картинок первого экрана: на телефоне они в разы меньше своего файла, а грузятся при каждом холодном запуске.
 *
 *   node scripts/build-start-variants.mjs   — собрать заново (после замены значков, логотипа или баннера Premium)
 *
 *  icons/<имя>@144.webp        — значки до 48 px (48 × DPR 3): вкладки, плитки, шапка; крупнее — прежние 256 px (iconAsset в lib/assets.ts)
 *  brand/logo@340.webp         — логотип в шапке главной (≈ 105 px)
 *  premium/<баннер>@800.webp   — постер Premium на главной (ширина экрана минус поля, DPR 2)
 */
import { readdirSync, statSync } from 'node:fs';
import { sharp } from './lib/sprite.mjs';

const A = new URL('../apps/web/src/assets/', import.meta.url).pathname;
const kb = (f) => statSync(f).size / 1024;

async function variant(dir, name, width, quality) {
  const src = `${A}${dir}/${name}.webp`;
  const { width: full } = await sharp(src).metadata();
  if (full <= width) return null;
  const out = `${A}${dir}/${name}@${width}.webp`;
  await sharp(src).resize(width, null, { kernel: 'lanczos3' }).webp({ quality, alphaQuality: 95, effort: 6, smartSubsample: true }).toFile(out);
  return [kb(src), kb(out)];
}

const icons = readdirSync(`${A}icons`).filter((f) => /^[a-z-]+\.webp$/.test(f)).map((f) => f.slice(0, -5));
const report = async (what, jobs) => {
  const done = (await Promise.all(jobs)).filter(Boolean);
  const sum = (i) => Math.round(done.reduce((n, d) => n + d[i], 0));
  console.log(`${what}: ${done.length} файлов, ${sum(0)} → ${sum(1)} КБ`);
};
await report('icons@144', icons.map((n) => variant('icons', n, 144, 88)));
await report('logo@340', [variant('brand', 'logo', 340, 90)]);
await report('premium@800', ['premium-oldtown', 'premium-mountains'].map((n) => variant('premium', n, 800, 82)));
