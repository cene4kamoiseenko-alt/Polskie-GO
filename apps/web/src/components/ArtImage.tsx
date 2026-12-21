import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Картинка-фон (главная, профиль, баннер города): появляется плавно, когда раскодирована целиком, а не сверху вниз по
 * кусочкам, пока идут байты; до этого виден фон контейнера. Уже загруженная (из кеша, заранее) — сразу, без проявления.
 */
export function ArtImage({ src, srcSet, sizes, alt = '', className = 'absolute inset-0 h-full w-full object-cover', eager }: { src: string; srcSet?: string; sizes?: string; alt?: string; className?: string; eager?: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<{ src: string; ready: boolean; fade: boolean }>({ src, ready: false, fade: false });
  const current = state.src === src ? state : { src, ready: false, fade: false };
  useLayoutEffect(() => {
    const img = ref.current;
    if (!img) return;
    // До первой отрисовки: картинка уже есть — показываем без проявления (переходы между вкладками не мигают).
    if (img.complete && img.naturalWidth > 0) {
      setState({ src, ready: true, fade: false });
      return;
    }
    let live = true;
    const show = () => { if (live) setState({ src, ready: true, fade: true }); };
    // decode() ждёт, пока кадр готов к показу целиком; при ошибке показываем как есть.
    if (img.decode) void img.decode().then(show, show);
    else img.addEventListener('load', show, { once: true });
    img.addEventListener('error', show, { once: true });
    return () => { live = false; };
  }, [src]);
  return (
    <img
      ref={ref}
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      className={className}
      style={{ opacity: current.ready ? 1 : 0, transition: current.fade ? 'opacity 220ms ease-out' : undefined }}
      loading={eager ? 'eager' : 'lazy'}
      data-hero-art=""
      decoding="async"
      draggable={false}
    />
  );
}
