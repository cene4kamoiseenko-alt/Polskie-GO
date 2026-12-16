import { useQuery } from '@tanstack/react-query';
import { useT } from '../i18n';
import { api } from '../lib/api';
import { Card, EmptyState, ErrorState, Progress, ScreenHeader, ScreenSkeleton } from '../components/ui';
import { CityHero } from '../components/CityHero';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ITEM_PICTO, PictoTile } from '../components/pictograms/Pictogram';

type Entry = {
  city: { id: string; slug: string; namePl: string; name: never; emoji: string; color: string; theme: never };
  unlockedAt: string;
  completedAt: string | null;
  progress: number;
  topics: never[];
  quests: { slug: string; title: never; icon: string }[];
  souvenirs: { slug: string; name: never }[];
};

export default function DiaryScreen() {
  const nav = useNavigate();
  const { t, tr, date } = useT();
  const q = useQuery({ queryKey: ['diary'], queryFn: () => api<Entry[]>('/me/diary') });
  if (q.isLoading) return <ScreenSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="pb-6">
      <ScreenHeader title={t('diary_title')} />
      <div className="space-y-4 px-4">
        {!q.data!.length && <EmptyState text={t('diary_empty')} />}
        {q.data!.map((e) => (
          <Card key={e.city.id} className="overflow-hidden">
            <button type="button" className="diary-city" onClick={() => nav('/learn?city=' + e.city.id)}>
              <CityHero slug={e.city.slug} color={e.city.color} name={e.city.namePl} sign={false} height={168} className="absolute inset-0 !h-full" />
              <span className="diary-shade" />
              <span className="relative flex-1">
                <span className="block text-2xl font-black">{e.city.namePl}</span>
                <span className="block text-sm font-bold">{tr(e.city.theme)}</span>
              </span>
              {e.completedAt && <span className="rotate-12 rounded-lg border-2 border-white px-2 py-1 text-xs font-black">✓ 100%</span>}
              <Icon name="chevron-right" className="relative" size={23} />
            </button>
            <div className="space-y-2 p-4 text-sm">
              <div className="muted font-bold">{t('diary_opened', { date: date(e.unlockedAt) })}{e.completedAt && ` · ${t('diary_completed', { date: date(e.completedAt) })}`}</div>
              <Progress value={e.progress} height={8} />
              {e.topics.length > 0 && (
                <div>
                  <b>{t('diary_topics')}:</b> {e.topics.map((x) => tr(x)).join(' · ')}
                </div>
              )}
              {e.quests.length > 0 && (
                <div>
                  <b>{t('diary_quests')}:</b> {e.quests.map((x) => tr(x.title)).join(', ')}
                </div>
              )}
              <div className="flex items-center gap-2">
                <b>{t('diary_souvenirs')}:</b>
                {e.souvenirs.length ? e.souvenirs.map((s) => <span key={s.slug} title={tr(s.name)} className="inline-block"><PictoTile spec={ITEM_PICTO[s.slug] ?? null} size={30} /></span>) : <span className="muted">—</span>}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
