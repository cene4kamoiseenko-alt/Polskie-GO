/** Итоги года (docs/RECAP_RU.md): сезон по местному дню игрока и отметка «календарь долистан» на этом устройстве. */
import { dayKey, recapSeason } from '@polski-go/shared';

const KEY = 'pg.recap.seen';

export const recapYear = (timeZone?: string) => recapSeason(dayKey(new Date(), timeZone));
export function recapSeen(year: number): boolean {
  try {
    return localStorage.getItem(KEY) === String(year);
  } catch {
    return false;
  }
}
export function markRecapSeen(year: number) {
  try {
    localStorage.setItem(KEY, String(year));
  } catch {
    /* сховище недоступне */
  }
}
