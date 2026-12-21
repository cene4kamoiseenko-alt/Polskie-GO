/**
 * «Мой год» — итоги года с Бобеком (2026-12-21, docs/RECAP_RU.md). Только чтение: каждая цифра — из того, что игрок
 * сделал сам (активность по дням, слова, уроки, занятия), ничего не начисляется и не хранится. Сравнений с другими игроками нет.
 *
 * Правила сезона и выбор образа — в @polski-go/shared (recap.ts), тексты листков — в приложении (screens/recap).
 */
import { and, asc, count, desc, eq, gt, gte, isNotNull, lt, sql } from 'drizzle-orm';
import {
  dayDiff, dayKey, longestRun, plural, RECAP_STYLES, recapPoster, recapSeason, recapStyle, zonedDayStart,
  type Recap, type RecapFacts, type RecapReply, type RecapStyle, type UiLang,
} from '@polski-go/shared';
import { db } from '../db';
import { cities, cityRoutes, dailyActivity, learningSessions, lessons, playerProgress, userCities, userLessonProgress, userSettings, userVocabulary, users, vocabularyEntries } from '../db/schema';
import { botImageUrl } from '../bot/catalog';
import { notFound } from '../lib/errors';
import { inviteLink, prepareRecap } from './invite';

const HOUR = 3_600_000;
const CLOUD = 14;
/** Меньше занятий — любимого часа ещё нет: гистограмму не показываем. */
const MIN_SESSIONS = 5;
/** Длинные фразы не помещаются в «облачко» и в кнопки угадайки. */
const WORD_MAX = 18;

/** Занятия по местным часам: в базе — моменты UTC, пояс и переходы времени учитывает форматтер. */
function localHours(rows: { h: number; n: number }[], timeZone: string): number[] {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' });
  }
  const out = Array<number>(24).fill(0);
  for (const r of rows) out[Number(fmt.format(new Date(r.h * HOUR)))] += r.n;
  return out;
}
const share = (hours: number[], from: number, to: number) => {
  const all = hours.reduce((a, b) => a + b, 0);
  let n = 0;
  for (let h = from; h !== to; h = (h + 1) % 24) n += hours[h];
  return all ? n / all : 0;
};

const FORMS: Record<UiLang, { day: string[]; word: string[]; city: string[] }> = {
  uk: { day: ['день', 'дні', 'днів'], word: ['слово', 'слова', 'слів'], city: ['місто', 'міста', 'міст'] },
  ru: { day: ['день', 'дня', 'дней'], word: ['слово', 'слова', 'слов'], city: ['город', 'города', 'городов'] },
  en: { day: ['day', 'days'], word: ['word', 'words'], city: ['city', 'cities'] },
};

/** Подпись к постеру. До 200 знаков: столько Telegram разрешает в подписи к истории без Premium. */
export function recapCaption(lang: UiLang, r: { year: number; days: number; words: number; cities: number; style: RecapStyle }): string {
  const f = FORMS[lang];
  const bit = (n: number, forms: string[]) => `${n} ${plural(lang, n, forms)}`;
  const facts = [bit(r.days, f.day), ...(r.words ? [bit(r.words, f.word)] : []), ...(r.cities > 1 ? [bit(r.cities, f.city)] : [])].join(', ');
  const s = RECAP_STYLES[r.style];
  if (lang === 'ru') return `Мой ${r.year} с польским: ${facts}. По итогам года я — ${s.pl} (${s.tr.ru}). Учим польский вместе? 🇵🇱`;
  if (lang === 'uk') return `Мій ${r.year} з польською: ${facts}. За підсумками року я — ${s.pl} (${s.tr.uk}). Вчимо польську разом? 🇵🇱`;
  return `My ${r.year} in Polish: ${facts}. This year I am — ${s.pl} (${s.tr.en}). Shall we learn Polish together? 🇵🇱`;
}

export async function recap(userId: string, now = new Date()): Promise<RecapReply> {
  const who = await db
    .select({ createdAt: users.createdAt, code: users.referralCode, lang: userSettings.uiLanguage, tz: userSettings.timezone, streakBest: playerProgress.streakBest })
    .from(users)
    .leftJoin(userSettings, eq(userSettings.userId, users.id))
    .leftJoin(playerProgress, eq(playerProgress.userId, users.id))
    .where(eq(users.id, userId))
    .get();
  if (!who) throw notFound('user_not_found');
  const tz = who.tz ?? 'Europe/Warsaw';
  const today = dayKey(now, tz);
  const year = recapSeason(today);
  if (year === null) return { open: false };

  const from = zonedDayStart(`${year}-01-01`, tz);
  const to = zonedDayStart(`${year + 1}-01-01`, tz);
  const word = { pl: vocabularyEntries.pl, tr: vocabularyEntries.translations, correct: userVocabulary.timesCorrect, wrong: userVocabulary.timesWrong };
  // Слова этого года, которые игрок видел в занятиях («в избранное» из словаря без занятий не считается).
  const mine = and(eq(userVocabulary.userId, userId), gte(userVocabulary.addedAt, from), lt(userVocabulary.addedAt, to), gt(userVocabulary.timesSeen, 0));
  const short = sql`length(${vocabularyEntries.pl}) <= ${WORD_MAX}`;
  const bucket = sql<number>`cast(${learningSessions.startedAt} / ${sql.raw(String(HOUR))} as integer)`;

  const [activity, wordCount, known, hard, sessions, cityRows] = await db.batch([
    db.select().from(dailyActivity).where(and(eq(dailyActivity.userId, userId), gte(dailyActivity.day, `${year}-01-01`), lt(dailyActivity.day, `${year + 1}-01-01`))).orderBy(asc(dailyActivity.day)),
    db.select({ n: count() }).from(userVocabulary).where(mine),
    db.select(word).from(userVocabulary).innerJoin(vocabularyEntries, eq(vocabularyEntries.id, userVocabulary.entryId)).where(and(mine, short)).orderBy(desc(userVocabulary.timesCorrect), asc(vocabularyEntries.pl)).limit(CLOUD),
    db.select(word).from(userVocabulary).innerJoin(vocabularyEntries, eq(vocabularyEntries.id, userVocabulary.entryId)).where(and(mine, short, gt(userVocabulary.timesWrong, 0))).orderBy(desc(userVocabulary.timesWrong), asc(vocabularyEntries.pl)).limit(4),
    db.select({ h: bucket, n: count() }).from(learningSessions).where(and(eq(learningSessions.userId, userId), gte(learningSessions.startedAt, from), lt(learningSessions.startedAt, to), eq(learningSessions.status, 'FINISHED'))).groupBy(bucket),
    db
      .select({ slug: cities.slug, namePl: cities.namePl, lessons: count(), passedAt: userCities.bossPassedAt })
      .from(userLessonProgress)
      .innerJoin(lessons, eq(lessons.id, userLessonProgress.lessonId))
      .innerJoin(cityRoutes, eq(cityRoutes.id, lessons.routeId))
      .innerJoin(cities, eq(cities.id, cityRoutes.cityId))
      .leftJoin(userCities, and(eq(userCities.cityId, cities.id), eq(userCities.userId, userId)))
      .where(and(eq(userLessonProgress.userId, userId), isNotNull(userLessonProgress.firstCompletedAt), gte(userLessonProgress.firstCompletedAt, from), lt(userLessonProgress.firstCompletedAt, to)))
      .groupBy(cities.id)
      .orderBy(asc(cities.order)),
  ]);

  const active = activity.filter((d) => d.xp > 0 || d.exercises > 0 || d.lessons > 0);
  const list = active.map((d) => d.day);
  const sum = (k: 'xp' | 'lessons' | 'exercises' | 'correct' | 'seconds') => active.reduce((s, d) => s + d[k], 0);
  const run = longestRun(list);
  // Серия в приложении длиннее цепочки дней, если пропуск закрыла заморозка. Кто пришёл в этом году — его рекорд и есть рекорд года.
  // Дни января в прошлый год не попадают: рекорд не длиннее, чем игрок был с нами в этом году.
  const until = today.startsWith(String(year)) ? today : `${year}-12-31`;
  const streak = who.createdAt >= from ? Math.max(run, Math.min(who.streakBest ?? 0, dayDiff(dayKey(who.createdAt, tz), until) + 1)) : run;
  const top = [...active].sort((a, b) => b.xp - a.xp || (a.day < b.day ? -1 : 1))[0];

  const nSessions = sessions.reduce((s, r) => s + r.n, 0);
  const hours = localHours(sessions, tz);
  const words = wordCount[0]?.n ?? 0;
  const exercises = sum('exercises');

  // «Twardy orzech»: угадайка честная, только если одно слово путали больше всех; остальные два — из слов игрока, где ошибок меньше.
  const nut = hard[0] && hard[0].wrong >= 2 && hard[0].wrong > (hard[1]?.wrong ?? 0) ? hard[0] : null;
  const others = nut ? [...hard.slice(1), ...known].filter((w, i, a) => w.pl !== nut.pl && w.wrong < nut.wrong && a.findIndex((x) => x.pl === w.pl) === i).slice(0, 2).map((w) => w.pl) : [];

  const facts: RecapFacts = {
    days: list.length, streak, cities: cityRows.length, words, exercises,
    accuracy: exercises ? sum('correct') / exercises : 0,
    sessions: nSessions, night: share(hours, 22, 5), morning: share(hours, 5, 9),
  };
  const style = recapStyle(facts);
  const why: Record<RecapStyle, number> = {
    obiezyswiat: facts.cities, husarz: streak, sowa: Math.round(facts.night * 100), ptaszek: Math.round(facts.morning * 100),
    lowca: words, wirtuoz: Math.round(facts.accuracy * 100), bobr: exercises, smialek: list.length,
  };
  const lang = (who.lang && who.lang in FORMS ? who.lang : 'uk') as UiLang;

  const out: Recap = {
    open: true,
    year,
    until,
    days: { list, streak },
    best: top ? { day: top.day, xp: top.xp, lessons: top.lessons, words: top.newWords } : null,
    minutes: Math.round(sum('seconds') / 60),
    hours: nSessions >= MIN_SESSIONS ? hours : null,
    words: {
      total: words,
      cloud: known.map((w) => ({ pl: w.pl, tr: w.tr })),
      nut: nut && others.length === 2 ? { pl: nut.pl, tr: nut.tr, wrong: nut.wrong, others } : null,
    },
    cities: cityRows.map((c) => ({ slug: c.slug, namePl: c.namePl, lessons: c.lessons, passed: !!c.passedAt })),
    lessons: sum('lessons'),
    xp: sum('xp'),
    style,
    why: why[style],
    share: {
      text: recapCaption(lang, { year, days: list.length, words, cities: cityRows.length, style }),
      link: inviteLink(who.code),
      story: botImageUrl(recapPoster(year, style, 'story')),
    },
  };
  return out;
}

/** Сообщение с итогами для отправки другу: id отдаётся в Telegram.WebApp.shareMessage. */
export async function shareRecap(userId: string): Promise<{ id: string }> {
  const r = await recap(userId);
  if (!r.open || !r.days.list.length) throw notFound('recap_closed');
  return prepareRecap(userId, { id: `recap-${r.year}-${r.style}`, image: recapPoster(r.year, r.style, 'card'), caption: r.share.text });
}
