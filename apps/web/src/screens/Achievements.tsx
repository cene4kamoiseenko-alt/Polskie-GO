/**
 * Значки з рівнями (2026-11-30, GET /api/badges): вітрина профілю (до трьох значків, їх бачать інші гравці), «майже готово» —
 * найближчий новий рівень, сітка 15 сімейств і вікно значка з драбиною рівнів Brąz → Srebro → Złoto → Diament і закріпленням.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { motion } from '../lib/motion';
import { useT } from '../i18n';
import { api } from '../lib/api';
import { haptic } from '../lib/telegram';
import type { BadgeFamilyView, BadgesView } from '../lib/types';
import { ErrorState, Progress, ScreenHeader, ScreenSkeleton, Sheet, cx, useToast } from '../components/ui';
import { LevelBadge, levelTone } from '../components/Illustrations';
import { Icon } from '../components/Icon';

const SHOWCASE_MAX = 3;

/** Назва рівня у кольорі рівня; світлий текст у темній темі, темний — у світлій (контраст ≥ 4.5:1). */
export function LevelChip({ level, name }: { level: number; name: string | null }) {
  const { t } = useT();
  const [hi, mid, ink] = levelTone(level);
  return (
    <span
      className="tier-chip rounded-full px-1.5 py-px text-[10px] font-black uppercase tracking-wide"
      style={{ background: `${mid}33`, border: `1px solid ${mid}88`, '--tier-fg': level ? hi : 'var(--text-muted)', '--tier-ink': level ? ink : 'var(--text-muted)' } as React.CSSProperties}
    >
      {level ? name : t('badge_locked')}
    </span>
  );
}

/** Найближчий новий рівень: найбільша частка шляху до наступного порогу (лише там, де вже є прогрес). */
const closest = (families: BadgeFamilyView[]) =>
  families
    .filter((f) => f.next && f.value > 0)
    .sort((a, b) => b.value / b.next!.at - a.value / a.next!.at)[0];

export default function AchievementsScreen() {
  const { t, tr, date } = useT();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['badges'], queryFn: () => api<BadgesView>('/badges') });
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Екран значків знімає точку «нове» на профілі — лічильник у /api/me треба перечитати.
  useEffect(() => {
    if (q.data) qc.invalidateQueries({ queryKey: ['me'] });
  }, [q.data, qc]);
  if (q.isLoading) return <ScreenSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { families, showcase, totals } = q.data!;
  const bySlug = new Map(families.map((f) => [f.slug, f]));
  const pinned = showcase.map((s) => bySlug.get(s)).filter((f): f is BadgeFamilyView => !!f);
  const almost = closest(families);
  const open = openSlug ? bySlug.get(openSlug) ?? null : null;
  const unlocked = families.filter((f) => f.level > 0).length;

  const save = async (next: string[]) => {
    setSaving(true);
    try {
      const r = await api<{ showcase: string[] }>('/profile/showcase', { method: 'PUT', body: { badges: next } });
      qc.setQueryData<BadgesView>(['badges'], (d) => (d ? { ...d, showcase: r.showcase } : d));
      qc.invalidateQueries({ queryKey: ['player'] });
      haptic.success();
    } catch (e) {
      toast(t('toast_error', { msg: (e as Error).message }), '⚠️');
    } finally {
      setSaving(false);
    }
  };
  const openBadge = (slug: string) => {
    haptic.tap();
    setOpenSlug(slug);
  };

  return (
    <div className="pb-8">
      <ScreenHeader title={t('achievements_title')} subtitle={t('badges_subtitle', { n: totals.levels, total: totals.max })} />

      {/* Вітрина профілю */}
      <section className="mt-3 px-4" data-badges-showcase>
        <h2 className="mb-2 text-lg font-black">{t('badges_showcase')}</h2>
        <div className="card p-3">
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: SHOWCASE_MAX }, (_, i) => {
              const f = pinned[i];
              return f ? (
                <motion.button key={f.slug} whileTap={{ scale: 0.95 }} onClick={() => openBadge(f.slug)} className="flex flex-col items-center gap-1 text-center">
                  <LevelBadge icon={f.icon} level={f.level} max={f.maxLevel} size={68} />
                  <span className="line-clamp-1 text-[12.5px] font-black leading-tight">{tr(f.title)}</span>
                  <LevelChip level={f.level} name={f.levelName} />
                </motion.button>
              ) : (
                <div key={`empty-${i}`} className="flex flex-col items-center gap-1 text-center" aria-hidden>
                  <span className="grid h-[68px] w-[68px] place-items-center rounded-full border-2 border-dashed border-[var(--border)] text-[var(--text-muted)]">
                    <Icon name="plus" size={22} />
                  </span>
                  <span className="muted text-[11.5px] font-bold">{t('badges_slot_free')}</span>
                </div>
              );
            })}
          </div>
          <p className="muted mt-2.5 text-center text-[12px] font-semibold leading-snug">{pinned.length ? t('badges_showcase_hint') : t('badges_showcase_empty')}</p>
        </div>
      </section>

      {/* Майже готово */}
      {almost && almost.next && (
        <section className="mt-4 px-4" data-badges-almost>
          <h2 className="mb-2 text-lg font-black">{t('badges_almost')}</h2>
          <motion.button whileTap={{ scale: 0.98 }} onClick={() => openBadge(almost.slug)} className="card flex w-full items-center gap-3 p-3 text-left">
            <LevelBadge icon={almost.icon} level={almost.level} max={almost.maxLevel} size={56} pips={false} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 font-black leading-tight">
                {tr(almost.title)} <Icon name="arrow-right" size={14} /> {almost.next.name}
              </span>
              <span className="muted mt-0.5 block text-[12.5px] font-semibold leading-snug">{tr(almost.description)}</span>
              <span className="mt-1.5 flex items-center gap-2">
                <Progress value={almost.value} max={almost.next.at} height={8} color={levelTone(almost.next.level)[1]} />
                <span className="shrink-0 text-[12px] font-black">{almost.value}/{almost.next.at}</span>
              </span>
            </span>
            <span className="shrink-0 text-[13px] font-black text-xp">+{almost.next.zlotki}</span>
          </motion.button>
        </section>
      )}

      {/* Усі значки */}
      <section className="mt-4 px-4">
        <h2 className="mb-2 flex items-baseline justify-between text-lg font-black">
          {t('badges_all')} <span className="muted text-sm font-bold">{unlocked}/{families.length}</span>
        </h2>
        <div className="grid grid-cols-3 gap-2.5">
          {families.map((f, i) => (
            <motion.button
              key={f.slug}
              data-badge={f.slug}
              data-level={f.level}
              className={cx('card relative flex flex-col items-center gap-1 px-1.5 pb-2.5 pt-3 text-center', f.isNew && 'ring-2 ring-xp')}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 9) * 0.03 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => openBadge(f.slug)}
            >
              <LevelBadge icon={f.icon} level={f.level} max={f.maxLevel} size={60} />
              <div className="line-clamp-2 text-[13px] font-black leading-tight">{tr(f.title)}</div>
              <LevelChip level={f.level} name={f.levelName} />
              {f.next ? (
                <div className="mt-0.5 w-full px-1">
                  <Progress value={f.value} max={f.next.at} height={6} color={levelTone(f.next.level)[1]} />
                  <div className="muted mt-0.5 text-[11px] font-black">{f.value}/{f.next.at}</div>
                </div>
              ) : (
                <div className="mt-0.5 text-[11px] font-black text-brand-dark">{t('badge_max_short')}</div>
              )}
              {f.isNew && <span className="absolute right-1.5 top-1.5 rounded-full bg-xp px-1.5 text-[10px] font-black text-xp-ink">{t('new')}</span>}
            </motion.button>
          ))}
        </div>
      </section>

      <Sheet open={!!open} onClose={() => setOpenSlug(null)} label={open ? tr(open.title) : undefined}>
        {open && <BadgeDetails f={open} pinned={pinned} saving={saving} onSave={save} date={date} />}
      </Sheet>
    </div>
  );
}

function BadgeDetails({ f, pinned, saving, onSave, date }: { f: BadgeFamilyView; pinned: BadgeFamilyView[]; saving: boolean; onSave: (next: string[]) => void; date: (d: string) => string }) {
  const { t, tr } = useT();
  const slugs = pinned.map((p) => p.slug);
  const isPinned = slugs.includes(f.slug);
  const full = slugs.length >= SHOWCASE_MAX;
  return (
    <div className="flex flex-col items-center pb-4 text-center" data-badge-sheet={f.slug}>
      <LevelBadge icon={f.icon} level={f.level} max={f.maxLevel} size={112} />
      <h2 className="mt-2 text-2xl font-black leading-tight">{tr(f.title)}</h2>
      <div className="mt-1"><LevelChip level={f.level} name={f.levelName} /></div>
      {f.unlockedAt && f.level > 0 && <p className="muted mt-1 text-[12.5px] font-bold">{t('ach_received', { date: date(f.unlockedAt) })}</p>}

      {/* Драбина рівнів */}
      <ol className="card mt-4 w-full divide-y divide-[var(--border)] text-left" aria-label={t('badge_levels')}>
        {f.levels.map((l) => {
          const done = f.level >= l.level;
          const current = !done && f.level + 1 === l.level;
          const [, mid, ink] = levelTone(l.level);
          return (
            <li key={l.level} className={cx('flex items-center gap-3 px-3 py-2.5', !done && !current && 'opacity-60')} data-step={l.level} data-done={done || undefined}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 text-[12px] font-black" style={{ background: done ? mid : 'transparent', borderColor: done ? ink : mid, color: done ? '#fff' : 'var(--text-muted)' }}>
                {done ? <Icon name="check" size={16} strokeWidth={3} /> : l.level}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-black">{l.name}</span>
                <span className="muted block text-[12px] font-semibold leading-snug">{tr(l.description)}</span>
                {current && (
                  <span className="mt-1 flex items-center gap-2">
                    <Progress value={f.value} max={l.at} height={7} color={mid} />
                    <span className="shrink-0 text-[11.5px] font-black">{f.value}/{l.at}</span>
                  </span>
                )}
              </span>
              <span className={cx('shrink-0 text-[12.5px] font-black', done ? 'muted' : 'text-xp')}>+{l.zlotki}</span>
            </li>
          );
        })}
      </ol>
      <p className="muted mt-1.5 text-[11.5px] font-semibold">{f.next ? t('badge_reward_note') : t('badge_max')}</p>

      {/* Вітрина */}
      <div className="mt-4 w-full">
        {f.level === 0 ? (
          <p className="muted text-[13px] font-semibold">{t('badge_pin_locked')}</p>
        ) : isPinned ? (
          <button className="btn btn-ghost min-h-[46px] w-full px-4" disabled={saving} onClick={() => onSave(slugs.filter((s) => s !== f.slug))}>
            {t('badge_unpin')}
          </button>
        ) : !full ? (
          <button className="btn btn-green min-h-[46px] w-full px-4" disabled={saving} onClick={() => onSave([...slugs, f.slug])}>
            {t('badge_pin')}
          </button>
        ) : (
          <div>
            <p className="text-[13px] font-black">{t('badge_replace')}</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {pinned.map((p) => (
                <button
                  key={p.slug}
                  className="flex flex-col items-center gap-1 rounded-2xl border-2 border-[var(--border)] px-1 py-2 text-[11.5px] font-black leading-tight"
                  disabled={saving}
                  aria-label={t('badge_replace_one', { name: tr(p.title) })}
                  onClick={() => onSave(slugs.map((x) => (x === p.slug ? f.slug : x)))}
                >
                  <LevelBadge icon={p.icon} level={p.level} max={p.maxLevel} size={40} pips={false} />
                  <span className="line-clamp-1">{tr(p.title)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
