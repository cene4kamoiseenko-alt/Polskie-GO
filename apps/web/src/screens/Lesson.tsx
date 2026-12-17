import { AnimatePresence, motion } from '../lib/motion';
import { WordTile } from '../components/Illustrations';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useGoBack } from '../lib/back';
import { useT, type TKey } from '../i18n';
import { api, ApiError } from '../lib/api';
import { reportLessonOpen } from '../lib/metrics';
import { homeShot } from '../lib/homeArt';
import { CityBanner } from '../components/Scenery';
import { useJourney, useMe, useRefreshAll } from '../lib/queries';
import type { AnswerResult, FinishResult, SessionStart } from '../lib/types';
import { prefetchSpeech, sfx, stopSpeech } from '../lib/audio';
import { ReportExercise } from '../components/ReportExercise';
import { haptic } from '../lib/telegram';
import { useSwipe } from '../lib/swipe';
import { Beaver } from '../components/Beaver';
import { Icon, type LineIconName } from '../components/Icon';
import { Art } from '../components/GameArt';
import { ComboBadge, ComboTitle } from '../components/ComboPraise';
import { Badge, LevelBadge } from '../components/Illustrations';
import { CityCard } from '../components/CityCard';
import { AchievementQueue, CountUp, Pulse, XpBurst } from '../components/fx';
import { Confetti, EmptyState, ErrorState, Modal, Progress, RichText, ScreenSkeleton, SpeakButton, cx, useBackButton, useToast } from '../components/ui';
import { PronHint } from '../components/PronHint';
import { ExerciseView, correctAnswerText, instructionKey, polishForFeedback, type Payload } from '../exercises/Exercises';

/** Настроение Бобека игрока под картинкой урока по состоянию задания. */
const PLAYER_MOOD = { idle: 'happy', think: 'think', correct: 'cheer', wrong: 'sad' } as const;

/** Підзаголовок завдання (де інструкція потребує уточнення). */
const SUBTITLE: Partial<Record<string, TKey>> = { LISTENING: 'ex_sub_LISTENING', DICTATION: 'ex_sub_DICTATION', PRONUNCIATION: 'ex_sub_PRONUNCIATION' };
import { LessonStage, lessonArt, sceneForRoute, stageBadge, type StageMood } from '../components/LessonStage';
import { Scene } from '../components/Illustrations';
import { isMissionSlug } from '@polski-go/shared';
import { inkOn } from '../lib/color';

type Phase = 'loading' | 'intro' | 'play' | 'finishing' | 'result' | 'error';
const NO_RETRY = new Set(['DIALOGUE', 'SITUATION', 'PRONUNCIATION']);
/** «Не знаю» во входном тесте: вариант, которого нет среди ответов, — сервер засчитывает его как неверный (2026-11-16). */
const DONT_KNOW = '__dont_know';

/** Похвала за серию верных ответов: польское слово (учит заодно) и перевод на язык интерфейса. */
const COMBO_PRAISE: Record<number, [string, TKey]> = {
  3: ['Dobrze!', 'combo_good'],
  5: ['Świetnie!', 'combo_great'],
  10: ['Rewelacja!', 'combo_amazing'],
  15: ['Mistrz!', 'combo_master'],
};

export default function LessonScreen() {
  const { lessonId, mode } = useParams();
  const [search] = useSearchParams();
  const topic = search.get('topic') ?? undefined;
  const { t, tr } = useT();
  const nav = useNavigate();
  const goBack = useGoBack();
  const me = useMe().data;
  const refresh = useRefreshAll();
  const [phase, setPhase] = useState<Phase>('loading');
  const [session, setSession] = useState<SessionStart | null>(null);
  const [error, setError] = useState<unknown>(null);
  const toast = useToast();
  const [queue, setQueue] = useState<string[]>([]);
  const [retried, setRetried] = useState<Set<string>>(new Set());
  const [pos, setPos] = useState(0);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [dialogueDone, setDialogueDone] = useState(false);
  const [firstDone, setFirstDone] = useState(0);
  const [quit, setQuit] = useState(false);
  const [finish, setFinish] = useState<FinishResult | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [resumed, setResumed] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  // Верные ответы подряд — только на экране (на XP и награды не влияет): с трёх показывается «огонёк ×N».
  const [combo, setCombo] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const t0 = performance.now();
    api<SessionStart>('/sessions', { body: lessonId ? { lessonId } : { mode, topic } })
      .then((s) => {
        // Замер открытия урока (lib/metrics.ts): от экрана урока до готовых заданий.
        reportLessonOpen(performance.now() - t0);
        setSession(s);
        if (s.resume?.done.length) {
          // Продовжуємо з першого невиконаного завдання, без повторного вступу.
          const done = new Set(s.resume.done);
          setQueue(s.items.map((i) => i.key).filter((k) => !done.has(k)));
          setFirstDone(done.size);
          setResumed(done.size);
          setPhase('play');
        } else {
          setQueue(s.items.map((i) => i.key));
          setPhase(s.lesson && (s.lesson.kind === 'LESSON' || s.lesson.kind === 'BOSS') ? 'intro' : 'play');
        }
        if (s.timeLimitSec) setTimeLeft(s.timeLimitSec);
      })
      .catch((e) => {
        setError(e);
        setPhase('error');
      });
  }, [lessonId, mode]);

  const items = useMemo(() => new Map(session?.items.map((i) => [i.key, i]) ?? []), [session]);
  const key = queue[pos];
  const item = key ? items.get(key) : undefined;
  // Повторне коло помилок починається після початкової черги (при продовженні вона коротша).
  const isRetry = item ? pos >= (session?.items.length ?? 0) - resumed : false;
  const speed = session?.mode === 'SPEED';
  // Входной тест (2026-11-16): «Не знаю» вместо угадывания, без повторов ошибок, остановка после несданного блока.
  const placement = session?.mode === 'PLACEMENT';
  const [dk, setDk] = useState(false);

  // Stop playback on exercise changes, result/intro screens and leaving the lesson.
  useEffect(() => () => stopSpeech(), [key, phase]);

  // Озвучка поточного й наступного завдання завантажується заздалегідь.
  useEffect(() => {
    const nextItem = queue[pos + 1] ? items.get(queue[pos + 1]) : undefined;
    const texts = [item, nextItem].flatMap((it) => {
      if (!it) return [];
      const d = it.data as unknown as Record<string, unknown>;
      const opts = ((d.options as { text: unknown }[] | undefined) ?? []).map((o) => (typeof o.text === 'string' ? o.text : null));
      return [d.audioText as string, d.text as string, ...opts];
    });
    prefetchSpeech(texts);
  }, [item, pos, queue, items]);

  // Старт уроку: головні фрази всіх завдань наперед (аудіювання, слова, вимова, репліки діалогів) — по дві, у паузах браузера.
  useEffect(() => {
    if (!session) return;
    const texts = session.items.flatMap((it) => {
      const d = it.data as unknown as Record<string, unknown>;
      const steps = (d.steps as { npc?: string }[] | undefined) ?? [];
      return [d.audioText as string, d.text as string, it.type === 'WORD_TRANSLATION' ? (d.pl as string) : null, ...steps.map((s) => s.npc)];
    });
    prefetchSpeech(texts, 40);
  }, [session]);

  const [finishFailed, setFinishFailed] = useState(false);
  const doFinish = useCallback(async () => {
    if (!session) return;
    setPhase('finishing');
    setFinishFailed(false);
    const finishOnce = () => api<FinishResult>(`/sessions/${session.sessionId}/finish`, { body: {} });
    try {
      // Завершення на сервері ідемпотентне: якщо відповідь загубилась (мережа, 5xx), один раз повторюємо —
      // сервер поверне той самий підсумок без нових нагород.
      const r = await finishOnce().catch(async (e) => {
        if (!(e instanceof ApiError) || (e.status !== 0 && e.status < 500)) throw e;
        await new Promise((ok) => setTimeout(ok, 1200));
        return finishOnce();
      });
      setFinish(r);
      setPhase('result');
      if (r.passed) sfx.win();
      await refresh();
    } catch (e) {
      setError(e);
      setFinishFailed(true);
      setPhase('error');
    }
  }, [session, refresh]);

  // Таймер швидкого раунду
  useEffect(() => {
    if (timeLeft === null || phase !== 'play') return;
    if (timeLeft <= 0) {
      void doFinish();
      return;
    }
    const tm = setTimeout(() => setTimeLeft((x) => (x ?? 1) - 1), 1000);
    return () => clearTimeout(tm);
  }, [timeLeft, phase, doFinish]);

  const send = useCallback(
    (p: Payload) => api<AnswerResult>(`/sessions/${session!.sessionId}/answer`, { body: { key, answer: p } }),
    [session, key],
  );

  const check = async (p: Payload | null = payload) => {
    if (!p || !item || checking) return;
    setChecking(true);
    try {
      const r = await send(p);
      setResult(r);
      // Блок теста не сдан — дальше слишком сложно: после «Далее» тест заканчивается.
      if (r.stop) setQueue((q) => q.slice(0, pos + 1));
      if (r.correct) {
        sfx.correct();
        haptic.success();
        setCombo((n) => n + 1);
      } else if (!r.skipped) {
        sfx.wrong();
        haptic.error();
        setCombo(0);
        if (!r.retry) setMistakes((n) => n + 1);
        // Помилку повторимо в кінці уроку (без впливу на оцінку).
        if (!r.retry && !NO_RETRY.has(item.type) && !speed && !placement && !retried.has(item.key)) {
          setQueue((q) => [...q, item.key]);
          setRetried((s) => new Set(s).add(item.key));
        }
      }
      if (!r.retry) setFirstDone((n) => n + 1);
    } catch {
      // Відповідь не дійшла: кажемо про це (раніше помилка мовчки губилась), відповідь можна надіслати ще раз.
      toast(t(typeof navigator !== 'undefined' && navigator.onLine === false ? 'error_offline' : 'answer_failed'), '⚠️');
    } finally {
      setChecking(false);
    }
  };

  const next = useCallback(() => {
    setResult(null);
    setPayload(null);
    setDk(false);
    setDialogueDone(false);
    if (pos + 1 >= queue.length) void doFinish();
    else setPos((p) => p + 1);
  }, [pos, queue.length, doFinish]);

  useEffect(() => {
    if (!speed || !result || phase !== 'play') return;
    const advance = setTimeout(next, result.correct ? 450 : 900);
    return () => clearTimeout(advance);
  }, [speed, result, phase, next]);

  // Свайп влево после проверенного ответа = «Далее» (только когда результат показан, чтобы случайный жест не пропустил вопрос).
  const swipeNext = useSwipe({
    onLeft: phase === 'play' && result && !speed && item && item.type !== 'DIALOGUE' && item.type !== 'SITUATION' ? () => { haptic.tap(); next(); } : undefined,
  });

  const onQuit = useCallback(() => setQuit(true), []);
  useBackButton(phase === 'play' || phase === 'intro' ? onQuit : null);

  if (phase === 'loading') return <ScreenSkeleton />;
  if (phase === 'error') {
    const code = error instanceof ApiError ? error.code : '';
    if (code === 'nothing_due' || code === 'no_mistakes' || code === 'nothing_to_practice' || code === 'topic_locked')
      return (
        <div className="pt-16">
          <EmptyState text={code === 'no_mistakes' ? t('no_mistakes') : code === 'topic_locked' ? t('grammar_locked') : t('nothing_due')} action={<button className="btn btn-primary" onClick={() => nav('/', { replace: true })}>{t('continue')}</button>} />
        </div>
      );
    if (code === 'premium_required') {
      nav('/premium', { replace: true });
      return null;
    }
    // Не вдалося завершити: повторюємо саме завершення (відповіді вже на сервері), а не весь урок.
    return <ErrorState error={error} onRetry={finishFailed ? () => void doFinish() : () => window.location.reload()} />;
  }
  if (!session) return null;

  if (phase === 'intro' && session.lesson) {
    const l = session.lesson;
    // Своей сцены у маршрута нет (или это «квартира»): в городе — панорама города и Бобек игрока поверх (его образ виден и в уроке);
    // без города — фото «Бобек дома» за учёбой. Векторная MIESZKANIE больше не показывается (владелец 2026-11-02).
    // Картинка урока города — та же, что над заданиями (тема маршрута из библиотеки, иначе панорама города); вектор — только без города.
    const introLib = lessonArt(session.place?.citySlug, session.place?.routeSlug, session.place?.routeIcon, session.place?.index);
    const routeScene = !session.place?.citySlug ? sceneForRoute(session.place?.routeSlug) : null;
    const introScene = !introLib && routeScene && routeScene !== 'flat' ? routeScene : null;
    const introCity = !introLib && !introScene ? session.place?.citySlug ?? null : null;
    const introPhoto = !introLib && !introScene && !introCity ? homeShot('study') : null;
    return (
      <div className="lesson-brief min-h-app flex flex-col px-4 pb-6 pt-3">
        <TopClose onClose={onQuit} />
        <div className="flex-1 space-y-4 overflow-y-auto">
          <div className="lesson-stage mission-stage-bg relative overflow-hidden rounded-[26px]" style={{ height: 'clamp(176px, 28vh, 240px)' }} data-intro-stage data-stage-art={introLib ? 'library' : introPhoto ? 'home' : introCity ? 'city' : 'scene'}>
            {introLib ? (
              <img src={introLib.src} srcSet={introLib.srcSet} sizes="(min-width: 576px) 544px, calc(100vw - 32px)" alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: introLib.focus }} decoding="async" draggable={false} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            ) : introPhoto ? (
              <img src={introPhoto.src} srcSet={introPhoto.srcSet} sizes="(min-width: 576px) 544px, calc(100vw - 32px)" alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: introPhoto.pos }} decoding="async" draggable={false} data-intro-photo />
            ) : introCity ? (
              <CityBanner slug={introCity} color={session.place?.color ?? '#36B9FF'} height={180} className="absolute inset-0" shade={false} sizes="(min-width: 576px) 544px, calc(100vw - 32px)" />
            ) : (
              <Scene name={introScene ?? 'flat'} evening={l.kind === 'BOSS' || isMissionSlug(l.slug)} className="absolute inset-0 h-full w-full" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-night/80 via-transparent to-transparent" />
            {session.place && (
              <div className="absolute left-3 top-3 rounded-full bg-night/75 px-3 py-1 text-[12px] font-black uppercase tracking-wide text-white backdrop-blur-sm">
                {session.place.cityName} · {tr(session.place.routeTitle)}
              </div>
            )}
            {!introPhoto && !introLib && <div className="absolute bottom-0 left-1 -mb-3" data-stage-beaver><Beaver mood="explain" size={165} /></div>}
          </div>
          <div>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              <span className="rounded-full bg-sky px-2.5 py-0.5 text-[12px] font-black text-night">{l.cefr}</span>
              {l.variant && (
                <span className="rounded-full bg-xp px-2.5 py-0.5 text-[12px] font-black text-xp-ink" data-lesson-variant={l.variant}>
                  {t('lesson_variant_badge')}
                </span>
              )}
              {isMissionSlug(l.slug) ? (
                <span className="rounded-full bg-xp px-2.5 py-0.5 text-[12px] font-black text-xp-ink">{t('stage_mission')}</span>
              ) : session.place ? (
                <span className="rounded-full bg-elev px-2.5 py-0.5 text-[12px] font-black">{t('stage_lesson_n', { n: session.place.index, total: session.place.count })}</span>
              ) : null}
              <span className="rounded-full bg-elev px-2.5 py-0.5 text-[12px] font-black">{t('stage_tasks_n', { n: session.items.length })}</span>
            </div>
            <div className="brief-title flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h1 className="text-[26px] font-black leading-tight">{tr(l.title)}</h1>
                <p className="muted font-bold">{tr(l.topic)}</p>
              </div>
              {/* Картинка библиотеки: Бобек нарисован в кадре — Бобек игрока (его образ, ADR-005 §10) встречает рядом с названием, не поверх картинки. */}
              {introLib && (
                <div className="-mb-4 -mt-3 shrink-0" data-intro-player>
                  <Beaver mood="wave" size={160} />
                </div>
              )}
            </div>
          </div>
          <div className="card p-4 text-[16px] font-semibold leading-relaxed">
            <RichText text={tr(l.explanation)} />
          </div>
          {session.words.length > 0 && (
            <div>
              <h2 className="mb-2 font-black">{t('lesson_new_words')}</h2>
              <div className="grid grid-cols-1 gap-2">
                {session.words.map((w) => (
                  <div key={w.id} className="card flex items-center gap-3 px-3 py-2">
                    <WordTile pl={w.pl} size={40} picture={w.emoji} />
                    <div className="min-w-0 flex-1">
                      <div className="font-black">{w.pl}</div>
                      <div className="muted line-clamp-2 text-sm font-bold leading-tight">
                        <PronHint text={w.pl} inline className="mr-1" />
                        {tr(w.translations)}
                      </div>
                    </div>
                    <SpeakButton text={w.pl} url={w.audioUrl} size="sm" />
                  </div>
                ))}
              </div>
            </div>
          )}
          {l.examples.length > 0 && (
            <div>
              <h2 className="mb-2 font-black">{t('lesson_examples')}</h2>
              {l.examples.map((e) => (
                <div key={e.pl} className="card mb-2 flex items-center gap-3 px-3 py-2">
                  <div className="flex-1">
                    <div className="font-black">{e.pl}</div>
                    <div className="muted text-sm font-bold">{tr(e.tr)}</div>
                  </div>
                  <SpeakButton text={e.pl} size="sm" />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="h-24" />
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl bg-gradient-to-t from-[var(--bg)] via-[var(--bg)] to-transparent px-4 pt-6">
          <button className="btn btn-primary mb-2 w-full text-lg" data-action="start" onClick={() => { haptic.tap(); setPhase('play'); }}>
            {t('start')} →
          </button>
        </div>
        <QuitModal open={quit} onStay={() => setQuit(false)} onQuit={goBack} />
      </div>
    );
  }

  if (phase === 'finishing') {
    return (
      <div className="min-h-app grid place-items-center">
        <div className="flex flex-col items-center gap-3">
          <Beaver mood="think" size={214} />
          <div className="font-black">{t('lesson_finishing')}</div>
        </div>
      </div>
    );
  }

  if (phase === 'result' && finish) return <ResultView r={finish} session={session} />;

  if (!item) return null;
  const isDialogue = item.type === 'DIALOGUE' || item.type === 'SITUATION';
  const praise = t('lesson_correct_alt').split('|');
  // Серия 3/5/10/15 верных подряд (не повтор ошибки): панель ответа золотая — польская похвала, огонёк и ×N (вариант Б владельца, 2026-11-24).
  const milestone = result?.correct && !result.retry && !result.almost && COMBO_PRAISE[combo] ? combo : null;
  const caText = result ? correctAnswerText(item, result, tr) : null;
  const feedbackPl = result && !result.correct ? polishForFeedback(item, caText) : null;
  // «Не знаю» во входном тесте — нейтральный ответ (не «Неверно»): угадывать не нужно.
  const neutral = !!result && (!!result.skipped || dk);
  const stageMood: StageMood = result ? (result.correct ? 'correct' : neutral ? 'idle' : 'wrong') : payload ? 'think' : 'idle';
  // Над заданиями картинка библиотеки (Бобек в кадре) — Бобек игрока в его образе крупно под картинкой и реагирует на ответ.
  const libraryStage = !!lessonArt(session.place?.citySlug, session.place?.routeSlug, session.place?.routeIcon, session.place?.index);

  return (
    <div ref={swipeNext} className="exercise-play min-h-app flex flex-col" data-swipe-next={result && !speed ? 'ready' : undefined}>
      <div className="flex items-center gap-3 px-4 pt-3">
        <button onClick={onQuit} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-elev text-[var(--text-muted)]" aria-label={t('close')}>
          <Icon name="x" size={20} />
        </button>
        <div className="min-w-0 flex-1">
          {/* Як на макеті 02: механіка завдання, лічильник і смуга прогресу */}
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-[13px] font-black text-sky">
              <Icon name={stageBadge(item.type)[0]} size={15} className="shrink-0" /> {t(stageBadge(item.type)[1])}
            </span>
            {timeLeft !== null ? (
              <span className="flex shrink-0 items-center gap-1 text-[15px] font-black text-xp"><Icon name="clock" size={14} /> {timeLeft}</span>
            ) : (
              <span className="flex shrink-0 items-center gap-2">
                {combo >= 3 && (
                  <motion.span key={combo} initial={{ scale: 1.5, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 14 }} className={cx('combo-chip', COMBO_PRAISE[combo] && 'is-milestone')} aria-label={t('lesson_combo', { n: combo })} data-combo={combo}>
                    <Art name="flame" size={16} /> ×{combo}
                  </motion.span>
                )}
                <span className="text-[15px] font-black tabular-nums">{Math.min(firstDone + 1, session.items.length)} / {session.items.length}</span>
              </span>
            )}
          </div>
          <Progress value={firstDone} max={session.items.length} height={12} color="linear-gradient(90deg, var(--color-sky), var(--color-brand))" />
        </div>
        <div className={cx('flex shrink-0 flex-col items-center rounded-2xl px-2 py-1', mistakes ? 'bg-coral/15 text-coral' : 'bg-elev text-[var(--text-muted)]')} title={t('stage_mistakes')} aria-label={`${t('stage_mistakes')}: ${mistakes}`}>
          <Icon name="alert" size={16} />
          <span className="text-[13px] font-black leading-none">{mistakes}</span>
        </div>
        <ReportExercise target={{ sessionId: session.sessionId, key: item.key }} />
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-48 pt-4">
        {resumed > 0 && pos === 0 && !result && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mb-2 flex items-center justify-center gap-1.5 rounded-2xl bg-sky/15 px-3 py-1.5 text-sm font-black text-sky-dark">
            <Icon name="play" size={14} /> {t('lesson_resumed', { n: resumed, total: session.items.length })}
          </motion.div>
        )}
        {isRetry && <div className="mb-2 text-center text-sm font-black text-coral"><Icon name="refresh" size={16} className="mr-1 inline" />{t('lesson_retry_round')}</div>}
        <AnimatePresence mode="wait">
          <motion.div key={`${item.key}-${pos}`} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -40, opacity: 0 }} transition={{ duration: 0.2 }}>
            <LessonStage
              item={item}
              index={pos}
              routeSlug={session.place?.routeSlug}
              citySlug={session.place?.citySlug}
              color={session.place?.color}
              evening={session.lesson?.kind === 'BOSS' || isMissionSlug(session.lesson?.slug)}
              mood={stageMood}
              place={session.place?.cityName}
              routeIcon={session.place?.routeIcon}
              lessonIndex={session.place?.index}
            />
            {/* Заголовок завдання мовою інтерфейсу (на сцені Бобек говорить польською). Над картинкою бібліотеки (Бобек у кадрі) —
                Бобек гравця в його образі крупно під картинкою, поруч з інструкцією, і реагує на відповідь (варіант 2 власника, 2026-11-24). */}
            {libraryStage ? (
              <div className="exercise-prompt mb-3 mt-2 flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[22px] font-black leading-tight">{t(instructionKey(item))}</h2>
                  {SUBTITLE[item.type] && <p className="muted mt-1 text-[15px] font-bold leading-snug">{t(SUBTITLE[item.type]!)}</p>}
                </div>
                <motion.div
                  key={stageMood}
                  data-stage-player
                  className="-my-2 shrink-0"
                  initial={false}
                  animate={stageMood === 'correct' ? { y: [0, -14, 0, -5, 0] } : stageMood === 'wrong' ? { x: [0, -6, 6, -3, 0] } : { y: 0, x: 0 }}
                  transition={{ duration: stageMood === 'correct' ? 0.6 : 0.4 }}
                  aria-hidden
                >
                  <Beaver mood={PLAYER_MOOD[stageMood]} size={166} />
                </motion.div>
              </div>
            ) : (
              <div className="mb-4 mt-4 text-center">
                <h2 className="text-[22px] font-black leading-tight">{t(instructionKey(item))}</h2>
                {SUBTITLE[item.type] && <p className="muted mt-1 text-[15px] font-bold leading-snug">{t(SUBTITLE[item.type]!)}</p>}
              </div>
            )}
            <ExerciseView
              item={item}
              result={result}
              onChange={setPayload}
              onSubmit={(p) => check(p)}
              submitStep={async (p) => {
                const r = await send(p);
                if (r.done && !r.retry) setFirstDone((n) => n + 1);
                return r;
              }}
              onDialogueDone={() => setDialogueDone(true)}
            />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Нижня панель: перевірка / зворотний зв'язок. */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl">
        <AnimatePresence>
          {result && !speed && (
            <motion.div
              initial={{ y: 80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 80, opacity: 0 }}
              className={cx('feedback-panel relative rounded-t-3xl px-5 pb-2 pt-4', result.correct ? 'is-correct' : neutral ? 'is-skipped' : 'is-wrong', milestone ? 'is-combo' : null)}
            >
              {milestone && <span className="combo-sheen" aria-hidden />}
              <div className="relative flex items-start gap-3">
                {milestone ? (
                  <ComboBadge />
                ) : (
                <motion.span
                  initial={{ scale: 0, rotate: -30 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 15 }}
                  className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-full text-white shadow-[0_4px_0_rgb(0_0_0/0.25)]', result.correct ? 'bg-brand' : neutral ? 'bg-sky' : 'bg-coral')}
                >
                  <Icon name={result.correct ? 'check' : neutral ? 'arrow-right' : 'x'} size={26} />
                </motion.span>
                )}
                <div className="min-w-0 flex-1">
                  <div className={cx('text-xl font-black', milestone ? 'combo-head' : result.correct ? 'text-brand' : neutral ? 'text-sky' : 'text-coral')}>
                    {milestone ? <ComboTitle word={COMBO_PRAISE[milestone][0]} n={milestone} /> : result.correct ? (result.almost ? t('lesson_almost') : praise[firstDone % praise.length]) : dk ? t('lesson_dont_know_ok') : result.skipped ? t(item.type === 'PRONUNCIATION' ? 'lesson_repeat_ok' : 'lesson_skipped_ok') : t('lesson_wrong')}
                    {result.correct && !result.retry && session.lesson && me?.rewards && (
                      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="ml-2 inline-block rounded-full bg-xp px-2 py-0.5 align-middle text-sm text-xp-ink">
                        +{me.rewards.exerciseXp} XP
                      </motion.span>
                    )}
                  </div>
                  {milestone && (
                    <div className="combo-sub text-[14px] font-extrabold" data-combo-sub>
                      {t(COMBO_PRAISE[milestone][1])} {t('combo_in_row', { n: milestone })}
                    </div>
                  )}
                  {caText && (
                    <div className="font-bold">
                      <span className="muted">{t('lesson_correct_answer')}</span> {caText}
                    </div>
                  )}
                  {!result.correct && !!result.extraWords?.length && (
                    <div className="mt-1 text-sm font-semibold" data-extra-words>
                      <RichText text={t(result.extraWords.length > 1 ? 'lesson_extra_words' : 'lesson_extra_word', { w: result.extraWords.map((w) => `**${w}**`).join(', ') })} />
                    </div>
                  )}
                  {item.type === 'PRONUNCIATION' && <div className="mt-1 text-sm font-semibold">{t('lesson_repeat_note')}</div>}
                  {result.explanation && (
                    <div className="mt-1 text-sm font-semibold">
                      <RichText text={tr(result.explanation)} />
                    </div>
                  )}
                  {!result.correct && !result.skipped && !result.retry && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {feedbackPl && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 py-0.5 pl-0.5 pr-3 text-[13px] font-black">
                          <SpeakButton text={feedbackPl} size="sm" /> {t('lesson_listen_pl')}
                        </span>
                      )}
                      {session.lesson && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-1 text-[12px] font-bold">
                          <Icon name="refresh" size={13} /> {t('lesson_saved_review')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className={cx('px-4 pb-3 pt-3', result && !speed ? cx('feedback-panel', result.correct ? 'is-correct' : result.skipped ? 'is-skipped' : 'is-wrong', milestone ? 'is-combo' : null) : 'bg-[var(--bg)]')}>
          {isDialogue ? (
            <button className="btn btn-primary w-full text-lg" data-action="next" disabled={!dialogueDone} onClick={next}>
              {t('next')}
            </button>
          ) : result ? (
            !speed && (
              <button className={cx('btn w-full text-lg', result.correct ? 'btn-primary' : 'btn-red')} data-action="next" onClick={next}>
                {t('next')}
              </button>
            )
          ) : (
            <div className="flex gap-2">
              {placement && (
                <button
                  className="btn btn-ghost shrink-0 px-4 text-lg"
                  data-action="dont-know"
                  disabled={checking}
                  onClick={() => {
                    setDk(true);
                    void check({ optionId: DONT_KNOW });
                  }}
                >
                  {t('lesson_dont_know')}
                </button>
              )}
              <button className="btn btn-primary min-w-0 flex-1 text-lg" data-action="check" disabled={!payload || checking} aria-busy={checking} onClick={() => check()}>
                {checking ? <span className="mx-auto block h-6 w-6 animate-spin rounded-full border-[3px] border-white border-t-transparent" /> : t(item.type === 'PRONUNCIATION' ? 'lesson_repeated' : 'lesson_check')}
              </button>
            </div>
          )}
        </div>
      </div>
      <QuitModal open={quit} onStay={() => setQuit(false)} onQuit={goBack} />
    </div>
  );
}

function TopClose({ onClose }: { onClose: () => void }) {
  return (
    <div className="mb-2 flex">
      <button onClick={onClose} className="muted text-2xl font-black" aria-label="close">
        ✕
      </button>
    </div>
  );
}

function QuitModal({ open, onStay, onQuit }: { open: boolean; onStay: () => void; onQuit: () => void }) {
  const { t } = useT();
  return (
    <Modal open={open} onClose={onStay}>
      <Beaver mood="tired" size={110} />
      <h2 className="mt-2 text-xl font-black">{t('lesson_quit')}</h2>
      <p className="muted mt-1 font-semibold">{t('lesson_quit_text')}</p>
      <div className="mt-5 space-y-3">
        <button className="btn btn-primary w-full" onClick={onStay}>
          {t('lesson_quit_no')}
        </button>
        <button className="w-full py-2 font-black text-coral" onClick={onQuit}>
          {t('lesson_quit_yes')}
        </button>
      </div>
    </Modal>
  );
}

function Stat({ icon, label, value, color, delay = 0 }: { icon: LineIconName; label: string; value: ReactNode; color: string; delay?: number }) {
  return (
    <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay, type: 'spring', stiffness: 300, damping: 18 }} className="overflow-hidden rounded-2xl border-2 text-center" style={{ borderColor: color }}>
      <div className="py-1 text-xs font-black" style={{ background: color, color: inkOn(color) }}>
        {label}
      </div>
      <div className="flex items-center justify-center gap-1 py-2 text-xl font-black">
        <Icon name={icon} size={18} style={{ color }} /> {value}
      </div>
    </motion.div>
  );
}

function ResultView({ r, session }: { r: FinishResult; session: SessionStart }) {
  const { t, tr } = useT();
  const nav = useNavigate();
  const journey = useJourney();
  const [levelModal, setLevelModal] = useState(!!r.levelUp);
  const boss = session.lesson?.kind === 'BOSS';
  const passRatio = boss || r.mode === 'EXAM' || isMissionSlug(session.lesson?.slug) ? 70 : 50;
  // Первый в жизни пройденный урок (2026-11-24) — «Первая победа!» вместо обычного заголовка.
  const title = !r.passed ? t('res_title_fail') : r.firstWin ? t('res_title_first_win') : r.perfect ? t('res_title_perfect') : t('res_title_pass');
  const mins = Math.floor(r.durationSec / 60);
  const secs = String(r.durationSec % 60).padStart(2, '0');
  const nextLesson = journey.data?.nextLesson;
  const cityFrom = r.cityCompleted?.cityId;
  const cityTo = r.cityCompleted?.nextCity;
  const stampCity = r.cityCompleted ? journey.data?.cities.find((c) => c.id === r.cityCompleted!.cityId) : undefined;
  const beaverRef = useRef<HTMLDivElement>(null);
  const xpRef = useRef<HTMLDivElement>(null);
  const [burst, setBurst] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [showAch, setShowAch] = useState(false);
  useEffect(() => {
    const a = setTimeout(() => setBurst(true), 500);
    const b = setTimeout(() => setShowAch(true), 1600);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);

  return (
    <div className="min-h-app flex flex-col px-5 pb-[calc(var(--safe-b)+1.5rem)] pt-6" data-lesson-result={r.passed ? 'passed' : 'failed'}>
      <Confetti run={r.passed} />
      <XpBurst from={beaverRef} target={xpRef} run={burst && r.xp > 0} onArrive={() => setPulse((p) => p + 1)} />
      <div className="flex flex-1 flex-col items-center gap-4 text-center">
        <div ref={beaverRef}>
          <Beaver mood={r.passed ? 'celebrate' : 'sad'} size={202} />
        </div>
        <h1 className={cx('text-3xl font-black', r.passed ? 'text-brand-dark' : 'text-coral-dark')}>{title}</h1>
        {!r.passed && <p className="muted font-semibold">{t('res_fail_text', { n: passRatio })}</p>}
        {r.firstWin && <p className="muted font-semibold" data-first-win>{t('res_first_win_text')}</p>}

        <div className="grid w-full grid-cols-3 gap-2">
          <div ref={xpRef}>
            <Stat icon="star" label={t('res_xp')} value={<Pulse pulse={pulse}>+<CountUp to={r.xp} delay={0.4} /></Pulse>} color="#E8A82A" />
          </div>
          <Stat icon="target" label={t('res_accuracy')} value={<><CountUp to={r.accuracy} delay={0.2} />%</>} color="#45C486" delay={0.08} />
          <Stat icon="clock" label={t('res_time')} value={`${mins}:${secs}`} color="#69C7F4" delay={0.16} />
        </div>
        {r.zlotki > 0 && <div className="chip text-base"><Icon name="coin" size={18} className="text-xp" /> +{r.zlotki} Złotki</div>}
        {r.streakIncreased && <div className="chip text-base">{t('res_streak', { n: r.streak })}</div>}

        {r.cityCompleted && stampCity && (
          <motion.button
            className="card flex w-full items-center gap-3 p-3 text-left"
            initial={{ scale: 1.4, opacity: 0, rotate: -6 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            transition={{ delay: 0.9, type: 'spring', stiffness: 260, damping: 14 }}
            onClick={() => nav('/passport')}
          >
            <span className="w-[86px] shrink-0"><CityCard slug={stampCity.slug} namePl={stampCity.namePl} stop={0} tier={1} size="mini" /></span>
            <div className="min-w-0 flex-1">
              <div className="font-black">{t('passport_new_stamp')}</div>
              <div className="text-sm font-bold text-pl-red">{t('passport_open')} →</div>
            </div>
          </motion.button>
        )}
        {r.cityCompleted && (
          <div className="card w-full p-4">
            <div className="flex items-center justify-center gap-2 text-xl font-black"><Icon name="trophy" size={22} className="text-xp-dark" /> {t('res_city_done')}</div>
            {cityTo && <div className="mt-1 font-black text-pl-red">{cityTo.hasLessons ? t('res_ticket', { city: cityTo.namePl }) : t('res_ticket_soon', { city: cityTo.namePl })}</div>}
            {(r.cityCompleted.rewards.length > 0 || !!r.cityCompleted.zlotki) && (
              <div className="mt-2 text-sm font-bold" data-city-rewards>
                {t('res_rewards')}: {[...r.cityCompleted.rewards.map((x) => tr(x.name)), ...(r.cityCompleted.zlotki ? [`+${r.cityCompleted.zlotki} ${t('zlotki')}`] : [])].join(', ')}
              </div>
            )}
          </div>
        )}
        {r.levelConfirmed && <div className="card w-full p-4 text-lg font-black">{t('res_level_confirmed', { level: r.levelConfirmed })}</div>}
        {r.placement && (
          <div className="card w-full p-4 text-left" data-placement-result={r.placement.level}>
            <div className="text-lg font-black">{t('res_placement', { level: r.placement.level })}</div>
            <div className="muted text-sm font-semibold">{r.placement.studyLevel ? t('res_placement_hard', { level: r.placement.studyLevel }) : t('res_placement_base')}</div>
          </div>
        )}
        {r.studyLevelChange && (
          <div className="card w-full p-4 text-left text-[15px] font-black" data-level-change={r.studyLevelChange.dir}>
            {r.studyLevelChange.dir === 'up' ? t('res_level_change_up', { level: r.studyLevelChange.to ?? '' }) : t('res_level_change_down', { level: r.studyLevelChange.to ?? t('level_base_name') })}
          </div>
        )}

        {r.newWords.length > 0 && (
          <div className="w-full text-left">
            <h3 className="mb-1 font-black">{t('res_new_words')} (+{r.newWords.length})</h3>
            <div className="flex flex-wrap gap-2">
              {r.newWords.map((w) => (
                <span key={w.id} className="chip">
                  {w.pl} — {tr(w.translations)}
                </span>
              ))}
            </div>
          </div>
        )}
        {r.questsCompleted.map((q, i) => (
          <motion.div key={q.id ?? i} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.3 + i * 0.15 }} className="card flex w-full items-center gap-3 p-3 text-left font-bold">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/15 text-brand-dark"><Icon name="gift" size={22} /></span>
            {t('res_quests_done')}: {tr(q.title)}
          </motion.div>
        ))}
        {r.achievements.map((a, i) => (
          <motion.div key={a.slug} initial={{ x: -30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.5 + i * 0.15 }} className="card flex w-full items-center gap-3 p-3 text-left font-bold">
            {a.level ? <LevelBadge icon={a.icon} level={a.level} size={44} pips={false} /> : <Badge icon={a.icon} unlocked size={44} />}
            {t(a.level ? 'badge_new_level' : 'res_achievement')} {tr(a.title)}
          </motion.div>
        ))}
        {showAch && <AchievementQueue items={r.achievements as never} />}
      </div>

      <div className="mt-6 space-y-3">
        {cityFrom && cityTo ? (
          <button className="btn btn-red w-full text-lg" onClick={() => nav(`/map?travel=${cityFrom},${cityTo.id}`, { replace: true })}>
            {t('res_to_map')} <Icon name="map" size={20} />
          </button>
        ) : r.passed && nextLesson && session.lesson ? (
          <button className="btn btn-primary w-full text-lg" onClick={() => nav(`/lesson/${nextLesson.id}`, { replace: true })}>
            {t('home_next_lesson')}: {tr(nextLesson.title)} →
          </button>
        ) : !r.passed && session.lesson ? (
          <button className="btn btn-primary w-full text-lg" onClick={() => window.location.reload()}>
            <Icon name="refresh" size={20} /> {t('res_again')}
          </button>
        ) : null}
        <button className="btn btn-ghost w-full" data-action="home" onClick={() => nav('/', { replace: true })}>
          {t('res_continue')}
        </button>
      </div>

      <Modal open={levelModal} onClose={() => setLevelModal(false)}>
        <Beaver mood="celebrate" size={130} />
        <h2 className="mt-2 text-2xl font-black">{t('res_level_up', { n: r.levelUp ?? '' })}</h2>
        <button className="btn btn-xp mt-4 w-full" onClick={() => setLevelModal(false)}>
          {t('continue')}
        </button>
      </Modal>
    </div>
  );
}
