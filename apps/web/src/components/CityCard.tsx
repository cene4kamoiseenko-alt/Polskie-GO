/**
 * Колекційна картка міста (2026-11-30, apps/server/src/services/cards.ts): рамка — рівень (бронза → срібло → золото), зверху —
 * картинка міста, знизу — польська назва, рівень і шлях до наступного рівня. Закрита (іспит не складено) — сіра із замком.
 * Та сама картка — в альбомі паспорта і в профілі гравця.
 */
import { memo } from 'react';
import { useT, type TKey } from '../i18n';
import { CityBanner } from './Scenery';
import { levelTone } from './Illustrations';
import { Icon } from './Icon';
import { Progress, cx } from './ui';

export type CardLessons = { total: number; done: number; perfect: number };
export type CardTier = 0 | 1 | 2 | 3;

const TIER_KEY: Record<CardTier, TKey> = { 0: 'card_closed', 1: 'tier_bronze', 2: 'tier_silver', 3: 'tier_gold' };

/** Що далі: шлях до наступного рівня (уроки міста або 3 зірки). */
export function cardNext(tier: CardTier, lessons: CardLessons): { key: TKey; value: number; max: number } | null {
  if (tier === 0) return null;
  if (tier === 1) return { key: 'card_next_silver', value: lessons.done, max: lessons.total };
  if (tier === 2) return { key: 'card_next_gold', value: lessons.perfect, max: lessons.total };
  return null;
}

export const CityCard = memo(function CityCard({ slug, namePl, stop, tier, lessons, size = 'grid' }: { slug: string; namePl: string; stop: number; tier: CardTier; lessons?: CardLessons; size?: 'grid' | 'big' | 'mini' }) {
  const { t } = useT();
  const [hi, mid, ink] = levelTone(tier);
  const next = lessons ? cardNext(tier, lessons) : null;
  const big = size === 'big';
  const mini = size === 'mini';
  const imgH = big ? 190 : mini ? 54 : 92;
  return (
    <span
      className={cx('city-card relative block overflow-hidden text-left', big ? 'rounded-[22px]' : 'rounded-2xl')}
      data-card-tier={tier}
      style={{ border: `${mini ? 2 : 3}px solid ${tier ? mid : 'var(--border)'}`, background: tier ? `linear-gradient(180deg, ${hi}26, ${mid}14)` : 'var(--bg-elev)', boxShadow: tier === 3 ? '0 0 14px -2px rgba(255,200,87,0.55)' : undefined }}
    >
      <span className="relative block" style={tier ? undefined : { filter: 'grayscale(1)', opacity: 0.45 }}>
        <CityBanner slug={slug} color={mid} height={imgH} shade={false} sizes={big ? '90vw' : mini ? '25vw' : '45vw'} />
        {tier === 3 && <span className="city-card-shine pointer-events-none absolute inset-0" aria-hidden />}
      </span>
      {/* Номер зупинки — на картинці: у сітці на 360 px підпис «Зупинка 10» поруч із рівнем не вміщається. */}
      {!big && !mini && stop > 0 && (
        <span className="absolute left-1.5 top-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-black/55 px-1.5 text-[11px] font-black text-white" aria-label={t('passport_stop', { n: stop })}>
          {stop}
        </span>
      )}
      {tier === 0 && (
        <span className={cx('absolute grid place-items-center rounded-full bg-elev shadow', mini ? 'right-1 top-1 h-5 w-5' : 'right-1.5 top-1.5 h-7 w-7')} aria-hidden>
          <Icon name="lock" size={mini ? 11 : 15} />
        </span>
      )}
      {!mini && (
        <span className={cx('block', big ? 'px-4 pb-4 pt-3' : 'px-2 pb-2 pt-1.5')}>
          <span data-card-name className={cx('block font-black leading-tight', big ? 'text-2xl' : 'line-clamp-2 break-words text-[14px]')}>{namePl}</span>
          <span className="mt-1 flex items-center justify-between gap-1">
            {big && <span className="muted truncate text-[12px] font-bold">{t('passport_stop', { n: stop })}</span>}
            <span
              className="tier-chip shrink-0 rounded-full px-1.5 py-px text-[9.5px] font-black uppercase tracking-wide"
              style={{ background: `${mid}33`, border: `1px solid ${mid}88`, '--tier-fg': tier ? hi : 'var(--text-muted)', '--tier-ink': tier ? ink : 'var(--text-muted)' } as React.CSSProperties}
            >
              {t(TIER_KEY[tier])}
            </span>
          </span>
          {!big && next && (
            <span className="mt-1.5 flex items-center gap-1.5">
              <Progress value={next.value} max={next.max} height={5} color={levelTone(tier + 1)[1]} />
              <span className="muted shrink-0 text-[10px] font-black">{next.value}/{next.max}</span>
            </span>
          )}
        </span>
      )}
    </span>
  );
});

/** Скільки карток рівня: число й назва рівня в його кольорі (альбом паспорта, профіль гравця). */
export function TierCount({ tier, n }: { tier: 1 | 2 | 3; n: number }) {
  const { t } = useT();
  const [hi, mid, ink] = levelTone(tier);
  return (
    <div className="flex flex-1 flex-col items-center rounded-2xl py-2" style={{ background: `${mid}22`, border: `1.5px solid ${mid}77` }}>
      <span className="text-xl font-black leading-none">{n}</span>
      <span className="tier-chip mt-1 text-[10.5px] font-black uppercase tracking-wide" style={{ '--tier-fg': hi, '--tier-ink': ink } as React.CSSProperties}>
        {t(tier === 3 ? 'tier_gold' : tier === 2 ? 'tier_silver' : 'tier_bronze')}
      </span>
    </div>
  );
}
