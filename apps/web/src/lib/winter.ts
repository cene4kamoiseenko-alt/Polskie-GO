import { store } from './storage';
import day from '../assets/winter/warsaw.webp';
import night from '../assets/winter/krakow.webp';

export const markets = { day, night };
export type Scenery = keyof typeof markets | 'normal';
const key = 'pg:market';

export function scenery(now = new Date()): Scenery {
  const saved = store.get(key);
  if (saved === 'night' || saved === 'day' || saved === 'normal') return saved;
  if (![11, 0, 1].includes(now.getMonth())) return 'normal';
  return now.getHours() >= 16 || now.getHours() < 7 ? 'night' : 'day';
}

export function saveScenery(choice: Scenery) {
  store.set(key, choice);
}
