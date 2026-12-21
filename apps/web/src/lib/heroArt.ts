/**
 * Фон главной (за Бобеком) и обложка профиля: какая картинка будет на экране, и её загрузка заранее, чтобы фон не
 * прорисовывался по кусочкам у игрока на глазах (жалоба владельца 2026-12-18). Главная — сразу при старте, параллельно со
 * входом (main.tsx), и заставка ждёт её недолго (App.tsx); профиль — в паузе после первого экрана, вместе с его кодом.
 * Адреса те же (src, srcset, sizes), что у <img> на экране: браузер берёт картинку из кеша, а не грузит второй раз.
 */
import { cityArtImage } from './assets';
import { markets, scenery, type Scenery } from './winter';
import { readLastCity } from './lastCity';
import square from '../assets/home/square.webp';
import evening from '../assets/home/evening.webp';

/**
 * `tint` — фон под картинкой, пока она не появилась: средние цвета верха и низа самой картинки (замер sharp 2026-12-18),
 * чтобы проявление было мягким, без вспышки чужого цвета. Для фото городов фон — цвет города (CityHero).
 */
export type HeroArt = { src: string; srcSet?: string; sizes?: string; tint?: string };

const tint = (top: string, bottom: string) => `linear-gradient(180deg, ${top}, ${bottom})`;
const MARKET_TINT: Record<Exclude<Scenery, 'normal'>, string> = { day: tint('#88a6be', '#a68688'), night: tint('#474d68', '#a97f7c') };
const SQUARE_TINT = tint('#46cbff', '#bb9c9d');
const EVENING_TINT = tint('#31328d', '#664c87');

function cityPhoto(slug: string): HeroArt | null {
  const photo = cityArtImage(slug);
  return photo ? { src: photo.src, srcSet: photo.srcSet, sizes: photo.srcSet ? '100vw' : undefined } : null;
}

/** Фон главной: ярмарка в сезон, площадь — у Варшавы, фото города; null — город рисуется SVG, грузить нечего. */
export function homeHeroArt(slug: string, backdrop: Scenery): HeroArt | null {
  if (backdrop !== 'normal') return { src: markets[backdrop], tint: MARKET_TINT[backdrop] };
  if (slug === 'warszawa') return { src: square, tint: SQUARE_TINT };
  return cityPhoto(slug);
}

/** Обложка профиля: ночная ярмарка в сезон, вечерняя Варшава, фото города; null — город рисуется SVG. */
export function profileCoverArt(slug: string | undefined, backdrop: Scenery): HeroArt | null {
  if (backdrop !== 'normal') return { src: markets.night, tint: MARKET_TINT.night };
  if (!slug || slug === 'warszawa') return { src: evening, tint: EVENING_TINT };
  return cityPhoto(slug);
}

// Keep a small number of decoded source images alive across tab unmounts.
// A resolved Promise alone does not keep the browser's image resource alive.
const loading = new Map<string, { image: HTMLImageElement; ready: Promise<void> }>();
const artKey = (art: HeroArt) => [art.src, art.srcSet ?? '', art.srcSet ? (art.sizes ?? '100vw') : ''].join('|');
export function artAvailable(art: HeroArt) {
  const img = loading.get(artKey(art))?.image;
  return !!img?.complete && img.naturalWidth > 0;
}

export function preloadArt(art: HeroArt | null, priority: 'high' | 'low' = 'low'): Promise<void> {
  if (!art || typeof Image === 'undefined') return Promise.resolve();
  const key = artKey(art);
  const existing = loading.get(key);
  if (existing) {
    loading.delete(key);
    loading.set(key, existing);
    return existing.ready;
  }
  const image = new Image();
  image.fetchPriority = priority;
  image.decoding = 'async';
  if (art.srcSet) {
    image.sizes = art.sizes ?? '100vw';
    image.srcset = art.srcSet;
  }
  image.src = art.src;
  const ready = (image.decode ? image.decode() : new Promise<void>((ok, fail) => {
    image.onload = () => ok();
    image.onerror = fail;
  })).catch(() => {
    if (loading.get(key)?.image === image) loading.delete(key);
  });
  loading.set(key, { image, ready });
  if (loading.size > 14) loading.delete(loading.keys().next().value!);
  return ready;
}

let homeReady: Promise<void> = Promise.resolve();

/**
 * Картинки баннера кроме фона: Бобек в надетом образе и значки. Какие они — известно только после ответа /me, поэтому
 * адреса с прошлого запуска запоминаются здесь, и в следующий раз грузятся сразу вместе с фоном. Устаревший адрес
 * (новая сборка, другой образ) просто не пригодится.
 */
const HERO_PICS_KEY = 'pg:hero-pics';
const HERO_PICS_MAX = 8;

function readHeroPics(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(HERO_PICS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && u.startsWith('/assets/')).slice(0, HERO_PICS_MAX) : [];
  } catch {
    return [];
  }
}

function rememberHeroPics(imgs: HTMLImageElement[]) {
  const urls = [...new Set(imgs.map(pathOf))].filter((u) => u.startsWith('/assets/')).slice(0, HERO_PICS_MAX);
  try {
    const v = JSON.stringify(urls);
    if (localStorage.getItem(HERO_PICS_KEY) !== v) localStorage.setItem(HERO_PICS_KEY, v);
  } catch {
    /* хранилище недоступно — просто без запоминания */
  }
}

/** Картинки баннера, которые этот запуск грузит заранее (запомненные прошлым запуском). */
let earlyPics = new Set<string>();

/** Фон главной — по последнему городу этого устройства (новый игрок начинает с Варшавы) и выбранному фону ярмарки. */
export function preloadHomeHero() {
  const pics = readHeroPics();
  earlyPics = new Set(pics);
  homeReady = Promise.all([
    preloadArt(homeHeroArt(readLastCity()?.slug ?? 'warszawa', scenery()), 'high'),
    ...pics.map((src) => preloadArt({ src }, 'high')),
  ]).then(() => undefined);
}

const pathOf = (img: HTMLImageElement) => {
  try {
    return new URL(img.currentSrc || img.src, location.href).pathname;
  } catch {
    return '';
  }
};

/**
 * Верх главной готов: фон и картинки баннера, загруженные заранее (Бобек, значки — со второго запуска), раскодированы
 * в баннере, который рисуется скрытым под заставкой. Картинки, о которых заранее не знали (первый запуск, новый образ),
 * заставку не держат: их ожидание удлинило бы первый вход. Ошибка картинки не держит: она покажется как есть.
 * Сколько ждать всего — решает App (HERO_WAIT_MS).
 */
export function homeHeroReady(signal: AbortSignal): Promise<void> {
  return homeReady.then(() => new Promise<void>((ok) => {
    const check = () => {
      if (signal.aborted) return ok();
      const imgs = [...document.querySelectorAll<HTMLImageElement>('.home-hero img')];
      if (!imgs.length) return void requestAnimationFrame(check); // баннер ещё не отрисован
      rememberHeroPics(imgs.filter((i) => !i.hasAttribute('data-hero-art')));
      const wait = imgs.filter((i) => i.hasAttribute('data-hero-art') || earlyPics.has(pathOf(i)));
      void Promise.all(wait.map((i) => (i.complete || !i.decode ? undefined : i.decode().catch(() => undefined)))).then(() => ok());
    };
    check();
  }));
}

export function preloadProfileCover() {
  void preloadArt(profileCoverArt(readLastCity()?.slug, scenery()));
}
