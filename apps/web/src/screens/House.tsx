import { FurnishRoom } from '../components/FurnishRoom';
import { thoughts } from '../lib/room/thoughts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useReducedMotion } from '../lib/motion';
import { type RoomObject, objectAt } from '../lib/room/objects';
import { travelMs } from '../lib/routine';
import { useRoutine } from '../lib/useRoutine';
import { RoomWords } from '../components/RoomWords';
import RoomCanvas from '../components/RoomCanvas';
import { useT, type TKey } from '../i18n';
import { ApiError, api } from '../lib/api';
import { sfx } from '../lib/audio';
import { HOMES, houseQuery, num, type HouseScene, type HouseState } from '../lib/house';
import { haptic } from '../lib/telegram';
import { useMe, useRefreshAll, useShop } from '../lib/queries';
import type { ShopItem } from '../lib/types';
import { Art } from '../components/GameArt';
import { Icon } from '../components/Icon';
import { ErrorState, Progress, ScreenHeader, ScreenSkeleton, Sheet, cx, useToast } from '../components/ui';

const labels: Record<HouseScene, TKey> = {
  water: 'house_water',
  lounge: 'house_lounge',
  plan: 'house_plan',
  read: 'house_scene_read',
  game: 'house_game',
  window: 'house_window',
  sport: 'house_sport',
  meal: 'house_meal',
  bricks: 'house_bricks',
  tea: 'house_scene_tea',
  tree: 'house_tree',
  work: 'house_scene_work',
  sleep: 'house_scene_sleep',
};
const phrases: Record<HouseScene, string> = {
  water: 'Podlewam kwiaty.',
  lounge: 'Odpoczywam na kanapie.',
  plan: 'Planuję podróż.',
  read: 'Czytam książkę.',
  game: 'Gram na komputerze.',
  window: 'Patrzę przez okno.',
  sport: 'Ćwiczę!',
  meal: 'Jem pierogi.',
  bricks: 'Buduję zamek z klocków.',
  tea: 'Piję herbatę.',
  tree: 'Ubieram choinkę.',
  work: 'Pracuję.',
  sleep: 'Dobranoc!',
};
const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 5);

export default function HouseScreen() {
  const { t, tr, lang } = useT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshAll();
  const me = useMe().data;
  const shop = useShop();
  const house = useQuery(houseQuery);
  const [confirm, setConfirm] = useState<ShopItem | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [reaction, react] = useState(0);
  const [word, setWord] = useState<RoomObject>();
  const reduced = useReducedMotion();

  const roomRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const balance = shop.data?.balance ?? 0;
  const st: HouseState | undefined = house.data;
  const homes = (shop.data?.items ?? []).filter((i) => i.slot === 'HOUSING');
  const current = homes.find((h) => h.equipped) ?? homes.find((h) => h.slug === me?.outfit.home) ?? homes[0];
  const currentHome = current ? HOMES[current.slug] : undefined;
  const routine = useRoutine(
    current && me ? me.id : '',
    current?.slug ?? me?.outfit.home ?? 'housing-opole',
    st,
    me?.outfit.house,
  );
  useEffect(() => {
    if (!reaction) return;
    const timeout = setTimeout(() => react(0), 4200);
    return () => clearTimeout(timeout);
  }, [reaction]);
  useEffect(() => {
    react(0);
  }, [routine.scene, routine.moving]);
  useEffect(() => {
    setWord(undefined);
    react(0);
  }, [current?.slug]);
  if (!me || shop.isLoading) return <ScreenSkeleton />;
  if (shop.error) return <ErrorState error={shop.error} onRetry={() => shop.refetch()} />;
  const { scene, moving, needs, life, winter } = routine;
  const hour = new Date(routine.now).getHours();
  const dark = hour >= 19 || hour < 6;
  const meters = [
    ['house_energy', needs.energy, '#e99a2e'],
    ['house_fullness', needs.fullness, '#13ae8b'],
    ['house_joy', needs.joy, '#a476ed'],
  ] as const;

  /** Запрос к серверу; после ответа обновляем всё, что могло измениться (профиль, магазин, баланс, бонус). */
  const act = async (fn: () => Promise<unknown>, okText: string, move = false) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      sfx.coin();
      haptic.success();
      toast(okText, '🏠');
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['house'] })]);
      setConfirm(null);
      if (move) requestAnimationFrame(() => roomRef.current?.scrollIntoView({ block: 'start' }));
      return true;
    } catch (e) {
      toast(t('toast_error', { msg: e instanceof ApiError ? e.message : (e as Error).message }), '⚠️');
      void shop.refetch();
      void house.refetch();
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const choose = (h: ShopItem) =>
    act(() => api('/inventory/equip', { body: { itemId: h.id, equipped: true } }), t('housing_moved'), true);
  /** Покупка и сразу переезд: два запроса подряд, второй — обычный выбор купленного. */
  const buy = (h: ShopItem) =>
    act(
      async () => {
        await api('/shop/buy', { body: { itemId: h.id } });
        await api('/inventory/equip', { body: { itemId: h.id, equipped: true } });
      },
      t('housing_moved'),
      true,
    );
  const furnish = (item: ShopItem) =>
    act(
      async () => {
        if (!item.owned) await api('/shop/buy', { body: { itemId: item.id } });
        await api('/inventory/equip', { body: { itemId: item.id, equipped: !item.equipped } });
      },
      t('house_change'),
      true,
    );
  const claim = () => act(() => api('/house/bonus', { method: 'POST' }), t('house_bonus_got', { n: st?.bonus ?? 0 }));

  const left = Math.max(0, (st?.goalXp ?? me.today.goalXp) - (st?.xp ?? me.today.xp));

  return (
    <div className="pb-6">
      <ScreenHeader
        title={t('house_title')}
        subtitle={currentHome?.pl ?? t('house_title')}
        right={
          <span className="home-balance">
            <Art name="coin" size={23} />
            {num(balance)}
          </span>
        }
      />

      <section
        ref={roomRef}
        className="living-room mx-4"
        data-house-room={current?.slug}
        data-house-scene={scene}
        data-moving={moving}
      >
        <button
          type="button"
          className="living-picture"
          aria-label={t('house_tap')}
          onClick={(event) => {
            haptic.tap();
            const rect = event.currentTarget.getBoundingClientRect();
            const now = Date.now();
            const x = ((event.clientX - rect.left) * 500) / rect.width;
            const y = ((event.clientY - rect.top) * 480) / rect.height;
            setWord(
              event.detail
                ? objectAt(x, y, life, reduced ? life.start + travelMs(life) + 900 : now, winter)
                : undefined,
            );
            react(now);
          }}
        >
          {current && (
            <RoomCanvas home={current.slug} winter={winter} life={life} dark={dark} reaction={word ? 0 : reaction} />
          )}
          {reaction > 0 && (
            <>
              {word ? (
                <span
                  className="room-spot"
                  key={reaction}
                  aria-hidden
                  style={{ left: word.x / 5 + '%', top: word.y / 4.8 + '%' }}
                />
              ) : (
                !reduced && (
                  <span className="room-love" key={reaction} aria-hidden>
                    ♥
                  </span>
                )
              )}
              <span
                key={'word' + reaction}
                className={cx('room-phrase', word && word.y > 230 && 'room-phrase-top')}
                role="status"
              >
                <strong lang="pl">{word ? word.pl : moving ? 'Idę!' : phrases[scene]}</strong>
                {word ? word[lang] : moving ? t('house_say_walk') : t(`house_say_${scene}` as TKey)}
              </span>
            </>
          )}
          <span className="room-talk" aria-hidden>
            PL <Icon name="chat" size={16} />
          </span>
          <span className="room-clock">{clock(routine.now)}</span>
        </button>
        <div className="living-status">
          <div className="min-w-0">
            <span className="resident">
              <i />
              {me.profile.beaverName}
            </span>
            <strong>{moving ? t('house_walking') : t(labels[scene])}</strong>
          </div>
          <button
            type="button"
            data-homes-open
            onClick={() => {
              haptic.select();
              listRef.current?.scrollIntoView({ block: 'start' });
            }}
          >
            <Icon name="home" size={17} /> {t('house_homes_t')} <Icon name="chevron-right" size={15} />
          </button>
        </div>
        {life.motive && thoughts[life.motive]?.[lang] && (
          <div className="room-thought">
            <Icon name="chat" size={16} />
            {thoughts[life.motive][lang]}
          </div>
        )}
        <div className="need-meters">
          {meters.map(([key, value, color]) => (
            <div key={key} data-need={key}>
              <span>{t(key)}</span>
              <div
                role="meter"
                aria-label={t(key)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(value)}
              >
                <div style={{ width: value + '%', background: color }} />
              </div>
            </div>
          ))}
        </div>
      </section>
      <RoomWords items={me.outfit.house} key={me.id} user={me.id} winter={winter} word={word} />
      {current && (
        <FurnishRoom
          home={current.slug}
          winter={winter}
          dark={dark}
          inventory={me.outfit.house}
          items={shop.data?.items ?? []}
          balance={balance}
          busy={busy}
          apply={furnish}
        />
      )}
      {house.error && <ErrorState error={house.error} onRetry={() => house.refetch()} />}

      <div ref={listRef} className="housing-market mt-5 px-4">
        <h3 className="text-[19px] font-black leading-tight">{t('house_homes_t')}</h3>
        <p className="muted mb-3 text-sm font-semibold">{t('house_homes_d')}</p>
        <div className="grid gap-2.5" role="list">
          {[...homes]
            .sort((a, b) => a.price - b.price)
            .map((h) => {
              const home = HOMES[h.slug];
              const selected = h.equipped;
              const enough = balance >= h.price;
              return (
                <div
                  key={h.id}
                  role="listitem"
                  data-housing={h.slug}
                  data-state={selected ? 'selected' : h.owned ? 'owned' : enough ? 'buyable' : 'locked'}
                  className={cx('card flex min-w-0 gap-3 overflow-hidden p-2.5', selected && 'ring-2 ring-brand')}
                >
                  <div className="relative aspect-square w-[96px] shrink-0 self-start overflow-hidden rounded-xl min-[360px]:w-[116px]">
                    <RoomCanvas items={me.outfit.house} home={h.slug} winter={winter} dark={dark} />
                    {!h.owned && !enough && (
                      <span className="absolute inset-0 grid place-items-center bg-ink/40">
                        <Icon name="lock" size={22} />
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
                    <div className="min-w-0">
                      <div className="truncate text-[15px] font-black leading-tight" lang="pl">
                        {home?.pl ?? tr(h.name)}
                      </div>
                      <div className="muted line-clamp-1 text-[12px] font-bold">{home ? t(home.desc) : tr(h.name)}</div>
                      {st?.bonuses[h.slug] !== undefined && (
                        <div
                          className="mt-0.5 flex items-center gap-1 text-[12px] font-black text-xp-dark"
                          data-housing-bonus
                        >
                          <Art name="coin" size={14} /> {t('housing_bonus_day', { n: st.bonuses[h.slug] })}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      {h.price > 0 ? (
                        <span className="flex items-center gap-1 text-[14px] font-black text-xp-dark">
                          <Art name="coin" size={18} /> {num(h.price)}
                        </span>
                      ) : (
                        <span className="text-[13px] font-black text-brand-dark">{t('housing_free')}</span>
                      )}
                      {selected ? (
                        <span className="flex items-center gap-1 rounded-full bg-brand/15 px-2.5 py-1 text-[12px] font-black text-brand-dark">
                          <Icon name="check" size={14} strokeWidth={3} /> {t('housing_current')}
                        </span>
                      ) : h.owned ? (
                        <button
                          className="btn btn-green min-h-[40px] px-4 text-[13px]"
                          disabled={busy}
                          onClick={() => choose(h)}
                        >
                          {t('housing_choose')}
                        </button>
                      ) : enough ? (
                        <button
                          className="btn btn-primary min-h-[40px] px-4 text-[13px]"
                          disabled={busy}
                          onClick={() => setConfirm(h)}
                        >
                          {t('shop_buy')}
                        </button>
                      ) : (
                        <span className="rounded-full bg-muted px-2.5 py-1 text-[12px] font-black muted">
                          {t('housing_need', { n: num(h.price - balance) })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* Домашний бонус: за цель дня, раз в день, размер — от квартиры */}
      {st && (
        <div
          className={cx('card mx-4 mt-4 p-3.5', st.goalDone && !st.claimed && 'ring-2 ring-xp')}
          data-house-bonus={st.claimed ? 'claimed' : st.goalDone ? 'ready' : 'locked'}
        >
          <div className="flex items-center gap-3">
            <Art name="coin" size={40} />
            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-black leading-tight">
                {t('house_bonus_t')}: +{st.bonus}
              </div>
              <div className="muted text-[12.5px] font-bold leading-snug">
                {st.claimed
                  ? t('house_bonus_claimed')
                  : st.goalDone
                    ? t('house_bonus_ready_d', { n: st.bonus })
                    : scene === 'sleep'
                      ? t('house_state_night')
                      : t('house_state_wait', { n: left })}
              </div>
            </div>
          </div>
          {!st.claimed && !st.goalDone && (
            <div className="mt-2.5">
              <Progress
                value={Math.min(st.xp, st.goalXp)}
                max={st.goalXp}
                height={7}
                color="linear-gradient(90deg,#25D79B,#7CF0C3)"
              />
            </div>
          )}
          {st.goalDone && !st.claimed ? (
            <button className="btn btn-xp mt-3 min-h-[46px] w-full" disabled={busy} onClick={claim} data-house-claim>
              <Art name="coin" size={20} /> {t('house_bonus_claim', { n: st.bonus })}
            </button>
          ) : !st.goalDone ? (
            <button className="btn btn-primary mt-3 min-h-[46px] w-full" onClick={() => nav('/')}>
              {t('house_go_learn')}
            </button>
          ) : null}
          <p className="muted mt-2.5 text-[11.5px] font-bold leading-snug">{t('house_bonus_d')}</p>
        </div>
      )}

      <Sheet
        open={!!confirm}
        onClose={() => setConfirm(null)}
        label={t('housing_confirm_t')}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-ghost min-h-[48px]" disabled={busy} onClick={() => setConfirm(null)}>
              {t('cancel')}
            </button>
            <button
              className="btn btn-primary min-h-[48px]"
              disabled={busy || !confirm}
              onClick={() => confirm && buy(confirm)}
              data-housing-confirm
            >
              {t('shop_buy')}
            </button>
          </div>
        }
      >
        {confirm && (
          <div className="px-4 pb-2 text-center">
            <div className="housing-preview">
              <RoomCanvas items={me.outfit.house} home={confirm.slug} winter={winter} dark={dark} />
            </div>
            <h3 className="text-xl font-black">{t('housing_confirm_t')}</h3>
            <p className="muted mt-2 font-bold leading-snug">
              {t('housing_confirm_d', {
                name: HOMES[confirm.slug]?.pl ?? tr(confirm.name),
                price: num(confirm.price),
                left: num(balance - confirm.price),
              })}
            </p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
