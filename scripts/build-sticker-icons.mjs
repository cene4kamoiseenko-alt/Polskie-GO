/**
 * Стикер-набор владельца (листы 2026-11-28, docs/design/stickers-2026-11-28/*.webp, 1254×1254, прозрачный фон) → apps/web/src/assets/icons/*.webp (256×256)
 * и копии 96 px для нижней панели в apps/web/src/assets/nav/ (вкладки: house, lessons, explore, quests, profile).
 *
 *   node scripts/build-sticker-icons.mjs               — собрать
 *   node scripts/build-sticker-icons.mjs --out <папка>  — собрать в другую папку (проверка глазами; nav/ рядом)
 *
 * Имена файлов прежние, поэтому код не меняется: значок с тем же смыслом заменяет старый (смешанный стиль: живописные рисунки + белые плитки).
 * Остаются прежними: level (на щит рисуется номер уровня), passport, food, friends, dragon, gnome — в наборе нет рисунка с тем же смыслом.
 * Не взяты: рубин, сердечки, молния-энергия (в игре нет такой валюты/жизней), герб — нельзя.
 *
 * Рамки (x0, y0, x1, y1 — пиксели листа, правая и нижняя не включаются) сняты по связным областям альфы с запасом 2–3 px. Внутри рамки:
 *  1) альфа < 16 → 0 (на листах лёгкая дымка 1–15 на 3–41 % площади), дальше чистка как у мастеров (scripts/lib/sprite.mjs: ≥ 240 → 255, крошки, дырочки);
 *  2) убираются куски, которые касаются края рамки, кроме самого большого (это сам стикер), — это края соседних стикеров; «искорки» стикера края не касаются;
 *  3) рисунок обрезается по альфе и вписывается в 256×256 с полем 8 px по центру.
 *
 * Логотип «PolskiGo» (docs/design/stickers-2026-11-28/logo.webp, 2172×724, в том же стиле) — та же чистка альфы, обрезка по содержимому с полем 4 px, затем
 *  · apps/web/src/assets/brand/logo.webp — шапка главной (высота LOGO_HEADER_H: на экране ~36 px, хватает на DPR 3 с запасом);
 *  · apps/web/src/assets/splash/royal/logo.webp — заставка (ширина LOGO_SPLASH_W: группа логотипа ~74 % ширины экрана, на DPR 3 ≈ 870 px).
 * Прежний логотип «POLSKI GO» с отдельным украшением-короной (scripts/build-splash-art.mjs) заменён: у нового свои украшения (искры, лента-флаг),
 * поэтому корона на заставке убрана, а логотип занимает всю группу. Соотношение сторон печатается — оно же в apps/web/src/lib/splashArt.ts (LOGO) и index.html.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { readRGBA, crop, bounds, cleanSprite, sharp } from './lib/sprite.mjs';

const SHEETS = new URL('../docs/design/stickers-2026-11-28/', import.meta.url);
const args = process.argv.slice(2);
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1].replace(/\/?$/, '/') : null;
const iconsDir = outArg ?? new URL('../apps/web/src/assets/icons/', import.meta.url).pathname;
const navDir = outArg ? `${outArg}nav/` : new URL('../apps/web/src/assets/nav/', import.meta.url).pathname;
mkdirSync(iconsDir, { recursive: true });
mkdirSync(navDir, { recursive: true });

/** имя файла → [лист, рамка]. */
export const STICKERS = {
  house: ['nav', [34, 19, 299, 271]],
  map: ['nav', [322, 24, 611, 275]],
  lessons: ['nav', [624, 27, 922, 279]],
  dialog: ['nav', [34, 289, 298, 542]],
  scroll: ['nav', [643, 293, 891, 546]],
  profile: ['nav', [929, 286, 1215, 559]], // Бобек в кепке (верх составной области; корона под ним не попадает)
  settings: ['nav', [48, 550, 288, 780]],
  shopping: ['nav', [633, 545, 891, 777]],
  leaderboard: ['nav', [318, 779, 608, 1004]],
  streak: ['nav', [655, 776, 882, 1011]],
  explore: ['nav', [340, 1010, 585, 1253]], // компас
  achievements: ['nav', [647, 1014, 869, 1250]], // розетка со звездой
  mistakes: ['learn', [971, 8, 1228, 249]],
  dictionary: ['learn', [304, 247, 688, 529]], // карточки ABC
  timer: ['learn', [974, 265, 1217, 551]],
  writing: ['learn', [42, 530, 257, 762]],
  pronunciation: ['learn', [49, 760, 267, 1002]],
  listening: ['learn', [283, 769, 584, 993]],
  review: ['learn', [607, 768, 890, 989]],
  quests: ['learn', [925, 758, 1190, 1000]], // мишень, как и прежний значок
  star: ['learn', [286, 1000, 554, 1243]],
  exam: ['learn', [913, 995, 1230, 1253]], // шапочка выпускника на книгах
  zlotki: ['rewards', [30, 43, 297, 276]],
  xp: ['rewards', [657, 30, 925, 272]],
  gift: ['rewards', [948, 30, 1213, 277]],
  premium: ['rewards', [646, 554, 919, 766]],
  speed: ['rewards', [327, 783, 601, 999]],
  transport: ['city', [24, 11, 326, 289]],
  suitcase: ['city', [369, 276, 580, 562]],
  cafe: ['city', [360, 789, 600, 1024]], // стакан кофе (низ составной области; коробка над ним не попадает)
};
const NAV = ['house', 'lessons', 'explore', 'quests', 'profile'];
const SIZE = 256;
const PAD = 8;
const NAV_SIZE = 96;

/** Убрать куски (альфа ≥ 24, 8 соседей), которые касаются края картинки, кроме самого большого (это сам стикер: его мягкая кромка может доходить до рамки). */
function dropEdgePieces(img) {
  const { data, w, h } = img;
  const seen = new Uint8Array(w * h);
  const pieces = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || data[s * 4 + 3] < 24) continue;
    const q = [s];
    seen[s] = 1;
    let edge = false;
    for (let k = 0; k < q.length; k++) {
      const p = q[k], x = p % w, y = (p / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!seen[j] && data[j * 4 + 3] >= 24) { seen[j] = 1; q.push(j); }
      }
    }
    pieces.push({ q, edge });
  }
  const main = pieces.reduce((a, b) => (b.q.length > a.q.length ? b : a));
  let removed = 0;
  for (const { q, edge } of pieces) if (edge && q !== main.q) for (const p of q) { data[p * 4 + 3] = 0; removed++; }
  // Полупрозрачная кромка удалённых кусков (альфа < 24) тоже уходит.
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] < 24) {
    const x = i % w, y = (i / w) | 0;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && data[(ny * w + nx) * 4 + 3] >= 24) { near = true; break; }
    }
    if (!near) data[i * 4 + 3] = 0;
  }
  return removed;
}

async function fit(img, size, pad) {
  const box = size - 2 * pad;
  const k = Math.min(box / img.w, box / img.h);
  const w = Math.max(1, Math.round(img.w * k)), h = Math.max(1, Math.round(img.h * k));
  const art = await sharp(Buffer.from(img.data), { raw: { width: img.w, height: img.h, channels: 4 } }).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: art, left: Math.round((size - w) / 2), top: Math.round((size - h) / 2) }])
    .webp({ quality: 90, alphaQuality: 100, effort: 6 })
    .toBuffer();
}

const sheets = {};
const report = [];
for (const [name, [sheet, rect]] of Object.entries(STICKERS)) {
  sheets[sheet] ??= await readRGBA(new URL(`${sheet}.webp`, SHEETS).pathname);
  const [x0, y0, x1, y1] = rect;
  const img = crop(sheets[sheet], [x0, y0, x1 - 1, y1 - 1]);
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 16) img.data[i] = 0;
  const cut = dropEdgePieces(img);
  const stats = cleanSprite(img, { minArea: 60, defringe: false });
  const art = crop(img, bounds(img, 0));
  writeFileSync(`${iconsDir}${name}.webp`, await fit(art, SIZE, PAD));
  if (NAV.includes(name)) writeFileSync(`${navDir}${name}.webp`, await fit(art, NAV_SIZE, Math.round((PAD * NAV_SIZE) / SIZE)));
  report.push(`${name.padEnd(14)} ${sheet.padEnd(8)} ${art.w}×${art.h}  края соседей: ${cut}  крошки: ${stats.removed}`);
}
console.log(report.join('\n'));

// ── Логотип ──
const LOGO_HEADER_H = 216;
const LOGO_SPLASH_W = 900;
const logoSrc = await readRGBA(new URL('logo.webp', SHEETS).pathname);
for (let i = 3; i < logoSrc.data.length; i += 4) if (logoSrc.data[i] < 16) logoSrc.data[i] = 0;
cleanSprite(logoSrc, { minArea: 60, defringe: false });
const [lx0, ly0, lx1, ly1] = bounds(logoSrc, 0);
const LOGO_PAD = 4;
const logoArt = crop(logoSrc, [Math.max(0, lx0 - LOGO_PAD), Math.max(0, ly0 - LOGO_PAD), Math.min(logoSrc.w - 1, lx1 + LOGO_PAD), Math.min(logoSrc.h - 1, ly1 + LOGO_PAD)]);
const logoRaw = (w, h) => sharp(Buffer.from(logoArt.data), { raw: { width: logoArt.w, height: logoArt.h, channels: 4 } }).resize(w, h, { kernel: 'lanczos3' }).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toBuffer();
const ratio = logoArt.w / logoArt.h;
const brandDir = outArg ? `${outArg}brand/` : new URL('../apps/web/src/assets/brand/', import.meta.url).pathname;
const splashDir = outArg ? `${outArg}splash/` : new URL('../apps/web/src/assets/splash/royal/', import.meta.url).pathname;
mkdirSync(brandDir, { recursive: true });
mkdirSync(splashDir, { recursive: true });
const headerW = Math.round(LOGO_HEADER_H * ratio), splashH = Math.round(LOGO_SPLASH_W / ratio);
writeFileSync(`${brandDir}logo.webp`, await logoRaw(headerW, LOGO_HEADER_H));
writeFileSync(`${splashDir}logo.webp`, await logoRaw(LOGO_SPLASH_W, splashH));
console.log(`логотип: обрезка ${logoArt.w}×${logoArt.h}, соотношение ${ratio.toFixed(4)}; шапка ${headerW}×${LOGO_HEADER_H}, заставка ${LOGO_SPLASH_W}×${splashH}`);

