/**
 * Гардероб (макет «Цільовий візуал», екран 03): угорі — примірочна з Бобеком у поточному образі або в примірці
 * (resolveLook / tryOn, ADR-005; примірка нічого не зберігає), вкладки «Нагороди» / «Магазин»,
 * картки костюмів зі сценою, описом, умовою отримання і кнопкою «Приміряти».
 * Купівля й одягання — лише через сервер. У режимі «Домик» (?house=1) — меблі, декор і сувеніри.
 * «Магазин» гардероба (2026-11-02, docs/OUTFITS.md): замість речей поштучно — готові образи за рівнями Osiedle / Starówka / Wawel (польські місця
 * за зростанням: на щодень, яскраві, найкрутіші), цілісні костюми там само, нижче — рамки профілю.
 */
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from '../lib/motion';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useGoBack } from '../lib/back';
import { useSwipe, useTabSwipe } from '../lib/swipe';
import { useT, type TKey } from '../i18n';
import { ApiError, api } from '../lib/api';
import { useRefreshAll, useShop } from '../lib/queries';
import type { ShopItem } from '../lib/types';
import { sfx } from '../lib/audio';
import { haptic } from '../lib/telegram';
import { BeaverLook } from '../components/Beaver';
import { BeaverPart } from '../components/BeaverPart';
import { ITEM_PICTO, PictoTile } from '../components/pictograms/Pictogram';
import { WEAR_SLOTS } from '../components/ItemPreview';
import { Icon } from '../components/Icon';
import { Art } from '../components/GameArt';
import { ErrorState, ScreenSkeleton, cx, useBackButton, useToast } from '../components/ui';
import { costumeAsset, costumeScene, itemIcon, travellerScene } from '../lib/assets';
import { resolveLook, toLookItemId, tryOn, unequip } from '@polski-go/shared';
import { outfitLook, isVisualPending, shopVisualStatus, useWear } from '../lib/look';

const WARDROBE_SLOTS = ['JACKET', 'BACKPACK', 'SHOES', 'ACCESSORY', 'HAT', 'GLASSES', 'SCARF', 'COSTUME'];
const HOUSE_SLOTS = ['FURNITURE', 'DECOR', 'SOUVENIR'];
/** Рівні готових образів: польська назва місця і підпис мовою інтерфейсу. «common» (стартовий образ) показується в першому рівні. */
const TIERS = [
  { rarity: 'rare', pl: 'Osiedle', d: 'look_tier_rare_d' },
  { rarity: 'epic', pl: 'Starówka', d: 'look_tier_epic_d' },
  { rarity: 'legendary', pl: 'Wawel', d: 'look_tier_legendary_d' },
] as const;
const TIER_RANK: Record<string, number> = { common: 0, rare: 0, epic: 1, legendary: 2 };
const isLook = (i: ShopItem) => i.slot === 'OUTFIT' || (i.slot === 'COSTUME' && !i.rewardOnly);

/** Лінійні іконки категорій. */
const SLOT_GLYPH: Record<string, ReactNode> = {
  JACKET: <path d="M8 4l4 2 4-2 4 3-2 4h-2v9H8v-9H6L4 7z" />,
  BACKPACK: <><path d="M7 9a5 5 0 0 1 10 0v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" /><path d="M10 4h4M9 14h6" /></>,
  SHOES: <path d="M3 15c0-3 1-6 3-6l3 3 5 2 5 1c1 0 2 1 2 2v1H3z" />,
  ACCESSORY: <><circle cx="7" cy="12" r="3.2" /><circle cx="17" cy="12" r="3.2" /><path d="M10.2 12h3.6M3 11l1-2M21 11l-1-2" /></>,
  HAT: <><path d="M5 15c0-5 3-9 7-9s7 4 7 9" /><path d="M3 15h18v2H3z" /></>,
  GLASSES: <><circle cx="7" cy="13" r="3.2" /><circle cx="17" cy="13" r="3.2" /><path d="M10.2 13h3.6M3.8 12L3 9M20.2 12l.8-3" /></>,
  SCARF: <path d="M5 7c4 3 10 3 14 0v3c-4 3-10 3-14 0zM14 11v9l3-1v-8" />,
  COSTUME: <path d="M12 3l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.6 9.1l5.8-.8z" />,
  FURNITURE: <path d="M4 18v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6M4 15h16M6 18v2M18 18v2M7 10V7a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3" />,
  DECOR: <path d="M12 20v-7M12 13c-4 0-6-3-6-7 4 0 6 3 6 7zm0 0c4 0 6-3 6-7-4 0-6 3-6 7zM8 20h8" />,
  SOUVENIR: <><rect x="4" y="9" width="16" height="11" rx="2" /><path d="M12 9v11M4 13h16M12 9c-2-4-6-4-6-1s6 1 6 1 6 2 6-1-4-3-6 1" /></>,
};

function SlotIcon({ slot }: { slot: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {SLOT_GLYPH[slot]}
    </svg>
  );
}

/** Примірочна: арка з теплим світлом, рослини, вішак з одягом, капелюх, дзеркало, подіум. */
function DressingRoom() {
  return (
    <svg viewBox="0 0 390 300" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="dr-glow" cx="0.5" cy="0.45" r="0.55"><stop offset="0" stopColor="#3D6FB8" /><stop offset="0.6" stopColor="#173661" /><stop offset="1" stopColor="#0A1C36" /></radialGradient>
        <linearGradient id="dr-arch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5C8FD6" stopOpacity="0.9" /><stop offset="1" stopColor="#1E3F70" stopOpacity="0.2" /></linearGradient>
        <radialGradient id="dr-ped" cx="0.5" cy="0.3" r="0.7"><stop offset="0" stopColor="#3B5C86" /><stop offset="1" stopColor="#13253F" /></radialGradient>
        <linearGradient id="dr-spot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFF4D6" stopOpacity="0.35" /><stop offset="1" stopColor="#FFF4D6" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="390" height="300" fill="url(#dr-glow)" />
      {/* пол: рисуется ДО подиума — раньше лежал поверх и срезал нижнюю часть подиума ровной чертой (скриншоты владельца 2026-11-07) */}
      <rect x="0" y="262" width="390" height="38" fill="#0A1A30" />
      {/* арка */}
      <path d="M118 236 V108 a77 77 0 0 1 154 0 V236 Z" fill="url(#dr-arch)" stroke="#6E9AD8" strokeOpacity="0.5" strokeWidth="3" />
      <path d="M136 236 V112 a59 59 0 0 1 118 0 V236" fill="none" stroke="#9CC4FF" strokeOpacity="0.25" strokeWidth="2" />
      {/* дзеркало зліва */}
      <rect x="18" y="72" width="54" height="120" rx="27" fill="#20406B" stroke="#C9A24A" strokeWidth="5" />
      <path d="M30 98 L46 84 M30 120 L58 94" stroke="#9CC4FF" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      {/* рослина */}
      <path d="M86 232 h28 l-4 -26 h-20 z" fill="#C9A24A" stroke="#7A5A22" strokeWidth="2" />
      {[[-14, -36], [0, -48], [14, -36], [-8, -58], [8, -60]].map(([dx, dy], i) => (
        <ellipse key={i} cx={100 + dx} cy={206 + dy / 1.4} rx="8" ry="16" fill={i % 2 ? '#2F9A55' : '#3DB565'} transform={`rotate(${dx * 2} ${100 + dx} ${206 + dy / 1.4})`} />
      ))}
      {/* вішак з одягом справа */}
      <path d="M300 64 H376 M306 64 V232 M370 64 V232" stroke="#C9A24A" strokeWidth="4" />
      {[['#E5383B', 316], ['#F4F7FA', 334], ['#3A7BD5', 352]].map(([c, x]) => (
        <g key={x as number}>
          <path d={`M${x} 64 v8`} stroke="#9AA3AD" strokeWidth="2" />
          <path d={`M${(x as number) - 10} 74 l10 -2 l10 2 l2 64 h-24 z`} fill={c as string} stroke="#0E2240" strokeWidth="1.6" />
        </g>
      ))}
      {/* капелюх на гачку */}
      <path d="M300 44 q18 -18 36 0 z" fill="#8A5A36" stroke="#0E2240" strokeWidth="1.6" />
      <rect x="294" y="42" width="48" height="5" rx="2.5" fill="#6E4428" />
      {/* світло й подіум */}
      <path d="M150 0 L240 0 L292 250 L98 250 Z" fill="url(#dr-spot)" />
      <ellipse cx="195" cy="256" rx="118" ry="26" fill="#0A1C36" opacity="0.7" />
      <ellipse cx="195" cy="246" rx="112" ry="22" fill="url(#dr-ped)" stroke="#6FB8FF" strokeWidth="3" style={{ filter: 'drop-shadow(0 0 10px rgba(54,185,255,0.75))' }} />
      <ellipse cx="195" cy="242" rx="96" ry="15" fill="#2C4A72" opacity="0.8" />
    </svg>
  );
}

function ItemArt({ item, size }: { item: ShopItem; size: number }) {
  if (item.slot === 'OUTFIT' && item.outfit) return <BeaverLook look={outfitLook(item)} size={size * 0.85} animate={false} />;
  // Костюм — цілісна живописна картинка (legacy-whole-look); без неї — лише значок предмета, не векторний бобер.
  if (item.slot === 'COSTUME') {
    const art = costumeAsset(item.assetKey);
    if (art) return <img src={art} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
  }
  if (WEAR_SLOTS.includes(item.slot)) {
    // Мальований значок речі (листи владельца 2026-10-29); без нього — векторний значок предмета.
    const icon = itemIcon(item.assetKey);
    if (icon) return <img src={icon} alt="" width={size} height={size} style={{ width: size, height: size, objectFit: 'contain' }} draggable={false} />;
    return <BeaverPart slot={item.slot} kind={item.assetKey} size={size} />;
  }
  return <PictoTile spec={ITEM_PICTO[item.assetKey] ?? null} size={size * 0.8} />;
}

/** Стартовий образ «Мандрівник»: не предмет магазину, а «без костюма». */
const TRAVELLER_ID = '__traveller';
const travellerItem = (name: string, equipped: boolean): ShopItem => ({
  id: TRAVELLER_ID, slug: 'traveller', slot: 'COSTUME', name: { uk: name, ru: name, en: name }, assetKey: 'costume-traveller', price: 0,
  rarity: 'common', isPremium: false, rewardOnly: false, city: null, unlock: null, owned: true, equipped, visualStatus: 'legacy-whole-look',
});

/**
 * Річ без живописного зображення (visualStatus pending/unknown): замість ціни й кнопки покупки — мітка.
 * Złotki за неї не беруться (сервер відповість 409 visual_pending); отримана річ лишається й надягається.
 */
function VisualSoon({ label }: { label: string }) {
  return (
    <span data-visual-status="pending" className="costume-card-cond">
      <Icon name="clock" size={13} strokeWidth={3} />
      <span className="line-clamp-2">{label}</span>
    </span>
  );
}
const costumeKey = (i: ShopItem) => (i.id === TRAVELLER_ID ? 'traveller' : i.assetKey.replace(/^costume-/, ''));

type Tab = 'rewards' | 'shop';
const TAB_ORDER: readonly Tab[] = ['rewards', 'shop'];

export default function ShopScreen() {
  const { t, tr } = useT();
  const [params, setParams] = useSearchParams();
  const houseMode = params.get('house') === '1';
  const nav = useNavigate();
  const goBack = useGoBack();
  const shop = useShop();
  const wear = useWear();
  const refresh = useRefreshAll();
  const toast = useToast();
  const tab: Tab = houseMode || params.get('tab') === 'shop' ? 'shop' : 'rewards';
  const slots = houseMode ? HOUSE_SLOTS : WARDROBE_SLOTS;
  const [slot, setSlot] = useState(slots[0]);
  // Вибрана річ — за id: після покупки картка бере свіжий стан із сервера (owned) і показує «Вдягнути».
  const fromProfile = useLocation().state?.tryOnId;
  const [pickedId, setPickedId] = useState<string | null>(() =>
    !houseMode && params.get('gift') === 'mikolaj' ? 'i_costume-mikolaj' : !houseMode && typeof fromProfile === 'string' ? fromProfile : null,
  );
  const [busy, setBusy] = useState(false);
  // Захист від подвійного натискання: стан busy оновлюється лише з наступним рендером.
  const lock = useRef(false);
  // «Назад» спершу скасовує примірку, а вже потім виходить з гардероба.
  useBackButton(useCallback(() => (pickedId ? setPickedId(null) : goBack()), [pickedId, goBack]));

  const all = shop.data?.items ?? [];
  const equippedCostume = all.find((i) => i.slot === 'COSTUME' && i.equipped) ?? null;
  // «Мандрівник» — це стартовий образ Podróżnik (худі й рюкзак), а не «будь-що без костюма»: інакше з надітим образом із кепкою й окулярами
  // він значився надітим, примірка малювала Бобека в кепці й окулярах, а «Вдягнути» не було (скарга власника 2026-11-07).
  const starter = useMemo(() => all.find((i) => i.slot === 'OUTFIT' && i.outfit?.starter) ?? null, [all]);
  const traveller = useMemo(() => travellerItem(t('wardrobe_traveller'), starter ? starter.equipped : !equippedCostume), [t, equippedCostume, starter]);
  // «Нагороди»: стартовий образ і костюми-нагороди великими картками, решта нагород — звичайними.
  const rewardCostumes = useMemo(() => [traveller, ...all.filter((i) => i.slot === 'COSTUME' && i.rewardOnly).sort((a, b) => Number(b.slug === 'costume-mikolaj') - Number(a.slug === 'costume-mikolaj'))], [all, traveller]);
  const otherRewards = useMemo(() => all.filter((i) => i.rewardOnly && i.slot !== 'COSTUME' && WARDROBE_SLOTS.includes(i.slot)), [all]);
  const items = useMemo(() => all.filter((i) => i.slot === slot && (houseMode || !i.rewardOnly)), [all, slot, houseMode]);
  // Готові образи: стартовий першим, далі за рівнем і ціною (порядок каталогу — при рівній ціні).
  const looks = useMemo(
    () => all.map((i, n) => ({ i, n })).filter(({ i }) => isLook(i)).sort((a, b) => (b.i.outfit?.starter ? 1 : 0) - (a.i.outfit?.starter ? 1 : 0) || TIER_RANK[a.i.rarity] - TIER_RANK[b.i.rarity] || a.i.price - b.i.price || a.n - b.n).map(({ i }) => i),
    [all],
  );
  const nameByAsset = useMemo(() => new Map(all.map((i) => [i.assetKey, tr(i.name)])), [all, tr]);
  /** Склад образу: «Червоне худі · Червона кепка · …» (худі — коли воно видно на картинці). */
  const pieces = (i: ShopItem) => [...(i.outfit?.hoodie ? ['hoodie-red'] : []), ...(i.outfit?.items ?? [])].map((k) => nameByAsset.get(k)).filter(Boolean).join(' · ');
  const picked = pickedId === TRAVELLER_ID ? traveller : all.find((i) => i.id === pickedId) ?? null;
  // Примірка (ядро образу, ADR-005): нічого не зберігає, запис — лише кнопкою «Вдягнути». Без вибору — поточний образ.
  // Уже вдягнена річ показується як є; «Мандрівник» — поточний образ без костюма.
  const preview = useMemo(
    () => (picked && picked.id !== TRAVELLER_ID && !picked.equipped && WEAR_SLOTS.includes(picked.slot) ? tryOn(wear, picked.assetKey, { mood: 'wave' }) : null),
    [wear, picked],
  );
  const stageLook = useMemo(() => {
    if (picked?.slot === 'OUTFIT' && picked.outfit) return outfitLook(picked, 'wave', !picked.equipped);
    if (picked?.id === TRAVELLER_ID) {
      // Стартового образа нет среди готовых картинок: в позе «cheer» это крупный план по пояс (парит над подиумом), поэтому — поза во весь рост «wave».
      if (starter) return outfitLook(starter, 'wave', !starter.equipped);
      // Старий сервер без стартового образу в каталозі: «без костюма».
      const eq = equippedCostume ? unequip(wear, equippedCostume.assetKey).equipment : wear;
      return resolveLook(null, eq, { mood: 'cheer', preview: true });
    }
    return preview ? preview.after : resolveLook(null, wear, { mood: 'wave' });
  }, [wear, picked, preview, equippedCostume, starter]);
  // Що зніме підтвердження (вирішує те саме правило equip(), що й сервер): назви з каталогу.
  const nameByLook = useMemo(() => new Map(all.map((i) => [toLookItemId(i.assetKey), tr(i.name)])), [all, tr]);
  // «Мандрівник» знімає все, що надіто поверх стартового образу (кепку, окуляри, костюм…).
  const travellerRemoves = starter ? Object.values(wear).filter((k): k is string => !!k && !(starter.outfit?.items ?? []).includes(k)).map((k) => nameByAsset.get(k)) : equippedCostume ? [nameByLook.get(toLookItemId(equippedCostume.assetKey))] : [];
  const willRemove = (picked?.id === TRAVELLER_ID ? travellerRemoves : (preview?.removed ?? []).map((id) => nameByLook.get(id)))
    .filter((n): n is string => !!n);
  // Чому обраної речі не видно на Бобеку: «візуал готується» або «під костюмом не видно».
  const hiddenReason = preview && !preview.candidateVisible
    ? preview.candidateReason === 'covered-by-whole-look' ? t('look_hidden_by_costume')
      : preview.candidateReason === 'no-variant' ? t('look_no_variant')
      : t('look_visual_pending')
    : null;

  const stage = useRef<HTMLDivElement>(null);
  const pick = (i: ShopItem | null) => {
    haptic.select();
    if (i) {
      sfx.tap();
      if (stage.current && stage.current.getBoundingClientRect().top < 0) {
        stage.current.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
    setPickedId(i?.id ?? null);
  };
  const stepList = tab === 'rewards' ? [...rewardCostumes, ...otherRewards] : houseMode ? items : looks;
  const reduce = useReducedMotion();
  const dragX = useMotionValue(0);
  const settle = (from = 0) => {
    dragX.stop();
    if (reduce) return dragX.set(0);
    if (from) dragX.set(from);
    void animate(dragX, 0, { type: 'spring', stiffness: 340, damping: 30, velocity: 0 });
  };
  const step = (d: number) => {
    if (!stepList.length) return;
    const idx = picked ? stepList.findIndex((i) => i.id === picked.id) : stepList.findIndex((i) => i.equipped);
    const next = idx < 0 ? (d > 0 ? 0 : stepList.length - 1) : (idx + d + stepList.length) % stepList.length;
    pick(stepList[next]);
    settle(d * 54);
  };
  const setTab = (next: Tab) => {
    haptic.select();
    setPickedId(null);
    setParams(next === 'shop' ? { tab: 'shop' } : {}, { replace: true });
  };
  // Свайпи: по екрану — вкладки «Нагороди» / «Магазин» (у режимі дому вкладок немає), по примірочній — сусідня річ.
  const swipeTabs = useTabSwipe(houseMode ? [] : TAB_ORDER, tab, setTab);
  const swipeStage = useSwipe({
    onLeft: () => step(1),
    onRight: () => step(-1),
    onDrag: (dx) => {
      if (reduce) return;
      dragX.stop();
      dragX.set(46 * Math.tanh(dx / 105));
    },
    onRelease: () => settle(),
  });

  /** Запит до сервера. Після покупки картка лишається відкритою (тепер «Вдягнути»), після вдягання — закривається. */
  const act = async (fn: () => Promise<unknown>, okText: string, keepPicked = false) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      sfx.coin();
      haptic.success();
      toast(okText, '✨');
      await refresh();
      if (!keepPicked) setPickedId(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'visual_pending') {
        toast(t('err_visual_pending'), '⚠️');
        void shop.refetch();
      } else toast(t('toast_error', { msg: (e as Error).message }), '⚠️');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const unlockText = (i: ShopItem) =>
    i.unlock ? t(`unlock_${i.unlock.kind}` as TKey, { title: tr(i.unlock.title) }) : i.isPremium ? t('unlock_premium') : t('shop_reward_only');

  if (shop.isLoading) return <ScreenSkeleton />;
  if (shop.error) return <ErrorState error={shop.error} onRetry={() => shop.refetch()} />;
  const balance = shop.data!.balance;
  const wearable = picked ? WEAR_SLOTS.includes(picked.slot) || picked.slot === 'OUTFIT' : true;

  const costumeCard = (i: ShopItem, n: number) => {
    const key = costumeKey(i);
    const art = i.id === TRAVELLER_ID ? travellerScene() : costumeScene(i.assetKey);
    const cutout = art ? null : costumeAsset(i.assetKey);
    const selected = picked?.id === i.id;
    const soon = isVisualPending(shopVisualStatus(i));
    const status =
      i.id === TRAVELLER_ID ? t('unlock_starter')
      : i.owned ? t('wardrobe_owned')
      : i.rewardOnly || (i.isPremium && !shop.data!.premium && !soon) ? unlockText(i)
      : null;
    return (
      <motion.article
        key={i.id}
        data-reward={i.rewardOnly ? i.slug : undefined}
        data-outfit={i.rewardOnly ? undefined : i.slug}
        data-outfit-state={i.equipped ? 'wearing' : i.owned ? 'owned' : 'buyable'}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(n, 6) * 0.04, duration: 0.25 }}
        className={cx('costume-card flex flex-col', selected && 'is-selected', i.equipped && 'is-equipped')}
      >
        {/* Без сцены картки (скини, оновлені костюми 2026-11-04) — сам Бобек на всю висоту кадру на фоні рідкості, як у картці готового образу. */}
        <div className={cx('costume-card-art', !art && cutout && `look-card-art is-${i.rarity}`)}>
          {art ? (
            <img src={art} alt="" loading="lazy" decoding="async" draggable={false} />
          ) : cutout ? (
            <img src={cutout} alt="" loading="lazy" decoding="async" draggable={false} className="costume-card-cutout" />
          ) : (
            <span className="grid h-full place-items-center"><ItemArt item={i} size={110} /></span>
          )}
          {i.equipped && <span className="costume-card-badge"><Icon name="check" size={14} strokeWidth={3.4} /> {t('shop_wearing')}</span>}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-3 pt-2.5">
          <h3 className="hyphens-auto break-words text-[15px] font-black leading-tight">
            {i.slug === 'costume-skater' ? tr(i.name).replace('Skate', 'Skate\u00ad') : tr(i.name)}
          </h3>
          <p className="muted line-clamp-2 text-[12px] font-bold leading-snug">{t(`costume_desc_${key}` as TKey)}</p>
          <div className="mt-auto flex min-h-[30px] flex-wrap items-center gap-1.5 pt-1">
            {soon && <VisualSoon label={t('look_visual_pending')} />}
            {status ? (
              <span className={cx('costume-card-cond', i.owned && 'is-owned')}>
                {i.owned ? <Icon name="check" size={13} strokeWidth={3.2} /> : <Art name={i.unlock?.kind === 'mission' ? 'scroll' : i.unlock?.kind === 'city' ? 'passport' : i.isPremium ? 'crown' : 'medal-gold'} size={18} />}
                <span className="line-clamp-3">{status}</span>
              </span>
            ) : !soon ? (
              <span className="costume-card-cond"><Art name="coin" size={18} /> {i.price}</span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => pick(selected ? null : i)}
            aria-pressed={selected}
            className={cx('btn mt-1 !min-h-[40px] w-full !rounded-xl !px-2 text-[14px]', selected ? 'btn-primary' : 'btn-outline')}
          >
            {t('wardrobe_try')}
          </button>
        </div>
      </motion.article>
    );
  };

  /** Картка готового образу: Бобек у ньому, польська назва, склад, ціна або «є» / «стартовий», кнопка «Приміряти». */
  const outfitCard = (i: ShopItem, n: number) => {
    const selected = picked?.id === i.id;
    return (
      <motion.article
        key={i.id}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(n, 6) * 0.04, duration: 0.25 }}
        className={cx('costume-card flex flex-col', selected && 'is-selected', i.equipped && 'is-equipped')}
        data-outfit={i.slug}
        data-outfit-state={i.equipped ? 'wearing' : i.owned ? 'owned' : 'buyable'}
      >
        <div className={cx('costume-card-art look-card-art', `is-${i.rarity}`)}>
          <span className="absolute inset-x-0 bottom-0 flex justify-center"><BeaverLook look={outfitLook(i)} size={104} animate={false} lazy={n > 3} /></span>
          {i.equipped && <span className="costume-card-badge"><Icon name="check" size={14} strokeWidth={3.4} /> {t('shop_wearing')}</span>}
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-3 pt-2.5">
          <h3 lang="pl" className="hyphens-auto break-words text-[15px] font-black leading-tight">{tr(i.name)}</h3>
          <p className="muted line-clamp-3 text-[12px] font-bold leading-snug">{pieces(i)}</p>
          <div className="mt-auto flex min-h-[30px] flex-wrap items-center gap-1.5 pt-1">
            {i.outfit?.starter ? (
              <span className="costume-card-cond is-owned"><Icon name="check" size={13} strokeWidth={3.2} /> {t('look_starter')}</span>
            ) : i.owned ? (
              <span className="costume-card-cond is-owned"><Icon name="check" size={13} strokeWidth={3.2} /> {t('wardrobe_owned')}</span>
            ) : (
              <span className="costume-card-cond" data-outfit-price><Art name="coin" size={18} /> {i.price}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => pick(selected ? null : i)}
            aria-pressed={selected}
            className={cx('btn mt-1 !min-h-[40px] w-full !rounded-xl !px-2 text-[14px]', selected ? 'btn-primary' : 'btn-outline')}
          >
            {t('wardrobe_try')}
          </button>
        </div>
      </motion.article>
    );
  };

  const itemCard = (i: ShopItem, n: number) => {
    const color = i.equipped ? 'var(--color-brand)' : `var(--rarity-${i.rarity}, var(--rarity-common))`;
    const selected = picked?.id === i.id;
    const soon = isVisualPending(shopVisualStatus(i));
    return (
      <motion.button
        key={i.id}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: Math.min(n, 6) * 0.04, duration: 0.25 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => pick(selected ? null : i)}
        aria-pressed={selected}
        className={cx('item-card relative flex flex-col items-center gap-1.5 px-2 pb-3 pt-3', `is-${i.rarity}`, i.equipped && 'is-equipped', selected && 'is-selected')}
        style={{ ['--item-color' as string]: color }}
      >
        {i.isPremium && <span className="absolute right-2 top-2"><Art name="crown" size={24} /></span>}
        {i.rewardOnly && !i.owned && <span className="absolute right-2 top-2"><Art name="medal-gold" size={26} /></span>}
        <span className="item-rarity absolute left-2 top-2 rounded-full px-1.5 py-px text-[10.5px] font-black uppercase tracking-wide">{t(`rarity_${i.rarity}` as TKey)}</span>
        <span className="mt-3 grid h-[112px] w-full place-items-center">
          <span className="drop-shadow-[0_8px_8px_rgba(0,0,0,0.45)]">
            <ItemArt item={i} size={104} />
          </span>
        </span>
        <span className="line-clamp-2 min-h-[38px] text-center text-[15px] font-black leading-tight">{tr(i.name)}</span>
        {soon && <VisualSoon label={t('look_visual_pending')} />}
        {i.owned ? (
          <span className={cx('grid h-8 min-w-[40px] place-items-center rounded-lg px-2', i.equipped ? 'item-equipped' : 'border border-brand/60 text-brand')}>
            {i.equipped ? <Icon name="check" size={20} strokeWidth={3.2} /> : <span className="text-[12px] font-black">{t('shop_owned')}</span>}
          </span>
        ) : i.rewardOnly ? (
          <span className="line-clamp-2 px-1 text-center text-[11.5px] font-black leading-tight text-grape">{unlockText(i)}</span>
        ) : soon ? null : (
          <span className="item-price flex items-center gap-1.5 rounded-full px-4 py-1 text-[17px] font-black"><Art name="coin" size={22} /> {i.price}</span>
        )}
      </motion.button>
    );
  };

  const isTraveller = picked?.id === TRAVELLER_ID;
  const pickedSoon = !!picked && isVisualPending(shopVisualStatus(picked));
  /** Головна дія вибраної речі (одна кнопка на всю ширину панелі) або null, коли дії немає. */
  const primary: ReactNode = !picked ? null : isTraveller ? (
    <button
      className="btn btn-green min-h-[46px] w-full px-4"
      disabled={busy || traveller.equipped || (!starter && !equippedCostume)}
      onClick={() =>
        starter
          ? act(() => api('/inventory/equip', { body: { itemId: starter.id, equipped: true } }), t('toast_saved'))
          : equippedCostume && act(() => api('/inventory/equip', { body: { itemId: equippedCostume.id, equipped: false } }), t('toast_saved'))
      }
    >
      {traveller.equipped ? t('shop_wearing') : equippedCostume ? t('wardrobe_take_off') : t('shop_equip')}
    </button>
  ) : picked.owned ? (
    <button className="btn btn-green min-h-[46px] w-full px-4" disabled={busy} onClick={() => act(() => api('/inventory/equip', { body: { itemId: picked.id, equipped: !picked.equipped } }), t('toast_saved'))}>
      {picked.equipped ? (wearable ? t('shop_unequip') : t('shop_remove')) : wearable ? t('shop_equip') : t('shop_place')}
    </button>
  ) : picked.rewardOnly ? (
    picked.unlock?.kind === 'mission' && picked.unlock.slug ? (
      <button className="btn btn-sky min-h-[46px] w-full px-4" onClick={() => nav(`/life/${picked.unlock!.slug}`)}>{t('wardrobe_go_mission')}</button>
    ) : null
  ) : pickedSoon ? null : picked.isPremium && !shop.data!.premium ? (
    <button className="btn btn-xp min-h-[46px] w-full px-4" onClick={() => nav('/premium')}>{t('shop_premium_only')}</button>
  ) : (
    <button className="btn btn-primary min-h-[46px] w-full px-4" disabled={busy || balance < picked.price} onClick={() => act(() => api('/shop/buy', { body: { itemId: picked.id } }), t('shop_bought'), true)}>
      {balance < picked.price ? t('shop_no_money') : <><Art name="coin" size={20} /> {picked.price}</>}
    </button>
  );
  return (
    <div ref={swipeTabs.ref} className="pb-56" data-tab-swipe="shop">
      {/* Заголовок */}
      <div className="relative z-10 flex items-center gap-3 px-4 pt-3">
        <h1 className="flex-1 text-[34px] font-black leading-none">{houseMode ? t('house_edit') : t('shop_title')}</h1>
        <span className="hud-pill !h-11 !px-4 !text-[18px]"><Art name="coin" size={26} /> {balance}</span>
      </div>

      {/* Примірочна: той самий Бобек, що й на інших екранах; примірка позначена data-look-preview="true" */}
      {!houseMode && (
        <div ref={stepList.length > 1 ? swipeStage : undefined} className="wardrobe-stage relative mx-4 mt-3 overflow-hidden" data-stage-swipe>
          <div ref={stage} className="absolute inset-0">
            <DressingRoom />
            <div className="wardrobe-actor">
              <motion.div className="relative h-full" style={{ x: dragX }}>
                <BeaverLook look={stageLook} size={240} />
              </motion.div>
            </div>
          </div>
          <div className="wardrobe-stage-shade" />
          {stepList.length > 1 && (
            <>
              <button onClick={() => step(-1)} aria-label={t('shop_prev')} className="glass-card absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center !rounded-full text-white active:scale-90"><Icon name="chevron-right" size={22} className="rotate-180" /></button>
              <button onClick={() => step(1)} aria-label={t('shop_next')} className="glass-card absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center !rounded-full text-white active:scale-90"><Icon name="chevron-right" size={22} /></button>
            </>
          )}
          {picked && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} data-try-caption className="glass-card absolute bottom-1.5 left-1/2 w-[91%] -translate-x-1/2 px-3 py-1 text-center text-white">
              <div className="truncate text-[12px] font-black">{picked.equipped ? t('shop_wearing') : t('shop_trying')}: {tr(picked.name)}</div>
              {!picked.equipped && (
                <div data-try-note={hiddenReason ? 'hidden' : 'hint'} className="truncate text-[10.5px] font-bold opacity-85">{hiddenReason ?? t('wardrobe_try_hint')}</div>
              )}
            </motion.div>
          )}
        </div>
      )}

      {/* Вкладки «Нагороди» / «Магазин» */}
      {!houseMode && (
        <div role="tablist" className="segmented mx-4 mt-4">
          {(['rewards', 'shop'] as Tab[]).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => tab !== k && setTab(k)} className={cx('segmented-item', tab === k && 'is-active')}>
              {t(k === 'rewards' ? 'wardrobe_tab_rewards' : 'wardrobe_tab_shop')}
            </button>
          ))}
        </div>
      )}

      <div key={tab} className={swipeTabs.enter}>
      {tab === 'rewards' ? (
        <>
          <h2 className="mx-4 mt-5 text-[20px] font-black">{t('wardrobe_costumes')}</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 px-4">{rewardCostumes.map(costumeCard)}</div>
          {otherRewards.length > 0 && (
            <>
              <h2 className="mx-4 mt-6 text-[20px] font-black">{t('wardrobe_other_rewards')}</h2>
              <div className="mt-3 grid grid-cols-2 gap-3 px-4">{otherRewards.map(itemCard)}</div>
            </>
          )}
        </>
      ) : houseMode ? (
        <>
          {/* Категорії */}
          <div className="no-scrollbar relative z-10 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 pt-1">
            {slots.map((s) => (
              <button
                key={s}
                onClick={() => { haptic.select(); setSlot(s); setPickedId(null); }}
                aria-pressed={s === slot}
                className={cx('chip-tab', s === slot && 'is-active')}
              >
                <SlotIcon slot={s} /> {t(`slot_${s}` as TKey)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 px-4">{items.map((i, n) => (i.slot === 'COSTUME' ? costumeCard(i, n) : itemCard(i, n)))}</div>
        </>
      ) : (
        <div data-looks>
          <p className="muted mx-4 mt-4 text-[13px] font-bold leading-snug">{t('wardrobe_looks_d')}</p>
          {TIERS.map((tier) => {
            const list = looks.filter((i) => !i.retired && (TIER_RANK[i.rarity] ?? 0) === TIER_RANK[tier.rarity]);
            if (!list.length) return null;
            return (
              <section key={tier.rarity} data-tier={tier.rarity} className="mt-5">
                <h2 className="mx-4 flex flex-wrap items-baseline gap-x-2 text-[22px] font-black leading-tight">
                  <span lang="pl" style={{ color: `var(--rarity-${tier.rarity})` }}>{tier.pl}</span>
                  <span className="muted text-[14px] font-black">{t(tier.d)}</span>
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3 px-4">{list.map((i, n) => (i.slot === 'OUTFIT' ? outfitCard(i, n) : costumeCard(i, n)))}</div>
              </section>
            );
          })}
          {looks.some((i) => i.retired) && (
            // Архив (2026-11-30, магазин 6 × 3): снятое с продажи остаётся у купивших и надевается.
            <section data-tier="archive" className="mt-6">
              <h2 className="mx-4 text-[20px] font-black leading-tight">{t('wardrobe_archive_title')}</h2>
              <p className="muted mx-4 mt-1 text-[13px] font-bold leading-snug">{t('wardrobe_archive_d')}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 px-4">{looks.filter((i) => i.retired).map((i, n) => (i.slot === 'OUTFIT' ? outfitCard(i, n) : costumeCard(i, n)))}</div>
            </section>
          )}
        </div>
      )}
      </div>
      <div className="mx-4 mt-5 flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-elev p-3.5">
        <span className="info-dot grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 text-lg font-black">i</span>
        <span className="muted text-[13px] font-bold leading-snug">{t('shop_earn_hint')}</span>
      </div>

      {/* Панель дії для вибраного предмета: у два рядки (річ і «×», нижче кнопка на всю ширину): на 320 px в один рядок назва обрізалась під кнопкою */}
      <AnimatePresence>
        {picked && (
          <motion.div initial={{ y: 160 }} animate={{ y: 0 }} exit={{ y: 160 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }} className="safe-bottom fixed inset-x-0 bottom-0 z-40 mx-auto max-w-xl px-3" data-no-swipe>
            <div className="action-sheet rounded-[22px] p-3">
              <div className="flex items-start gap-3">
                <span className="action-sheet-art grid h-14 w-14 shrink-0 place-items-center rounded-2xl">
                  {isTraveller ? <BeaverLook look={stageLook} size={50} animate={false} /> : <ItemArt item={picked} size={50} />}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="line-clamp-2 text-[15px] font-black leading-tight">{tr(picked.name)}</div>
                  <div className="line-clamp-2 text-[11px] font-black" style={{ color: `var(--rarity-${picked.rarity}, var(--rarity-common))` }}>
                    {!picked.owned && (picked.rewardOnly || (picked.isPremium && !pickedSoon)) ? unlockText(picked) : `${t(`rarity_${picked.rarity}` as TKey)}${picked.city ? ` · ${tr(picked.city.name)}` : ''}`}
                  </div>
                  {pickedSoon && <div className="mt-0.5"><VisualSoon label={t('look_visual_pending')} /></div>}
                  {!picked.equipped && willRemove.length > 0 && (
                    <div data-will-remove className="muted line-clamp-2 text-[11px] font-bold leading-tight">{t('wardrobe_will_remove', { items: willRemove.join(', ') })}</div>
                  )}
                </div>
                <button onClick={() => pick(null)} aria-label={t('shop_cancel_try')} className="-mr-1 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--text-muted)]"><Icon name="x" size={20} /></button>
              </div>
              {primary && <div className="mt-2.5 flex">{primary}</div>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
