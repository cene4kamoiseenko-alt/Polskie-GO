import { artAvailable, preloadArt } from '../lib/heroArt';
import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Картинка-фон (главная, профиль, баннер города): появляется плавно, когда раскодирована целиком, а не сверху вниз по
 * кусочкам, пока идут байты; до этого виден фон контейнера. Уже загруженная (из кеша, заранее) — сразу, без проявления.
 */
export function ArtImage({ src, srcSet, sizes, alt = '', className = 'absolute inset-0 h-full w-full object-cover', eager }: { src: string; srcSet?: string; sizes?: string; alt?: string; className?: string; eager?: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  const cached = eager && artAvailable({ src, srcSet, sizes });
  const [state, setState] = useState({ src, ready: !!cached, fade: false });
  const current = state.src === src ? state : { src, ready: false, fade: false };
  useLayoutEffect(() => {
    const img = ref.current;
    if (!img) return;
    if (eager) void preloadArt({ src, srcSet, sizes }, 'high');
    // До первой отрисовки: картинка уже есть — показываем без проявления (переходы между вкладками не мигают).
    if (cached || (img.complete && img.naturalWidth > 0)) {
      setState((prev) => prev.src === src && prev.ready && !prev.fade ? prev : { src, ready: true, fade: false });
      return;
    }
    let live = true;
    const show = () => { if (live) setState({ src, ready: true, fade: true }); };
    // decode() ждёт, пока кадр готов к показу целиком; при ошибке показываем как есть.
    if (img.decode) void img.decode().then(show, show);
    else img.addEventListener('load', show, { once: true });
    img.addEventListener('error', show, { once: true });
    return () => {
      live = false;
      img.removeEventListener('load', show);
      img.removeEventListener('error', show);
    };
  }, [src, srcSet, sizes, eager]);
  return (
    <img
      ref={ref}
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      className={className}
      style={{ opacity: cached || current.ready ? 1 : 0, transition: current.fade && !cached ? 'opacity 100ms ease-out' : undefined }}
      loading={eager ? 'eager' : 'lazy'}
      data-hero-art=""
      decoding={cached ? 'sync' : 'async'}
      draggable={false}
    />
  );
}
