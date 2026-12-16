/**
 * Профиль игрока (2026-11-30, docs/specs/2026-11-30-rewards-profile-design.md): свой и чужой — одно и то же, чужой
 * только для чтения. Открывается нажатием на игрока в лиге, у друзей и среди победителей прошлой недели.
 *
 * Кто кого видит: себя — всегда; не скрывшегося из рейтингов (`show_in_leaderboard`) — все; скрывшегося — только друзья;
 * заблокированного — никто, кроме него самого. Иначе 404 (не выдаём, что такой игрок есть). «Публичный профиль» выключен
 * (`public_profile`) — другие видят только имя и фото, как в лиге.
 * Личных данных нет: ни Telegram-ника, ни Telegram ID, ни почты, телефона, дня рождения — только имя, которое и так показывает лига.
 *
 * Очки коллекции — одно число: значки (по уровню), карточки городов, образы. Образы считаются по инвентарю игрока (без чтения
 * всего каталога): магазин 6 × 3 по уровню, костюмы-награды, архив.
 */
import { and, asc, eq, gt, inArray, or } from 'drizzle-orm';
import type { I18n } from '@polski-go/shared';
import { db } from '../db';
import { cities, cosmeticItems, friendships, playerProgress, subscriptions, userBadges, userInventory, userProfiles, userSettings, users } from '../db/schema';
import { notFound } from '../lib/errors';
import { BADGE_LEVEL_NAMES, BADGES } from '../content/badges';
import { OUTFIT_BY_SLUG, PREVIOUS_SHOP_TIERS, RETIRED_LOOKS, REWARD_LOOKS, SHOP_TIERS, type OutfitTier } from '../content/outfits';
import { cardQueries, cityCards } from './cards';
import { showcaseOf } from './badges';
import { outfitOwned, wearOf } from './shop';
import { leagueFor } from './rewards';

/** Очки коллекции (спецификация, раздел 5). */
export const COLLECTION_POINTS = {
  /** Значок по уровню 1–4: Brąz, Srebro, Złoto, Diament. */
  badge: [0, 10, 25, 50, 100],
  /** Карточка по уровню 1–3: бронза, серебро, золото. */
  card: [0, 10, 20, 40],
  look: { rare: 10, epic: 25, legendary: 50, reward: 40, archive: 10 } satisfies Record<OutfitTier | 'reward' | 'archive', number>,
} as const;

type InvRow = { slug: string; source: string };

/** Образы игрока по его инвентарю: магазин (уровень), награды, архив. Готовый образ «свой» и по вещам, купленным раньше поштучно. */
export function ownedLooks(inv: readonly InvRow[]) {
  const bySlug = new Map(inv.map((r) => [r.slug, r]));
  const owns = (slug: string) => {
    const o = OUTFIT_BY_SLUG.get(slug);
    return o ? outfitOwned(o, bySlug.has(slug), (s) => bySlug.get(s)) : bySlug.has(slug);
  };
  const shop = [...SHOP_TIERS].filter(([slug]) => owns(slug));
  const rewards = REWARD_LOOKS.filter(owns);
  const archive = [...RETIRED_LOOKS].filter(owns);
  const archivePoints = archive.reduce((s, slug) => s + COLLECTION_POINTS.look[PREVIOUS_SHOP_TIERS.get(slug) ?? 'archive'], 0);
  const points = shop.reduce((s, [, tier]) => s + COLLECTION_POINTS.look[tier], 0) + rewards.length * COLLECTION_POINTS.look.reward + archivePoints;
  return { shop: shop.length, rewards: rewards.length, archive: archive.length, points };
}

const nameOf = (u: { firstName: string; username: string | null; displayName: string | null }) => u.displayName || u.firstName || u.username || 'Bóbr';

export async function playerProfile(viewerId: string, targetId: string, now = new Date()) {
  const self = viewerId === targetId;
  const [who, rel, sub] = await db.batch([
    db
      .select({
        id: users.id, firstName: users.firstName, username: users.username, photoUrl: users.photoUrl, isBanned: users.isBanned, createdAt: users.createdAt,
        displayName: userProfiles.displayName, showcase: userProfiles.showcase,
        showInLeaderboard: userSettings.showInLeaderboard, publicProfile: userSettings.publicProfile,
        level: playerProgress.playerLevel, xpTotal: playerProgress.xpTotal, streakBest: playerProgress.streakBest, words: playerProgress.wordsLearned,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(userSettings, eq(userSettings.userId, users.id))
      .leftJoin(playerProgress, eq(playerProgress.userId, users.id))
      .where(eq(users.id, targetId)),
    db
      .select({ id: friendships.id })
      .from(friendships)
      .where(and(eq(friendships.status, 'ACCEPTED'), or(and(eq(friendships.requesterId, viewerId), eq(friendships.addresseeId, targetId)), and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, viewerId)))))
      .limit(1),
    db.select({ id: subscriptions.id }).from(subscriptions).where(and(eq(subscriptions.userId, targetId), inArray(subscriptions.status, ['ACTIVE', 'CANCELLED']), gt(subscriptions.expiresAt, now))).limit(1),
  ]);
  const u = who[0];
  const friend = rel.length > 0 && !self;
  if (!u || (!self && (u.isBanned || (u.showInLeaderboard === false && !friend)))) throw notFound('player_not_found');
  const base = { id: u.id, name: nameOf(u), photoUrl: u.photoUrl, self, friend, premium: sub.length > 0 };
  if (!self && u.publicProfile === false) return { ...base, hidden: true as const };

  const [badgeRows, lessonRows, passedRows, invRows, route] = await db.batch([
    db.select({ family: userBadges.family, level: userBadges.level }).from(userBadges).where(eq(userBadges.userId, targetId)),
    ...cardQueries(targetId),
    db.select({ slug: cosmeticItems.slug, source: userInventory.source, slot: cosmeticItems.slot, assetKey: cosmeticItems.assetKey, equipped: userInventory.equipped }).from(userInventory).innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId)).where(eq(userInventory.userId, targetId)),
    db.select({ slug: cities.slug, namePl: cities.namePl }).from(cities).where(eq(cities.status, 'PUBLISHED')).orderBy(asc(cities.order)),
  ]);
  const look = wearOf(invRows.filter((r) => r.equipped));

  const levels = new Map(badgeRows.map((r) => [r.family, r.level]));
  const badges = BADGES.map((f) => {
    const level = Math.min(levels.get(f.slug) ?? 0, f.thresholds.length);
    return { slug: f.slug, icon: f.icon, title: f.title as I18n, level, levelName: level ? BADGE_LEVEL_NAMES[level - 1] : null, maxLevel: f.thresholds.length };
  });
  const bySlug = new Map(badges.map((b) => [b.slug, b]));
  const cards = cityCards(new Map(lessonRows.map((r) => [r.lessonId, r.stars])), new Set(passedRows.map((r) => r.slug)));
  const album = route.map((c, i) => ({ slug: c.slug, namePl: c.namePl, stop: i + 1, tier: cards.get(c.slug)?.tier ?? 0 }));
  const looks = ownedLooks(invRows);
  const badgePoints = badges.reduce((s, b) => s + COLLECTION_POINTS.badge[b.level], 0);
  const cardPoints = album.reduce((s, c) => s + COLLECTION_POINTS.card[c.tier], 0);
  const count = (tier: number) => album.filter((c) => c.tier === tier).length;
  return {
    ...base,
    hidden: false as const,
    level: u.level ?? 1,
    league: leagueFor(u.xpTotal ?? 0),
    // Только месяц регистрации — точная дата никому не нужна.
    joinedMonth: new Date(u.createdAt).toISOString().slice(0, 7),
    streakBest: u.streakBest ?? 0,
    words: u.words ?? 0,
    citiesPassed: passedRows.length,
    outfit: { wear: look.wear },
    collection: { score: badgePoints + cardPoints + looks.points, badges: badgePoints, cards: cardPoints, looks: looks.points },
    showcase: showcaseOf(u.showcase, levels).map((s) => bySlug.get(s)!).filter(Boolean),
    badges,
    cards: album,
    cardCounts: { bronze: count(1), silver: count(2), gold: count(3) },
    looks: { shop: looks.shop, shopTotal: SHOP_TIERS.size, rewards: looks.rewards, rewardsTotal: REWARD_LOOKS.length, archive: looks.archive },
  };
}
