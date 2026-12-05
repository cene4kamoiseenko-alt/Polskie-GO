/**
 * Карточки городов (2026-11-30, docs/superpowers/specs/2026-11-30-rewards-profile-design.md). Уровень карточки следует из прогресса,
 * отдельно не хранится:
 *  • 1 — бронзовая: экзамен города сдан;
 *  • 2 — серебряная: плюс пройдены все обычные уроки города;
 *  • 3 — золотая: плюс все обычные уроки города на 3 звезды.
 * Уроки города берутся из того же контента, что идёт в игру (id урока — `l_<slug>`), чтобы не читать таблицу уроков на каждом уроке.
 */
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '../db';
import { cities, userCities, userLessonProgress } from '../db/schema';
import { CITY_CONTENT } from '../content/seed';

export type CardTier = 0 | 1 | 2 | 3;

/** Обычные уроки города (без экзамена). */
export const CITY_LESSON_IDS: ReadonlyMap<string, readonly string[]> = new Map(
  CITY_CONTENT.map((c) => [c.city, c.routes.flatMap((r) => r.lessons.filter((l) => (l.kind ?? 'LESSON') === 'LESSON').map((l) => `l_${l.slug}`))]),
);

export function cardTier(passed: boolean, lessonIds: readonly string[], stars: ReadonlyMap<string, number>): CardTier {
  if (!passed) return 0;
  if (!lessonIds.every((id) => stars.has(id))) return 1;
  return lessonIds.every((id) => (stars.get(id) ?? 0) >= 3) ? 3 : 2;
}

/** Запросы прогресса для карточек: пройденные уроки со звёздами и города со сданным экзаменом. */
export const cardQueries = (userId: string) =>
  [
    db.select({ lessonId: userLessonProgress.lessonId, stars: userLessonProgress.stars }).from(userLessonProgress).where(and(eq(userLessonProgress.userId, userId), isNotNull(userLessonProgress.firstCompletedAt))),
    db.select({ slug: cities.slug, at: userCities.bossPassedAt }).from(userCities).innerJoin(cities, eq(cities.id, userCities.cityId)).where(and(eq(userCities.userId, userId), isNotNull(userCities.bossPassedAt))),
  ] as const;

export type CityCard = { tier: CardTier; total: number; done: number; perfect: number };

/** Карточки всех городов: уровень и уроки (всего / пройдено / на 3 звезды) — для паспорта и «как улучшить». */
export function cityCards(stars: ReadonlyMap<string, number>, passed: ReadonlySet<string>): Map<string, CityCard> {
  const out = new Map<string, CityCard>();
  for (const [city, ids] of CITY_LESSON_IDS) {
    out.set(city, {
      tier: cardTier(passed.has(city), ids, stars),
      total: ids.length,
      done: ids.filter((id) => stars.has(id)).length,
      perfect: ids.filter((id) => (stars.get(id) ?? 0) >= 3).length,
    });
  }
  return out;
}

/** Число золотых карточек по сырым строкам `cardQueries` (D1: [lessonId, stars] и [slug, at]) — счётчик значка «Коллекционер». */
export const goldCards = (lessonRows: unknown[][], cityRows: unknown[][]) =>
  [...cityCards(new Map(lessonRows.map(([id, s]) => [id as string, Number(s)])), new Set(cityRows.map(([slug]) => slug as string))).values()].filter((c) => c.tier === 3).length;
