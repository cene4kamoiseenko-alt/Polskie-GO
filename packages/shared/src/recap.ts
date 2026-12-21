/**
 * «Мой год» — итоги года с Бобеком (2026-12-21, docs/RECAP_RU.md): общие для сервера и приложения правила.
 *
 * Сезон — с 15 декабря по 15 января по местному дню игрока (в январе — про прошедший год). Открывается только для годов,
 * под которые нарисованы постеры (RECAP_YEARS): в декабре следующего года без новых постеров итоги просто не появятся.
 *
 * Образ года («Kim jesteś?») выбирается по настоящим цифрам игрока: у каждого образа — мера «насколько это про него»,
 * побеждает самая большая. Ни случайности, ни ИИ: одинаковые цифры — одинаковый образ.
 */
import type { I18n, UiLang } from './types';
import { addDays } from './dates';

export const RECAP_YEARS: readonly number[] = [2026];

/** Год итогов для местного дня `YYYY-MM-DD` или null вне сезона. */
export function recapSeason(day: string): number | null {
  const year = Number(day.slice(0, 4));
  const md = day.slice(5);
  const of = md >= '12-15' ? year : md <= '01-15' ? year - 1 : null;
  return of !== null && RECAP_YEARS.includes(of) ? of : null;
}

export const RECAP_STYLES = {
  obiezyswiat: { pl: 'Obieżyświat', look: 'costume-tourist', tr: { uk: 'невтомний мандрівник', ru: 'неутомимый путешественник', en: 'globetrotter' } },
  husarz: { pl: 'Niezłomny husarz', look: 'costume-hussar', tr: { uk: 'незламний гусар', ru: 'несгибаемый гусар', en: 'unbreakable hussar' } },
  sowa: { pl: 'Nocna sowa', look: 'costume-astronomer', tr: { uk: 'нічна сова', ru: 'ночная сова', en: 'night owl' } },
  ptaszek: { pl: 'Ranny ptaszek', look: 'costume-barista', tr: { uk: 'рання пташка', ru: 'ранняя пташка', en: 'early bird' } },
  lowca: { pl: 'Łowca słów', look: 'costume-detective', tr: { uk: 'мисливець за словами', ru: 'охотник за словами', en: 'word hunter' } },
  wirtuoz: { pl: 'Wirtuoz', look: 'costume-pianist', tr: { uk: 'віртуоз', ru: 'виртуоз', en: 'virtuoso' } },
  // «Pracowity jak bóbr» — польская поговорка: Бобек в своей красной кофте и есть этот бобёр.
  bobr: { pl: 'Pracowity jak bóbr', look: null, tr: { uk: 'працьовитий, як бобер', ru: 'трудолюбивый, как бобёр', en: 'busy as a beaver' } },
  smialek: { pl: 'Śmiałek', look: 'costume-skater', tr: { uk: 'сміливець', ru: 'смельчак', en: 'brave soul' } },
} as const satisfies Record<string, { pl: string; look: string | null; tr: I18n }>;

export type RecapStyle = keyof typeof RECAP_STYLES;

export type RecapFacts = {
  days: number;
  streak: number;
  cities: number;
  words: number;
  exercises: number;
  /** Доля верных ответов, 0…1. */
  accuracy: number;
  /** Сколько занятий с известным часом начала; доли вечерних (22:00–4:59) и утренних (5:00–8:59). */
  sessions: number;
  night: number;
  morning: number;
};

/** С какого числа занятий привычный час — уже привычка, а не случай. */
const MIN_SESSIONS = 5;
const MIN_EXERCISES = 100;
/** Выше этого меры не растут: иначе у того, кто занимается каждый день, слова всегда перевешивали бы всё остальное. */
const CAP = 2;

/** Мера 1 — «это точно про него»; образ с мерой меньше 1 не выбирается. */
export function recapScores(f: RecapFacts): [RecapStyle, number][] {
  const habit = f.sessions >= MIN_SESSIONS;
  const raw: [RecapStyle, number][] = [
    ['obiezyswiat', f.cities / 3],
    ['husarz', f.streak / 10],
    ['sowa', habit ? f.night / 0.4 : 0],
    ['ptaszek', habit ? f.morning / 0.4 : 0],
    ['lowca', f.words / 150],
    ['wirtuoz', f.exercises >= MIN_EXERCISES ? (f.accuracy - 0.8) / 0.12 : 0],
  ];
  return raw.map(([k, v]) => [k, Math.min(CAP, Math.max(0, v))]);
}

export function recapStyle(f: RecapFacts): RecapStyle {
  let best: [RecapStyle, number] | null = null;
  for (const s of recapScores(f)) if (s[1] >= 1 && (!best || s[1] > best[1])) best = s;
  return best ? best[0] : f.days >= 4 ? 'bobr' : 'smialek';
}

/** Самая длинная цепочка соседних дней среди ключей `YYYY-MM-DD` (порядок любой, повторы не мешают). */
export function longestRun(days: readonly string[]): number {
  const set = new Set(days);
  let best = 0;
  for (const d of set) {
    if (set.has(addDays(d, -1))) continue;
    let n = 1;
    while (set.has(addDays(d, n))) n++;
    best = Math.max(best, n);
  }
  return best;
}

/** Форма слова при числе: русский, украинский и польский — [1, 2–4, 5+], английский — [1, остальные]. */
export function plural(lang: UiLang | 'pl', n: number, forms: readonly string[]): string {
  if (lang === 'en') return n === 1 ? forms[0] : forms[1];
  const d = Math.abs(n) % 10;
  const h = Math.abs(n) % 100;
  if (lang === 'pl' ? n === 1 : d === 1 && h !== 11) return forms[0];
  return d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? forms[1] : forms[2];
}

/** Постеры образов (scripts/build-recap-posters.ts): `card` — для сообщения другу (4:5), `story` — для истории (9:16). */
export function recapPoster(year: number, style: RecapStyle, kind: 'card' | 'story'): string {
  return `recap/${year}/${style}-${kind}.jpg`;
}

/** Ответ GET /api/recap. */
export type Recap = {
  /** Итоги доступны сейчас; вне сезона ответ — `{ open: false }`. */
  open: true;
  year: number;
  /** Последний день, вошедший в итоги (сегодня или 31 декабря). */
  until: string;
  days: { list: string[]; streak: number };
  best: { day: string; xp: number; lessons: number; words: number } | null;
  minutes: number;
  /** Сколько занятий начато в каждый час местных суток; null — занятий мало, привычки ещё нет. */
  hours: number[] | null;
  words: {
    total: number;
    /** Слова, которые игрок чаще всего вспоминал верно. */
    cloud: { pl: string; tr: I18n }[];
    /** Самое упрямое слово и два других — для угадайки; null, если явного «победителя» нет. */
    nut: { pl: string; tr: I18n; wrong: number; others: string[] } | null;
  };
  cities: { slug: string; namePl: string; lessons: number; passed: boolean }[];
  lessons: number;
  xp: number;
  style: RecapStyle;
  /** Число, по которому выбран образ (проценты, дни, города, слова). */
  why: number;
  share: { text: string; link: string; story: string };
};
export type RecapReply = Recap | { open: false };
