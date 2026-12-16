/**
 * Маніфест образу ↔ каталог сервера. Каталог лише читається (масив ITEMS у гейміфікації):
 * новий одяг без запису в маніфесті або розбіжність слота/рідкості — падіння тесту.
 */
import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/content/gamification';
import { OUTFIT_BY_SLUG, RETIRED_LOOKS, SHOP_PRICES } from '../src/content/outfits';
import { LOOK_CATALOG_HOUSE_SLOTS, LOOK_CATALOG_WEAR_SLOTS, LOOK_MANIFEST, canPurchase, findLookItem } from '@polski-go/shared';

const wearables = ITEMS.filter((i) => (LOOK_CATALOG_WEAR_SLOTS as readonly string[]).includes(i.slot));

describe('образ ↔ каталог', () => {
  it('кожен предмет одягу каталогу є в маніфесті з тим самим слотом і рідкістю', () => {
    for (const i of wearables) {
      const it = findLookItem(i.slug);
      expect(it, i.slug).not.toBeNull();
      expect(it!.catalogSlot, i.slug).toBe(i.slot);
      expect(it!.rarity, i.slug).toBe(i.rarity ?? 'common');
    }
  });

  it('у маніфесті немає предметів, яких немає в каталозі', () => {
    const slugs = new Set(ITEMS.map((i) => i.slug));
    expect(LOOK_MANIFEST.items.filter((i) => !slugs.has(i.id)).map((i) => i.id)).toEqual([]);
  });

  it('предмети домика не потрапляють у маніфест образу', () => {
    for (const i of ITEMS.filter((x) => (LOOK_CATALOG_HOUSE_SLOTS as readonly string[]).includes(x.slot))) expect(findLookItem(i.slug), i.slug).toBeNull();
  });

  it('що з одягу зараз можна купити за Złotki, а що чекає живописного шару', () => {
    const forSale = wearables.filter((i) => i.price > 0 && !i.rewardOnly && !i.starter);
    const verdicts = Object.fromEntries(forSale.map((i) => [i.slug, canPurchase({ id: `i_${i.slug}`, slot: i.slot }).ok]));
    // Купити можна лише те, що має живописне зображення: готовий образ (кепка, червона шапка, круглі окуляри, польський шарф, джинсова куртка, дощовик),
    // цілісний костюм або рамку. Решта чекає наступної частини образів (ADR-008).
    expect(Object.entries(verdicts).filter(([, ok]) => ok).map(([s]) => s).sort()).toEqual([
      ...[...SHOP_PRICES.keys()].filter((slug) => slug !== 'costume-dragon'),
      'beanie-red', 'cap-red', 'costume-artist', 'costume-dragon', 'costume-duffle', 'costume-puffer', 'costume-puffer-stripes', 'costume-sherpa', 'costume-street', 'costume-street-red',
      'costume-winter', 'glasses-round', 'jacket-denim', 'jacket-rain', 'scarf-pl',
    ].sort());
  });

  // Магазин 6 × 3 (2026-11-30): самый дорогой образ теперь дракон (5 000 zł), поэтому правило «скины дороже всего» заменено на
  // «скины в продаже — уровень Wawel, дороже любого образа Osiedle и Starówka»; остальные три — в архиве.
  it('скины дорогие: легендарные, лишь за Złotki; в продаже — Wawel, дороже любого образа Osiedle и Starówka', () => {
    const skins = wearables.filter((i) => /^costume-(street|puffer|sherpa|duffle)/.test(i.slug));
    expect(skins.map((i) => i.slug).sort()).toEqual(['costume-duffle', 'costume-puffer', 'costume-puffer-stripes', 'costume-sherpa', 'costume-street', 'costume-street-red']);
    for (const s of skins) {
      expect(s.rarity, s.slug).toBe('legendary');
      expect(s.rewardOnly, s.slug).toBeFalsy();
      expect(s.premium, s.slug).toBeFalsy();
    }
    expect(skins.every((s) => RETIRED_LOOKS.has(s.slug))).toBe(true);
    const onSale = wearables.filter((s) => SHOP_PRICES.has(s.slug) && s.rarity === 'legendary');
    expect(onSale).toHaveLength(6);
    const tierOf = (slug: string) => OUTFIT_BY_SLUG.get(slug)?.tier ?? ITEMS.find((i) => i.slug === slug)?.rarity;
    const lower = [...SHOP_PRICES].filter(([slug]) => tierOf(slug) !== 'legendary');
    expect(lower).toHaveLength(12);
    const maxLower = Math.max(...lower.map(([, price]) => price));
    for (const s of onSale) {
      expect(SHOP_PRICES.get(s.slug), s.slug).toBe(s.price);
      expect(s.price, s.slug).toBeGreaterThan(maxLower);
    }
  });
});
