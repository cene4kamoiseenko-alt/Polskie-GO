/**
 * Повышение уровней значков (2026-11-30, content/badges.ts) — без собственных чтений: метрики и строки `user_badges` уже прочитаны
 * вызывающим (движок достижений после события или экран значков).
 *  • Новый уровень: строка семейства поднимается (только вверх — условие в самом UPDATE), Złotki за каждый пройденный уровень по ключу
 *    `badge:<игрок>:<семейство>:<уровень>` — второй раз не платятся, даже при параллельных запросах.
 *  • Задним числом без Złotki: если строки семейства ещё нет, а игрок — ветеран (получал старые несезонные достижения, `veteran`),
 *    ставится уже достигнутый уровень (retro, без всплывающего окна): за то же самое платили старые достижения. Дата регистрации
 *    не важна: кто старых достижений не получал, тому за них и не платили.
 */
import { sql } from 'drizzle-orm';
import type { I18n } from '@polski-go/shared';
import { db, type Stmt } from '../db';
import { userBadges } from '../db/schema';
import { BADGE_LEVEL_NAMES, BADGE_ZLOTKI, badgeLevel, type BadgeFamily } from '../content/badges';
import { grantZlotki } from './rewards';

export type BadgeRow = { family: string; level: number; unlockedAt: Date | null; retro: boolean; seen: boolean };

const fill = (text: I18n, n: number): I18n => Object.fromEntries(Object.entries(text).map(([k, v]) => [k, (v ?? '').replace('{n}', String(n))])) as I18n;

/** Описание уровня: условие с порогом этого уровня. */
export const badgeLevelText = (f: BadgeFamily, level: number) => fill(f.description, f.thresholds[Math.max(0, level - 1)]);

/** Заголовок всплывающего окна: «Серия · Złoto». */
const levelTitle = (f: BadgeFamily, level: number): I18n => {
  const name = BADGE_LEVEL_NAMES[level - 1];
  return Object.fromEntries(Object.entries(f.title).map(([k, v]) => [k, `${v} · ${name}`])) as I18n;
};

export type BadgeUnlock = { slug: string; title: I18n; description: I18n; icon: string; zlotki: number; level: number; maxLevel: number };

export function badgeUpdates(
  userId: string,
  families: readonly BadgeFamily[],
  rows: ReadonlyMap<string, BadgeRow>,
  veteran: boolean,
  metrics: Record<string, number>,
  now: Date,
): { stmts: Stmt[]; unlocked: BadgeUnlock[] } {
  const stmts: Stmt[] = [];
  const unlocked: BadgeUnlock[] = [];
  for (const f of families) {
    const level = badgeLevel(f, metrics[f.metric] ?? 0);
    const row = rows.get(f.slug);
    if (!row && veteran) {
      stmts.push(db.insert(userBadges).values({ userId, family: f.slug, level, unlockedAt: level ? now : null, retro: true, seen: true }).onConflictDoNothing());
      continue;
    }
    const current = row?.level ?? 0;
    if (level <= current) continue;
    stmts.push(
      db
        .insert(userBadges)
        .values({ userId, family: f.slug, level, unlockedAt: now, retro: false, seen: false })
        .onConflictDoUpdate({ target: [userBadges.userId, userBadges.family], set: { level, unlockedAt: now, seen: false }, setWhere: sql`${userBadges.level} < ${level}` }),
    );
    let zlotki = 0;
    for (let l = current + 1; l <= level; l++) {
      const amount = BADGE_ZLOTKI[l - 1];
      zlotki += amount;
      stmts.push(...grantZlotki(userId, amount, `badge:${f.slug}:${l}`, `badge:${userId}:${f.slug}:${l}`, now).stmts);
    }
    unlocked.push({ slug: `badge:${f.slug}`, title: levelTitle(f, level), description: badgeLevelText(f, level), icon: f.icon, zlotki, level, maxLevel: f.thresholds.length });
  }
  return { stmts, unlocked };
}
