import { marketSeason, pickScenery, sceneryChoice, type MarketScene, type Scenery } from '@polski-go/shared';
import { store } from './storage';
import day from '../assets/winter/warsaw.webp';
import night from '../assets/winter/krakow.webp';

export type { Scenery };
export const markets: Record<MarketScene, string> = { day, night };
const key = 'pg:market';

/** Идёт ли сезон ярмарки (1 декабря — 15 января): только тогда на главной кнопки фона и подарка. */
export const isMarketSeason = (now = new Date()) => marketSeason(now) !== null;

export function scenery(now = new Date()): Scenery {
  return pickScenery(store.get(key), now);
}

export function saveScenery(choice: Scenery, now = new Date()) {
  store.set(key, sceneryChoice(choice, now));
}
