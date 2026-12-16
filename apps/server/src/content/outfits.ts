/**
 * Готовые образы Бобека — товар гардероба (владелец 2026-11-02: «вместо вещей продавать готовые образы, отсортировать по редкости: простые, яркие и самые крутые;
 * цены по образу, не супер дешёвые; можно польские названия уровней»). Устройство и правила — docs/OUTFITS.md.
 *
 * Образ = нарисованное сочетание вещей из `LOOK_VARIANTS` (картинка уже есть). В каталоге это предмет слота `OUTFIT`: покупка списывает цену образа и выдаёт
 * недостающие вещи набора (`source: 'outfit'`), надевание ставит ровно эти вещи. Отдельно вещи наборов больше не продаются (`outfit_only`).
 * Уровни — польские места по возрастанию: `rare` = Osiedle (простые), `epic` = Starówka (яркие), `legendary` = Wawel (самые крутые). Цельные костюмы
 * (`COSTUME`) — тоже готовые образы, их уровень и цена — в `COSTUME_PRICES` (gamification.ts).
 *
 * Цены — моё решение по словам владельца; доход активного игрока — примерно 80–100 Złotki в день (уроки, задания дня, миссии), то есть Osiedle — 2–3 дня,
 * Starówka — около недели, Wawel — 1,5–2 недели. Менять — здесь (и для уже выложенного на прод — охраняемым UPDATE в seed).
 */
import { BOBEK_COLLECTION, LOOK_VARIANTS } from '@polski-go/shared';

export type OutfitTier = 'rare' | 'epic' | 'legendary';

export type Outfit = {
  /** Slug предмета каталога: `outfit-<id образа>`. */
  slug: string;
  /** Id образа в LOOK_VARIANTS (имя картинки). */
  variant: string;
  /** Название по-польски (одинаково во всех языках интерфейса: приложение учит польскому). */
  name: string;
  tier: OutfitTier | 'common';
  price: number;
  /** Вещи набора (slug = asset_key), как в LOOK_VARIANTS. Худи в набор не входит: резолвер рисует его сам, когда куртки нет. */
  items: readonly string[];
  /** На картинке видно красное худи (все образы `hoodie-…`). */
  hoodie: boolean;
  /** Стартовый образ «Мандрівник» (худи + рюкзак): есть у всех без покупки. */
  starter?: true;
};

type Row = [variant: string, name: string, tier: OutfitTier, price: number];

/**
 * Скины подорожали в полтора раза (владелец 2026-11-16: «поднять экономику на скины», выбран вариант «всё +50 %»; квартиры не меняются).
 * В таблицах ниже — прежние цены (они же — условие охраняемого UPDATE в seed: на проде меняется только там, где цена ещё прежняя,
 * правка из админки остаётся). Цена продажи — `raiseSkinPrice(прежняя)`, округлено до 10 zł.
 */
export const SKIN_PRICE_RAISE = 1.5;
export const raiseSkinPrice = (before: number) => (before > 0 ? Math.round((before * SKIN_PRICE_RAISE) / 10) * 10 : 0);

/** Порядок строк = порядок в гардеробе внутри уровня. */
const ROWS: readonly Row[] = [
  // Osiedle — простые: худи или куртка и одна-две вещи
  ['hoodie-cap', 'Na luzie', 'rare', 250],
  ['hoodie-glasses', 'Mól książkowy', 'rare', 250],
  ['hoodie-scarf', 'Kibic', 'rare', 250],
  ['hoodie-cap-pack', 'Na wycieczkę', 'rare', 280],
  ['hoodie-glasses-pack', 'Student', 'rare', 280],
  ['hoodie-scarf-pack', 'Kibic w drodze', 'rare', 280],
  ['denim', 'Dżinsowy klasyk', 'rare', 300],
  ['rain', 'Deszczowy dzień', 'rare', 300],
  ['denim-pack', 'Dżins w podróży', 'rare', 320],
  ['rain-pack', 'Szlak w deszczu', 'rare', 320],
  // Starówka — яркие: два-три акцента, куртки с головными уборами, зимние сочетания
  ['hoodie-cap-glasses', 'Miejski luzak', 'epic', 450],
  ['hoodie-cap-scarf', 'Na mecz', 'epic', 450],
  ['hoodie-glasses-scarf', 'Pan profesor', 'epic', 450],
  ['denim-glasses', 'Dżins i okulary', 'epic', 450],
  ['denim-cap', 'Dżins z czapką', 'epic', 450],
  ['rain-glasses', 'Mżawka', 'epic', 450],
  ['rain-cap', 'Pod chmurką', 'epic', 450],
  ['denim-beanie', 'Jesień w mieście', 'epic', 480],
  ['rain-beanie', 'Listopadowa szaruga', 'epic', 480],
  ['hoodie-cap-glasses-pack', 'Turysta', 'epic', 500],
  ['hoodie-cap-scarf-pack', 'Wyjazd na mecz', 'epic', 500],
  ['hoodie-glasses-scarf-pack', 'Erasmus', 'epic', 500],
  ['hoodie-denim-cap-glasses', 'Warstwy na Starówce', 'epic', 600],
  // Wawel — самые крутые: полные комплекты
  ['hoodie-cap-glasses-scarf', 'Patriota', 'legendary', 900],
  ['hoodie-rain-glasses-pack', 'Mazury w deszczu', 'legendary', 900],
  ['denim-beanie-glasses-pack', 'Jesienny podróżnik', 'legendary', 1000],
  ['rain-beanie-glasses-pack', 'Wyprawa w Bieszczady', 'legendary', 1000],
  ['hoodie-denim-cap-glasses-pack', 'Dżinsowa wyprawa', 'legendary', 1000],
  ['hoodie-rain-cap-glasses-pack', 'Tatry w deszczu', 'legendary', 1000],
  ['hoodie-cap-glasses-scarf-pack', 'Pełen ekwipunek', 'legendary', 1100],
];

const variantItems = (id: string): readonly string[] => {
  const v = LOOK_VARIANTS.list.find((x) => x.id === id);
  if (!v) throw new Error(`outfits: образа ${id} нет в LOOK_VARIANTS`);
  return v.items;
};

/** Стартовый образ «Мандрівник»: худи и рюкзак путешественника. Не продаётся, есть у всех. */
export const STARTER_OUTFIT = 'outfit-hoodie-pack';

/**
 * Магазин 6 × 3 (2026-11-30, владелец: «количество скинов уменьшить до 6 в каждой категории, увеличить их стоимость»; решения —
 * docs/specs/2026-11-30-rewards-profile-design.md). В продаже — по 6 самых непохожих образов в Osiedle, Starówka и Wawel
 * (готовые образы и костюмы вместе), цены — здесь. Активный игрок зарабатывает ~900–1000 zł в неделю: Osiedle ≈ неделя, Starówka ≈ 2–2,5,
 * Wawel ≈ 4–5 недель. Всё остальное, что раньше продавалось, — в архиве (`RETIRED_LOOKS`): у купивших остаётся и надевается.
 */
export const PREVIOUS_SHOP_PRICES: ReadonlyMap<string, number> = new Map([
  // Osiedle
  ['outfit-hoodie-cap', 900], ['outfit-hoodie-glasses', 900], ['outfit-hoodie-scarf', 900], ['outfit-hoodie-cap-pack', 1000], ['outfit-denim', 1100], ['outfit-rain', 1100],
  // Starówka
  ['outfit-hoodie-cap-glasses', 2000], ['outfit-hoodie-glasses-scarf', 2000], ['outfit-denim-cap', 2200], ['outfit-rain-beanie', 2200], ['costume-winter', 2400], ['costume-artist', 2600],
  // Wawel
  ['outfit-rain-beanie-glasses-pack', 4000], ['outfit-hoodie-cap-glasses-scarf-pack', 4200], ['costume-street', 4500], ['costume-puffer', 4500], ['costume-duffle', 4800], ['costume-dragon', 5000],
]);

// Preserve the collection score of the original 6 + 6 + 6 shop after retirement.
export const PREVIOUS_SHOP_TIERS: ReadonlyMap<string, OutfitTier> = new Map(
  [...PREVIOUS_SHOP_PRICES.keys()].map((slug, i) => [slug, i < 6 ? 'rare' : i < 12 ? 'epic' : 'legendary']),
);

export const SHOP_PRICES: ReadonlyMap<string, number> = new Map(BOBEK_COLLECTION.map((s) => [s.slug, s.price]));
export const SHOP_TIERS: ReadonlyMap<string, OutfitTier> = new Map(BOBEK_COLLECTION.map((s) => [s.slug, s.tier]));

/** Шесть костюмов-наград (2026-11-30): сирена, гном, обважанек, бариста, повар, пилот. */
export const REWARD_LOOKS: readonly string[] = ['costume-syrenka', 'costume-krasnal', 'obwarzanek', 'costume-barista', 'costume-chef', 'costume-conductor'];

export const OUTFITS: readonly Outfit[] = [
  { slug: STARTER_OUTFIT, variant: 'hoodie-pack', name: 'Podróżnik', tier: 'common', price: 0, items: variantItems('hoodie-pack'), hoodie: true, starter: true },
  ...ROWS.map(([variant, name, tier, price]): Outfit => {
    const slug = `outfit-${variant}`;
    return { slug, variant, name, tier, price: PREVIOUS_SHOP_PRICES.get(slug) ?? raiseSkinPrice(price), items: variantItems(variant), hoodie: variant.startsWith('hoodie') };
  }),
];

export const OUTFIT_BY_SLUG: ReadonlyMap<string, Outfit> = new Map(OUTFITS.map((o) => [o.slug, o]));

/** Вещи, которые есть только в составе образов: отдельно их не продают (иначе набор собирался бы дешевле образа). */
export const OUTFIT_COMPONENTS: ReadonlySet<string> = new Set(OUTFITS.flatMap((o) => o.items));

/**
 * Сняты с продажи (владелец 2026-11-03: «костюмы повторяются в магазине, хотя названия разные»): картинки почти совпадают с парой —
 * «Красный стритстайл» ≈ «Стритстайл», «Пуховик с красной шапкой» ≈ «Снежный пуховик», «Пальто с мехом» ≈ «Дафлкот».
 * В магазине их нет; кто уже купил — видит и надевает как раньше. Покупка — 409 `retired`.
 */
export const RETIRED_LOOKS: ReadonlySet<string> = new Set([
  ...[...PREVIOUS_SHOP_PRICES.keys()].filter((slug) => !SHOP_PRICES.has(slug)),
  'costume-street-red', 'costume-puffer-stripes', 'costume-sherpa',
  // Архив магазина 6 × 3 (2026-11-30): готовые образы не из `SHOP_PRICES`.
  ...ROWS.map(([variant]) => `outfit-${variant}`).filter((slug) => !SHOP_PRICES.has(slug)),
  // Награды-костюмы: осталось 6 (сирена, гном, обважанек, бариста, повар, пилот); жилет и колпак гнома больше не выдаются.
  'vest-krakowiak', 'hat-krasnal',
]);

/** Прежние (до +50 %, 2026-11-16) цены образов на продажу: slug → цена. Для охраняемого UPDATE в seed. */
export const OUTFIT_PRICE_BEFORE_RAISE: ReadonlyMap<string, number> = new Map(ROWS.map(([variant, , , price]) => [`outfit-${variant}`, price]));

/** Цена до магазина 6 × 3 (после +50 % 2026-11-16): условие охраняемого UPDATE в seed. Костюмы — из `COSTUME_PRICES` (gamification.ts). */
export const OUTFIT_PRICE_BEFORE_SHOP6: ReadonlyMap<string, number> = new Map(ROWS.map(([variant, , , price]) => [`outfit-${variant}`, raiseSkinPrice(price)]));
