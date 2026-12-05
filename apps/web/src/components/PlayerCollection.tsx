/**
 * Колекція гравця (2026-11-30, GET /api/players/:id): очки колекції з розбивкою, вітрина значків і образи.
 * Ті самі блоки — у своєму профілі (з переходами до значків, паспорта й крамниці) і в чужому (лише для читання).
 * Колір сегмента ніколи не єдиний носій змісту: у легенді — назва і число, сегменти йдуть у сталому порядку.
 */
import { memo } from 'react';
import { useT, type TKey } from '../i18n';
import type { PlayerBadge, PlayerCollection } from '../lib/types';
import { LevelBadge, levelTone } from './Illustrations';
import { Art } from './GameArt';
import { Progress } from './ui';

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

/** Сталий порядок і кольори частин: значки — золото, картки — небо, образи — фіалка (різна світлота для CVD). */
const PARTS: { key: keyof Omit<PlayerCollection, 'score'>; label: TKey; color: string }[] = [
  { key: 'badges', label: 'collection_badges', color: '#FFC857' },
  { key: 'cards', label: 'collection_cards', color: '#36B9FF' },
  { key: 'looks', label: 'collection_looks', color: '#9D69FF' },
];

export const CollectionScore = memo(function CollectionScore({ c, hint }: { c: PlayerCollection; hint?: boolean }) {
  const { t } = useT();
  const parts = PARTS.filter((p) => c[p.key] > 0);
  return (
    <div className="card p-3.5" data-collection-score={c.score}>
      <div className="flex items-center gap-3">
        <Art name="trophy" size={46} />
        <div className="min-w-0 flex-1">
          <div className="muted text-[11.5px] font-black uppercase tracking-wide">{t('collection_score')}</div>
          <div className="text-[30px] font-black leading-none tabular-nums">{c.score}</div>
        </div>
      </div>
      {/* Розбивка: смуга з сегментами (2 px проміжок) і легенда з числами. */}
      <div className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-[var(--bg-muted)]" aria-hidden>
        {parts.map((p) => (
          <span key={p.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ flexGrow: c[p.key], flexBasis: 0, background: p.color }} />
        ))}
      </div>
      <ul className="mt-2 grid grid-cols-3 gap-1" data-collection-legend>
        {PARTS.map((p) => (
          <li key={p.key} className="flex min-w-0 items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 leading-tight">
              <span className="muted block truncate text-[11px] font-bold">{t(p.label)}</span>
              <span className="block text-[14px] font-black tabular-nums">{c[p.key]}</span>
            </span>
          </li>
        ))}
      </ul>
      {hint && <p className="muted mt-2 text-[12px] font-semibold leading-snug">{t('collection_hint')}</p>}
    </div>
  );
});

/** Вітрина: до трьох значків. `empty` — що показати, коли значків немає (свій профіль підказує, чужий — коротко). */
export const ShowcaseRow = memo(function ShowcaseRow({ badges, empty }: { badges: PlayerBadge[]; empty: string }) {
  const { tr } = useT();
  if (!badges.length) return <p className="muted py-2 text-center text-[13px] font-semibold leading-snug">{empty}</p>;
  return (
    <div className="grid grid-cols-3 gap-2" data-player-showcase>
      {badges.map((b) => (
        <div key={b.slug} className="flex min-w-0 flex-col items-center gap-1 text-center" data-badge={b.slug} data-level={b.level}>
          <LevelBadge icon={b.icon} level={b.level} max={b.maxLevel} size={66} />
          <span className="line-clamp-1 max-w-full text-[12.5px] font-black leading-tight" data-badge-title>{tr(b.title)}</span>
          <LevelChip level={b.level} name={b.levelName} />
        </div>
      ))}
    </div>
  );
});

/** Образи: скільки з крамниці (з 18) і нагород (з 6), плюс речі з минулих колекцій. */
export const LooksRow = memo(function LooksRow({ looks }: { looks: { shop: number; shopTotal: number; rewards: number; rewardsTotal: number; archive: number } }) {
  const { t } = useT();
  const rows: [TKey, number, number, string][] = [
    ['looks_shop', looks.shop, looks.shopTotal, '#9D69FF'],
    ['looks_rewards', looks.rewards, looks.rewardsTotal, '#FFC857'],
  ];
  return (
    <div className="space-y-2" data-player-looks>
      {rows.map(([key, n, total, color]) => (
        <div key={key}>
          <div className="flex items-baseline justify-between gap-2 text-[13px] font-black">
            <span>{t(key)}</span>
            <span className="tabular-nums">{n}/{total}</span>
          </div>
          <Progress value={n} max={total} height={7} color={color} />
        </div>
      ))}
      {looks.archive > 0 && <p className="muted text-[12px] font-bold">{t('looks_archive', { n: looks.archive })}</p>}
    </div>
  );
});
