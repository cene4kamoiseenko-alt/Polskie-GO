/**
 * Награды-костюмы: ровно 6 (2026-11-30, docs/specs/2026-11-30-rewards-profile-design.md). Награды не раздают архив и то,
 * что продаётся в магазине (кроме сезонных наборов — механика пропуска месяца). Вместо краковского жилета, колпака гнома и бесплатных
 * художника и пуховика за экзамены Лодзи и Закопане — Złotki, один раз. Выданное раньше остаётся у игроков.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { atomic, db } from '../src/db';
import { cities, cosmeticItems, userInventory, walletTransactions } from '../src/db/schema';
import { ACHIEVEMENTS, CITY_REWARD_ZLOTKI, CITY_REWARDS, DAILY_QUESTS, ITEMS, STORY_QUESTS, WEEKLY_QUESTS } from '../src/content/gamification';
import { MISSIONS } from '../src/content/missions';
import { RETIRED_LOOKS, SHOP_PRICES } from '../src/content/outfits';
import { buildSeedSql } from '../src/content/seed';
import { completeCity } from '../src/services/sessions';
import { disposeEnv, login } from './helpers';

afterAll(disposeEnv);

describe('награды-костюмы', () => {
  it('их ровно 6: сирена, гном, обважанек, бариста, повар, пилот', () => {
    const rewards = ITEMS.filter((i) => i.slot === 'COSTUME' && i.rewardOnly && !RETIRED_LOOKS.has(i.slug)).map((i) => i.slug).sort();
    expect(rewards).toEqual(['costume-barista', 'costume-chef', 'costume-conductor', 'costume-krasnal', 'costume-syrenka', 'obwarzanek']);
  });

  it('прежние награды сохраняются, новые предметы магазина не выдаются за города и миссии', () => {
    const sources: [string, string][] = [
      ...ACHIEVEMENTS.filter((a) => !a.slug.startsWith('sezon-')).flatMap((a): [string, string][] => (a.rewardItem ? [[`achievement:${a.slug}`, a.rewardItem]] : [])),
      ...[...DAILY_QUESTS, ...WEEKLY_QUESTS, ...STORY_QUESTS].flatMap((q): [string, string][] => (q.rewardItem ? [[`quest:${q.slug}`, q.rewardItem]] : [])),
      ...MISSIONS.flatMap((m): [string, string][] => (m.rewardItem ? [[`mission:${m.slug}`, m.rewardItem]] : [])),
      ...Object.entries(CITY_REWARDS).flatMap(([city, slugs]) => slugs.map((s): [string, string] => [`city:${city}`, s])),
    ];
    expect(sources.filter(([, slug]) => RETIRED_LOOKS.has(slug)).sort()).toEqual([
      ['achievement:city-3', 'outfit-denim-cap'],
      ['achievement:perfect-10', 'outfit-hoodie-glasses'],
      ['achievement:streak-7', 'outfit-hoodie-cap'],
      ['quest:s-warszawa-dworzec', 'outfit-hoodie-scarf'],
    ]);
    for (const [from, slug] of sources.filter(([f]) => f.startsWith('city:') || f.startsWith('mission:'))) expect(SHOP_PRICES.has(slug), `${from} → ${slug} (продаётся)`).toBe(false);
    expect(STORY_QUESTS.find((q) => q.slug === 's-wroclaw-zgubiony')).toMatchObject({ zlotki: 260 });
    expect(STORY_QUESTS.find((q) => q.slug === 's-wroclaw-zgubiony')!.rewardItem).toBeUndefined();
    expect(CITY_REWARD_ZLOTKI).toEqual({ krakow: 300, lodz: 500, zakopane: 500 });
  });

  it('экзамен Лодзи: 500 Złotki вместо костюма художника, один раз', async () => {
    const { user } = await login();
    const lodz = (await db.select({ id: cities.id }).from(cities).where(eq(cities.slug, 'lodz')))[0].id;
    const done = (await completeCity(user.id, lodz, new Date()))!;
    expect(done.result.rewards).toEqual([]);
    expect(done.result.zlotki).toBe(500);
    await atomic(done.stmts);
    const tx = await db.select().from(walletTransactions).where(and(eq(walletTransactions.userId, user.id), eq(walletTransactions.reason, 'city-bonus:lodz')));
    expect(tx.map((t) => t.amount)).toEqual([500]);
    const artist = await db.select().from(userInventory).innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId)).where(and(eq(userInventory.userId, user.id), eq(cosmeticItems.slug, 'costume-artist')));
    expect(artist).toHaveLength(0);
    expect(await completeCity(user.id, lodz, new Date())).toBeNull();
  });

  it('прод: квест Вроцлава — Złotki вместо колпака (только где ещё колпак); художник и пуховик больше не раздаются задним числом', () => {
    const sql = buildSeedSql({ force: false }).join('\n');
    expect(sql).toContain("UPDATE quests SET reward_item_id = NULL, zlotki_reward = 260 WHERE slug = 's-wroclaw-zgubiony' AND reward_item_id = (SELECT id FROM cosmetic_items WHERE slug = 'hat-krasnal');");
    expect(sql).not.toMatch(/'city:lodz'/);
    expect(sql).not.toMatch(/'city:zakopane'/);
    expect(sql).toMatch(/'city:wroclaw'/);
  });
});
