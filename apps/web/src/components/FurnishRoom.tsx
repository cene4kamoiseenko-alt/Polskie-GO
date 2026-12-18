import { useState } from 'react';
import { useT } from '../i18n';
import type { ShopItem } from '../lib/types';
import { num } from '../lib/house';
import { furniture, isFurniture, type Furniture } from '../lib/room/furniture';
import atlas from '../assets/room/furniture.webp';
import RoomCanvas from './RoomCanvas';
import { Sheet } from './ui';
import { Icon } from './Icon';
import { Art } from './GameArt';

const effects: Record<Furniture, [string, string, string]> = {
  plant: [
    'Бобек проверяет землю и поливает цветок.',
    'Бобек перевіряє землю й поливає квітку.',
    'Bobek checks the soil and waters his plant.',
  ],
  sofa: [
    'Здесь Бобек потянется и отдохнёт после занятий.',
    'Тут Бобек потягнеться й відпочине після занять.',
    'Bobek stretches and rests here after studying.',
  ],
  'map-wall': [
    'Бобек ищет на карте города для следующей поездки.',
    'Бобек шукає на карті міста для наступної подорожі.',
    'Bobek picks out cities for his next trip.',
  ],
  desk: [
    'Бобек сможет заниматься за компьютером даже в Ополе.',
    'Бобек зможе займатись за комп’ютером навіть в Ополе.',
    'Bobek can study at the computer even in Opole.',
  ],
  'bed-cozy': [
    'Во сне силы восстанавливаются быстрее.',
    'Уві сні сили відновлюються швидше.',
    'Sleep restores energy faster.',
  ],
  bookshelf: [
    'С новой полкой Бобек чаще берётся за книги.',
    'З новою полицею Бобек частіше бере книжки.',
    'Bobek reads more often with a full bookshelf.',
  ],
  lamp: [
    'Вечером у стола загорается тёплый свет.',
    'Увечері біля столу загоряється тепле світло.',
    'The desk glows warmly in the evening.',
  ],
  'rug-red': [
    'Мягкий ковёр с польским узором.',
    'М’який килим із польським візерунком.',
    'A soft rug with a Polish pattern.',
  ],
  'poster-poland': [
    'Памятный вид на Вавель у кровати.',
    'Краєвид Вавеля біля ліжка.',
    'A view of Wawel Castle by the bed.',
  ],
};
const order = Object.keys(effects);
function Picture({ id }: { id: Furniture }) {
  const [x, y, w, h] = furniture[id];
  return (
    <svg
      viewBox={[x, y, w, h].join(' ')}
      aria-hidden
      width={Math.min(86, (70 * w) / h)}
      height={Math.min(70, (86 * h) / w)}
    >
      <image href={atlas} width="1254" height="1254" />
    </svg>
  );
}

type Props = {
  home: string;
  winter: boolean;
  dark: boolean;
  inventory: readonly string[];
  items: ShopItem[];
  balance: number;
  busy: boolean;
  apply: (item: ShopItem) => Promise<boolean>;
};
export function FurnishRoom({ home, winter, dark, inventory, items, balance, busy, apply }: Props) {
  const { t, tr, lang } = useT();
  const [id, pick] = useState<string>();
  const options = items
    .filter(
      (it): it is ShopItem & { slug: Furniture } => isFurniture(it.slug) && ['DECOR', 'FURNITURE'].includes(it.slot),
    )
    .sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));
  const item = options.find((it) => it.id === id);
  if (!options.length) return null;
  const name = (it: ShopItem) =>
    it.slug === 'sofa'
      ? { ru: 'Диван', uk: 'Диван', en: 'Sofa' }[lang]
      : it.slug === 'rug-red'
        ? { ru: 'Ковёр', uk: 'Килим', en: 'Rug' }[lang]
        : tr(it.name);
  const amount = options.filter((it) => it.equipped).length;
  const close = () => {
    if (!busy) pick(undefined);
  };
  const enough = item && (item.owned || item.price <= balance);
  return (
    <section className="furnish" aria-label={t('house_edit')}>
      <div className="flex items-center justify-between gap-2 px-4">
        <h3 className="text-[19px] font-black">{t('house_edit')}</h3>
        <span className="muted text-xs font-extrabold">
          {t('house_placed')} · {amount}/{options.length}
        </span>
      </div>
      <div className="furnish-list">
        {options.map((it) => (
          <button
            type="button"
            key={it.id}
            data-furnish={it.slug}
            data-equipped={it.equipped}
            disabled={busy}
            onClick={() => pick(it.id)}
          >
            <span className="furnish-photo">
              <Picture id={it.slug} />
            </span>
            <strong>{name(it)}</strong>
            <span className="furnish-cost">
              {it.owned ? (
                <>
                  <Icon name="check" size={14} />
                  {it.equipped ? t('house_placed') : t('shop_owned')}
                </>
              ) : (
                <>
                  <Art name="coin" size={17} />
                  {num(it.price)}
                </>
              )}
            </span>
          </button>
        ))}
      </div>
      <p className="muted px-4 text-[13px] font-semibold">{t('house_pack')}</p>
      <Sheet
        open={!!item}
        onClose={close}
        label={item ? name(item) : t('house_edit')}
        footer={
          item && (
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost shrink-0" disabled={busy} onClick={close}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary min-w-0 flex-1 px-2 text-sm"
                disabled={busy || !enough}
                data-furnish-confirm
                onClick={async () => {
                  if (await apply(item)) pick(undefined);
                }}
              >
                {item.equipped ? t('shop_remove') : item.owned ? t('shop_place') : t('house_furnish')}
              </button>
            </div>
          )
        }
      >
        {item && (
          <div className="px-4 pb-2 text-center">
            <div className="housing-preview">
              <RoomCanvas
                home={home}
                winter={winter}
                dark={dark}
                items={item.equipped ? inventory.filter((k) => k !== item.slug) : [...inventory, item.slug]}
              />
            </div>
            <h3 className="text-xl font-black">{name(item)}</h3>
            <p className="muted mt-1 text-sm font-bold">
              {effects[item.slug][lang === 'ru' ? 0 : lang === 'uk' ? 1 : 2]}
            </p>
            {!item.owned && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm font-extrabold">
                <span className="flex items-center gap-1">
                  <Art name="coin" size={20} />
                  {num(item.price)}
                </span>
                <span>
                  {enough
                    ? t('house_after', { n: num(balance - item.price) })
                    : t('housing_need', { n: num(item.price - balance) })}
                </span>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </section>
  );
}
