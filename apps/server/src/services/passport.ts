/**
 * Паспорт мандрівника — альбом карточек городов (2026-11-30, services/cards.ts): штамп (бронзовая карточка) за сданный экзамен,
 * серебро — все уроки города, золото — все уроки на 3 звезды. Уровень считается из прогресса, отдельно не хранится.
 */
import { asc, eq } from 'drizzle-orm';
import { db } from '../db';
import { cities } from '../db/schema';
import { PASSPORT } from '../content/passport';
import { cardQueries, cityCards } from './cards';

export async function passport(userId: string) {
  const [route, lessonRows, passedRows] = await db.batch([
    db.select({ slug: cities.slug, name: cities.name, namePl: cities.namePl }).from(cities).where(eq(cities.status, 'PUBLISHED')).orderBy(asc(cities.order)),
    ...cardQueries(userId),
  ]);
  const passedAt = new Map(passedRows.map((r) => [r.slug, r.at]));
  const cards = cityCards(new Map(lessonRows.map((r) => [r.lessonId, r.stars])), new Set(passedAt.keys()));
  const list = route.map((c, i) => {
    const at = passedAt.get(c.slug) ?? null;
    const content = PASSPORT[c.slug];
    const card = cards.get(c.slug) ?? { tier: 0, total: 0, done: 0, perfect: 0 };
    // Листівку й нотатку видно лише після штампа — нагорода пов'язана з пройденим матеріалом.
    return {
      slug: c.slug, name: c.name, namePl: c.namePl, stop: i + 1, stampedAt: at,
      postcard: at ? (content?.postcard ?? null) : null, note: at ? (content?.note ?? null) : null,
      tier: card.tier, lessons: { total: card.total, done: card.done, perfect: card.perfect },
    };
  });
  const count = (tier: number) => list.filter((c) => c.tier === tier).length;
  return { stamps: list.filter((c) => c.stampedAt).length, total: list.length, cards: { bronze: count(1), silver: count(2), gold: count(3) }, cities: list };
}
