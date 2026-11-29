/**
 * Слои экрана загрузки (чистые мастера владельца 2026-11-01, docs/design/v19/loading/clean; сборка — scripts/build-splash-art.mjs).
 * Сцена 941×1672: фон и Бобек лежат в ней по процентам кадра (сцена накрывает экран как `cover`), а логотип с украшением над ним — отдельная группа,
 * которая масштабируется по ширине экрана и стоит под шапкой Telegram (на высоких телефонах сцена шире экрана, и логотип в ней был крупнее экрана).
 *
 * Тема одна — «Замковая площадь» (Варшава, закат). sunset, adventure и soft не берутся: soft — Бобек размыт (по решению владельца), остальные — вне задания;
 * их мастера лежат в docs/design/v19/loading.
 */
import royalBg640 from '../assets/splash/royal/bg@640.webp';
import royalBg from '../assets/splash/royal/bg.webp';
import royalBobek from '../assets/splash/royal/bobek.webp';
import royalLogo from '../assets/splash/royal/logo.webp';
import type { CSSProperties } from 'react';

/** Размер кадра мастера, px. */
export const SPLASH_W = 941;
export const SPLASH_H = 1672;

type Box = readonly [x: number, y: number, w: number, h: number];
/**
 * Положение слоёв в кадре (пиксели кадра 941×1672). Бобек — числа `scripts/build-splash-art.mjs`, стоит на линии y = 1216.
 * Логотип «PolskiGo» (2026-11-29, `scripts/build-sticker-icons.mjs`, соотношение 2,6248) со своими украшениями: прежняя группа «POLSKI GO + корона»
 * была 694,7 × 286,1 — новый логотип той же ширины занимает её целиком, отдельной короны нет.
 */
const BOBEK: Box = [170.6, 595.5, 520.3, 621];
const LOGO: Box = [133.6, 20, 694.7, 264.7];

/** Группа логотипа — его рамка (размер группы в пикселях кадра). */
const BRAND = { x: LOGO[0], y: LOGO[1], w: LOGO[2], h: LOGO[3] };

export type SplashArt = { bg: string; bg640: string; bobek: string; logo: string };
export const SPLASH_ART: SplashArt = { bg: royalBg, bg640: royalBg640, bobek: royalBobek, logo: royalLogo };

const pct = (v: number, total: number) => `${((v / total) * 100).toFixed(3)}%`;

/**
 * CSS-переменные: Бобек — проценты кадра (сцена того же размера); логотип — проценты группы, размер группы в пикселях кадра
 * (`--brand-w`, `--brand-h`: CSS умножает их на масштаб по ширине экрана).
 */
export function splashGeometry(): CSSProperties {
  return {
    '--bob-l': pct(BOBEK[0], SPLASH_W),
    '--bob-t': pct(BOBEK[1], SPLASH_H),
    '--bob-w': pct(BOBEK[2], SPLASH_W),
    '--bob-h': pct(BOBEK[3], SPLASH_H),
    '--brand-w': BRAND.w,
    '--brand-h': BRAND.h,
    '--logo-l': pct(LOGO[0] - BRAND.x, BRAND.w),
    '--logo-t': pct(LOGO[1] - BRAND.y, BRAND.h),
    '--logo-w': pct(LOGO[2], BRAND.w),
    '--logo-h': pct(LOGO[3], BRAND.h),
  } as CSSProperties;
}
