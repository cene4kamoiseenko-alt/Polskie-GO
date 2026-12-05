/**
 * Значки с уровнями (2026-11-30, content/badges.ts, docs/superpowers/specs/2026-11-30-rewards-profile-design.md): уровень и Złotki один раз,
 * прыжок через уровни платит за каждый, ветеранам (получали старые несезонные достижения) достигнутое — без Złotki, старые достижения
 * (кроме сезонных) не выдаются, экран значков и отметка «посмотрел», витрина профиля.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { and, eq, like, not } from 'drizzle-orm';
import { atomic, db } from '../src/db';
import { achievements, playerProgress, userAchievements, userBadges, walletTransactions } from '../src/db/schema';
import { BADGE_ZLOTKI, BADGES } from '../src/content/badges';
import { evaluateAchievements } from '../src/services/achievements';
import { disposeEnv, login } from './helpers';

afterAll(disposeEnv);

/** Выдать игроку достижение по slug — как будто оно получено до значков. */
const gotAchievement = async (userId: string, slug: string) => {
  const a = (await db.select({ id: achievements.id }).from(achievements).where(eq(achievements.slug, slug)))[0];
  await db.insert(userAchievements).values({ userId, achievementId: a.id });
};
const lessons = (userId: string, n: number) => db.update(playerProgress).set({ lessonsCompleted: n }).where(eq(playerProgress.userId, userId));
const evaluate = async (userId: string) => {
  const r = await evaluateAchievements(userId, null);
  await atomic(r.stmts);
  return r.unlocked;
};
const badgeTx = async (userId: string) =>
  (await db.select().from(walletTransactions).where(and(eq(walletTransactions.userId, userId), like(walletTransactions.reason, 'badge:%')))).map((t) => `${t.reason}=${t.amount}`).sort();
const row = async (userId: string, family: string) => (await db.select().from(userBadges).where(and(eq(userBadges.userId, userId), eq(userBadges.family, family))))[0];

describe('значки: содержание', () => {
  it('15 семейств, пороги растут, у «Историй» три уровня; Złotki 50 / 150 / 400 / 1000', () => {
    expect(BADGES).toHaveLength(15);
    expect(new Set(BADGES.map((b) => b.slug)).size).toBe(15);
    for (const b of BADGES) {
      expect(b.thresholds.length, b.slug).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < b.thresholds.length; i++) expect(b.thresholds[i], b.slug).toBeGreaterThan(b.thresholds[i - 1]);
      for (const l of ['uk', 'ru', 'en'] as const) expect(b.description[l], b.slug).toContain('{n}');
    }
    expect(BADGES.find((b) => b.slug === 'historie')!.thresholds).toHaveLength(3);
    expect([...BADGE_ZLOTKI]).toEqual([50, 150, 400, 1000]);
  });
});

describe('значки: уровни и Złotki', () => {
  it('новый игрок: уровень и Złotki — один раз; прыжок через уровни платит за каждый', async () => {
    const { user } = await login();
    await lessons(user.id, 10);
    const first = await evaluate(user.id);
    expect(first.find((u) => u.slug === 'badge:lekcje')).toMatchObject({ zlotki: 50, level: 1 });
    expect(await badgeTx(user.id)).toEqual(['badge:lekcje:1=50']);
    expect(await evaluate(user.id)).toEqual([]);
    expect(await badgeTx(user.id)).toEqual(['badge:lekcje:1=50']);
    await lessons(user.id, 160);
    const jump = await evaluate(user.id);
    expect(jump.find((u) => u.slug === 'badge:lekcje')).toMatchObject({ zlotki: 550, level: 3 });
    expect(await badgeTx(user.id)).toEqual(['badge:lekcje:1=50', 'badge:lekcje:2=150', 'badge:lekcje:3=400']);
    expect(await row(user.id, 'lekcje')).toMatchObject({ level: 3, retro: false, seen: false });
  });

  it('ветеран (получал старые достижения): достигнутое — без Złotki и без окна; следующий уровень — как у всех', async () => {
    const { user } = await login();
    await gotAchievement(user.id, 'first-lesson');
    await lessons(user.id, 60);
    expect((await evaluate(user.id)).filter((u) => u.slug.startsWith('badge:'))).toEqual([]);
    expect(await row(user.id, 'lekcje')).toMatchObject({ level: 2, retro: true });
    expect(await row(user.id, 'seria')).toMatchObject({ level: 0, retro: true });
    expect(await badgeTx(user.id)).toEqual([]);
    await lessons(user.id, 160);
    expect((await evaluate(user.id)).find((u) => u.slug === 'badge:lekcje')).toMatchObject({ zlotki: 400, level: 3 });
    expect(await badgeTx(user.id)).toEqual(['badge:lekcje:3=400']);
  });

  it('только сезонное достижение — не ветеран: за значки платится', async () => {
    const { user } = await login();
    const season = (await db.select({ slug: achievements.slug }).from(achievements).where(like(achievements.slug, 'sezon-%')))[0];
    await gotAchievement(user.id, season.slug);
    await lessons(user.id, 10);
    expect((await evaluate(user.id)).find((u) => u.slug === 'badge:lekcje')).toMatchObject({ zlotki: 50, level: 1 });
    expect(await row(user.id, 'lekcje')).toMatchObject({ level: 1, retro: false });
  });

  it('экран значков тоже узнаёт ветерана: тяжёлые семейства ставятся без Złotki', async () => {
    const { user, call } = await login();
    await gotAchievement(user.id, 'first-lesson');
    expect((await call('GET', '/api/badges')).status).toBe(200);
    const inactive = await db.select({ slug: achievements.slug }).from(achievements).where(not(achievements.isActive));
    expect(inactive.map((a) => a.slug)).toContain('first-lesson');
    expect(await row(user.id, 'sluchanie')).toMatchObject({ level: 0, retro: true });
    expect(await badgeTx(user.id)).toEqual([]);
  });

  it('старые достижения не выдаются (кроме сезонных); полученное раньше не удаляется', async () => {
    const active = await db.select({ slug: achievements.slug }).from(achievements).where(eq(achievements.isActive, true));
    expect(active.length).toBeGreaterThan(0);
    for (const a of active) expect(a.slug, a.slug).toMatch(/^sezon-/);
    const { user } = await login();
    await lessons(user.id, 10);
    await evaluate(user.id);
    const got = await db.select({ slug: achievements.slug }).from(userAchievements).innerJoin(achievements, eq(achievements.id, userAchievements.achievementId)).where(eq(userAchievements.userId, user.id));
    expect(got.map((g) => g.slug)).not.toContain('lessons-10');
  });
});

describe('значки: экран и витрина', () => {
  it('GET /api/badges: 15 семейств с уровнем, следующим порогом и наградой; после просмотра точка на профиле гаснет', async () => {
    const { user, call } = await login();
    await lessons(user.id, 12);
    await evaluate(user.id);
    expect((await call('GET', '/api/me')).body.counters.unseenAchievements).toBeGreaterThan(0);
    const r = await call('GET', '/api/badges');
    expect(r.status).toBe(200);
    expect(r.body.families).toHaveLength(15);
    expect(r.body.families.find((f: { slug: string }) => f.slug === 'lekcje')).toMatchObject({
      level: 1, levelName: 'Brąz', value: 12, isNew: true, next: { level: 2, name: 'Srebro', at: 50, zlotki: 150 },
    });
    // Лестница уровней для окна значка: условие, порог и награда каждого уровня.
    const lekcje = r.body.families.find((f: { slug: string }) => f.slug === 'lekcje');
    expect(lekcje.levels).toHaveLength(4);
    expect(lekcje.levels[1]).toMatchObject({ level: 2, name: 'Srebro', at: 50, zlotki: 150, description: { ru: 'Пройди 50 уроков' } });
    expect(r.body.families.find((f: { slug: string }) => f.slug === 'historie').levels.map((l: { at: number }) => l.at)).toEqual([1, 2, 3]);
    expect(r.body.showcase).toEqual(['lekcje']);
    expect((await call('GET', '/api/me')).body.counters.unseenAchievements).toBe(0);
    expect((await call('GET', '/api/badges')).body.families.find((f: { slug: string }) => f.slug === 'lekcje').isNew).toBe(false);
  });

  it('витрина: до трёх своих значков; чужие, закрытые и лишние — отказ', async () => {
    const { user, call } = await login();
    await db.update(playerProgress).set({ lessonsCompleted: 10, perfectLessons: 5 }).where(eq(playerProgress.userId, user.id));
    await call('GET', '/api/badges');
    expect((await call('PUT', '/api/profile/showcase', { badges: ['lekcje', 'bez-bledow', 'seria', 'slowa'] })).status).toBe(400);
    expect((await call('PUT', '/api/profile/showcase', { badges: ['nope'] })).body.error).toBe('bad_showcase');
    expect((await call('PUT', '/api/profile/showcase', { badges: ['seria'] })).body.error).toBe('badge_locked');
    const ok = await call('PUT', '/api/profile/showcase', { badges: ['bez-bledow'] });
    expect([ok.status, ok.body.showcase]).toEqual([200, ['bez-bledow']]);
    expect((await call('GET', '/api/badges')).body.showcase).toEqual(['bez-bledow']);
  });
});
