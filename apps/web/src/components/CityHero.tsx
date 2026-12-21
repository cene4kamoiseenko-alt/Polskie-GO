/**
 * Банер города (главная, профиль): фото города, а пока его нет — рисунок (CityDrawing, грузится отдельно).
 */
import { memo, useEffect, useState, type ReactNode } from 'react';
import { cityArtImage } from '../lib/assets';
import { ArtImage } from './ArtImage';
import type { CityDrawing as Drawing, CityDrawingProps } from './CityDrawing';

/** Рисунок появляется, когда загрузится; до того и без сети — фон цвета города, экран не падает. */
function LazyDrawing(props: CityDrawingProps) {
  const [Art, setArt] = useState<typeof Drawing | null>(null);
  useEffect(() => {
    let live = true;
    import('./CityDrawing').then((m) => { if (live) setArt(() => m.CityDrawing); }, () => undefined);
    return () => { live = false; };
  }, []);
  return Art ? <Art {...props} /> : null;
}

const VEIL = 'linear-gradient(180deg, rgba(255,255,255,0.30), rgba(8,18,48,0.35))';

export const CityHero = memo(function CityHero({ slug, color, name, height = 236, className = '', children, evening, sign = true, skyline, eager, sizes = '100vw' }: { slug: string; color: string; name: string; height?: number; className?: string; children?: ReactNode; evening?: boolean; sign?: boolean; /** Невисока картка: панорама з пам'ятками праворуч (без площі на передньому плані). */ skyline?: boolean; /** Перший екран (банер головної, уроків): без lazy. */ eager?: boolean; /** Ширина на екрані для вибору варіанта з srcset. */ sizes?: string }) {
  const photo = cityArtImage(slug);
  // Позиціонування задає батько (absolute) або сам банер (relative) — обидва класи разом конфліктують.
  const pos = /\babsolute\b/.test(className) ? '' : 'relative';
  if (photo) {
    return (
      <div className={`${pos} overflow-hidden ${className}`} style={{ height, backgroundColor: color, backgroundImage: VEIL }}>
        {/* Фото города появляется плавно, когда загружено целиком (а не сверху вниз по кусочкам); пока грузится — фон цвета города. */}
        <ArtImage src={photo.src} srcSet={photo.srcSet} sizes={photo.srcSet ? sizes : undefined} eager={eager} />
        {children}
      </div>
    );
  }
  return (
    <div className={`${pos} overflow-hidden ${className}`} style={{ height, backgroundColor: color, backgroundImage: VEIL }}>
      <LazyDrawing slug={slug} color={color} name={name} evening={evening} sign={sign} skyline={skyline} />
      {children}
    </div>
  );
});
