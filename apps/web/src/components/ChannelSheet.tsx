/**
 * Панель «Канал с уроками польского» (2026-11-23, docs/specs/2026-11-23-channel-mission-design.md; 2026-12-15 — вид канала
 * Telegram по выбору владельца, docs/CHANNEL_MISSION_RU.md): шапка канала (аватар, название, @polskigoo), лента с примерами
 * постов — урок и викторина появляются, как новые сообщения, — плашка «секретная миссия за подписку» с замком и синяя кнопка
 * «Подписаться», как в самом Telegram.
 * 1) «Подписаться» — канал @polskigoo открывается внутри Telegram (приложение не закрывается);
 * 2) человек возвращается — подписку проверяем сами (возврат в окно / событие Telegram «activated»), кнопка ручной проверки
 *    остаётся; сервер спрашивает Telegram (POST /channel/verify). «Не подписан» на автопроверке не показываем — только после кнопки;
 * 3) успех — замок улетает, обложка миссии раскрывается, конфетти, «Начать миссию». Миссия открыта навсегда.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SOCIAL_LINKS } from '@polski-go/shared';
import { useT } from '../i18n';
import { api, ApiError } from '../lib/api';
import { AnimatePresence, motion, useReducedMotion } from '../lib/motion';
import { useMe } from '../lib/queries';
import { haptic, openLink, tg } from '../lib/telegram';
import avatar from '../assets/social/channel-avatar.webp';
import lessonPost from '../assets/social/channel-post-lesson.webp';
import cover from '../assets/scenes/pracownia-twardowskiego@640.webp';
import { Icon } from './Icon';
import { Confetti, Sheet, cx } from './ui';

export const CHANNEL_MISSION_SLUG = 'escape-twardowski';

type Verify = { ok: true } | { ok: false; reason: 'not_member' | 'no_telegram' | 'unavailable' };
type Problem = 'not_member' | 'no_telegram' | 'unavailable' | 'rate_limited';
type Phase = 'intro' | 'waiting' | 'unlocked';

const PROBLEM_KEY = {
  not_member: 'channel_not_member',
  no_telegram: 'channel_no_telegram',
  unavailable: 'channel_unavailable',
  rate_limited: 'channel_rate_limited',
} as const;

/** Пока человек в канале, события возврата в первые 1,5 с не считаем (их шлёт само открытие ссылки); между автопроверками — 3 с. */
const RETURN_GRACE_MS = 1500;
const AUTO_GAP_MS = 3000;
/** Telegram отдаёт свежую подписку не мгновенно: если на возврате «не подписан», ещё одна проверка через 3 с. */
const RETRY_MS = 3000;

const CHANNEL_HANDLE = `@${SOCIAL_LINKS.telegram.replace(/^https:\/\/t\.me\//, '')}`;

export function ChannelSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useMe().data;
  const guest = !!me?.guest;
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>('intro');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Итог последней автопроверки (для снимков и отладки); игроку «не подписан» без нажатия не показываем. */
  const [autoResult, setAutoResult] = useState<'ok' | Problem | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const busy = useRef(false);
  const openedAt = useRef(0);
  const lastAuto = useRef(0);

  // Каждое открытие — с начала; уже подписан — сразу «Миссия открыта» (без конфетти).
  const joined = !!me?.channelJoined;
  useEffect(() => {
    if (!open) return;
    setPhase(joined ? 'unlocked' : 'intro');
    setProblem(null);
    setAutoResult(null);
    setCelebrate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только в момент открытия
  }, [open]);

  const check = useCallback(
    async (auto: boolean): Promise<'ok' | Problem | 'busy'> => {
      if (busy.current) return 'busy';
      busy.current = true;
      setChecking(true);
      if (!auto) {
        haptic.tap();
        setProblem(null);
      }
      try {
        const r = await api<Verify>('/channel/verify', { body: {} });
        if (r.ok) {
          haptic.success();
          setProblem(null);
          setPhase('unlocked');
          setCelebrate(true);
          await Promise.all([qc.invalidateQueries({ queryKey: ['missions'] }), qc.invalidateQueries({ queryKey: ['me'] })]);
          return 'ok';
        }
        if (auto) setAutoResult(r.reason);
        else {
          haptic.error();
          setProblem(r.reason);
        }
        return r.reason;
      } catch (e) {
        const p: Problem = e instanceof ApiError && e.status === 429 ? 'rate_limited' : 'unavailable';
        if (auto) setAutoResult(p);
        else {
          haptic.error();
          setProblem(p);
        }
        return p;
      } finally {
        busy.current = false;
        setChecking(false);
      }
    },
    [qc],
  );

  // Возврат из канала: вкладка снова видна, окно получило фокус или Telegram сообщил «activated» — проверяем сами.
  useEffect(() => {
    if (!open || phase !== 'waiting') return;
    let retry: number | undefined;
    const onReturn = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - openedAt.current < RETURN_GRACE_MS || now - lastAuto.current < AUTO_GAP_MS) return;
      lastAuto.current = now;
      window.clearTimeout(retry);
      void check(true).then((r) => {
        if (r === 'not_member') retry = window.setTimeout(() => void check(true), RETRY_MS);
      });
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    tg?.onEvent('activated', onReturn);
    return () => {
      window.clearTimeout(retry);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      tg?.offEvent('activated', onReturn);
    };
  }, [open, phase, check]);

  const subscribe = () => {
    haptic.tap();
    openedAt.current = Date.now();
    setProblem(null);
    setPhase('waiting');
    openLink(SOCIAL_LINKS.telegram);
  };

  const startMission = () => {
    haptic.tap();
    onClose();
    nav(`/life/${CHANNEL_MISSION_SLUG}`);
  };

  const shown: Problem | null = phase === 'unlocked' ? null : (problem ?? (guest ? 'no_telegram' : null));
  const unlocked = phase === 'unlocked';
  // Кнопки — в закреплённом низу панели: на невысоком телефоне лента прокручивается, а «Подписаться» всегда на виду.
  const footer = (
    <div className="pb-1" data-channel-actions>
      <div className="grid gap-2">
        {phase === 'intro' && (
          <TgButton reduced={reduced} onClick={subscribe} attr="subscribe">
            <Icon name="send" size={19} /> {t('channel_step_subscribe')}
          </TgButton>
        )}
        {phase === 'waiting' && (
          <>
            <p className="flex items-center justify-center gap-2 text-center text-[13.5px] font-bold leading-snug text-[#1a80c4] dark:text-[#5cc0f2]" data-channel-waiting>
              <WaitingDots reduced={reduced} />
              <span>{t('channel_waiting')}</span>
            </p>
            <TgButton reduced onClick={() => void check(false)} disabled={checking} attr="check">
              <Icon name="check" size={19} /> {checking ? t('channel_checking') : t('channel_step_check')}
            </TgButton>
          </>
        )}
        {unlocked && (
          <button type="button" className="btn btn-primary w-full gap-2" onClick={startMission} data-channel-start>
            <span aria-hidden>🗝️</span> {t('channel_start_mission')}
          </button>
        )}
      </div>

      {!unlocked && (
        <p role="status" aria-live="polite" className={cx('mt-1.5 min-h-[1.25rem] text-center text-[13.5px] font-bold leading-snug', shown ? 'text-pl-red' : 'muted')} data-channel-problem={shown ?? undefined}>
          {shown ? t(PROBLEM_KEY[shown]) : ''}
        </p>
      )}
      {!unlocked && (
        <div className="flex items-center justify-center gap-1 text-[13.5px] font-bold">
          {phase === 'intro' ? (
            <button type="button" className="muted px-2.5 py-1 underline-offset-2 hover:underline" onClick={() => void check(false)} disabled={checking} aria-busy={checking} data-channel-check>
              {checking ? t('channel_checking') : t('channel_already')}
            </button>
          ) : (
            <button type="button" className="muted px-2.5 py-1 underline-offset-2 hover:underline" onClick={subscribe} data-channel-subscribe>
              {t('channel_open_again')}
            </button>
          )}
          <span className="muted" aria-hidden>·</span>
          <button type="button" className="muted px-2.5 py-1 underline-offset-2 hover:underline" onClick={onClose} data-channel-later>
            {t('channel_later')}
          </button>
        </div>
      )}
    </div>
  );
  return (
    <Sheet open={open} onClose={onClose} label={t('channel_sheet_title')} footer={footer}>
      <Confetti run={celebrate && open && !reduced} />
      <div data-channel-sheet data-channel-phase={phase} data-channel-auto={autoResult ?? undefined}>
        {/* Шапка канала, как в Telegram: аватар, что это за канал, Polski Go · @polskigoo */}
        <div className="-mt-1 flex items-center gap-3 pr-10">
          <img src={avatar} alt="" width={56} height={56} className="h-14 w-14 shrink-0 rounded-full shadow-[0_4px_12px_rgb(0_0_0/0.25)]" draggable={false} />
          <div className="min-w-0">
            <h2 className="text-[19px] font-black leading-tight">{t('channel_sheet_title')}</h2>
            <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] font-extrabold text-[#1a80c4] dark:text-[#5cc0f2]">
              <Icon name="send" size={14} /> Polski Go · {CHANNEL_HANDLE}
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {unlocked ? (
            <motion.div key="unlocked" initial={reduced ? false : { opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35 }}>
              <MissionReveal reduced={reduced} />
              <div className="mt-3.5 text-center">
                <h3 className="text-[21px] font-black leading-tight">{t('channel_unlocked_title')}</h3>
                <p className="muted mt-1.5 text-[14.5px] font-bold leading-snug">{t('channel_unlocked_text')}</p>
              </div>
            </motion.div>
          ) : (
            <motion.div key="locked" exit={reduced ? undefined : { opacity: 0, y: -10 }} transition={{ duration: 0.25 }}>
              {/* Награда сразу под шапкой — она главный повод подписаться и видна без прокрутки на любом телефоне. */}
              <MissionReward reduced={reduced} waiting={phase === 'waiting'} />
              <ChannelFeed reduced={reduced} />
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </Sheet>
  );
}

/** Кнопка в цветах Telegram (`.btn-tg`): главная — мягко «дышит», чтобы было видно, куда нажимать. */
function TgButton({ reduced, onClick, attr, disabled, children }: { reduced: boolean; onClick: () => void; attr: 'subscribe' | 'check'; disabled?: boolean; children: ReactNode }) {
  return (
    <motion.button
      type="button"
      className="btn btn-tg w-full gap-2 text-[17px]"
      onClick={onClick}
      disabled={disabled}
      aria-busy={disabled}
      animate={reduced ? undefined : { scale: [1, 1.03, 1] }}
      transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 0.8 }}
      data-channel-subscribe={attr === 'subscribe' ? '' : undefined}
      data-channel-check={attr === 'check' ? '' : undefined}
    >
      {children}
    </motion.button>
  );
}

/** Три прыгающие точки «ждём» (как «печатает…» в Telegram). */
function WaitingDots({ reduced }: { reduced: boolean }) {
  return (
    <span className="inline-flex shrink-0 gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="h-1.5 w-1.5 rounded-full bg-current"
          animate={reduced ? undefined : { y: [0, -4, 0], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </span>
  );
}

/**
 * Лента канала — что человек увидит после подписки: пост-урок с картинкой и викторина. Посты появляются по очереди, как новые
 * сообщения; в викторине через секунду отмечается верный ответ. Это пример (подписан «Пример поста»), без выдуманных цифр.
 */
function ChannelFeed({ reduced }: { reduced: boolean }) {
  const { t } = useT();
  const post = (i: number) => (reduced ? {} : { initial: { opacity: 0, y: 18, scale: 0.97 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { delay: 0.15 + i * 0.55, type: 'spring' as const, stiffness: 260, damping: 22 } });
  const options = ['Dziękuję', 'Proszę', 'Przepraszam'];
  return (
    <div className="tg-feed mt-2.5 grid gap-2 rounded-[20px] p-2.5" data-channel-feed aria-label={t('channel_feed_label')}>
      <motion.article className="tg-bubble w-[88%] overflow-hidden" {...post(0)}>
        <img src={lessonPost} alt="" width={560} height={315} className="h-[112px] w-full object-cover object-[50%_30%]" draggable={false} />
        <div className="px-3 pb-2 pt-1.5 text-[13.5px] leading-snug">
          <div className="font-black">📚 {t('channel_post_lesson_title')}</div>
          <div className="mt-0.5">🇵🇱 <b>Dzień dobry</b> — {t('channel_post_lesson_hello')}</div>
          <div>🇵🇱 <b>Cześć</b> — {t('channel_post_lesson_hi')}</div>
        </div>
      </motion.article>
      <motion.article className="tg-bubble w-[88%] px-3 py-2.5" {...post(1)}>
        <div className="text-[13.5px] font-black leading-snug">✅ {t('channel_post_quiz')}</div>
        <div className="tg-meta mt-0.5 text-[11.5px] font-bold">{t('channel_post_quiz_kind')}</div>
        <ul className="mt-1.5 grid gap-1">
          {options.map((o, i) => (
            <li key={o} className="relative overflow-hidden rounded-lg border border-[#1a80c4]/25 px-2.5 py-1.5 text-[13px] font-bold">
              {i === 0 && (
                <motion.span
                  className="absolute inset-y-0 left-0 bg-[#3fbf6b]/25"
                  initial={reduced ? { width: '100%' } : { width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ delay: reduced ? 0 : 1.6, duration: 0.6, ease: 'easeOut' }}
                />
              )}
              <span className="relative flex items-center justify-between gap-2">
                {o}
                {i === 0 && (
                  <motion.span className="text-[#2a9d55]" initial={reduced ? false : { scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: reduced ? 0 : 2, type: 'spring', stiffness: 400, damping: 14 }} aria-hidden>
                    <Icon name="check" size={15} />
                  </motion.span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </motion.article>
      <span className="tg-meta justify-self-center rounded-full px-2.5 py-0.5 text-[11.5px] font-bold">{t('channel_feed_label')}</span>
    </div>
  );
}

/** Плашка награды: обложка миссии под размытием и золотым замком (покачивается; пока ждём проверку — чаще). */
function MissionReward({ reduced, waiting }: { reduced: boolean; waiting: boolean }) {
  const { t } = useT();
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl border border-[#f0b43c]/45 bg-[linear-gradient(100deg,rgb(255_200_87/0.16),transparent_70%)] p-2.5" data-channel-reward>
      <div className="relative grid h-[58px] w-[58px] shrink-0 place-items-center overflow-hidden rounded-xl bg-[#1b2440]">
        <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-[3px] brightness-[0.55]" draggable={false} />
        <motion.span
          className="relative grid h-8 w-8 place-items-center rounded-full bg-[linear-gradient(180deg,#ffe08a,#f0a020)] text-[#5a3200] shadow-[0_0_0_3px_rgb(255_200_87/0.3)]"
          animate={reduced ? undefined : waiting ? { rotate: [0, -12, 12, -8, 8, 0] } : { rotate: [0, -7, 7, -4, 4, 0] }}
          transition={{ duration: waiting ? 0.7 : 0.9, repeat: Infinity, repeatDelay: waiting ? 0.8 : 2.4 }}
          data-channel-lock
        >
          <Icon name="lock" size={16} />
        </motion.span>
      </div>
      <div className="min-w-0 text-left">
        <div className="text-[14.5px] font-black leading-tight">🗝️ {t('channel_perk_mission')}</div>
        <div className="muted mt-0.5 text-[12.5px] font-bold leading-snug">{t('channel_reward_text')}</div>
      </div>
    </div>
  );
}

/** Подписка подтверждена: обложка миссии раскрывается, замок срывается и улетает, вспышка света. */
function MissionReveal({ reduced }: { reduced: boolean }) {
  return (
    <div className="relative mt-3 h-[172px] w-full overflow-hidden rounded-[22px] bg-[#1b2440]" aria-hidden data-channel-hero>
      <motion.img
        src={cover}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
        initial={reduced ? false : { filter: 'blur(5px) brightness(0.5)', scale: 1.08 }}
        animate={{ filter: 'blur(0px) brightness(1)', scale: 1 }}
        transition={{ duration: 0.9, ease: 'easeOut' }}
      />
      {!reduced && (
        <>
          <motion.span
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgb(255_214_110/0.75)_0%,rgb(255_214_110/0)_60%)]"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 0], scale: [0.6, 1.15, 1] }}
            transition={{ duration: 1.1, ease: 'easeOut' }}
          />
          <div className="absolute inset-0 grid place-items-center">
            <motion.span
              className="grid h-[68px] w-[68px] place-items-center rounded-full bg-[linear-gradient(180deg,#ffe08a,#f0a020)] text-[#5a3200] shadow-[0_10px_24px_rgb(0_0_0/0.45)]"
              initial={{ y: 0, rotate: 0, scale: 1, opacity: 1 }}
              animate={{ y: -120, rotate: -35, scale: 1.4, opacity: 0 }}
              transition={{ delay: 0.15, duration: 0.7, ease: 'easeIn' }}
            >
              <Icon name="lock" size={32} />
            </motion.span>
          </div>
        </>
      )}
    </div>
  );
}
