import { type ComponentType, lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { SplashScene } from './components/Splash';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { LazyMotion, MotionConfig, loadMotionFeatures, motion } from './lib/motion';
import { I18nProvider, preloadLang, profileLang, rememberLang } from './i18n';
import { tg, setTelegramColors, startParam } from './lib/telegram';
import { peekLaunchRoute, takeLaunchRoute, takeLaunchSource } from './lib/launch';
import { useMe } from './lib/queries';
import { configureAudio, setSoundEnabled, stopSpeech } from './lib/audio';
import { ApiError, api } from './lib/api';
import { bootFinish, bootMark, splashMin } from './lib/boot';
import { reportStart } from './lib/metrics';
import { homeHeroReady, preloadArt, preloadProfileCover } from './lib/heroArt';
import mapArt from './assets/map/poland-map.webp';
import mapBadge from './assets/map/zakopane-medallion.webp';
import { BottomNav, EdgeSwipeBack, ErrorState, ScreenSkeleton, ToastProvider } from './components/ui';
import { Beaver } from './components/Beaver';
import { ScreenBoundary } from './components/ScreenBoundary';

import { HomeScreen } from './screens/Home';

const Onboarding = lazy(() => import('./screens/Onboarding'));
const Welcome = lazy(() => import('./screens/Welcome'));
// Calling import() ahead of time warms the network cache, but React.lazy
// still suspends once on first render. Use the already resolved screen when
// available and keep its identity stable if a cold load finishes mid-visit.
function tabScreen(load: () => Promise<{ default: ComponentType }>) {
  let loaded: ComponentType | undefined;
  const preload = () => load().then((module) => {
    loaded = module.default;
    return module;
  });
  const Lazy = lazy(preload);
  function Screen() {
    const [Page] = useState(() => loaded ?? Lazy);
    return <Page />;
  }
  return { Screen, preload };
}
const { Screen: MapScreen, preload: preloadMap } = tabScreen(() => import('./screens/Map'));
const LearnScreen = lazy(() => import('./screens/Learn'));
const LessonScreen = lazy(() => import('./screens/Lesson'));
const ContinueScreen = lazy(() => import('./screens/Continue'));
const QuestsScreen = lazy(() => import('./screens/Quests'));
const StoryScreen = lazy(() => import('./screens/Story'));
const { Screen: ProfileScreen, preload: preloadProfile } = tabScreen(() => import('./screens/Profile'));
const ShopScreen = lazy(() => import('./screens/Shop'));
const HouseScreen = lazy(() => import('./screens/House'));
const DiaryScreen = lazy(() => import('./screens/Diary'));
const DictionaryScreen = lazy(() => import('./screens/Dictionary'));
const ExamsScreen = lazy(() => import('./screens/Exams'));
const SocialScreen = lazy(() => import('./screens/Social'));
const PremiumScreen = lazy(() => import('./screens/Premium'));
const SettingsScreen = lazy(() => import('./screens/Settings'));
const AchievementsScreen = lazy(() => import('./screens/Achievements'));
const GrammarScreen = lazy(() => import('./screens/Grammar'));
const MissionsScreen = lazy(() => import('./screens/Missions'));
const MissionScreen = lazy(() => import('./screens/Mission'));
const PassportScreen = lazy(() => import('./screens/Passport'));
const PlayerScreen = lazy(() => import('./screens/Player'));
const SlangScreen = lazy(() => import('./screens/Slang'));
const PassScreen = lazy(() => import('./screens/Pass'));
const RecapScreen = lazy(() => import('./screens/Recap'));
// «Потянуть вниз — обновить»: отдельный чанк, подключается уже после старта (бюджет JS холодного старта).
const PullToRefresh = lazy(() => import('./components/PullToRefresh'));

const TAB_ROUTES = ['/', '/learn', '/map', '/life', '/quests', '/profile'];

function useTheme(pref: 'auto' | 'light' | 'dark' | undefined) {
  const [systemDark, setSystemDark] = useState(() => (tg ? tg.colorScheme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches));
  useEffect(() => {
    if (tg) {
      const h = () => setSystemDark(tg!.colorScheme === 'dark');
      tg.onEvent('themeChanged', h);
      return () => tg?.offEvent('themeChanged', h);
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const h = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  // «Авто» — як у Telegram (або системі); явний вибір має пріоритет.
  const dark = pref === 'dark' ? true : pref === 'light' ? false : systemDark;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('light', !dark);
    setTelegramColors(dark ? '#07182C' : '#fff7ec');
  }, [dark]);
}

function Splash() {
  return <SplashScene loading />;
}

/** Перший справжній екран змонтовано — запуск завершено. */
function BootDone() {
  useEffect(() => bootMark('screen'), []);
  return null;
}

/**
 * Після старту у вільний час підвантажуємо екрани двома хвилями: спершу найімовірніші переходи
 * з головної (урок, навчання), потім решта вкладок. Хвиля вантажиться паралельно —
 * послідовне завантаження під повільним CPU не встигало до першого натискання (perf: вкладки ×2 довше).
 * У режимі заощадження трафіку або на 2G нічого наперед не вантажимо.
 */
const PREFETCH_WAVES: (() => Promise<unknown>)[][] = [
  [() => import('./screens/Lesson'), () => preloadMap(), () => import('./screens/Learn')],
  [
    () => import('./screens/Quests'), () => preloadProfile(), () => import('./screens/Missions'), () => import('./screens/Mission'), () => import('./screens/Dictionary'),
  ],
  // Фони вкладок (карта ≈210 КБ, обкладинка профілю) — останньою хвилею, коли код екранів уже є:
  // одразу після заставки вони відбирали канал у головної, холодний старт +0,65 с (npm run perf, 2026-12-21).
  [() => preloadArt({ src: mapArt }), () => preloadArt({ src: mapBadge }), async () => preloadProfileCover()],
];
/** Минимум показа заставки уже выдержан в этом запуске (повторные монтирования App не ждут). */
let minSplashDone = false;
/**
 * Картинки баннера главной (lib/heroArt.ts: фон, Бобек) заставка ждёт не дольше этого, считая от ответа /me: на медленной сети
 * вход не затягивается, а фон, если не успел, проявится целиком чуть позже (ArtImage). С кешем всё готово сразу.
 */
const HERO_WAIT_MS = 1200;
let heroWaitDone = false;
let prefetched = false;
function canPrefetch() {
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !conn?.saveData && !/(^|-)2g$/.test(conn?.effectiveType ?? '');
}
function prefetchScreens() {
  if (prefetched || !canPrefetch()) return;
  prefetched = true;
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
  const idle = (cb: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 300));
  const wave = (i: number) => {
    const loads = PREFETCH_WAVES[i];
    if (!loads) return;
    // Помилку не показуємо: це лише попереднє завантаження, справжній перехід обробить ScreenBoundary.
    void Promise.allSettled(loads.map((load) => load())).then(() => idle(() => wave(i + 1)));
  };
  idle(() => wave(0));
}

// Only the boot timers need the global request count. Keep unrelated query
// changes from rendering the current screen and navigation again.
function IdleFeatures() {
  const [ready, setReady] = useState(false);
  return ready ? (
    <Suspense fallback={null}><PullToRefresh /></Suspense>
  ) : (
    <WaitForIdle onReady={setReady} />
  );
}

function WaitForIdle({ onReady }: { onReady: (ready: boolean) => void }) {
  const fetching = useIsFetching();
  // Повільний запит не відкладає передзавантаження вкладок назавжди: не пізніше ніж за 5 с.
  useEffect(() => {
    const late = setTimeout(prefetchScreens, 5000);
    return () => clearTimeout(late);
  }, []);
  useEffect(() => {
    if (fetching > 0) return;
    // The gap between /me and the initial screen requests is also idle.
    // Wait for a continuous quiet window before starting the other chunks.
    const prefetch = setTimeout(prefetchScreens, 600);
    const refresh = setTimeout(() => onReady(true), 1500);
    return () => {
      clearTimeout(prefetch);
      clearTimeout(refresh);
    };
  }, [fetching, onReady]);
  return null;
}

export function App() {
  const me = useMe();
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => () => stopSpeech(), [loc.pathname]);
  const lang = profileLang(me.data?.settings.uiLanguage, tg?.initDataUnsafe.user?.language_code);
  useEffect(() => {
    if (me.data) rememberLang(lang);
  }, [me.data, lang]);
  useTheme(me.data?.settings.theme);
  useEffect(() => {
    setSoundEnabled(me.data?.settings.soundEnabled ?? true);
    configureAudio({ base: me.data?.audio?.base ?? null });
  }, [me.data?.settings.soundEnabled, me.data?.audio?.base]);

  // Глибокі посилання: startapp=lesson_<id>, story_<slug>, premium
  useEffect(() => {
    const p = startParam();
    if (!me.data?.onboarded || !p) return;
    if (p === 'premium') nav('/premium');
    else if (p.startsWith('story_')) nav(`/story/${p.slice(6)}`);
  }, [me.data?.onboarded, nav]);

  // Кнопки Telegram-бота: ?bot_screen=<екран> (або startapp=screen_<екран> у чатах без web_app-кнопок).
  // Лише білий список маршрутів, один перехід після входу; новичок спершу проходить знайомство (його завершення бере маршрут сам).
  // Карточка бота (2026-11-24): «открыл карточку» — один раз за запуск, после входа (для отчёта в админке и паузы неоткрытых карточек).
  useEffect(() => {
    if (!me.data) return;
    const src = takeLaunchSource();
    if (src?.startsWith('card_')) void api('/engage/opened', { body: { src } }).catch(() => undefined);
  }, [me.data]);

  const launching = !!peekLaunchRoute() && !!me.data?.onboarded;
  useEffect(() => {
    if (!me.data?.onboarded) return;
    const route = takeLaunchRoute();
    if (route) nav(route, { replace: true });
  }, [me.data?.onboarded, nav]);

  const showNav = TAB_ROUTES.includes(loc.pathname);
  const reduced = me.data?.settings.reducedMotion;
  // Налаштування «Менше анімацій» діє і на CSS-анімації (MotionConfig керує лише framer-motion).
  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', !!reduced);
  }, [reduced]);
  const badges = useMemo(() => ({ quests: 0, profile: me.data?.counters.unseenAchievements ?? 0 }), [me.data]);

  useEffect(() => {
    if (me.data) bootMark('profile');
  }, [me.data]);

  // Минимальное время показа заставки (splashMin(): SPLASH_MIN_MS при первом запуске за день, повторные — без паузы) от начала загрузки страницы: на быстром соединении её не успевали увидеть. Пауза нужна только если всё
  // уже загружено раньше минимума: смуга за остаток времени доходит до 100 %. Ошибка заставку не удерживает.
  const [minShown, setMinShown] = useState(() => minSplashDone || performance.now() >= splashMin());
  useEffect(() => {
    if (minShown || !me.data) return;
    const left = splashMin() - performance.now();
    if (left <= 0) {
      minSplashDone = true;
      setMinShown(true);
      return;
    }
    bootFinish(performance.now() + left);
    const id = setTimeout(() => {
      minSplashDone = true;
      setMinShown(true);
    }, left);
    return () => clearTimeout(id);
  }, [minShown, me.data]);

  // Первый экран — главная: заставка ждёт картинки её баннера — фон и Бобека (не дольше HERO_WAIT_MS), чтобы они не
  // прорисовывались по кусочкам у всех на глазах.
  const heroFirst = !!me.data?.onboarded && !launching && loc.pathname === '/';
  const [heroShown, setHeroShown] = useState(() => heroWaitDone);
  useEffect(() => {
    if (heroShown || !me.data) return;
    let live = true;
    const done = () => {
      if (!live) return;
      heroWaitDone = true;
      setHeroShown(true);
    };
    if (!heroFirst) {
      done();
      return;
    }
    // Вместе со словарём языка профиля: иначе на медленной сети подписи на миг показываются на другом языке.
    const heroWait = new AbortController();
    void Promise.all([homeHeroReady(heroWait.signal), preloadLang(lang).catch(() => undefined)]).then(done);
    const id = setTimeout(() => { heroWait.abort(); done(); }, HERO_WAIT_MS);
    return () => {
      live = false;
      heroWait.abort();
      clearTimeout(id);
    };
  }, [heroShown, me.data, heroFirst]); // eslint-disable-line react-hooks/exhaustive-deps
  const splashDone = minShown && heroShown;

  // Профіль не завантажився через мережу — коли зв'язок повернеться, пробуємо знову самі.
  const failed = !!me.error;
  useEffect(() => {
    if (!failed) return;
    const retry = () => void me.refetch();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps

  let body;
  if (me.isLoading) body = <SplashScene loading onRetry={() => void me.refetch()} />;
  else if (me.error instanceof ApiError && me.error.code === 'welcome_required') {
    // Первый запуск вне Telegram (Android-приложение, веб): сначала выбор — гость или код из Telegram.
    body = (
      <ScreenBoundary resetKey="welcome">
        <Suspense fallback={<Splash />}>
          <Welcome onDone={() => void me.refetch()} />
        </Suspense>
      </ScreenBoundary>
    );
  } else if (me.error) {
    const banned = me.error instanceof ApiError && me.error.code === 'banned';
    body = banned ? <ErrorState error={new Error('banned')} /> : <SplashScene error onRetry={() => me.refetch()} />;
  } else if (me.data && !me.data.onboarded && !loc.pathname.startsWith('/lesson')) {
    body = (
      <ScreenBoundary resetKey="onboarding">
        <Suspense fallback={<Splash />}>
          <BootDone />
          <Onboarding />
        </Suspense>
      </ScreenBoundary>
    );
  } else {
    body = (
      <>
        {/* Новий екран з'являється одразу (без очікування анімації виходу попереднього). */}
        <motion.main
            key={showNav ? 'tabs' : loc.pathname}
            data-screen={loc.pathname.split('/')[1] || 'home'}
            initial={showNav ? false : { opacity: 0.65 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className={showNav ? 'nav-pad' : ''}
          >
            <ScreenBoundary resetKey={loc.pathname}>
            <Suspense fallback={<ScreenSkeleton />}>
              <BootDone />
              {launching ? <ScreenSkeleton /> : (
              <Routes location={loc}>
                <Route path="/" element={<HomeScreen />} />
                <Route path="/map" element={<MapScreen />} />
                {/* Старый адрес вкладки «Мир» (сборка 2026-11-15 утром) — теперь это карта во вкладке «Учёба». */}
                <Route path="/world" element={<Navigate to="/map" replace />} />
                <Route path="/learn" element={<LearnScreen />} />
                <Route path="/lesson/:lessonId" element={<LessonScreen />} />
                <Route path="/practice/:mode" element={<LessonScreen />} />
                <Route path="/continue" element={<ContinueScreen />} />
                <Route path="/quests" element={<QuestsScreen />} />
                <Route path="/story/:slug" element={<StoryScreen />} />
                <Route path="/profile" element={<ProfileScreen />} />
                <Route path="/achievements" element={<AchievementsScreen />} />
                <Route path="/shop" element={<ShopScreen />} />
                <Route path="/house" element={<HouseScreen />} />
                <Route path="/diary" element={<DiaryScreen />} />
                <Route path="/dictionary" element={<DictionaryScreen />} />
                {/* ИИ-репетитор убран (владелец 2026-11-04): старые ссылки ведут на главную. */}
                <Route path="/ai" element={<Navigate to="/" replace />} />
                <Route path="/exams" element={<ExamsScreen />} />
                <Route path="/grammar" element={<GrammarScreen />} />
                <Route path="/social" element={<SocialScreen />} />
                <Route path="/premium" element={<PremiumScreen />} />
                <Route path="/settings" element={<SettingsScreen />} />
                <Route path="/life" element={<MissionsScreen />} />
                <Route path="/life/:slug" element={<MissionScreen />} />
                <Route path="/passport" element={<PassportScreen />} />
                <Route path="/player/:id" element={<PlayerScreen />} />
                <Route path="/slang" element={<SlangScreen />} />
                <Route path="/pass" element={<PassScreen />} />
                {/* Итоги года с Бобеком (docs/RECAP_RU.md): вне сезона экран сам ведёт на главную. */}
                <Route path="/recap" element={<RecapScreen />} />
                <Route path="*" element={<HomeScreen />} />
              </Routes>
              )}
            </Suspense>
            </ScreenBoundary>
          </motion.main>
        {showNav && <BottomNav badge={badges} />}
      </>
    );
  }

  // Замер запуска (lib/metrics.ts): первый экран без заставки — один раз за загрузку страницы.
  const ready = !!me.data && splashDone;
  useEffect(() => {
    if (ready) reportStart();
  }, [ready]);

  // Пауза минимального показа: заставка сверху, а первый экран уже грузится под ней (скрыт и недоступен), чтобы к концу паузы быть готовым, а не начинать загрузку после неё.
  const holding = !!me.data && !splashDone;
  // Uncover the same tree after boot. Replacing it here used to throw away
  // the prepared hero canvas and mount the entire current screen twice.
  const shown = (
    <>
      {(!holding || me.data?.onboarded) && (
        <div
          aria-hidden={holding || undefined}
          style={holding ? { position: 'fixed', inset: 0, overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none' } : { display: 'contents' }}
          {...(holding ? { inert: '' } as object : {})}
        >
          {body}
        </div>
      )}
      {holding && <SplashScene loading onRetry={() => void me.refetch()} />}
    </>
  );

  return (
    <I18nProvider lang={lang}>
      <LazyMotion features={loadMotionFeatures}>
        <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>
          <ToastProvider>
            <div className="safe-top mx-auto min-h-full max-w-xl">{shown}</div>
            <EdgeSwipeBack />
            {me.data?.onboarded && <IdleFeatures />}
          </ToastProvider>
        </MotionConfig>
      </LazyMotion>
    </I18nProvider>
  );
}
