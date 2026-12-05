/**
 * Паспорт мандрівника — альбом колекційних карток міст (2026-11-30, GET /api/passport): бронза — іспит міста складено, срібло —
 * пройдено всі уроки міста, золото — усі уроки на 3 зірки. У вікні картки — як покращити, листівка Бобека й культурна нотатка.
 */
import { useQuery } from '@tanstack/react-query';
import { motion } from '../lib/motion';
import { useState } from 'react';
import type { I18n } from '@polski-go/shared';
import { useT } from '../i18n';
import { api } from '../lib/api';
import { haptic } from '../lib/telegram';
import { ErrorState, Progress, ScreenHeader, ScreenSkeleton, Sheet, SpeakButton } from '../components/ui';
import { CityCard, cardNext, type CardLessons, type CardTier } from '../components/CityCard';
import { levelTone } from '../components/Illustrations';
import { Icon } from '../components/Icon';

type City = { slug: string; name: I18n; namePl: string; stop: number; stampedAt: string | null; postcard: { pl: string; tr: I18n } | null; note: I18n | null; tier: CardTier; lessons: CardLessons };
type Data = { stamps: number; total: number; cards: { bronze: number; silver: number; gold: number }; cities: City[] };

function TierCount({ tier, n }: { tier: 1 | 2 | 3; n: number }) {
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

export default function PassportScreen() {
  const { t, tr, date } = useT();
  const q = useQuery({ queryKey: ['passport'], queryFn: () => api<Data>('/passport') });
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  if (q.isLoading) return <ScreenSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const open = openSlug ? d.cities.find((c) => c.slug === openSlug) ?? null : null;
  return (
    <div className="pb-8">
      <ScreenHeader title={t('home_passport')} subtitle={t('passport_cards', { n: d.stamps, total: d.total })} />
      <div className="mx-4 mt-2 flex gap-2" data-card-counts>
        <TierCount tier={3} n={d.cards.gold} />
        <TierCount tier={2} n={d.cards.silver} />
        <TierCount tier={1} n={d.cards.bronze} />
      </div>
      <p className="muted mx-4 mt-2 text-[12.5px] font-semibold leading-snug">{d.stamps === 0 ? t('passport_empty_hint') : t('passport_cards_hint')}</p>
      <div className="mx-4 mt-3 grid grid-cols-2 gap-2.5">
        {d.cities.map((c, i) => (
          <motion.button
            key={c.slug}
            data-city-card={c.slug}
            className="block w-full text-left"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 8) * 0.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => { haptic.tap(); setOpenSlug(c.slug); }}
            aria-label={`${tr(c.name)}, ${t(c.tier === 3 ? 'tier_gold' : c.tier === 2 ? 'tier_silver' : c.tier === 1 ? 'tier_bronze' : 'card_closed')}`}
          >
            <CityCard slug={c.slug} namePl={c.namePl} stop={c.stop} tier={c.tier} lessons={c.lessons} />
          </motion.button>
        ))}
      </div>
      <Sheet open={!!open} onClose={() => setOpenSlug(null)} label={open ? tr(open.name) : undefined}>
        {open && <CardDetails c={open} date={date} />}
      </Sheet>
    </div>
  );
}

function CardDetails({ c, date }: { c: City; date: (d: string) => string }) {
  const { t, tr } = useT();
  const next = cardNext(c.tier, c.lessons);
  return (
    <div className="pb-4" data-card-sheet={c.slug}>
      <CityCard slug={c.slug} namePl={c.namePl} stop={c.stop} tier={c.tier} lessons={c.lessons} size="big" />
      <p className="muted mt-2 text-sm font-bold">{tr(c.name)}{c.stampedAt ? ` · ${t('card_received', { date: date(c.stampedAt) })}` : ''}</p>

      {/* Як покращити */}
      <div className="card mt-3 p-4">
        <div className="mb-1 flex items-center gap-1.5 font-black"><Icon name="target" size={18} className="text-sky-dark" /> {t('card_how')}</div>
        {c.tier === 0 ? (
          <p className="text-[14px] font-semibold leading-snug">{t('passport_locked')}</p>
        ) : next ? (
          <>
            <p className="text-[14px] font-semibold leading-snug">{t(next.key)}</p>
            <div className="mt-2 flex items-center gap-2">
              <Progress value={next.value} max={next.max} height={9} color={levelTone(c.tier + 1)[1]} />
              <span className="shrink-0 text-[13px] font-black">{next.value}/{next.max}</span>
            </div>
          </>
        ) : (
          <p className="flex items-center gap-1.5 text-[14px] font-black text-brand-dark"><Icon name="check" size={18} strokeWidth={3} /> {t('card_gold_done')}</p>
        )}
      </div>

      {c.stampedAt && c.postcard && (
        <div className="mt-4 overflow-hidden rounded-2xl border-4 border-white bg-paper p-3.5 shadow-lg dark:bg-[var(--bg-elev)]" style={{ transform: 'rotate(-1.2deg)' }} data-postcard>
          <div className="mb-1 text-xs font-black uppercase tracking-widest text-pl-red">{t('passport_postcard')}</div>
          <div className="flex items-start gap-2">
            <p className="flex-1 font-extrabold italic leading-snug">{c.postcard.pl}</p>
            <SpeakButton text={c.postcard.pl} size="sm" />
          </div>
          <p className="muted mt-1 text-sm font-semibold">{tr(c.postcard.tr)}</p>
        </div>
      )}
      {c.stampedAt && c.note && (
        <div className="card mt-4 p-4">
          <div className="mb-1 flex items-center gap-1.5 font-black"><Icon name="book" size={18} className="text-sky-dark" /> {t('passport_note')}</div>
          <p className="text-[15px] font-semibold leading-snug">{tr(c.note)}</p>
        </div>
      )}
    </div>
  );
}
