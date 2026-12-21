/**
 * Реклама наших соцсетей (2026-11-23, docs/specs/2026-11-23-channel-mission-design.md):
 * - ChannelInvite — при входе на главную само открывает панель «Канал с уроками польского» (2026-12-14, docs/CHANNEL_MISSION_RU.md):
 *   не новичку в первый день, не поверх других окон, не чаще раза в 3 дня и не больше 3 раз на устройстве.
 * - ChannelHomeCard — карточка на главной «Канал с уроками польского», пока подписка не подтверждена; можно скрыть
 *   (на этом устройстве; тогда и само окно больше не всплывает). Гостю вне Telegram не показываем: проверить подписку он не сможет.
 * - SocialLinks — блок «Мы в соцсетях» в профиле: Telegram-канал (пока миссия закрыта — ведёт в панель подписки) и Instagram.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SOCIAL_LINKS } from '@polski-go/shared';
import { useT } from '../i18n';
import type { Me } from '../lib/types';
import { useMe } from '../lib/queries';
import { haptic, openLink } from '../lib/telegram';
import type { ChannelSheet } from './ChannelSheet';
import { Icon } from './Icon';
import tgCard from '../assets/social/tg-card.webp';
import igCard from '../assets/social/ig-card.webp';
import tgIcon from '../assets/social/tg-icon.webp';
import igIcon from '../assets/social/ig-icon.webp';
import plaque from '../assets/social/plaque.webp';
import megaphone from '../assets/social/megaphone.webp';
import pinnedPhotos from '../assets/social/pinned-photos.webp';
import flag from '../assets/social/flag.webp';
import map from '../assets/social/map.webp';
import camera from '../assets/social/camera.webp';
import photos from '../assets/social/photos.webp';
import arrow from '../assets/social/arrow.webp';

const HIDDEN_KEY = 'pg.channelCard.closed';
const CHANNEL_SHEET = '/life?channel=1';

const INVITE_KEY = 'pg.channelInvite';
export const INVITE_EVERY_MS = 3 * 86_400_000;
export const INVITE_MAX = 3;
const INVITE_DELAY_MS = 1200;
/** За один запуск приложения окно всплывает не больше раза, даже если хранилище недоступно. */
let invitedThisRun = false;

type InviteLog = { n: number; at: number };

function readInvite(): InviteLog {
  try {
    const v = JSON.parse(localStorage.getItem(INVITE_KEY) ?? 'null') as Partial<InviteLog> | null;
    return { n: Number(v?.n) || 0, at: Number(v?.at) || 0 };
  } catch {
    return { n: 0, at: 0 };
  }
}

function cardHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Можно ли сейчас самим открыть приглашение в канал. Только тому, кто уже освоился: прошёл урок или пришёл не сегодня
 * (новичку в первый день хватает знакомства). Не поверх «С возвращением», награды лиги и тура по вкладкам.
 */
export function inviteDue(me: Me, log: InviteLog, now: number, hidden: boolean): boolean {
  if (me.guest || me.channelJoined || me.comeback || me.leagueAward || hidden) return false;
  const lessons = me.progress.lessonsCompleted ?? 0;
  if (me.tourDone === false && lessons >= 1) return false;
  const created = Date.parse(me.createdAt);
  const settled = lessons >= 1 || (Number.isFinite(created) && new Date(created).toDateString() !== new Date(now).toDateString());
  if (!settled) return false;
  return log.n < INVITE_MAX && now - log.at >= INVITE_EVERY_MS;
}

/**
 * Приглашение в канал при входе на главную: через ~1 с после загрузки открывается панель подписки.
 * Под заставкой (первый запуск за день держит её 2,4 с) главная уже собрана, но скрыта (`inert`): там таймер не запускаем —
 * иначе окно «открылось» бы невидимо и показ засчитался. После заставки остаётся та же главная (App.tsx её не пересоздаёт,
 * с 2026-12-21), поэтому ждём, когда с неё снимут `inert`, и только тогда считаем.
 */
export function ChannelInvite({ blocked }: { blocked: boolean }) {
  const me = useMe().data;
  const [open, setOpen] = useState(false);
  // Панель грузится, когда её пора показать: в стартовой загрузке её нет. Не загрузилась — окна в этот раз просто не будет.
  const [Panel, setPanel] = useState<typeof ChannelSheet | null>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const due = !!me && !blocked && !invitedThisRun && inviteDue(me, readInvite(), Date.now(), cardHidden());
  useEffect(() => {
    if (!due) return;
    let live = true;
    let timer = 0;
    const invite = async () => {
      const loaded = await import('./ChannelSheet').catch(() => null);
      if (!live || !loaded) return;
      setPanel(() => loaded.ChannelSheet);
      invitedThisRun = true;
      const log = readInvite();
      try {
        localStorage.setItem(INVITE_KEY, JSON.stringify({ n: log.n + 1, at: Date.now() }));
      } catch {
        /* без хранилища — не чаще раза за запуск */
      }
      setOpen(true);
    };
    const start = () => { timer = window.setTimeout(() => void invite(), INVITE_DELAY_MS); };
    const holder = probe.current?.closest('[inert]');
    const shown = holder ? new MutationObserver(() => {
      if (holder.hasAttribute('inert')) return;
      shown?.disconnect();
      start();
    }) : null;
    if (holder) shown?.observe(holder, { attributes: true, attributeFilter: ['inert'] });
    else start();
    return () => {
      live = false;
      shown?.disconnect();
      window.clearTimeout(timer);
    };
  }, [due]);
  return (
    <>
      <span ref={probe} hidden />
      {Panel && <Panel open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ChannelHomeCard() {
  const { t } = useT();
  const nav = useNavigate();
  const me = useMe().data;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (!me || hidden || me.channelJoined || me.guest) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      /* без хранилища карточка вернётся при следующем входе */
    }
  };
  return (
    <div className="card mx-4 flex items-start gap-3 p-3.5" data-channel-home-card>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-sky-dark text-white" aria-hidden>
        <Icon name="send" size={24} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[16px] font-black leading-tight">{t('channel_home_title')}</div>
        <div className="muted mt-0.5 text-[13px] font-bold leading-snug">{t('channel_home_text')}</div>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button className="btn btn-primary min-h-0 px-3.5 py-2 text-[14px]" onClick={() => { haptic.tap(); nav(CHANNEL_SHEET); }} data-channel-home-open>
            {t('channel_home_open')}
          </button>
          <button className="btn btn-ghost min-h-0 px-3.5 py-2 text-[14px]" onClick={hide}>
            {t('channel_home_hide')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * «Мы в соцсетях» — вариант владельца 2026-11-23 «золотая плашка с флагом» (лист — docs/design/socials-2026-11-23/socials-v2-sheet.png):
 * заголовок на золотой плашке с листьями, рупором, фото и флагом; тёмные карточки с квадратными иконками, декором (карта /
 * фотоаппарат с фото) и стрелкой. Растр вырезан с листа (apps/web/src/assets/social); надписи и бейдж «+ миссия» — вёрсткой
 * (переводы uk/ru/en). Бейдж справа вверху — от 390 px; на 360 px он под описанием, чтобы не наезжать на заголовок.
 */
export function SocialLinks() {
  const { t } = useT();
  const nav = useNavigate();
  const me = useMe().data;
  // Миссия ещё закрыта (и проверить её можно) — карточка канала ведёт в панель подписки, где есть и ссылка, и проверка.
  const missionLocked = !!me && !me.channelJoined && !me.guest;
  const badge = missionLocked ? t('social_mission_badge') : null;
  const pill = 'rounded-full border border-[#8af5ad] bg-[linear-gradient(180deg,#3fdc6d,#12a04a)] px-3 py-[3px] text-[12px] font-black text-white shadow-[0_2px_10px_rgb(18_160_74/0.45)]';
  return (
    <section className="px-4" data-social-links>
      {/* Заголовок: позиции в % от ширины — композиция держится на 360–430 px */}
      <div className="relative mb-2 aspect-[328/96] w-full">
        <img src={plaque} alt="" className="absolute left-[3%] top-[6%] w-[79%]" draggable={false} />
        <img src={megaphone} alt="" className="absolute left-0 top-0 w-[21%] -rotate-6" draggable={false} />
        {/* Текст держится внутри плашки на любом языке: «Ми в соцмережах» длиннее «Мы в соцсетях» (владелец 2026-11-23: «слетел текст»). */}
        <FitTitle text={t('social_title')} />
        <img src={pinnedPhotos} alt="" className="absolute right-[1%] top-0 w-[22%] rotate-[5deg]" draggable={false} />
        <img src={flag} alt="" className="absolute bottom-0 right-0 w-[22%]" draggable={false} />
      </div>
      <div className="grid gap-3">
        <button
          type="button"
          onClick={() => { haptic.tap(); if (missionLocked) nav(CHANNEL_SHEET); else openLink(SOCIAL_LINKS.telegram); }}
          data-social="telegram"
          className={cardClass}
          style={{ backgroundImage: `url(${tgCard})`, backgroundSize: '100% 100%' }}
        >
          <img src={tgIcon} alt="" width={56} height={56} className="h-14 w-14 shrink-0 drop-shadow-[0_4px_8px_rgb(0_0_0/0.35)]" draggable={false} />
          <span className="relative z-[2] min-w-0 flex-1 pr-[64px] min-[390px]:pr-[92px]">
            <span className="block text-[15.5px] font-black leading-[1.2] min-[390px]:text-[16.5px]">{t('social_telegram')}</span>
            <span className="mt-1 block text-[12.5px] font-semibold leading-snug text-[#c7d4e4]">{t('social_telegram_note')}</span>
            {badge && <span className={`${pill} mt-2 inline-block min-[390px]:hidden`} data-social-badge>{badge}</span>}
          </span>
          {badge && <span className={`${pill} absolute right-11 top-3.5 z-[3] hidden min-[390px]:inline-block`} data-social-badge-wide>{badge}</span>}
          <img src={map} alt="" className="pointer-events-none absolute bottom-2 right-9 z-[1] w-[92px] min-[390px]:w-[112px]" draggable={false} />
          <img src={arrow} alt="" aria-hidden className="absolute right-2.5 top-1/2 z-[3] h-8 w-8 -translate-y-1/2" draggable={false} />
        </button>
        <button
          type="button"
          onClick={() => { haptic.tap(); openLink(SOCIAL_LINKS.instagram); }}
          data-social="instagram"
          className={cardClass}
          style={{ backgroundImage: `url(${igCard})`, backgroundSize: '100% 100%' }}
        >
          <img src={igIcon} alt="" width={56} height={56} className="h-14 w-14 shrink-0 drop-shadow-[0_4px_8px_rgb(0_0_0/0.35)]" draggable={false} />
          <span className="relative z-[2] min-w-0 flex-1 pr-[72px] min-[390px]:pr-[100px]">
            <span className="block text-[15.5px] font-black leading-[1.2] min-[390px]:text-[16.5px]">{t('social_instagram')}</span>
            <span className="mt-1 block text-[12.5px] font-semibold leading-snug text-[#c7d4e4]">{t('social_instagram_note')}</span>
          </span>
          <span aria-hidden className="pointer-events-none absolute bottom-1.5 right-9 z-[1] h-[62px] w-[84px] min-[390px]:h-[74px] min-[390px]:w-[100px]">
            <img src={photos} alt="" className="absolute right-0 top-0 w-[62%]" draggable={false} />
            <img src={camera} alt="" className="absolute bottom-0 left-0 w-[66%]" draggable={false} />
          </span>
          <img src={arrow} alt="" aria-hidden className="absolute right-2.5 top-1/2 z-[3] h-8 w-8 -translate-y-1/2" draggable={false} />
        </button>
      </div>
    </section>
  );
}

/**
 * Заголовок на золотой плашке: ширина — внутренняя часть плашки (от рупора до правого края), шрифт уменьшается, пока строка не
 * поместится (после загрузки шрифтов и при смене ширины экрана).
 */
function FitTitle({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = '';
      const need = el.scrollWidth;
      const avail = el.clientWidth;
      if (need > avail && avail > 0) {
        const cur = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = `${Math.max(12, Math.floor(((cur * avail) / need) * 10) / 10)}px`;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el.parentElement ?? el);
    return () => ro?.disconnect();
  }, [text]);
  return (
    <h2
      ref={ref}
      className="absolute left-[20.5%] right-[35%] top-[37%] whitespace-nowrap text-center text-[clamp(17px,5.2vw,23px)] font-black leading-none text-[#fff4dc] [text-shadow:0_2px_0_#16233f,0_0_8px_rgb(0_0_0/0.45)]"
      data-social-title
    >
      {text}
    </h2>
  );
}

const cardClass = 'relative isolate flex min-h-[118px] w-full items-center gap-3 overflow-hidden rounded-[22px] py-3.5 pl-3.5 pr-11 text-left text-white shadow-[0_10px_24px_-10px_rgb(1_12_29/0.7)] active:scale-[0.99]';
