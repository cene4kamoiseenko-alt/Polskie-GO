/**
 * Профіль (референси «Профіль» і «Статистика»): картка мандрівника з містом і лігою, колекція (очки, вітрина значків,
 * картки міст, образи — 2026-11-30, GET /api/players/:id), рівень польської (лише через іспити), лічильники, гардероб,
 * швидкі розділи, статистика 7/30/90 днів за реальними даними, шість навичок та історія занять.
 */
import { Suspense, lazy, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Icon, type LineIconName } from '../components/Icon';
import { SocialLinks } from '../components/SocialPromo';
import { useT, type TKey } from '../i18n';
import { api } from '../lib/api';
import { useJourney, useMe, useShop } from '../lib/queries';
import { leagueArt } from '../lib/assets';
import type { PlayerProfile } from '../lib/types';
import { haptic } from '../lib/telegram';
import { Beaver, BeaverLook } from '../components/Beaver';
import { outfitLook, useTryOn } from '../lib/look';
import { Art, type ArtName } from '../components/GameArt';
import { scenery } from '../lib/winter';
import { profileCoverArt } from '../lib/heroArt';
import { ArtImage } from '../components/ArtImage';
import { Snow } from '../components/Snow';
import { CityHero } from '../components/CityHero';
import { LEVEL_COLORS } from './Onboarding';
import { XpChart } from '../components/XpChart';
import { TierCount } from '../components/CityCard';
import { CollectionScore, LooksRow, ShowcaseRow } from '../components/PlayerCollection';
import { EmptyState, ErrorState, Progress, Section, Skeleton, cx } from '../components/ui';
import { rankFor, TopStats } from './Home';
import { inkOn } from '../lib/color';
const TabTour = lazy(() => import('../components/TabTour').then((m) => ({ default: m.TabTour })));

type Stats = {
  days: { day: string; xp: number; lessons: number; minutes: number; correct: number; exercises: number }[];
  totals: { xp: number; lessons: number; minutes: number; accuracy: number };
  skills: { skill: string; mastery: number; attempts: number; accuracy: number }[];
  vocabulary: Record<string, number>;
  history: { id: string; mode: string; lesson: { title: never; kind: string } | null; correct: number; total: number; xp: number; finishedAt: string }[];
};

/** Шість навичок: групи вправ зводяться до основних мовних умінь. */
const SKILLS: { id: string; key: TKey; groups: string[]; icon: LineIconName; color: string }[] = [
  { id: 'vocab', key: 'sk_vocab', groups: ['vocab', 'review'], icon: 'book', color: '#F2884B' },
  { id: 'grammar', key: 'sk_grammar', groups: ['grammar', 'usage'], icon: 'layers', color: '#9D69FF' },
  { id: 'listening', key: 'sk_listening', groups: ['listening'], icon: 'headphones', color: '#FF5265' },
  { id: 'speaking', key: 'sk_speaking', groups: ['speaking', 'dialogue', 'situation'], icon: 'chat', color: '#25D79B' },
  { id: 'reading', key: 'sk_reading', groups: ['reading'], icon: 'book', color: '#36B9FF' },
  { id: 'writing', key: 'sk_writing', groups: ['writing'], icon: 'target', color: '#FFC857' },
];

/**
 * Костюм з гардероба на поточному образі — примірка (tryOn, data-look-preview="true"), нічого не зберігає.
 * Якщо саме цей костюм показати нічим (живописного зображення ще немає), тайл не видає поточний образ за костюм.
 */
function CostumeTry({ costume, soon }: { costume: string; soon: string }) {
  const preview = useTryOn(costume);
  if (!preview?.candidateVisible) return <span className="muted grid h-full place-items-center px-1 text-center text-[11px] font-black">{soon}</span>;
  return <span className="absolute inset-x-0 bottom-0 flex justify-center"><BeaverLook look={preview.after} size={84} animate={false} /></span>;
}

export default function ProfileScreen() {
  const { t, tr, date } = useT();
  const nav = useNavigate();
  const me = useMe().data!;
  const [panel, setPanel] = useState<'collection' | 'stats' | 'looks'>('collection');
  const [range, setRange] = useState<7 | 30 | 90>(7);
  const [tour, setTour] = useState(false);
  const stats = useQuery({ queryKey: ['stats', range], enabled: panel === 'stats', queryFn: ({ signal }) => api<Stats>(`/me/stats?days=${range}`, { signal }) });
  // Свій профіль гравця — той самий, що бачать інші (очки колекції, вітрина, картки, образи).
  const player = useQuery({ queryKey: ['player', me.id], queryFn: () => api<PlayerProfile>(`/players/${me.id}`) });
  const mine = player.data && !player.data.hidden ? player.data : null;
  const name = me.profile.displayName || me.firstName;
  const journey = useJourney();
  const shop = useShop(panel === 'looks');
  const citiesDone = journey.data?.cities.filter((c) => c.completed).length ?? 0;
  const city = me.progress.currentCity;
  const cityRow = journey.data?.cities.find((c) => c.slug === city?.slug);
  const winter = scenery() !== 'normal';
  const cover = profileCoverArt(city?.slug, scenery());
  const owned = (shop.data?.items ?? []).filter((i) => i.owned && !i.equipped && (i.slot === 'COSTUME' || i.slot === 'OUTFIT'));

  const skillValue = (groups: string[]) => {
    const rows = (stats.data?.skills ?? []).filter((s) => groups.includes(s.skill.split('.')[0]));
    return rows.length ? Math.round(rows.reduce((s, r) => s + r.mastery, 0) / rows.length) : 0;
  };

  return (
    <div className="profile-page space-y-5 pb-4">
      <section className="profile-cover" style={{ backgroundImage: cover?.tint }}>
        {/* Обложка грузится заранее, в паузе после первого экрана (lib/heroArt.ts), и проявляется целиком, а не по кусочкам. */}
        {cover && (winter || !city?.slug || city.slug === 'warszawa')
          ? <><ArtImage src={cover.src} eager />{winter && <Snow />}</>
          : city?.slug && <CityHero slug={city.slug} color={cityRow?.color ?? '#394497'} name="" sign={false} evening height={255} className="absolute inset-0 !h-full" eager />}
        <div className="profile-shade" />
        <TopStats compact left={<h1 className="mr-auto text-lg font-black text-white">{t('profile_title')}</h1>} />
        <div className="profile-row">
          <div className="min-w-0">
            <div className="profile-identity">
              {me.photoUrl && <img src={me.photoUrl} width={34} height={34} alt="" className="aspect-square rounded-full object-cover" />}
              <button onClick={() => nav('/settings')} className="profile-edit" aria-label={t('profile_settings')}>
                <Icon name="settings" size={17} />
                <span>{t('profile_settings')}</span>
              </button>
              {me.premium.active && <Art name="crown" size={26} />}
            </div>
            <h2>{name}</h2>
            <div className="profile-meta">
              {city && <button onClick={() => nav('/map')}><Icon name="pin" size={14} filled /> {city.namePl}</button>}
              {mine && <button data-profile-league onClick={() => nav('/social')}>
                {leagueArt('shield') && <img src={leagueArt('shield')!} alt="" width={15} height={16} />}
                {t(`league_${mine.league}` as TKey)}
              </button>}
            </div>
            <div className="profile-rank">{t('home_level_n', { n: me.progress.level })} · {rankFor(me.progress.level)}</div>
            <Progress value={me.progress.levelXp} max={me.progress.levelXpNeeded} height={7} color="#6ee6cc" />
            <p className="mt-1 text-[11px] font-extrabold tabular-nums">{me.progress.levelXp} / {me.progress.levelXpNeeded} XP</p>
          </div>
          <button className="profile-model" onClick={() => nav('/shop')} aria-label={t('profile_wardrobe')}>
            <Beaver mood="wave" size={186} />
            <span>{t('profile_wardrobe')} <Icon name="chevron-right" size={14} /></span>
          </button>
        </div>
      </section>
      {/* Лічильники */}
      <div className="stat-strip mx-4 grid grid-cols-4" data-profile-stats>
        {(
          [
            ['flame', me.progress.streak, t('profile_streak'), '#FF8A3D'],
            ['book', me.progress.lessonsCompleted, t('profile_lessons'), '#25D79B'],
            ['star', me.progress.wordsLearned, t('profile_words'), '#FFC857'],
            ['trophy', citiesDone, t('profile_cities'), '#FF5265'],
          ] as [ArtName, number, string, string][]
        ).map(([art, v, l, c]) => (
          <div key={l} className="stat-strip-cell px-1 pb-2.5 pt-3 text-center" style={{ ['--tint' as string]: c }}>
            <div className="flex justify-center"><Art name={art} size={32} /></div>
            <div className="mt-0.5 text-[21px] font-black leading-tight tabular-nums">{v}</div>
            <div className="muted text-[10.5px] font-bold leading-tight">{l}</div>
          </div>
        ))}
      </div>

      <div className="profile-links">
          {(
            [
              ['passport', '/passport', t('home_passport')],
              ['house', '/house', t('home_tile_house')],
              ['diary', '/diary', t('home_diary')],
              ['trophy', '/social', t('home_leaderboard')],
            ] as [ArtName, string, string][]
          ).map(([art, to, label]) => (
            <button key={to} onClick={() => { haptic.tap(); nav(to); }} className="profile-link">
              <Art name={art} size={30} />
              <span className="min-w-0 flex-1 text-left text-[13px] font-black leading-tight">{label}</span>
            </button>
          ))}
      </div>
      <div className="profile-tabs" role="group" aria-label={t('profile_title')}>
        {([['collection', 'collection_title'], ['stats', 'profile_stats'], ['looks', 'profile_wardrobe']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={panel === id} onClick={() => { haptic.select(); setPanel(id); }}>{t(label)}</button>
        ))}
      </div>
      {panel === 'collection' && <>
      {/* Колекція (2026-11-30): очки з розбивкою, вітрина значків, картки міст і образи — те, що бачать інші гравці */}
      <section className="px-4" aria-label={t('collection_title')}>
        {mine ? (
          <div className="space-y-2.5" data-profile-collection>
            <CollectionScore c={mine.collection} hint />
            {/* Уся картка натискається: кнопка-заголовок розтягнута на картку (after:inset-0), вміст — поза кнопкою (div у button — невалідно). */}
            <div className="card relative p-3" data-profile-showcase>
              <button onClick={() => { haptic.tap(); nav('/achievements'); }} className="mb-2 flex w-full items-center justify-between gap-2 text-left font-black after:absolute after:inset-0 after:z-[1] after:rounded-[inherit]">
                {t('badges_showcase')}
                <span className="flex items-center gap-1 text-sm text-sky">{t('player_edit_showcase')} <Icon name="chevron-right" size={16} /></span>
              </button>
              <ShowcaseRow badges={mine.showcase} empty={t('badges_showcase_empty')} />
            </div>
            <div className="card relative p-3" data-profile-cards>
              <button onClick={() => { haptic.tap(); nav('/passport'); }} className="mb-2 flex w-full items-center justify-between gap-2 text-left font-black after:absolute after:inset-0 after:z-[1] after:rounded-[inherit]">
                {t('cards_title')}
                <span className="muted flex items-center gap-1 text-sm">{mine.cardCounts.gold + mine.cardCounts.silver + mine.cardCounts.bronze}/{mine.cards.length} <Icon name="chevron-right" size={16} /></span>
              </button>
              <div className="flex gap-2">
                <TierCount tier={3} n={mine.cardCounts.gold} />
                <TierCount tier={2} n={mine.cardCounts.silver} />
                <TierCount tier={1} n={mine.cardCounts.bronze} />
              </div>
            </div>
            <div className="card relative p-3" data-profile-looks>
              <button onClick={() => { haptic.tap(); nav('/shop'); }} className="mb-2 flex w-full items-center justify-between gap-2 text-left font-black after:absolute after:inset-0 after:z-[1] after:rounded-[inherit]">
                {t('collection_looks')}
                <Icon name="chevron-right" size={16} className="text-[var(--text-muted)]" />
              </button>
              <LooksRow looks={mine.looks} />
            </div>
            <button onClick={() => { haptic.tap(); nav(`/player/${me.id}`); }} className="stat-card w-full !gap-2 !p-3" data-profile-public>
              <Icon name="user" size={20} className="shrink-0 text-sky" />
              <span className="min-w-0 flex-1 text-left text-[14px] font-black leading-tight">{t('collection_how_others')}</span>
              <Icon name="chevron-right" size={16} className="shrink-0 text-[var(--text-muted)]" />
            </button>
          </div>
        ) : player.error ? <ErrorState error={player.error} onRetry={() => player.refetch()} /> : player.isLoading ? (
          <Skeleton className="h-56" />
        ) : null}
      </section>
      </>}
      {panel === 'looks' && <>
      {/* Мій гардероб */}
      <Section title={t('profile_my_wardrobe')} action={<button className="flex items-center gap-1 text-sm font-black text-sky" onClick={() => nav('/shop')}>{t('home_see_all')} <Icon name="arrow-right" size={16} /></button>}>
        {shop.error && <ErrorState error={shop.error} onRetry={() => shop.refetch()} />}
        <div className="profile-looks">
          <button onClick={() => nav('/shop')} className="relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-[20px] border-2 border-brand bg-gradient-to-b from-dawn-sky to-dawn-mint shadow-[0_0_14px_-4px_rgb(37_215_155/0.8)]" aria-label={t('profile_current_look')}>
            <span className="absolute inset-x-0 bottom-0 flex justify-center"><Beaver size={84} mood="wave" animate={false} /></span>
            <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-brand text-night"><Icon name="check" size={12} strokeWidth={3.2} /></span>
          </button>
          {shop.isLoading && <Skeleton className="aspect-square" />}
          {owned.map((i) => (
            <button key={i.id} type="button" data-profile-look={i.slug}
              onClick={() => nav(i.rewardOnly ? '/shop' : '/shop?tab=shop', { state: { tryOnId: i.id } })}
              className="section-tile relative overflow-hidden rounded-[20px]" aria-label={tr(i.name)}>
              {i.slot === 'OUTFIT'
                ? <BeaverLook look={outfitLook(i)} size={84} animate={false} lazy />
                : <CostumeTry costume={i.assetKey} soon={t('soon')} />}
            </button>
          ))}
          <button aria-label={t('profile_wardrobe')} onClick={() => nav('/shop?tab=shop')} className="grid h-[92px] w-[92px] shrink-0 place-items-center rounded-[20px] border-2 border-dashed border-[var(--border)] text-3xl font-black text-[var(--text-muted)]">+</button>
        </div>
      </Section>

      </>}
      {panel === 'stats' && <>
      {/* Рівень польської — лише за іспитами */}
      <button onClick={() => nav('/exams')} className="stat-card mx-4 w-[calc(100%-2rem)] !gap-3 !p-3">
        <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-[22px] font-black shadow-[inset_0_-4px_0_rgb(0_0_0/0.2)]" style={{ background: LEVEL_COLORS[me.progress.languageLevel], color: inkOn(LEVEL_COLORS[me.progress.languageLevel]) }}>
          {me.progress.languageLevel}
          <span className="absolute -right-2 -top-3"><Art name="grad" size={26} /></span>
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[16px] font-black">{t('profile_language')}</span>
          <span className="muted block text-[12px] font-bold">{t('profile_language_note')}</span>
        </span>
        <Art name="book" size={44} />
      </button>

      {/* Статистика */}
      <Section
        title={t('profile_stats')}
        action={
          <div className="flex rounded-full border border-[var(--border)] bg-elev p-0.5">
            {([7, 30, 90] as const).map((d) => (
              <button key={d} onClick={() => { haptic.select(); setRange(d); }} className={cx('rounded-full px-2.5 py-1 text-[12px] font-black transition-colors', range === d ? 'bg-sky text-night shadow-[0_0_12px_-2px_rgb(54_185_255/0.8)]' : 'text-[var(--text-muted)]')}>
                {t(`stats_${d}` as 'stats_7')}
              </button>
            ))}
          </div>
        }
      >
        {stats.error ? <ErrorState error={stats.error} onRetry={() => stats.refetch()} /> : stats.isLoading ? (
          <Skeleton className="h-56" />
        ) : stats.data && stats.data.totals.xp > 0 ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['flame', `${stats.data.totals.xp} XP`, t('stats_xp_period')],
                  ['clock', t('stats_min_n', { n: stats.data.totals.minutes }), t('stats_time')],
                  ['target', `${stats.data.totals.accuracy}%`, t('stats_acc')],
                ] as [ArtName, string, string][]
              ).map(([art, v, l]) => (
                <div key={l} className="stat-card !gap-1.5 !px-2">
                  <Art name={art} size={28} />
                  <span className="min-w-0"><span className="block truncate text-[15px] font-black leading-tight">{v}</span><span className="muted block text-[10px] font-bold leading-tight">{l}</span></span>
                </div>
              ))}
            </div>
            <div className="stat-card !block !p-3">
              <XpChart days={stats.data.days} unit="XP" />
            </div>
          </div>
        ) : (
          <div className="stat-card stats-empty !block"><EmptyState text={t('stats_empty')} /></div>
        )}
      </Section>

      {/* Навички */}
      <Section title={t('profile_skills')}>
        <div className="stat-card !items-stretch !gap-3 !p-3">
          <div className="min-w-0 flex-1 space-y-2.5">
            {SKILLS.map((s) => {
              const v = skillValue(s.groups);
              return (
                <div key={s.id} className="flex items-center gap-2">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.2)]" style={{ background: s.color }}><Icon name={s.icon} size={15} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-black leading-tight">{t(s.key)}</span>
                      <span className="shrink-0 text-[12.5px] font-black">{v}</span>
                    </span>
                    <span className="mt-1 block"><Progress value={v} height={7} color={s.color} /></span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex w-[80px] shrink-0 flex-col items-center justify-center border-l border-[var(--border)] pl-2 text-center">
            <div className="relative"><Art name="books" size={60} /><span className="absolute -right-2 -top-3"><Art name="grad" size={30} /></span></div>
            <div className="mt-1 text-[11px] font-black leading-tight">{stats.data?.vocabulary.LEARNED ?? 0} {t('profile_vocab_learned')}</div>
            <div className="muted text-[11px] font-bold leading-tight">{stats.data?.vocabulary.LEARNING ?? 0} {t('profile_vocab_learning')}</div>
          </div>
        </div>
      </Section>

      {/* Історія */}
      {stats.data && stats.data.history.length > 0 && (
        <Section title={t('profile_history')}>
          <div className="stat-card !block divide-y divide-[var(--border)] !p-0">
            {stats.data.history.slice(0, 8).map((h) => {
              const kind = h.mode === 'LESSON' ? 'hist_lesson' : h.mode === 'EXAM' || h.mode === 'PLACEMENT' ? 'hist_test' : 'hist_practice';
              return (
                <div key={h.id} className="flex items-center gap-2.5 px-3 py-2.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: kind === 'hist_lesson' ? '#2C7BE5' : kind === 'hist_test' ? '#9D69FF' : '#25A87A' }}>
                    <Icon name={kind === 'hist_lesson' ? 'book' : kind === 'hist_test' ? 'layers' : 'refresh'} size={20} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block line-clamp-2 text-[14px] font-black leading-tight">{h.lesson ? tr(h.lesson.title) : t(kind as TKey)}</span>
                    <span className="muted block text-[11px] font-bold">{t(kind as TKey)} · {date(h.finishedAt)}</span>
                  </span>
                  <span className="text-[14px] font-black">{h.correct}/{h.total}</span>
                  <span className={cx('rounded-full px-2 py-0.5 text-[12px] font-black', h.xp > 0 ? 'bg-brand/20 text-brand' : 'bg-elev text-[var(--text-muted)]')}>+{h.xp} XP</span>
                </div>
              );
            })}
          </div>
        </Section>
      )}
      </>}
      <div className="px-4">
          <button type="button" data-tour-replay onClick={() => { haptic.tap(); setTour(true); }} className="stat-card w-full !min-h-[47px] !gap-2 !px-2 !py-1.5">
            <Art name="explore" size={30} />
            <span className="min-w-0 flex-1 text-left text-[13px] font-black leading-tight">{t('tour_replay')}</span>
            <Icon name="chevron-right" size={16} className="shrink-0 text-[var(--text-muted)]" />
          </button>
          {tour && (
            <Suspense fallback={null}>
              <TabTour onClose={() => setTour(false)} />
            </Suspense>
          )}
      </div>
      {/* Наши соцсети: Telegram-канал (пока миссия закрыта — панель подписки) и Instagram (2026-11-23) */}
      <SocialLinks />
      {me.premium.active && me.premium.expiresAt && <p className="muted px-4 text-center text-sm font-bold">{t('profile_premium_until', { date: date(me.premium.expiresAt) })}</p>}
    </div>
  );
}
