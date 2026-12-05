/**
 * Профіль гравця (2026-11-30, GET /api/players/:id): Бобек у його образі, ім'я, рівень, ліга, Premium, з якого місяця грає,
 * найкраща серія, слова, міста, очки колекції, значки (вітрина + решта відкритих дрібно), відкриті картки міст. Лише для читання; «Поскаржитися» —
 * наявні скарги на гравця. Відкривається з ліги, друзів і переможців минулого тижня; свій — «як тебе бачать інші».
 * Приховав «Публічний профіль» — лише ім'я й фото; приховався з рейтингів і ми не друзі — 404 («профіль недоступний»).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { UiLang } from '@polski-go/shared';
import { LOCALES, useT, type TKey } from '../i18n';
import { ApiError, api } from '../lib/api';
import { haptic } from '../lib/telegram';
import { useLookOf } from '../lib/look';
import { leagueArt } from '../lib/assets';
import { useReportCopy } from '../lib/reportCopy';
import type { PlayerProfile } from '../lib/types';
import { BeaverLook, Beaver } from '../components/Beaver';
import { UserAvatar } from '../components/Avatars';
import { CityHero } from '../components/CityHero';
import { CityCard, TierCount } from '../components/CityCard';
import { LevelBadge } from '../components/Illustrations';
import { CollectionScore, LooksRow, ShowcaseRow } from '../components/PlayerCollection';
import { ReportDialog, type ReportTarget } from '../components/ReportPlayer';
import { Art, type ArtName } from '../components/GameArt';
import { Icon } from '../components/Icon';
import { ErrorState, ScreenHeader, ScreenSkeleton, Section } from '../components/ui';
import { rankFor } from './Home';

type Full = Extract<PlayerProfile, { hidden: false }>;

/** «з листопада 2026» / «since November 2026»: у ru/uk місяць у родовому відмінку (з дати з днем), в en — як є. */
export function sinceMonth(ym: string, lang: UiLang): string {
  const d = new Date(`${ym}-15T12:00:00Z`);
  if (lang === 'en') return new Intl.DateTimeFormat(LOCALES.en, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  const parts = new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('month')} ${part('year')}`;
}

/** Тло героя — місто найкращої картки гравця (вищий рівень, далі — дальша зупинка), інакше Краків. */
const heroCity = (cards: Full['cards']) => [...cards].filter((c) => c.tier > 0).sort((a, b) => b.tier - a.tier || b.stop - a.stop)[0]?.slug ?? 'krakow';

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-night/55 px-2 py-0.5 text-[12px] font-black text-white">{children}</span>;
}

function Hero({ p }: { p: Full }) {
  const { t, lang } = useT();
  const look = useLookOf(p.outfit.wear);
  const shield = leagueArt('shield');
  return (
    <div className="hero-card relative mx-4 min-h-[206px]" data-player-hero>
      <CityHero slug={heroCity(p.cards)} color="#36B9FF" name="" sign={false} evening skyline height={206} className="absolute inset-0 !h-full" />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(36,28,96,0.95) 0%, rgba(30,52,130,0.88) 55%, rgba(20,50,110,0.35) 100%)' }} />
      <span className="absolute bottom-0 right-1" data-player-look>
        <BeaverLook look={look} size={118} />
      </span>
      <div className="relative flex min-h-[206px] flex-col justify-center gap-1.5 py-3.5 pl-3.5 pr-[128px]">
        <div className="flex items-center gap-2">
          <UserAvatar url={p.photoUrl} seed={p.id} size={34} ring="#FFFFFF" />
          {p.premium && <Art name="crown" size={24} />}
        </div>
        <h2 className="line-clamp-2 break-words text-[22px] font-black leading-tight text-white drop-shadow" data-player-name>{p.name}</h2>
        <div className="text-[13.5px] font-black leading-tight text-mist">
          {t('lb_level_n', { n: p.level })} · <span className="text-sky">{rankFor(p.level)}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          <Chip>
            {shield ? <img src={shield} alt="" width={15} height={16} className="object-contain" draggable={false} /> : <Icon name="trophy" size={14} />}
            {t(`league_${p.league}` as TKey)}
          </Chip>
          {p.friend && <Chip><Icon name="user" size={13} /> {t('player_friend')}</Chip>}
        </div>
        <div className="text-[12px] font-bold text-mist">{t('player_since', { m: sinceMonth(p.joinedMonth, lang) })}</div>
      </div>
    </div>
  );
}

function Stats({ p }: { p: Full }) {
  const { t } = useT();
  const cells: [ArtName, number, string, string][] = [
    ['flame', p.streakBest, t('player_best_streak'), '#FF8A3D'],
    ['star', p.words, t('profile_words'), '#FFC857'],
    ['trophy', p.citiesPassed, t('profile_cities'), '#FF5265'],
  ];
  return (
    <div className="stat-strip mx-4 grid grid-cols-3" data-player-stats>
      {cells.map(([art, v, l, c]) => (
        <div key={l} className="stat-strip-cell px-1 pb-2.5 pt-3 text-center" style={{ ['--tint' as string]: c }}>
          <div className="flex justify-center"><Art name={art} size={30} /></div>
          <div className="mt-0.5 text-[20px] font-black leading-tight tabular-nums">{v}</div>
          <div className="muted text-[10.5px] font-bold leading-tight">{l}</div>
        </div>
      ))}
    </div>
  );
}

function SeeAll({ to, label }: { to: string; label: string }) {
  const nav = useNavigate();
  return (
    <button className="flex items-center gap-1 text-sm font-black text-sky" onClick={() => { haptic.tap(); nav(to); }}>
      {label} <Icon name="arrow-right" size={16} />
    </button>
  );
}

function FullProfile({ p, onReport }: { p: Full; onReport: () => void }) {
  const { t, tr } = useT();
  const c = useReportCopy();
  // Компактно (власник 05.12: «дуже велика сторінка»): закритих значків і карток тут немає — лише їх число в заголовку.
  // Значки: вітрина (три) крупно, решта відкритих — дрібно під нею; картки: лише відкриті, найкращі першими, рядком із прокруткою.
  const opened = p.badges.filter((b) => b.level > 0).sort((a, b) => b.level - a.level);
  const inShowcase = new Set(p.showcase.map((b) => b.slug));
  const moreBadges = opened.filter((b) => !inShowcase.has(b.slug));
  const openedCards = p.cards.filter((card) => card.tier > 0).sort((a, b) => b.tier - a.tier || a.stop - b.stop);
  return (
    <div className="space-y-5">
      {p.self && <p className="muted mx-4 -mt-1 text-[12.5px] font-semibold leading-snug" data-player-self>{t('player_you_hint')}</p>}
      <Hero p={p} />
      <Stats p={p} />
      <div className="px-4"><CollectionScore c={p.collection} /></div>

      <section className="px-4">
        <div className="mb-2.5 flex items-end justify-between gap-3">
          <h2 className="section-title" data-player-badges-title>{t('collection_badges')} · {opened.length}/{p.badges.length}</h2>
          {p.self && <SeeAll to="/achievements" label={t('player_edit_showcase')} />}
        </div>
        <div className="card p-3" data-player-badges>
          <ShowcaseRow badges={p.showcase} empty={t('player_badges_none')} />
          {moreBadges.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3" data-player-badges-more>
              {moreBadges.map((b) => (
                <li key={b.slug} className="flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--border)] bg-muted py-1 pl-1 pr-2.5" data-badge={b.slug} data-level={b.level}>
                  <LevelBadge icon={b.icon} level={b.level} max={b.maxLevel} size={28} pips={false} />
                  <span className="text-[12.5px] font-black leading-tight" data-badge-title>{tr(b.title)}</span>
                  <span className="muted text-[11.5px] font-bold leading-tight">{b.levelName}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="px-4">
        <div className="mb-2.5 flex items-end justify-between gap-3">
          <h2 className="section-title" data-player-cards-title>{t('cards_title')} · {openedCards.length}/{p.cards.length}</h2>
          {p.self && <SeeAll to="/passport" label={t('home_see_all')} />}
        </div>
        {openedCards.length ? (
          <>
            <div className="flex gap-2" data-player-card-counts>
              <TierCount tier={3} n={p.cardCounts.gold} />
              <TierCount tier={2} n={p.cardCounts.silver} />
              <TierCount tier={1} n={p.cardCounts.bronze} />
            </div>
            <ul className="-mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" data-player-cards>
              {openedCards.map((card) => (
                <li key={card.slug} className="w-[84px] shrink-0" data-player-card={card.slug} data-card-tier={card.tier}>
                  <CityCard slug={card.slug} namePl={card.namePl} stop={card.stop} tier={card.tier} size="mini" />
                  <span className="mt-1 block line-clamp-2 break-words text-center text-[10.5px] font-black leading-tight">{card.namePl}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="card muted p-3.5 text-center text-[13px] font-semibold" data-player-cards>{t('player_cards_none')}</p>
        )}
      </section>

      <Section title={t('collection_looks')} action={p.self ? <SeeAll to="/shop" label={t('home_see_all')} /> : undefined}>
        <div className="card p-3.5"><LooksRow looks={p.looks} /></div>
      </Section>

      {!p.self && (
        <div className="px-4">
          <button className="btn btn-ghost w-full" onClick={() => { haptic.tap(); onReport(); }} data-player-report>
            <Icon name="flag" size={17} /> {c('report_btn')}
          </button>
        </div>
      )}
    </div>
  );
}

function HiddenProfile({ p, onReport }: { p: PlayerProfile; onReport: () => void }) {
  const { t } = useT();
  const c = useReportCopy();
  return (
    <div className="mx-4 flex flex-col items-center gap-2 rounded-[24px] border border-[var(--border)] bg-elev px-4 py-6 text-center" data-player-hidden>
      <UserAvatar url={p.photoUrl} seed={p.id} size={84} />
      <h2 className="mt-1 line-clamp-2 break-words text-[22px] font-black leading-tight">{p.name}</h2>
      {p.premium && <span className="flex items-center gap-1 text-[13px] font-black text-xp"><Art name="crown" size={20} /> Premium</span>}
      <p className="muted flex items-center gap-1.5 text-[14px] font-semibold leading-snug"><Icon name="lock" size={16} className="shrink-0" /> {t('player_hidden')}</p>
      {!p.self && (
        <button className="btn btn-ghost mt-2 w-full" onClick={() => { haptic.tap(); onReport(); }} data-player-report>
          <Icon name="flag" size={17} /> {c('report_btn')}
        </button>
      )}
    </div>
  );
}

export default function PlayerScreen() {
  const { t } = useT();
  const nav = useNavigate();
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['player', id], queryFn: () => api<PlayerProfile>(`/players/${encodeURIComponent(id)}`), retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 1 });
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const p = q.data;
  return (
    <div className="pb-8">
      <ScreenHeader title={t('player_title')} />
      {q.isLoading ? (
        <ScreenSkeleton />
      ) : q.error instanceof ApiError && q.error.status === 404 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" data-player-missing>
          <Beaver mood="think" size={120} />
          <p className="muted text-[15px] font-semibold leading-snug">{t('player_not_found')}</p>
          <button className="btn btn-primary mt-1" onClick={() => nav('/social')}>{t('home_leaderboard')}</button>
        </div>
      ) : q.error || !p ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : p.hidden ? (
        <HiddenProfile p={p} onReport={() => setReporting({ id: p.id, name: p.name })} />
      ) : (
        <FullProfile p={p} onReport={() => setReporting({ id: p.id, name: p.name })} />
      )}
      <ReportDialog target={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}
