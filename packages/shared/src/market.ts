/**
 * Рождественская ярмарка на главной (владелец 2026-12-18): с 1 декабря по 15 января включительно, по местному времени игрока.
 * Вне этих дат — обычный город, даже если игрок раньше выбрал ярмарку: выбор хранится вместе с сезоном (`day@2026`)
 * и в следующем декабре сбрасывается на автоматический (днём Варшава, с 16:00 до 7:00 Краков).
 */
export type MarketScene = 'day' | 'night';
export type Scenery = MarketScene | 'normal';

const LAST_JANUARY_DAY = 15;

/** Год декабря, с которого идёт сезон, или null вне сезона. */
export function marketSeason(now: Date): number | null {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0 && now.getDate() <= LAST_JANUARY_DAY) return now.getFullYear() - 1;
  return null;
}

export function autoMarket(now: Date): MarketScene {
  const hour = now.getHours();
  return hour >= 16 || hour < 7 ? 'night' : 'day';
}

/** Что показать: сохранённый выбор этого сезона, иначе ярмарка по времени суток; вне сезона — всегда обычный город. */
export function pickScenery(saved: string | null, now: Date): Scenery {
  const season = marketSeason(now);
  if (season === null) return 'normal';
  const [choice, at] = (saved ?? '').split('@');
  if (at === String(season) && (choice === 'day' || choice === 'night' || choice === 'normal')) return choice;
  return autoMarket(now);
}

/** Значение для хранилища: выбор вместе с сезоном. */
export function sceneryChoice(choice: Scenery, now: Date): string {
  return `${choice}@${marketSeason(now) ?? ''}`;
}
