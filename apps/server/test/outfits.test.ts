/**
 * Готові образи — товар гардероба (2026-11-02, docs/OUTFITS.md): рівні Osiedle / Starówka / Wawel, ціна образу, покупка видає весь набір,
 * надягання ставить рівно набір, речі наборів поштучно не продаються, речі з дешевих образів не складаються в дорогий, колишні покупки не пропадають.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { and, eq, sql as dsql } from 'drizzle-orm';
import { LOOK_VARIANTS, findLookItem } from '@polski-go/shared';
import { db } from '../src/db';
import { cosmeticItems, gameWallets, userInventory, walletTransactions } from '../src/db/schema';
import { ACHIEVEMENTS, CITY_REWARDS, COSTUME_PRICES, DAILY_QUESTS, ITEMS, STORY_QUESTS, WEEKLY_QUESTS } from '../src/content/gamification';
import { MISSIONS } from '../src/content/missions';
import { OUTFITS, OUTFIT_BY_SLUG, raiseSkinPrice, RETIRED_LOOKS, SHOP_PRICES, STARTER_OUTFIT } from '../src/content/outfits';
import { buildSeedSql } from '../src/content/seed';
import { disposeEnv, login } from './helpers';

afterAll(disposeEnv);

const setBalance = (userId: string, b: number) => db.update(gameWallets).set({ balance: b }).where(eq(gameWallets.userId, userId));
const balance = async (userId: string) => (await db.query.gameWallets.findFirst({ where: eq(gameWallets.userId, userId) }))!.balance;
type Item = { id: string; slug: string; slot: string; price: number; rarity: string; isPremium: boolean; rewardOnly: boolean; retired: boolean; owned: boolean; equipped: boolean; outfit: { wear: Record<string, string>; hoodie: boolean; starter: boolean; items: string[] } | null };
type Call = Awaited<ReturnType<typeof login>>['call'];
const shop = async (call: Call) => (await call('GET', '/api/shop')).body.items as Item[];
const by = async (call: Call) => new Map((await shop(call)).map((i) => [i.slug, i]));
const grant = async (userId: string, slug: string, source: string, equipped = false) => {
  const item = (await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(eq(cosmeticItems.slug, slug)))[0];
  await db.insert(userInventory).values({ userId, itemId: item.id, source, equipped }).onConflictDoNothing();
};
const wearOf = async (call: Call) => (await call('GET', '/api/me')).body.outfit.wear as Record<string, string>;

describe('Готові образи: каталог', () => {
  it('31 образ: стартовий + 30 на продаж; кожен — наявна картинка LOOK_VARIANTS; рівні й ціни зростають', () => {
    expect(OUTFITS).toHaveLength(31);
    const ids = new Set(LOOK_VARIANTS.list.map((v) => v.id));
    for (const o of OUTFITS) {
      expect(ids.has(o.variant), o.variant).toBe(true);
      expect([...o.items].sort(), o.slug).toEqual(LOOK_VARIANTS.list.find((v) => v.id === o.variant)!.items);
      expect(o.name.length, o.slug).toBeGreaterThan(2);
    }
    // В продаже — без архива (магазин 6 × 3, 2026-11-30; число по категориям — в тесте «Магазин 6 × 3»).
    const sale = OUTFITS.filter((o) => !o.starter && !RETIRED_LOOKS.has(o.slug));
    const tier = (t: string) => sale.filter((o) => o.tier === t).map((o) => o.price);
    // «Не супер дешёвые»: самый простой образ дороже прежней поштучной вещи в разы; уровни не пересекаются по цене.
    expect(Math.min(...tier('rare'))).toBeGreaterThanOrEqual(200);
    expect(Math.max(...tier('rare'))).toBeLessThan(Math.min(...tier('epic')));
    expect(Math.max(...tier('epic'))).toBeLessThan(Math.min(...tier('legendary')));
    // В каталоге: предмет слота OUTFIT на каждый образ, с ценой и уровнем образа.
    for (const o of OUTFITS) {
      const it = ITEMS.find((i) => i.slug === o.slug)!;
      expect(it, o.slug).toBeTruthy();
      expect(it.slot).toBe('OUTFIT');
      expect(it.price).toBe(o.price);
    }
    // Костюмы — тоже готовые образы по уровням.
    for (const [slug, c] of Object.entries(COSTUME_PRICES)) {
      const it = ITEMS.find((i) => i.slug === slug)!;
      expect(it.price, slug).toBe(SHOP_PRICES.get(slug) ?? raiseSkinPrice(c.price));
      expect(it.rarity, slug).toBe(c.rarity);
    }
  });

  it('прод: seed без force меняет цену костюма только там, где ещё прежняя', () => {
    const sql = buildSeedSql({ force: false }).join('\n');
    expect(sql).toContain("UPDATE cosmetic_items SET price = 550, rarity = 'epic' WHERE slug = 'costume-winter' AND price = 120 AND rarity = 'rare';");
    expect(sql).toContain("UPDATE cosmetic_items SET price = 1200, rarity = 'legendary' WHERE slug = 'costume-street' AND price = 400 AND rarity = 'legendary';");
    expect(sql).toMatch(/INSERT INTO "?cosmetic_items"?[^;]*'outfit-hoodie-cap'/);
  });

  it('скины +50 % (2026-11-16): на проде меняется только прежняя цена; квартиры не трогаются', () => {
    expect(raiseSkinPrice(250)).toBe(380);
    expect(raiseSkinPrice(1100)).toBe(1650);
    const sql = buildSeedSql({ force: false }).join('\n');
    expect(sql).toContain("UPDATE cosmetic_items SET price = 830 WHERE slug = 'costume-winter' AND price = 550;");
    expect(sql).toContain("UPDATE cosmetic_items SET price = 380 WHERE slug = 'outfit-hoodie-cap' AND price = 250;");
    // 2026-11-30 цена снова выросла (магазин 6 × 3): 380 → 900.
    expect(OUTFITS.find((o) => o.slug === 'outfit-hoodie-cap')!.price).toBe(900);
    expect(sql).not.toMatch(/UPDATE cosmetic_items SET price = \d+ WHERE slug = 'housing-/);
  });

  it('прод: ковпак гнома, камізелька й обважанек стають костюмами; надіті знімаються один раз (2026-11-04)', async () => {
    const { user } = await login();
    const slotOf = async (slug: string) => (await db.select({ slot: cosmeticItems.slot }).from(cosmeticItems).where(eq(cosmeticItems.slug, slug)))[0].slot;
    const equippedOf = async (slug: string) =>
      (await db.select({ e: userInventory.equipped }).from(userInventory).innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId)).where(and(eq(userInventory.userId, user.id), eq(cosmeticItems.slug, slug))))[0].e;
    expect(await slotOf('hat-krasnal')).toBe('COSTUME');
    // Как на проде до правки: ковпак в слоте HAT и надет.
    await db.update(cosmeticItems).set({ slot: 'HAT' }).where(eq(cosmeticItems.slug, 'hat-krasnal'));
    await grant(user.id, 'hat-krasnal', 'achievement', true);
    // Только перенос в слот COSTUME (без замены награды квеста Вроцлава 2026-11-30, где колпак тоже упомянут).
    const fix = buildSeedSql({ force: false }).filter((s) => s.startsWith('UPDATE') && !s.startsWith('UPDATE quests') && s.includes("'hat-krasnal'"));
    expect(fix).toHaveLength(2);
    for (const s of fix) await db.run(dsql.raw(s));
    expect([await slotOf('hat-krasnal'), await equippedOf('hat-krasnal')]).toEqual(['COSTUME', false]);
    // Повторный сид (каждый деплой) ничего не трогает: надетый уже костюмом ковпак остаётся надетым.
    await db.update(userInventory).set({ equipped: true }).where(eq(userInventory.userId, user.id));
    for (const s of fix) await db.run(dsql.raw(s));
    expect([await slotOf('hat-krasnal'), await equippedOf('hat-krasnal')]).toEqual(['COSTUME', true]);
  });
});

describe('Перепривязка наград (2026-11-04)', () => {
  it('прод: награды и название пилота меняются только там, где старое значение; заслужившие получают новый предмет один раз', async () => {
    const { user } = await login();
    const idOf = async (slug: string) => (await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(eq(cosmeticItems.slug, slug)))[0].id;
    const run = async (sqls: string[]) => { for (const s of sqls) await db.run(dsql.raw(s)); };
    // Как на проде до правки: «7 дней подряд» даёт очки без картинки, у игрока это достижение уже есть; костюм ещё называется «проводник».
    await db.run(dsql.raw(`UPDATE achievements SET reward_item_id = '${await idOf('glasses-sun')}' WHERE slug = 'streak-7'`));
    await db.run(dsql.raw(`INSERT INTO user_achievements (user_id, achievement_id) SELECT '${user.id}', id FROM achievements WHERE slug = 'streak-7'`));
    await db.run(dsql.raw(`UPDATE cosmetic_items SET name = '{"uk":"Костюм провідника","ru":"Костюм проводника","en":"Train conductor outfit"}' WHERE slug = 'costume-conductor'`));
    const sql = buildSeedSql({ force: false });
    const fix = sql.filter((s) => /^UPDATE (achievements|quests|cosmetic_items) SET (reward_item_id|name)/.test(s) || /FROM user_(achievements|quests) /.test(s));
    expect(fix.length).toBeGreaterThanOrEqual(15);
    for (let k = 0; k < 2; k++) await run(fix);
    const ach = (await db.run(dsql.raw(`SELECT ci.slug FROM achievements a JOIN cosmetic_items ci ON ci.id = a.reward_item_id WHERE a.slug = 'streak-7'`))) as unknown as { results: { slug: string }[] };
    // Цепочка: очки → красная кепка (2026-11-04) → готовый образ «Na luzie» (2026-11-07). Образ приходит вместе с кепкой (источник outfit), прежняя награда остаётся.
    expect(ach.results[0].slug).toBe('outfit-hoodie-cap');
    const inv = await db.select({ slug: cosmeticItems.slug, source: userInventory.source }).from(userInventory).innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId)).where(eq(userInventory.userId, user.id));
    expect(inv.filter((i) => ['cap-red', 'outfit-hoodie-cap'].includes(i.slug)).sort((a, b) => a.slug.localeCompare(b.slug))).toEqual([
      { slug: 'cap-red', source: 'outfit' },
      { slug: 'outfit-hoodie-cap', source: 'achievement' },
    ]);
    const name = (await db.select({ name: cosmeticItems.name }).from(cosmeticItems).where(eq(cosmeticItems.slug, 'costume-conductor')))[0].name as { ru: string };
    expect(name.ru).toBe('Костюм пилота');
    // Правка в админке не перетирается: другое название и другая награда остаются.
    await db.run(dsql.raw(`UPDATE cosmetic_items SET name = '{"uk":"Пілот","ru":"Лётчик","en":"Pilot"}' WHERE slug = 'costume-conductor'`));
    await db.run(dsql.raw(`UPDATE achievements SET reward_item_id = '${await idOf('scarf-pl')}' WHERE slug = 'city-3'`));
    await run(fix);
    expect(((await db.select({ name: cosmeticItems.name }).from(cosmeticItems).where(eq(cosmeticItems.slug, 'costume-conductor')))[0].name as { ru: string }).ru).toBe('Лётчик');
    const city3 = (await db.run(dsql.raw(`SELECT ci.slug FROM achievements a JOIN cosmetic_items ci ON ci.id = a.reward_item_id WHERE a.slug = 'city-3'`))) as unknown as { results: { slug: string }[] };
    expect(city3.results[0].slug).toBe('scarf-pl');
  });

  it('невидимых наград нет: всё, что выдают достижения, квесты, миссии и экзамены городов, имеет картинку', () => {
    const slugs = [
      ...ACHIEVEMENTS.flatMap((a) => (a.rewardItem ? [a.rewardItem] : [])),
      ...[...DAILY_QUESTS, ...WEEKLY_QUESTS, ...STORY_QUESTS].flatMap((q) => (q.rewardItem ? [q.rewardItem] : [])),
      ...MISSIONS.flatMap((m) => (m.rewardItem ? [m.rewardItem] : [])),
      ...Object.values(CITY_REWARDS).flat(),
    ];
    for (const slug of slugs) {
      const it = ITEMS.find((i) => i.slug === slug)!;
      expect(it, slug).toBeTruthy();
      // Отдельные вещи (кепка, очки, куртка, шарф) наградой не выдаются: только костюм, готовый образ или сувенир города (владелец 2026-11-07).
      expect(['COSTUME', 'OUTFIT', 'SOUVENIR'], `${slug}: награда — не готовый костюм или образ`).toContain(it.slot);
      if (it.slot === 'SOUVENIR') continue;
      if (it.slot === 'OUTFIT') {
        expect(OUTFIT_BY_SLUG.has(slug), slug).toBe(true);
        continue;
      }
      expect(findLookItem(slug)?.status, slug).not.toBe('pending');
    }
    expect(MISSIONS.find((m) => m.slug === 'lotnisko-lot')!.rewardItem).toBe('costume-conductor');
    expect(MISSIONS.find((m) => m.slug === 'train-wroclaw')!.rewardItem).toBeUndefined();
  });
});

describe('Магазин 6 × 3 (2026-11-30, владелец: «скинов по 6 в каждой категории, увеличить стоимость»)', () => {
  const SALE = { rare: ['outfit-hoodie-cap', 'outfit-hoodie-glasses', 'outfit-hoodie-scarf', 'outfit-hoodie-cap-pack', 'outfit-denim', 'outfit-rain'],
    epic: ['outfit-hoodie-cap-glasses', 'outfit-hoodie-glasses-scarf', 'outfit-denim-cap', 'outfit-rain-beanie', 'costume-winter', 'costume-artist'],
    legendary: ['outfit-rain-beanie-glasses-pack', 'outfit-hoodie-cap-glasses-scarf-pack', 'costume-street', 'costume-puffer', 'costume-duffle', 'costume-dragon'] };

  it('в продаже ровно 6 образов в каждой категории; цены выше прежних, категории не пересекаются по цене', () => {
    for (const [tier, slugs] of Object.entries(SALE)) {
      expect(slugs.filter((s) => SHOP_PRICES.has(s)), tier).toHaveLength(6);
      for (const s of slugs) {
        const it = ITEMS.find((i) => i.slug === s)!;
        expect([it.rarity ?? OUTFIT_BY_SLUG.get(s)?.tier, it.price], s).toEqual([OUTFIT_BY_SLUG.get(s)?.tier ?? tier, SHOP_PRICES.get(s)]);
        expect(RETIRED_LOOKS.has(s), s).toBe(false);
      }
    }
    expect(SHOP_PRICES.size).toBe(18);
    const prices = (t: keyof typeof SALE) => SALE[t].map((s) => SHOP_PRICES.get(s)!);
    expect(Math.min(...prices('rare'))).toBeGreaterThanOrEqual(900);
    expect(Math.max(...prices('rare'))).toBeLessThan(Math.min(...prices('epic')));
    expect(Math.max(...prices('epic'))).toBeLessThan(Math.min(...prices('legendary')));
    expect(ITEMS.find((i) => i.slug === 'costume-dragon')!.premium).toBe(true);
    // Всё остальное, что раньше продавалось, — в архиве.
    const sold = [...OUTFITS.filter((o) => !o.starter).map((o) => o.slug), ...Object.keys(COSTUME_PRICES)];
    for (const s of sold) expect(SHOP_PRICES.has(s) || RETIRED_LOOKS.has(s), s).toBe(true);
  });

  it('прод: новая цена — только там, где цена всё ещё прежняя (после +50 %); квартиры не трогаются', () => {
    const sql = buildSeedSql({ force: false }).join('\n');
    expect(sql).toContain("UPDATE cosmetic_items SET price = 900 WHERE slug = 'outfit-hoodie-cap' AND price = 380;");
    expect(sql).toContain("UPDATE cosmetic_items SET price = 2400 WHERE slug = 'costume-winter' AND price = 830;");
    expect(sql).toContain("UPDATE cosmetic_items SET price = 5000 WHERE slug = 'costume-dragon' AND price = 1650;");
    // Порядок: сначала +50 % (380), затем новая цена (900).
    expect(sql.indexOf("SET price = 380 WHERE slug = 'outfit-hoodie-cap' AND price = 250")).toBeLessThan(sql.indexOf("SET price = 900 WHERE slug = 'outfit-hoodie-cap' AND price = 380"));
    expect(sql).not.toMatch(/UPDATE cosmetic_items SET price = \d+ WHERE slug = 'housing-/);
  });

  it('новый игрок видит по 6 в каждой категории; архив не виден и не продаётся (409 retired, Złotki не списаны)', async () => {
    const { call, user } = await login();
    await setBalance(user.id, 10000);
    const items = await shop(call);
    const looks = items.filter((i) => (i.slot === 'OUTFIT' && !i.outfit?.starter) || (i.slot === 'COSTUME' && !i.rewardOnly));
    for (const tier of ['rare', 'epic', 'legendary']) expect(looks.filter((i) => i.rarity === tier).map((i) => i.slug).sort(), tier).toEqual([...SALE[tier as keyof typeof SALE]].sort());
    expect(items.some((i) => i.retired)).toBe(false);
    const id = (await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(eq(cosmeticItems.slug, 'outfit-denim-beanie')))[0].id;
    const r = await call('POST', '/api/shop/buy', { itemId: id });
    expect([r.status, r.body.error]).toEqual([409, 'retired']);
    expect(await balance(user.id)).toBe(10000);
  });

  it('купленное из архива остаётся: видно с пометкой «архив», надевается', async () => {
    const { call, user } = await login();
    await grant(user.id, 'outfit-denim-beanie', 'shop');
    await grant(user.id, 'jacket-denim', 'outfit');
    await grant(user.id, 'beanie-red', 'outfit');
    const mine = (await by(call)).get('outfit-denim-beanie')!;
    expect([mine.owned, mine.retired]).toEqual([true, true]);
    const r = await call('POST', '/api/inventory/equip', { itemId: mine.id, equipped: true });
    expect(r.status).toBe(200);
    expect(await wearOf(call)).toEqual({ JACKET: 'jacket-denim', HAT: 'beanie-red' });
  });
});

describe('Готові образи: гравець', () => {
  it('новий гравець: стартовий «Podróżnik» свій і вдягнений, решта не свої', async () => {
    const { call } = await login();
    const m = await by(call);
    const starter = m.get(STARTER_OUTFIT)!;
    expect([starter.owned, starter.equipped, starter.price, starter.outfit?.starter]).toEqual([true, true, 0, true]);
    for (const o of OUTFITS.filter((x) => !x.starter && !RETIRED_LOOKS.has(x.slug))) expect([m.get(o.slug)!.owned, m.get(o.slug)!.equipped], o.slug).toEqual([false, false]);
    for (const o of OUTFITS.filter((x) => RETIRED_LOOKS.has(x.slug))) expect(m.has(o.slug), o.slug).toBe(false);
    expect(m.get('outfit-denim-cap')!.outfit).toMatchObject({ wear: { JACKET: 'jacket-denim', HAT: 'cap-red' }, hoodie: false });
    expect(m.get('outfit-hoodie-cap-pack')!.outfit).toMatchObject({ wear: { HAT: 'cap-red', BACKPACK: 'backpack-travel' }, hoodie: true });
  });

  it('речі наборів поштучно не продаються: 409 outfit_only, Złotki не списано', async () => {
    const { call, user } = await login();
    await setBalance(user.id, 1000);
    const m = await by(call);
    for (const slug of ['cap-red', 'glasses-round', 'scarf-pl', 'jacket-denim', 'jacket-rain', 'beanie-red']) {
      const r = await call('POST', '/api/shop/buy', { itemId: m.get(slug)!.id });
      expect([r.status, r.body.error], slug).toEqual([409, 'outfit_only']);
    }
    expect(await balance(user.id)).toBe(1000);
  });

  it('покупка образу: одне списання ціни образу, рядок OUTFIT і речі набору; повтор і паралельні запити — без другого списання', async () => {
    const { call, user } = await login();
    const m = await by(call);
    const look = m.get('outfit-rain-beanie')!;
    expect((await call('POST', '/api/shop/buy', { itemId: look.id })).body.error).toBe('insufficient_funds');
    await setBalance(user.id, look.price);
    const buys = await Promise.all([call('POST', '/api/shop/buy', { itemId: look.id }), call('POST', '/api/shop/buy', { itemId: look.id })]);
    expect(buys.filter((b) => b.status === 200)).toHaveLength(1);
    const tx = await db.select().from(walletTransactions).where(and(eq(walletTransactions.userId, user.id), eq(walletTransactions.reason, 'buy:outfit-rain-beanie')));
    expect(tx.map((t) => t.amount)).toEqual([-look.price]);
    const after = await by(call);
    expect([after.get('outfit-rain-beanie')!.owned, after.get('outfit-rain-beanie')!.equipped]).toEqual([true, false]);
    const inv = await db.select({ slug: cosmeticItems.slug, source: userInventory.source }).from(userInventory).innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId)).where(eq(userInventory.userId, user.id));
    expect(inv.filter((r) => ['jacket-rain', 'beanie-red', 'outfit-rain-beanie'].includes(r.slug)).map((r) => `${r.slug}:${r.source}`).sort()).toEqual(['beanie-red:outfit', 'jacket-rain:outfit', 'outfit-rain-beanie:shop']);
    expect((await call('POST', '/api/shop/buy', { itemId: look.id })).body.error).toBe('already_owned');
  });

  it('надягання образу: рівно набір (худі — за замовчуванням), костюм знімається; «зняти» — назад у стартовий', async () => {
    const { call, user } = await login();
    await grant(user.id, 'costume-artist', 'shop', true);
    const m = await by(call);
    await setBalance(user.id, 3100);
    expect((await call('POST', '/api/shop/buy', { itemId: m.get('outfit-hoodie-cap-glasses')!.id })).status).toBe(200);
    const r = await call('POST', '/api/inventory/equip', { itemId: m.get('outfit-hoodie-cap-glasses')!.id, equipped: true });
    expect(r.status).toBe(200);
    expect(r.body.wear).toEqual({ HAT: 'cap-red', GLASSES: 'glasses-round' });
    const now = await by(call);
    expect(now.get('outfit-hoodie-cap-glasses')!.equipped).toBe(true);
    expect(now.get(STARTER_OUTFIT)!.equipped).toBe(false);
    expect(now.get('costume-artist')!.equipped).toBe(false);

    // куртка-образ: худі не вдягається, куртка стає верхом
    expect((await call('POST', '/api/shop/buy', { itemId: m.get('outfit-rain')!.id })).status).toBe(200);
    await call('POST', '/api/inventory/equip', { itemId: m.get('outfit-rain')!.id, equipped: true });
    expect(await wearOf(call)).toEqual({ JACKET: 'jacket-rain' });

    // зняти образ — стартовий «Podróżnik»
    await call('POST', '/api/inventory/equip', { itemId: m.get('outfit-rain')!.id, equipped: false });
    expect(await wearOf(call)).toEqual({ BACKPACK: 'backpack-travel' });
    expect((await by(call)).get(STARTER_OUTFIT)!.equipped).toBe(true);
  });

  it('речі з дешевих образів не складаються в дорогий; чужий образ надягнути не можна', async () => {
    const { call, user } = await login();
    const m = await by(call);
    await setBalance(user.id, 2000);
    for (const slug of ['outfit-hoodie-cap', 'outfit-hoodie-glasses']) expect((await call('POST', '/api/shop/buy', { itemId: m.get(slug)!.id })).status, slug).toBe(200);
    const now = await by(call);
    expect(now.get('outfit-hoodie-cap-glasses')!.owned).toBe(false);
    expect(now.get('outfit-hoodie-cap-glasses-scarf-pack')!.owned).toBe(false);
    const r = await call('POST', '/api/inventory/equip', { itemId: m.get('outfit-hoodie-cap-glasses')!.id, equipped: true });
    expect([r.status, r.body.error]).toEqual([403, 'not_owned']);
  });

  it('колишні покупки не пропадають: речі, куплені поштучно раніше, дають свої образи', async () => {
    const { call, user } = await login();
    await grant(user.id, 'cap-red', 'shop');
    await grant(user.id, 'glasses-round', 'shop');
    const m = await by(call);
    for (const slug of ['outfit-hoodie-cap', 'outfit-hoodie-glasses', 'outfit-hoodie-cap-glasses', 'outfit-hoodie-cap-glasses-pack']) expect(m.get(slug)!.owned, slug).toBe(true);
    expect(m.get('outfit-hoodie-glasses-scarf')!.owned).toBe(false);
    const r = await call('POST', '/api/inventory/equip', { itemId: m.get('outfit-hoodie-cap-glasses')!.id, equipped: true });
    expect(r.status).toBe(200);
    expect(r.body.wear).toEqual({ HAT: 'cap-red', GLASSES: 'glasses-round' });
    expect((await call('POST', '/api/shop/buy', { itemId: m.get('outfit-hoodie-cap-glasses')!.id })).body.error).toBe('already_owned');
  });

  it('повторы костюмов сняты с продажи: в магазине их нет, купить нельзя; у купивших — остаются и надеваются', async () => {
    const { call, user } = await login();
    await setBalance(user.id, 5000);
    const m = await by(call);
    for (const slug of RETIRED_LOOKS) expect(m.has(slug), slug).toBe(false);
    for (const slug of ['costume-street', 'costume-puffer', 'costume-duffle']) expect(m.has(slug), slug).toBe(true);
    const id = (await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(eq(cosmeticItems.slug, 'costume-sherpa')))[0].id;
    const r = await call('POST', '/api/shop/buy', { itemId: id });
    expect([r.status, r.body.error]).toEqual([409, 'retired']);
    expect(await balance(user.id)).toBe(5000);
    await grant(user.id, 'costume-sherpa', 'shop');
    const mine = await by(call);
    expect(mine.get('costume-sherpa')?.owned).toBe(true);
    expect((await call('POST', '/api/inventory/equip', { itemId: id, equipped: true })).status).toBe(200);
    expect((await wearOf(call)).COSTUME).toBe('costume-sherpa');
  });
});
