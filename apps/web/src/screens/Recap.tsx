/**
 * «Мой год» (2026-12-21, docs/RECAP_RU.md) — итоги года как польский отрывной календарь (kalendarz zdzierak): на каждом
 * листке крупно, как число месяца, стоит одна цифра игрока. Листок отрывают кнопкой или пальцем. Заголовки листков —
 * по-польски, пояснения — на языке интерфейса. Предпоследний листок — окошко, за ним образ года в костюме Бобека;
 * последний — карточка, которую можно отправить другу или выложить в историю.
 *
 * Цифры — GET /api/recap (services/recap.ts), в приложении ничего не считается «примерно». Листки без данных не показываются.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { addDays, dayDiff, plural, RECAP_STYLES, resolveLook, type Recap, type RecapReply } from '@polski-go/shared';
import { useT } from '../i18n';
import { api } from '../lib/api';
import { haptic } from '../lib/telegram';
import { sfx, speak } from '../lib/audio';
import { useMe } from '../lib/queries';
import { useGoBack } from '../lib/back';
import { cityArtImage } from '../lib/assets';
import { canShareStory, sharePrepared, shareStory } from '../lib/invite';
import { markRecapSeen } from '../lib/recap';
import { AnimatePresence, motion, useReducedMotion } from '../lib/motion';
import { Beaver, BeaverLook, type BeaverMood } from '../components/Beaver';
import { CountUp } from '../components/fx';
import { Icon } from '../components/Icon';
import { Snow } from '../components/Snow';
import { Confetti, ErrorState, ScreenSkeleton, useBackButton } from '../components/ui';
import wall from '../assets/winter/krakow.webp';
import { COPY, FORMS, MONTHS, MONTHS_GEN, PL, WEEK_SHORT, WEEKDAYS, WHY } from './recap/copy';
import './recap/recap.css';

type Say = (k: keyof typeof COPY, vars?: Record<string, string | number>) => string;
type PageId = 'cover' | 'days' | 'best' | 'time' | 'words' | 'nut' | 'cities' | 'who' | 'me';

/** Поездка на поезде Варшава — Краков, минут: быстрые идут около двух с половиной часов. */
const TRAIN_MIN = 150;
/** Насколько увести листок пальцем, чтобы он оторвался. */
const TEAR_PX = 70;

const MOOD: Record<PageId, BeaverMood> = { cover: 'wave', days: 'cheer', best: 'celebrate', time: 'coffee', words: 'read', nut: 'think', cities: 'travel', who: 'surprised', me: 'celebrate' };

/** Число и слово при нём не разрываются переносом строки. */
const NB = '\u00a0';
/** Размер окошка и Бобека — по настоящей высоте экрана: в Telegram она меньше экрана телефона. */
const windowSide = () => Math.round(Math.min(innerWidth * 0.74, 300, innerHeight * (innerHeight <= 640 ? 0.33 : 0.38)));

const fill = (s: string, vars: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
const dateOf = (day: string) => new Date(`${day}T12:00:00Z`);

function pagesOf(d: Recap): PageId[] {
  return [
    'cover', 'days',
    ...(d.best && d.days.list.length >= 3 ? ['best' as const] : []),
    ...(d.minutes >= 5 ? ['time' as const] : []),
    ...(d.words.total >= 3 && d.words.cloud.length >= 3 ? ['words' as const] : []),
    ...(d.words.nut ? ['nut' as const] : []),
    ...(d.cities.length ? ['cities' as const] : []),
    'who', 'me',
  ];
}

export default function RecapScreen() {
  const q = useQuery({ queryKey: ['recap'], queryFn: () => api<RecapReply>('/recap'), staleTime: 60_000 });
  if (q.isLoading) return <ScreenSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data!.open) return <Navigate to="/" replace />;
  return <Calendar d={q.data as Recap} />;
}

function Calendar({ d }: { d: Recap }) {
  const { tr } = useT();
  const nav = useNavigate();
  const goBack = useGoBack();
  const reduced = useReducedMotion();
  const say = useCallback<Say>((k, vars) => fill(tr(COPY[k]), vars), [tr]);
  const empty = !d.days.list.length;
  const pages = useMemo(() => (empty ? (['cover'] as PageId[]) : pagesOf(d)), [d, empty]);
  const [[i, dir], setAt] = useState<[number, 1 | -1]>([0, 1]);
  const [opened, setOpened] = useState(false);
  const page = pages[i];
  const last = i === pages.length - 1;
  useBackButton(goBack);

  const go = useCallback((step: 1 | -1) => {
    const to = i + step;
    if (to < 0 || to >= pages.length) return;
    haptic.tap();
    sfx.rip();
    setAt([to, step]);
  }, [i, pages.length]);
  const open = useCallback(() => {
    if (opened) return;
    setOpened(true);
    haptic.success();
    sfx.win();
  }, [opened]);
  // Окошко сначала открывают: иначе образ года можно пролистнуть, не увидев.
  const forward = useCallback(() => (page === 'who' && !opened ? open() : go(1)), [page, opened, open, go]);

  useEffect(() => {
    if (last && !empty) markRecapSeen(d.year);
  }, [last, empty, d.year]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') forward();
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [forward, go]);

  const tall = page === 'who' || page === 'me';
  const send = () => {
    haptic.tap();
    void sharePrepared('/recap/share', d.share.link, d.share.text);
  };

  return (
    <div className="recap" data-recap={page} data-tall={tall || undefined}>
      <img className="recap-wall" src={wall} alt="" />
      <Snow />
      <div className="recap-bar">
        <ol className="recap-ticks" aria-label={say('sheetOf', { n: i + 1, total: pages.length })}>
          {pages.map((p, n) => <li key={p} data-on={n <= i || undefined} />)}
        </ol>
        <button type="button" className="recap-round" aria-label={say('close')} onClick={goBack}><Icon name="x" size={20} strokeWidth={2.6} /></button>
      </div>

      <div className="recap-stage" aria-hidden={tall || undefined}>
        {!tall && (
          <motion.div key={MOOD[page]} className="recap-bobek" initial={reduced ? false : { y: 26 }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 17 }}>
            <Beaver mood={MOOD[page]} size={innerHeight <= 640 ? 104 : 150} />
          </motion.div>
        )}
      </div>

      <div className="recap-cal">
        <div className="recap-binding" aria-hidden><i /><i /></div>
        <div className="recap-block">
          <AnimatePresence initial={false} custom={dir}>
            <motion.article
              key={page}
              className="recap-page"
              data-page={page}
              aria-live="polite"
              style={{ zIndex: pages.length - i }}
              custom={dir}
              variants={reduced ? FADE : TEAR}
              initial="enter"
              animate="show"
              exit="exit"
              drag={reduced || pages.length === 1 ? false : 'x'}
              dragSnapToOrigin
              dragElastic={0.7}
              dragConstraints={{ left: 0, right: 0 }}
              dragDirectionLock
              onDragEnd={(_, info) => {
                if (info.offset.x < -TEAR_PX && !last) forward();
                else if (info.offset.x > TEAR_PX) go(-1);
              }}
            >
              <header className="recap-head"><span lang="pl">Rok {d.year}</span><span>{i + 1} / {pages.length}</span></header>
              <div className="recap-body">
                <Page id={page} d={d} say={say} opened={opened} onOpen={open} empty={empty} />
              </div>
            </motion.article>
          </AnimatePresence>
        </div>
      </div>

      <footer className="recap-foot">
        {/* На последнем листке место нужно кнопкам отправки: назад — пальцем или системной кнопкой. */}
        {i > 0 && !last && <button type="button" className="recap-round" aria-label={say('back')} onClick={() => go(-1)}><Icon name="chevron-right" size={22} strokeWidth={2.6} className="rotate-180" /></button>}
        {empty ? (
          <button type="button" className="btn btn-red flex-1" onClick={() => { haptic.tap(); nav('/continue'); }}>{say('learn')}</button>
        ) : !last ? (
          <button type="button" className="btn btn-red flex-1" data-recap-next onClick={forward}>{say(page === 'who' ? (opened ? 'next' : 'door') : 'tear')}</button>
        ) : (
          <>
            <button type="button" className="btn btn-red flex-1" data-recap-send onClick={send}><Icon name="send" size={19} />{say('send')}</button>
            {canShareStory()
              ? <button type="button" className="recap-second" data-recap-story onClick={() => { haptic.tap(); shareStory(d.share.story, d.share.text); }}><Icon name="camera" size={19} />{say('story')}</button>
              : <button type="button" className="recap-second" onClick={() => { haptic.tap(); nav('/'); }}>{say('home')}</button>}
          </>
        )}
      </footer>
      <Confetti run={opened && page === 'who' && !reduced} />
    </div>
  );
}

/** Листок отрывается от корешка: сначала чуть отгибается, потом падает влево вниз. Назад — тем же путём обратно. */
const TEAR = {
  enter: (dir: 1 | -1) => (dir > 0 ? { x: 0, y: 0, rotate: 0, opacity: 1 } : { x: -300, y: 210, rotate: -20, opacity: 0 }),
  show: { x: 0, y: 0, rotate: 0, opacity: 1, transition: { type: 'spring' as const, stiffness: 260, damping: 28 } },
  exit: (dir: 1 | -1) => (dir > 0
    ? { x: -330, y: 300, rotate: -26, opacity: [1, 1, 0], transition: { duration: 0.55, ease: [0.5, 0, 0.8, 0.5] as const } }
    : { opacity: 1, transition: { duration: 0.4 } }),
};
const FADE = { enter: { opacity: 0 }, show: { opacity: 1, transition: { duration: 0.15 } }, exit: { opacity: 0, transition: { duration: 0.1 } } };

function Page({ id, d, say, opened, onOpen, empty }: { id: PageId; d: Recap; say: Say; opened: boolean; onOpen: () => void; empty: boolean }) {
  switch (id) {
    case 'cover': return <Cover d={d} say={say} empty={empty} />;
    case 'days': return <Days d={d} say={say} />;
    case 'best': return <Best d={d} say={say} />;
    case 'time': return <Time d={d} say={say} />;
    case 'words': return <Words d={d} say={say} />;
    case 'nut': return <Nut d={d} say={say} />;
    case 'cities': return <Cities d={d} say={say} />;
    case 'who': return <Who d={d} say={say} opened={opened} onOpen={onOpen} />;
    case 'me': return <Me d={d} say={say} />;
  }
}

/** Число листка: крупно, как дата на отрывном календаре. */
function Big({ n, label }: { n: number; label: readonly string[] }) {
  return (
    <h1 className="recap-big">
      <CountUp to={n} duration={0.8} className={String(n).length > 3 ? 'is-long' : undefined} />
      {/* «z» и «na» в польском наборе не оставляют в конце строки. */}
      <span lang="pl">{plural('pl', n, label).replace(/ (z|na) /, ` $1${NB}`)}</span>
    </h1>
  );
}
const Text = ({ children }: { children: ReactNode }) => <p className="recap-text">{children}</p>;

function Cover({ d, say, empty }: { d: Recap; say: Say; empty: boolean }) {
  const me = useMe().data!;
  const name = me.profile.displayName?.trim() || me.firstName;
  return (
    <>
      <h1 className="recap-big is-year"><span lang="pl">Twój rok</span><b>{d.year}</b></h1>
      {empty ? <Text>{say(d.until.endsWith('12-31') ? 'emptyDone' : 'empty', { year: d.year })}</Text> : (
        <>
          <Text>{say('cover', { name })}</Text>
          <p className="recap-note">{say('coverHint')}</p>
        </>
      )}
    </>
  );
}

function Days({ d, say }: { d: Recap; say: Say }) {
  const { lang } = useT();
  const n = d.days.list.length;
  const s = d.days.streak;
  return (
    <>
      <Big n={n} label={PL.days} />
      <Text>{n === 1 ? say('days1') : say('days', { n: s + NB + plural(lang, s, FORMS.streak[lang]) })}</Text>
      <Months d={d} />
    </>
  );
}

/** Месяцы года маленькими календарями — с первого, когда был польский; дни с занятиями закрашены. */
function Months({ d }: { d: Recap }) {
  const on = useMemo(() => new Set(d.days.list), [d.days.list]);
  const first = Number(d.days.list[0].slice(5, 7)) - 1;
  const lastMonth = Number(d.until.slice(5, 7)) - 1;
  const months = Array.from({ length: lastMonth - first + 1 }, (_, k) => first + k);
  const cols = months.length <= 3 ? months.length : months.length === 4 ? 2 : months.length <= 9 ? 3 : 4;
  let order = 0;
  return (
    <div className="recap-months" data-cols={cols} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {months.map((m) => {
        const start = `${d.year}-${String(m + 1).padStart(2, '0')}-01`;
        const total = new Date(Date.UTC(d.year, m + 1, 0)).getUTCDate();
        // Польская неделя начинается с понедельника.
        const shift = (dateOf(start).getUTCDay() + 6) % 7;
        return (
          <section key={m} aria-label={MONTHS[m]}>
            <h2 lang="pl">{MONTHS[m]}</h2>
            <div className="recap-days">
              {cols === 1 && WEEK_SHORT.map((w) => <em key={w} lang="pl">{w}</em>)}
              {Array.from({ length: total }, (_, k) => {
                const day = addDays(start, k);
                const lit = on.has(day);
                return (
                  <i key={day} data-on={lit || undefined} data-ahead={day > d.until || undefined} style={{ ...(k === 0 ? { gridColumnStart: shift + 1 } : {}), ...(lit ? { animationDelay: `${Math.min(order++ * 28, 1300)}ms` } : {}) }}>
                    {cols === 1 ? k + 1 : null}
                  </i>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Best({ d, say }: { d: Recap; say: Say }) {
  const { lang } = useT();
  const b = d.best!;
  const at = dateOf(b.day);
  const bits = [
    b.xp + NB + 'XP',
    ...(b.lessons ? [b.lessons + NB + plural(lang, b.lessons, FORMS.lesson[lang])] : []),
    ...(b.words ? [b.words + NB + plural(lang, b.words, FORMS.word[lang])] : []),
  ].join(', ');
  return (
    <>
      <p className="recap-kicker" lang="pl">Twój najlepszy dzień</p>
      <h1 className="recap-big is-date" data-sunday={at.getUTCDay() === 0 || undefined}>
        <span className="recap-weekday" lang="pl">{WEEKDAYS[at.getUTCDay()]}</span>
        <b>{at.getUTCDate()}</b>
        <span lang="pl">{MONTHS_GEN[at.getUTCMonth()]}</span>
      </h1>
      <Text>{say('best', { bits })}</Text>
      <p className="recap-proverb"><span lang="pl">{PL.proverb}</span>{say('proverb')}</p>
    </>
  );
}

function Time({ d, say }: { d: Recap; say: Say }) {
  const { lang } = useT();
  const h = Math.floor(d.minutes / 60);
  const trips = Math.floor(d.minutes / TRAIN_MIN);
  const top = d.hours ? Math.max(...d.hours) : 0;
  const peak = d.hours ? d.hours.indexOf(top) : -1;
  return (
    <>
      <Big n={h || d.minutes} label={h ? PL.hours : PL.minutes} />
      <Text>{trips ? say('trains', { n: trips + NB + plural(lang, trips, FORMS.time[lang]) }) : say(d.minutes >= 45 ? 'pie' : 'coffee')}</Text>
      {d.hours && (
        <figure className="recap-hours">
          <div aria-hidden>
            {d.hours.map((n, k) => <i key={k} data-peak={k === peak || undefined} style={{ height: `${Math.max(4, (n / top) * 100)}%`, animationDelay: `${k * 22}ms` }} />)}
          </div>
          <ol aria-hidden><li>0:00</li><li>6:00</li><li>12:00</li><li>18:00</li><li>24:00</li></ol>
          <figcaption>{say('hour', { h: peak })}</figcaption>
        </figure>
      )}
    </>
  );
}

function Words({ d, say }: { d: Recap; say: Say }) {
  const { tr } = useT();
  const [heard, setHeard] = useState<string | null>(null);
  return (
    <>
      <Big n={d.words.total} label={PL.words} />
      <Text>{say('words')}</Text>
      <div className="recap-cloud">
        {d.words.cloud.map((w, k) => (
          <button key={w.pl} type="button" data-on={heard === w.pl || undefined} style={{ animationDelay: `${k * 45}ms` }} onClick={() => { haptic.tap(); setHeard(w.pl); void speak(w.pl); }}>
            <span lang="pl">{w.pl}</span>
            {heard === w.pl && <small>{tr(w.tr)}</small>}
          </button>
        ))}
      </div>
    </>
  );
}

function Nut({ d, say }: { d: Recap; say: Say }) {
  const { tr } = useT();
  const nut = d.words.nut!;
  const options = useMemo(() => [nut.pl, ...nut.others].sort((a, b) => a.localeCompare(b, 'pl')), [nut]);
  const [picked, setPicked] = useState<string | null>(null);
  const pick = (w: string) => {
    if (picked) return;
    setPicked(w);
    if (w === nut.pl) { haptic.success(); sfx.correct(); } else { haptic.error(); sfx.wrong(); }
    setTimeout(() => void speak(nut.pl), 450);
  };
  return (
    <>
      <h1 className="recap-title" lang="pl">Twardy orzech do zgryzienia</h1>
      <Text>{say('nut')}</Text>
      <div className="recap-options" data-done={picked ? '' : undefined}>
        {options.map((w) => (
          // Не `disabled`: отключённая кнопка глотает касание, и листок за неё не оторвать.
          <button key={w} type="button" lang="pl" aria-disabled={!!picked || undefined} data-right={(picked && w === nut.pl) || undefined} data-wrong={(picked === w && w !== nut.pl) || undefined} onClick={() => pick(w)}>{w}</button>
        ))}
      </div>
      <div className="recap-answer" aria-live="polite">
        {picked && <><b>{tr(nut.tr)}</b><Text>{say(picked === nut.pl ? 'nutYes' : 'nutNo', { w: nut.pl, n: nut.wrong })}</Text></>}
      </div>
    </>
  );
}

function Cities({ d, say }: { d: Recap; say: Say }) {
  // На листок помещаются шесть марок: последние по маршруту, чтобы было видно, докуда игрок доехал.
  const shown = d.cities.slice(-6);
  return (
    <>
      <Big n={d.cities.length} label={PL.cities} />
      <Text>{say('cities')}</Text>
      <div className="recap-stamps" data-n={shown.length}>
        {shown.map((c, k) => {
          const art = cityArtImage(c.slug);
          return (
            <figure key={c.slug} style={{ animationDelay: `${k * 110}ms`, rotate: `${[-2.5, 1.8, -1.2, 2.4, -1.8, 1.4][k]}deg` }}>
              {art ? <img src={art.small} alt="" loading="lazy" /> : <span className="recap-noart" />}
              <figcaption lang="pl">{c.namePl}</figcaption>
              {c.passed && <span className="recap-mark" lang="pl">zaliczone</span>}
            </figure>
          );
        })}
      </div>
    </>
  );
}

/** Бобек в костюме образа. Это показ, а не примерка: вещи в гардеробе не меняются. */
function StyleBobek({ d, size }: { d: Recap; size: number }) {
  const look = RECAP_STYLES[d.style].look;
  const resolved = useMemo(() => resolveLook(null, look ? { costume: look } : { top: 'hoodie-red', backpack: 'backpack-travel' }, { mood: look ? 'wave' : 'laptop', preview: true }), [look]);
  return <BeaverLook look={resolved} size={size} />;
}

function Who({ d, say, opened, onOpen }: { d: Recap; say: Say; opened: boolean; onOpen: () => void }) {
  const { tr } = useT();
  const s = RECAP_STYLES[d.style];
  const [side] = useState(windowSide);
  return (
    <>
      <h1 className="recap-title" lang="pl">Kim jesteś?</h1>
      <div className="recap-window" data-open={opened || undefined} style={{ width: side }}>
        <div className="recap-inside" aria-hidden={!opened || undefined}><StyleBobek d={d} size={Math.round(side * 0.86)} /></div>
        {!opened && <button type="button" className="sr-only" onClick={onOpen}>{say('door')}</button>}
        <div className="recap-door" onClick={onOpen} aria-hidden><b>31</b><i /></div>
      </div>
      {opened ? (
        <motion.div className="recap-reveal" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45, duration: 0.35 }} data-style={d.style}>
          <h2 lang="pl">{s.pl}</h2>
          <b>{tr(s.tr)}</b>
          <Text>{fill(tr(WHY[d.style]), { n: d.why })}</Text>
        </motion.div>
      ) : <Text>{say('who')}</Text>}
    </>
  );
}

function Me({ d, say }: { d: Recap; say: Say }) {
  const { tr, lang } = useT();
  const s = RECAP_STYLES[d.style];
  const h = Math.floor(d.minutes / 60);
  const [hero] = useState(() => Math.round(Math.min(230, innerHeight * (innerHeight <= 640 ? 0.2 : 0.26))));
  const left = dayDiff(d.until, `${d.year}-12-31`);
  const stats: [number, readonly string[]][] = [
    [d.days.list.length, PL.days],
    d.words.total ? [d.words.total, PL.words] : [d.xp, ['XP', 'XP', 'XP']],
    h ? [h, PL.hours] : [d.minutes, PL.minutes],
    d.cities.length > 1 ? [d.cities.length, PL.cities] : [d.days.streak, PL.streak],
  ];
  return (
    <>
      <p className="recap-kicker" lang="pl">Mój rok {d.year}</p>
      <div className="recap-hero" style={{ height: hero }}><StyleBobek d={d} size={Math.round(hero * 0.9)} /></div>
      <h1 className="recap-name" lang="pl">{s.pl}</h1>
      <p className="recap-name-tr">{tr(s.tr)}</p>
      <dl className="recap-stats">
        {stats.map(([n, label]) => <div key={label[2]}><dd>{n}</dd><dt lang="pl">{plural('pl', n, label)}</dt></div>)}
      </dl>
      <p className="recap-note">{left ? say('left', { n: left + NB + plural(lang, left, FORMS.streak[lang]) }) : say('done')}</p>
    </>
  );
}
