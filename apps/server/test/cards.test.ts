/**
 * Карточки городов (2026-11-30, services/cards.ts, docs/superpowers/specs/2026-11-30-rewards-profile-design.md): уровень — из прогресса
 * (бронза — экзамен сдан, серебро — плюс все уроки города, золото — плюс все уроки на 3 звезды); паспорт отдаёт карточки и
 * «как улучшить»; золотые карточки — счётчик значка «Коллекционер».
 */
import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import { cities, userCities, userLessonProgress } from '../src/db/schema';
import { CITY_LESSON_IDS, cardTier } from '../src/services/cards';
import { disposeEnv, login } from './helpers';

afterAll(disposeEnv);

const WAW = CITY_LESSON_IDS.get('warszawa')!;
const passCity = async (userId: string, slug: string) => {
  const c = (await db.select({ id: cities.id }).from(cities).where(eq(cities.slug, slug)))[0];
  await db.insert(userCities).values({ userId, cityId: c.id, bossPassedAt: new Date() }).onConflictDoUpdate({ target: [userCities.userId, userCities.cityId], set: { bossPassedAt: new Date() } });
};
const doLessons = (userId: string, ids: readonly string[], stars: number) =>
  db
    .insert(userLessonProgress)
    .values(ids.map((lessonId) => ({ userId, lessonId, completions: 1, stars, firstCompletedAt: new Date(), lastCompletedAt: new Date() })))
    .onConflictDoUpdate({ target: [userLessonProgress.userId, userLessonProgress.lessonId], set: { stars } });

describe('карточки: уровень по прогрессу', () => {
  it('у каждого города — обычные уроки; бронза → серебро → золото', () => {
    expect(CITY_LESSON_IDS.size).toBeGreaterThanOrEqual(20);
    for (const [city, ids] of CITY_LESSON_IDS) expect(ids.length, city).toBeGreaterThan(3);
    const ids = ['a', 'b'];
    expect(cardTier(false, ids, new Map([['a', 3], ['b', 3]]))).toBe(0);
    expect(cardTier(true, ids, new Map([['a', 3]]))).toBe(1);
    expect(cardTier(true, ids, new Map([['a', 3], ['b', 2]]))).toBe(2);
    expect(cardTier(true, ids, new Map([['a', 3], ['b', 3]]))).toBe(3);
  });
});

describe('карточки: паспорт', () => {
  it('новый игрок: все карточки закрыты, у каждой — сколько уроков пройти; открытки и заметки нет', async () => {
    const { call } = await login();
    const r = await call('GET', '/api/passport');
    expect(r.status).toBe(200);
    expect(r.body.cards).toEqual({ bronze: 0, silver: 0, gold: 0 });
    const waw = r.body.cities.find((c: { slug: string }) => c.slug === 'warszawa');
    expect(waw).toMatchObject({ tier: 0, lessons: { total: WAW.length, done: 0, perfect: 0 }, postcard: null, note: null });
  });

  it('экзамен сдан — бронза; все уроки — серебро; все на 3 звезды — золото и значок «Коллекционер»', async () => {
    const { user, call } = await login();
    await passCity(user.id, 'warszawa');
    await doLessons(user.id, WAW.slice(0, 2), 3);
    let waw = (await call('GET', '/api/passport')).body.cities.find((c: { slug: string }) => c.slug === 'warszawa');
    expect(waw).toMatchObject({ tier: 1, lessons: { total: WAW.length, done: 2, perfect: 2 } });
    expect(waw.postcard).not.toBeNull();

    await doLessons(user.id, WAW.slice(2), 2);
    waw = (await call('GET', '/api/passport')).body.cities.find((c: { slug: string }) => c.slug === 'warszawa');
    expect(waw).toMatchObject({ tier: 2, lessons: { done: WAW.length, perfect: 2 } });

    await doLessons(user.id, WAW, 3);
    const r = await call('GET', '/api/passport');
    expect(r.body.cities.find((c: { slug: string }) => c.slug === 'warszawa')).toMatchObject({ tier: 3, lessons: { done: WAW.length, perfect: WAW.length } });
    expect(r.body.cards).toEqual({ bronze: 0, silver: 0, gold: 1 });
    const kol = (await call('GET', '/api/badges')).body.families.find((f: { slug: string }) => f.slug === 'kolekcjoner');
    expect(kol).toMatchObject({ value: 1, level: 1 });
  });

  it('уроки пройдены, а экзамен не сдан — карточки нет (уровень 0)', async () => {
    const { user, call } = await login();
    await doLessons(user.id, WAW, 3);
    const waw = (await call('GET', '/api/passport')).body.cities.find((c: { slug: string }) => c.slug === 'warszawa');
    expect(waw).toMatchObject({ tier: 0, lessons: { done: WAW.length, perfect: WAW.length } });
  });
});
