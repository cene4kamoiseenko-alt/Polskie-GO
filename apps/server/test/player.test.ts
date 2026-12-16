/**
 * Профиль игрока (2026-11-30, services/player.ts, docs/specs/2026-11-30-rewards-profile-design.md): кто кого видит
 * (не скрывшийся из рейтингов — все, скрывшийся — только друзья, заблокированный — никто), без личных данных, «Публичный профиль»
 * выключен — только имя; очки коллекции (значки, карточки, образы), витрина, альбом; победители прошлой недели открываются по id.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { leagueWeek } from '@polski-go/shared';
import { db } from '../src/db';
import { cities, cosmeticItems, friendships, leagueAwards, playerProgress, userBadges, userCities, userInventory, userLessonProgress, userProfiles, userSettings, users } from '../src/db/schema';
import { ownedLooks } from '../src/services/player';
import { CITY_LESSON_IDS } from '../src/services/cards';
import { disposeEnv, login } from './helpers';

afterAll(disposeEnv);

const settings = (userId: string, s: { showInLeaderboard?: boolean; publicProfile?: boolean }) => db.update(userSettings).set(s).where(eq(userSettings.userId, userId));
const befriend = (a: string, b: string) => db.insert(friendships).values({ requesterId: a, addresseeId: b, status: 'ACCEPTED' });
const give = async (userId: string, slugs: string[]) => {
  for (const slug of slugs) {
    const it = (await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(eq(cosmeticItems.slug, slug)))[0];
    await db.insert(userInventory).values({ userId, itemId: it.id, source: 'shop' });
  }
};
const goldCity = async (userId: string, slug: string) => {
  const c = (await db.select({ id: cities.id }).from(cities).where(eq(cities.slug, slug)))[0];
  await db.insert(userCities).values({ userId, cityId: c.id, bossPassedAt: new Date() }).onConflictDoUpdate({ target: [userCities.userId, userCities.cityId], set: { bossPassedAt: new Date() } });
  const ids = CITY_LESSON_IDS.get(slug)!;
  await db.insert(userLessonProgress).values(ids.map((lessonId) => ({ userId, lessonId, completions: 1, stars: 3, firstCompletedAt: new Date(), lastCompletedAt: new Date() })));
};

describe('профиль игрока: содержимое', () => {
  it('значки, витрина, карточки и образы; очки коллекции — по таблице спецификации; без личных данных', async () => {
    const target = await login();
    const viewer = await login();
    await db.update(users).set({ username: 'ola_secret_nick' }).where(eq(users.id, target.user.id));
    await db.update(playerProgress).set({ playerLevel: 7, xpTotal: 2400, streakBest: 31, wordsLearned: 512 }).where(eq(playerProgress.userId, target.user.id));
    await db.insert(userProfiles).values({ userId: target.user.id, displayName: 'Ola z Krakowa', showcase: ['seria'] }).onConflictDoUpdate({ target: userProfiles.userId, set: { displayName: 'Ola z Krakowa', showcase: ['seria'] } });
    await db.insert(userBadges).values([
      { userId: target.user.id, family: 'lekcje', level: 3, unlockedAt: new Date() },
      { userId: target.user.id, family: 'seria', level: 1, unlockedAt: new Date() },
    ]);
    await goldCity(target.user.id, 'warszawa');
    // Starówka (25) + награда (40) + архив (10).
    await give(target.user.id, ['costume-pianist', 'costume-barista', 'costume-sherpa']);

    const r = await viewer.call('GET', `/api/players/${target.user.id}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: target.user.id, name: 'Ola z Krakowa', self: false, friend: false, hidden: false, level: 7, streakBest: 31, words: 512, citiesPassed: 1 });
    // Месяц регистрации, а не точная дата.
    expect(r.body.joinedMonth).toMatch(/^\d{4}-\d{2}$/);
    expect(r.body).not.toHaveProperty('joinedAt');
    expect(r.body.collection).toEqual({ score: 60 + 40 + 75, badges: 60, cards: 40, looks: 75 });
    expect(r.body.showcase.map((b: { slug: string }) => b.slug)).toEqual(['seria']);
    expect(r.body.badges).toHaveLength(15);
    expect(r.body.badges.find((b: { slug: string }) => b.slug === 'lekcje')).toMatchObject({ level: 3, levelName: 'Złoto', maxLevel: 4 });
    expect(r.body.cards).toHaveLength(20);
    expect(r.body.cards[0]).toMatchObject({ slug: 'warszawa', namePl: 'Warszawa', stop: 1, tier: 3 });
    expect(r.body.cardCounts).toEqual({ bronze: 0, silver: 0, gold: 1 });
    expect(r.body.looks).toMatchObject({ shop: 1, shopTotal: 18, rewards: 1, rewardsTotal: 6 });
    // Надетое — то же, что видит сам игрок (костюм с полки «Starówka»).
    const pianist = (await db.select({ id: cosmeticItems.id, assetKey: cosmeticItems.assetKey, slot: cosmeticItems.slot }).from(cosmeticItems).where(eq(cosmeticItems.slug, 'costume-pianist')))[0];
    expect(r.body.outfit.wear).not.toHaveProperty(pianist.slot);
    await db.update(userInventory).set({ equipped: true }).where(eq(userInventory.itemId, pianist.id));
    const worn = await viewer.call('GET', `/api/players/${target.user.id}`);
    expect(worn.body.outfit.wear).toEqual({ ...r.body.outfit.wear, [pianist.slot]: pianist.assetKey });
    // Ни Telegram-ника, ни Telegram ID, ни дат рождения/почты/телефона.
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain('ola_secret_nick');
    expect(raw).not.toContain(String(target.telegramId));
    for (const k of ['username', 'telegramId', 'email', 'phone', 'birthDate', 'referralCode']) expect(raw).not.toContain(`"${k}"`);
  });

  it('свой профиль: self, витрина по умолчанию — три высших значка', async () => {
    const me = await login();
    await db.insert(userBadges).values([
      { userId: me.user.id, family: 'slowa', level: 2, unlockedAt: new Date() },
      { userId: me.user.id, family: 'seria', level: 1, unlockedAt: new Date() },
      { userId: me.user.id, family: 'liga', level: 3, unlockedAt: new Date() },
      { userId: me.user.id, family: 'misje', level: 1, unlockedAt: new Date() },
    ]);
    const r = await me.call('GET', `/api/players/${me.user.id}`);
    expect(r.body).toMatchObject({ self: true, hidden: false });
    expect(r.body.showcase.map((b: { slug: string }) => b.slug)).toEqual(['liga', 'slowa', 'seria']);
  });
});

describe('профиль игрока: кто кого видит', () => {
  it('скрылся из рейтингов — виден только друзьям и себе; остальным 404', async () => {
    const target = await login();
    const friend = await login();
    const stranger = await login();
    await settings(target.user.id, { showInLeaderboard: false });
    await befriend(friend.user.id, target.user.id);
    expect((await stranger.call('GET', `/api/players/${target.user.id}`)).status).toBe(404);
    const f = await friend.call('GET', `/api/players/${target.user.id}`);
    expect([f.status, f.body.friend]).toEqual([200, true]);
    expect((await target.call('GET', `/api/players/${target.user.id}`)).status).toBe(200);
  });

  it('заблокированный — 404 другим игрокам; несуществующий — 404', async () => {
    const target = await login();
    const viewer = await login();
    await db.update(users).set({ isBanned: true }).where(eq(users.id, target.user.id));
    expect((await viewer.call('GET', `/api/players/${target.user.id}`)).status).toBe(404);
    expect((await viewer.call('GET', '/api/players/nope')).status).toBe(404);
  });

  it('«Публичный профиль» выключен — другие видят только имя; сам игрок — всё', async () => {
    const target = await login();
    const viewer = await login();
    await settings(target.user.id, { publicProfile: false });
    const r = await viewer.call('GET', `/api/players/${target.user.id}`);
    expect(r.status).toBe(200);
    expect(r.body.hidden).toBe(true);
    expect(r.body.name).toBeTruthy();
    for (const k of ['badges', 'cards', 'collection', 'showcase', 'level', 'streakBest', 'words', 'outfit']) expect(r.body, k).not.toHaveProperty(k);
    expect((await target.call('GET', `/api/players/${target.user.id}`)).body.hidden).toBe(false);
  });
});

describe('профиль игрока: откуда открывается', () => {
  it('у победителей прошлой недели есть id игрока', async () => {
    const winner = await login();
    const viewer = await login();
    const lastWeek = leagueWeek(new Date(Date.now() - 7 * 86_400_000));
    await db.insert(leagueAwards).values({ week: lastWeek, userId: winner.user.id, rank: 1, xp: 900, zlotki: 300, createdAt: new Date() }).onConflictDoNothing();
    const r = await viewer.call('GET', '/api/leaderboard?scope=league');
    const row = r.body.lastWeek.find((w: { userId?: string }) => w.userId === winner.user.id);
    expect(row).toBeTruthy();
  });
});

it('перенос прежней коллекции в архив сохраняет очки, дракон учитывается один раз', () => {
  const slugs = ['outfit-hoodie-cap', 'costume-winter', 'costume-street', 'costume-dragon', 'costume-sherpa'];
  expect(ownedLooks(slugs.map((slug) => ({ slug, source: 'shop' })))).toEqual({
    shop: 1, rewards: 0, archive: 4, points: 10 + 25 + 50 + 50 + 10,
  });
});
