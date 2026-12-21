/**
 * Последний город игрока: запоминается на устройстве, чтобы главная не рисовала «Варшаву» и не меняла кадр, пока приходит маршрут,
 * и чтобы фон главной грузился ещё во время заставки (preloadHomeHero, lib/heroArt.ts).
 */
import { store } from './storage';

const KEY = 'pg:last-city';

export type LastCity = { slug: string; color: string; namePl: string };

export function readLastCity(): LastCity | null {
  try {
    const v = JSON.parse(store.get(KEY) ?? 'null') as Partial<LastCity> | null;
    return v && typeof v.slug === 'string' && typeof v.color === 'string' && typeof v.namePl === 'string' ? { slug: v.slug, color: v.color, namePl: v.namePl } : null;
  } catch {
    return null;
  }
}

export function rememberCity(city: LastCity) {
  const prev = readLastCity();
  if (prev && prev.slug === city.slug && prev.color === city.color && prev.namePl === city.namePl) return;
  store.set(KEY, JSON.stringify({ slug: city.slug, color: city.color, namePl: city.namePl }));
}
