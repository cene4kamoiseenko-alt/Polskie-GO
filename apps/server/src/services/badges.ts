/**
 * Экран значков и витрина профиля (2026-11-30, content/badges.ts).
 *  • `badgesView` — все 15 семейств: уровень, значение счётчика, следующий порог и награда, лестница уровней. Здесь же считаются «тяжёлые» семейства
 *    (аудирование, грамматика, память, коллекционер) и записываются новые уровни с Złotki (`badgeUpdates`); отметка «посмотрел» снимает точку на профиле.
 *  • `setShowcase` — витрина: до трёх значков, только с уровнем от 1. Без выбора — три высших (`defaultShowcase`).
 */
import { and, eq } from 'drizzle-orm';
import { atomic, db } from '../db';
import { achievements, playerProgress, userAchievements, userBadges, userProfiles } from '../db/schema';
import { badRequest } from '../lib/errors';
import { BADGE_BY_SLUG, BADGE_LEVEL_NAMES, BADGE_ZLOTKI, BADGES, badgeLevel, SHOWCASE_MAX } from '../content/badges';
import { resolveMetrics } from './achievements';
import { badgeLevelText, badgeUpdates, type BadgeRow } from './badge-levels';

/** Три высших значка (при равенстве — в порядке семейств). */
export function defaultShowcase(levels: ReadonlyMap<string, number>): string[] {
  return BADGES.map((f, i) => ({ slug: f.slug, level: levels.get(f.slug) ?? 0, i }))
    .filter((x) => x.level > 0)
    .sort((a, b) => b.level - a.level || a.i - b.i)
    .slice(0, SHOWCASE_MAX)
    .map((x) => x.slug);
}

/** Витрина игрока: выбранные значки, у которых есть уровень, иначе три высших. */
export function showcaseOf(saved: string[] | null | undefined, levels: ReadonlyMap<string, number>): string[] {
  const picked = (saved ?? []).filter((s) => (levels.get(s) ?? 0) > 0).slice(0, SHOWCASE_MAX);
  return picked.length ? picked : defaultShowcase(levels);
}

export async function badgesView(userId: string, now = new Date()) {
  const [progressRow, badgeRows, oldAchievement, profileRow] = await db.batch([
    db.select().from(playerProgress).where(eq(playerProgress.userId, userId)),
    db.select().from(userBadges).where(eq(userBadges.userId, userId)),
    // Ветеран — есть хотя бы одно старое (выключенное) достижение.
    db.select({ id: userAchievements.achievementId }).from(userAchievements).innerJoin(achievements, eq(achievements.id, userAchievements.achievementId)).where(and(eq(userAchievements.userId, userId), eq(achievements.isActive, false))).limit(1),
    db.select({ showcase: userProfiles.showcase }).from(userProfiles).where(eq(userProfiles.userId, userId)),
  ]);
  const rows = new Map<string, BadgeRow>(badgeRows.map((r) => [r.family, r]));
  const metrics = progressRow[0] ? await resolveMetrics(BADGES.map((f) => f.metric), userId, progressRow[0], {}, now) : {};
  const upd = badgeUpdates(userId, BADGES, rows, oldAchievement.length > 0, metrics, now);
  const fresh = new Set(upd.unlocked.map((u) => u.slug.slice('badge:'.length)));
  await atomic([...upd.stmts, db.update(userBadges).set({ seen: true }).where(and(eq(userBadges.userId, userId), eq(userBadges.seen, false)))]);
  const levels = new Map<string, number>();
  const families = BADGES.map((f) => {
    const value = metrics[f.metric] ?? 0;
    const row = rows.get(f.slug);
    // Уровень не опускается: счётчик мог уменьшиться (например, друг удалён), а заработанный значок остаётся.
    const level = Math.max(row?.level ?? 0, badgeLevel(f, value));
    levels.set(f.slug, level);
    return {
      slug: f.slug,
      icon: f.icon,
      title: f.title,
      level,
      levelName: level ? BADGE_LEVEL_NAMES[level - 1] : null,
      maxLevel: f.thresholds.length,
      value,
      // Лестница уровней для окна значка: условие, порог и награда каждого.
      levels: f.thresholds.map((at, i) => ({ level: i + 1, name: BADGE_LEVEL_NAMES[i], at, zlotki: BADGE_ZLOTKI[i], description: badgeLevelText(f, i + 1) })),
      description: badgeLevelText(f, Math.min(level + 1, f.thresholds.length)),
      next: level < f.thresholds.length ? { level: level + 1, name: BADGE_LEVEL_NAMES[level], at: f.thresholds[level], zlotki: BADGE_ZLOTKI[level] } : null,
      unlockedAt: fresh.has(f.slug) ? now : row?.level ? row.unlockedAt : null,
      isNew: fresh.has(f.slug) || (!!row && row.level > 0 && !row.seen),
    };
  });
  return {
    families,
    showcase: showcaseOf(profileRow[0]?.showcase, levels),
    levelUps: upd.unlocked,
    totals: { levels: [...levels.values()].reduce((a, b) => a + b, 0), max: BADGES.reduce((a, f) => a + f.thresholds.length, 0) },
  };
}

export async function setShowcase(userId: string, slugs: string[]) {
  const unique = [...new Set(slugs)];
  if (unique.length !== slugs.length || unique.length > SHOWCASE_MAX || unique.some((s) => !BADGE_BY_SLUG.has(s))) throw badRequest('bad_showcase');
  const rows = await db.select({ family: userBadges.family, level: userBadges.level }).from(userBadges).where(eq(userBadges.userId, userId));
  const levels = new Map(rows.map((r) => [r.family, r.level]));
  if (unique.some((s) => (levels.get(s) ?? 0) < 1)) throw badRequest('badge_locked');
  await db
    .insert(userProfiles)
    .values({ userId, showcase: unique })
    .onConflictDoUpdate({ target: userProfiles.userId, set: { showcase: unique } });
  return { showcase: showcaseOf(unique, levels) };
}
