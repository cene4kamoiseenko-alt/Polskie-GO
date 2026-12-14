/**
 * Панель «Канал с уроками польского» (2026-11-23, docs/specs/2026-11-23-channel-mission-design.md; анимация — 2026-12-14,
 * docs/CHANNEL_MISSION_RU.md): обложка секретной миссии под замком, к ней летит самолётик Telegram, Бобек прыгает.
 * 1) «Подписаться» — канал @polskigoo открывается внутри Telegram (приложение не закрывается);
 * 2) человек возвращается — подписку проверяем сами (возврат в окно / событие Telegram «activated»), кнопка ручной проверки
 *    остаётся; сервер спрашивает Telegram (POST /channel/verify);
 * 3) успех — замок улетает, обложка проясняется, конфетти, «Начать миссию». Миссия открыта навсегда.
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
import waveBobek from '../assets/beaver/wave.webp';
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
        if (!auto) haptic.error();
        setProblem(r.reason);
        return r.reason;
      } catch (e) {
        const p: Problem = e instanceof ApiError && e.status === 429 ? 'rate_limited' : 'unavailable';
        if (!auto) haptic.error();
        setProblem(p);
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
  return (
    <Sheet open={open} onClose={onClose} label={t('channel_sheet_title')}>
      <Confetti run={celebrate && open && !reduced} />
      <div data-channel-sheet data-channel-phase={phase}>
        <ChannelHero phase={phase} reduced={reduced} />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={unlocked ? 'unlocked' : 'locked'}
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mt-3.5 text-center"
          >
            <h2 className="text-[21px] font-black leading-tight">{unlocked ? t('channel_unlocked_title') : t('channel_sheet_title')}</h2>
            <p className="muted mt-1.5 text-[14.5px] font-bold leading-snug">{unlocked ? t('channel_unlocked_text') : t('channel_sheet_text')}</p>
          </motion.div>
        </AnimatePresence>

        {!unlocked && (
          <ul className="mt-3 grid gap-1.5" data-channel-perks>
            {([
              ['📚', 'channel_perk_lessons'],
              ['✅', 'channel_perk_tests'],
              ['🗝️', 'channel_perk_mission'],
            ] as const).map(([emoji, key], i) => (
              <motion.li
                key={key}
                initial={reduced ? false : { opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: reduced ? 0 : 0.25 + i * 0.12, duration: 0.3 }}
                className="flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elev-2)] px-3 py-2 text-left text-[14px] font-bold"
              >
                <span className="text-[18px] leading-none" aria-hidden>{emoji}</span>
                {t(key)}
              </motion.li>
            ))}
          </ul>
        )}

        <div className="mt-3.5 grid gap-2.5">
          {phase === 'intro' && (
            <>
              <PulseButton reduced={reduced} onClick={subscribe} attr="subscribe">
                <Icon name="send" size={18} /> {t('channel_step_subscribe')}
              </PulseButton>
              <button type="button" className="btn btn-ghost w-full gap-2" onClick={() => void check(false)} disabled={checking} aria-busy={checking} data-channel-check>
                {checking ? t('channel_checking') : t('channel_step_check')}
              </button>
            </>
          )}
          {phase === 'waiting' && (
            <>
              <p className="flex items-center justify-center gap-2 text-center text-[13.5px] font-bold leading-snug text-sky-dark" data-channel-waiting>
                <motion.span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-dark"
                  animate={reduced ? undefined : { scale: [1, 1.6, 1], opacity: [1, 0.4, 1] }}
                  transition={{ duration: 1.2, repeat: Infinity }}
                  aria-hidden
                />
                {t('channel_waiting')}
              </p>
              <button type="button" className="btn btn-red w-full gap-2" onClick={() => void check(false)} disabled={checking} aria-busy={checking} data-channel-check>
                <Icon name="check" size={18} /> {checking ? t('channel_checking') : t('channel_step_check')}
              </button>
              <button type="button" className="btn btn-ghost w-full gap-2" onClick={subscribe} data-channel-subscribe>
                <Icon name="send" size={18} /> {t('channel_open_again')}
              </button>
            </>
          )}
          {unlocked && (
            <PulseButton reduced={reduced} onClick={startMission} attr="start">
              <span aria-hidden>🗝️</span> {t('channel_start_mission')}
            </PulseButton>
          )}
        </div>

        <p role="status" aria-live="polite" className={cx('mt-2.5 min-h-[1.25rem] text-center text-[13.5px] font-bold leading-snug', shown ? 'text-pl-red' : 'muted')} data-channel-problem={shown ?? undefined}>
          {shown ? t(PROBLEM_KEY[shown]) : ''}
        </p>
        {phase === 'intro' && (
          <button type="button" className="muted mx-auto block px-3 py-1 text-[13.5px] font-bold underline-offset-2 hover:underline" onClick={onClose} data-channel-later>
            {t('channel_later')}
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** Главная кнопка шага: мягко «дышит», чтобы было видно, куда нажимать (без анимации при «Меньше анимаций»). */
function PulseButton({ reduced, onClick, attr, children }: { reduced: boolean; onClick: () => void; attr: 'subscribe' | 'start'; children: ReactNode }) {
  return (
    <motion.button
      type="button"
      className="btn btn-primary w-full gap-2"
      onClick={onClick}
      animate={reduced ? undefined : { scale: [1, 1.03, 1] }}
      transition={{ duration: 1.6, repeat: Infinity, repeatDelay: 0.8 }}
      data-channel-subscribe={attr === 'subscribe' ? '' : undefined}
      data-channel-start={attr === 'start' ? '' : undefined}
    >
      {children}
    </motion.button>
  );
}

/**
 * Обложка миссии «Pracownia Twardowskiego»: пока закрыта — размыта и затемнена, в центре покачивается золотой замок, к нему летит
 * самолётик Telegram, Бобек машет и подпрыгивает. Открыта — замок улетает вверх, Бобек упрыгивает, обложка проясняется, вспышка света.
 */
function ChannelHero({ phase, reduced }: { phase: Phase; reduced: boolean }) {
  const unlocked = phase === 'unlocked';
  const waiting = phase === 'waiting';
  return (
    <div className="relative -mt-1 h-[172px] w-full overflow-hidden rounded-[22px] bg-[#1b2440] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]" aria-hidden data-channel-hero={phase}>
      <motion.img
        src={cover}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
        initial={false}
        animate={{ filter: unlocked ? 'blur(0px) brightness(1)' : 'blur(5px) brightness(0.5)', scale: unlocked ? 1 : 1.08 }}
        transition={{ duration: reduced ? 0 : 0.9, ease: 'easeOut' }}
      />
      <span className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,rgb(10_16_34/0.55)_100%)]" />

      {/* Канал — табличка в углу */}
      <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-[#2AABEE] px-2.5 py-1 text-[12px] font-black text-white shadow-[0_4px_12px_rgb(42_171_238/0.45)]">
        <Icon name="send" size={13} /> {CHANNEL_HANDLE}
      </span>

      {/* Вспышка при открытии */}
      <AnimatePresence>
        {unlocked && !reduced && (
          <motion.span
            key="flash"
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgb(255_214_110/0.75)_0%,rgb(255_214_110/0)_60%)]"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 0.35], scale: [0.6, 1.15, 1] }}
            transition={{ duration: 1.1, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      {/* Замок */}
      <div className="absolute inset-0 grid place-items-center">
        <AnimatePresence>
          {!unlocked && (
            <motion.div
              key="lock"
              className="relative grid h-[68px] w-[68px] place-items-center rounded-full bg-[linear-gradient(180deg,#ffe08a,#f0a020)] text-[#5a3200] shadow-[0_0_0_6px_rgb(255_200_87/0.25),0_10px_24px_rgb(0_0_0/0.45)]"
              initial={false}
              animate={reduced ? undefined : waiting ? { rotate: [0, -10, 10, -7, 7, 0], scale: [1, 1.06, 1] } : { rotate: [0, -6, 6, -3, 3, 0] }}
              transition={{ duration: waiting ? 0.7 : 0.9, repeat: Infinity, repeatDelay: waiting ? 0.9 : 2.2 }}
              exit={reduced ? { opacity: 0 } : { y: -110, rotate: -35, scale: 1.4, opacity: 0, transition: { duration: 0.7, ease: 'easeIn' } }}
              data-channel-lock
            >
              <Icon name="lock" size={32} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Самолётик Telegram летит к замку; когда ждём проверку — кружит рядом */}
      {!unlocked && !reduced && (
        <motion.span
          key={phase}
          className="absolute left-0 top-0 grid h-9 w-9 place-items-center rounded-full bg-[#2AABEE] text-white shadow-[0_6px_14px_rgb(42_171_238/0.5)]"
          initial={{ x: -50, y: 130, opacity: 0, rotate: -15 }}
          animate={
            waiting
              ? { x: [210, 250, 210], y: [36, 50, 36], opacity: 1, rotate: [0, 10, 0] }
              : { x: [-50, 120, 230, 380], y: [130, 70, 40, -30], opacity: [0, 1, 1, 0], rotate: [-15, -5, 5, 15] }
          }
          transition={waiting ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : { duration: 2.6, repeat: Infinity, repeatDelay: 1.4, ease: 'easeInOut' }}
        >
          <Icon name="send" size={18} />
        </motion.span>
      )}

      {/* Бобек машет из угла и подпрыгивает; при открытии упрыгивает — на обложке миссии свой Бобек, второй не нужен */}
      <AnimatePresence>
        {!unlocked && (
          <motion.img
            key="bobek"
            src={waveBobek}
            alt=""
            draggable={false}
            width={104}
            height={104}
            className="absolute -bottom-2 right-1 h-[104px] w-[104px] object-contain drop-shadow-[0_6px_12px_rgb(0_0_0/0.45)]"
            initial={false}
            animate={reduced ? undefined : { y: [0, -6, 0] }}
            transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 0.6, ease: 'easeInOut' }}
            exit={reduced ? { opacity: 0 } : { y: [0, -34, 140], x: [0, 8, 30], rotate: [0, -10, 20], opacity: [1, 1, 0], transition: { duration: 0.9, ease: 'easeIn' } }}
            data-channel-bobek
          />
        )}
      </AnimatePresence>
    </div>
  );
}
