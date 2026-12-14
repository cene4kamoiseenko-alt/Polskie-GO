/**
 * Кто получает вопрос дня — одно правило для отправки, подсчёта охвата в админке и подавления напоминаний.
 *
 * Люди — все, кто писал боту (bot_contacts), и игроки приложения из Telegram (users, telegram_id > 0), одним списком по telegram_id
 * (человек и в боте, и в приложении — одна строка). Не получают:
 *  • banned — заблокирован админом;
 *  • opted_out — «🔕 Не присылать вопрос дня», /stop или выключатель в приложении (bot_quiz_players.push_enabled = 0);
 *  • blocked — заблокировал бота (bot_contacts.blocked_at; снимается, когда снова пишет боту);
 *  • no_chat — Telegram отказал «нет чата с ботом», и с тех пор человек боту не писал и не разрешал писать в приложении (bot_write_access);
 *  • paused — 3 вопроса подряд без ответа, и с последней отправки человек не писал боту и не открывал приложение;
 *  • resting — бот уже писал ему недавно: меньше 3 дней назад, а кто не откликается — меньше недели, 2 недель или месяца
 *    (вопрос, карточка, напоминание, приглашение, рассылка; лестница тишины `bot/cadence.ts`, владелец 10.12).
 * Напоминания в приложении («уведомления») на вопрос дня не влияют: владелец решил «всем».
 */
import { sql } from 'drizzle-orm';
import type { UiLang } from '@polski-go/shared';
import { db } from '../../db';
import { pickLang } from '../data';
import { lastResponseAt, pushQuiet, pushResting } from '../cadence';
import type { DailyLevel } from './state';

export const DAILY_IGNORED_MAX = 3;

export type DailyPerson = {
  telegramId: number;
  userId: string | null;
  banned: boolean;
  uiLanguage: string | null;
  contactLang: string | null;
  blockedAt: Date | null;
  contactSeenAt: Date | null;
  /** Первый «Старт» в боте (bot_contacts.first_seen_at): карточка «Старт» тем, кто в игру не заходил (2026-11-25). */
  contactFirstSeenAt: Date | null;
  appSeenAt: Date | null;
  writeAllowedAt: Date | null;
  pushEnabled: boolean | null;
  ignored: number;
  lastSentAt: Date | null;
  /** Последнее сообщение бота без просьбы человека и сколько их подряд без отклика (bot/cadence.ts). */
  lastPushAt: Date | null;
  pushIgnored: number;
  noChatAt: Date | null;
  languageLevel: string | null;
  placementLevel: string | null;
  selfLevel: string | null;
  /** «Уровень заданий» из настроек (A2/B1/B2, 2026-11-16): выбор игрока важнее всего остального (владелец 2026-11-25). */
  studyLevel: string | null;
  streakCurrent: number | null;
  lastActiveDay: string | null;
  timezone: string | null;
  firstName: string;
  username: string | null;
  /** Карточки бота (2026-11-24): регистрация в приложении, пройдено уроков, выключил ли карточки. */
  createdAt: Date | null;
  lessonsCompleted: number;
  cardOptedOutAt: Date | null;
  /** Приглашение в канал (2026-12-14): уже не нужно (engage_people.channel_at) и подтверждённая подписка (users.channel_joined_at). */
  channelInvitedAt: Date | null;
  channelJoinedAt: Date | null;
};

export type Eligibility = 'ok' | 'banned' | 'opted_out' | 'blocked' | 'paused' | 'no_chat' | 'resting';
export const EXCLUSIONS = ['banned', 'opted_out', 'blocked', 'no_chat', 'paused', 'resting'] as const;

const ms = (d: Date | null) => d?.getTime() ?? 0;

/** Сообщение без звука: прошлое сообщение бота (любого вида) осталось без отклика — бот не дёргает телефон, но и не молчит. */
export function dailyQuiet(p: DailyPerson): boolean {
  return pushQuiet(p, lastResponseAt(p));
}

/** Был ли отклик после прошлого вопроса дня: бот, вход в приложение или занятие в приложении в день вопроса и позже. */
export function answeredSinceLastQuiz(p: DailyPerson): boolean {
  return !!p.lastSentAt && ms(lastResponseAt(p, p.lastSentAt)) > ms(p.lastSentAt);
}

/** `now` — для правила «не чаще раза в 3 дня»: без него отдых не проверяется (вызывающий проверил его сам). */
export function dailyEligibility(p: DailyPerson, now: Date | null = new Date()): Eligibility {
  if (p.banned) return 'banned';
  if (p.pushEnabled === false) return 'opted_out';
  if (p.blockedAt) return 'blocked';
  // «Нет чата с ботом» снимается, когда человек написал боту или Telegram сообщил при входе, что писать ему можно.
  if (p.noChatAt && Math.max(ms(p.contactSeenAt), ms(p.writeAllowedAt)) <= ms(p.noChatAt)) return 'no_chat';
  if (p.ignored >= DAILY_IGNORED_MAX && p.lastSentAt && ms(lastResponseAt(p, p.lastSentAt)) <= ms(p.lastSentAt)) return 'paused';
  if (now && pushResting(p.lastPushAt, now, p.pushIgnored, lastResponseAt(p))) return 'resting';
  return 'ok';
}

/**
 * Уровень вопроса: «Уровень заданий» из настроек, иначе подтверждённый экзаменом (кроме A0), иначе вступительный тест
 * или самооценка; без уровня — A1. B2 и выше получают вопросы B2 (1.0, этап 3).
 */
export function quizLevel(languageLevel: string | null, placement: string | null, self: string | null, study: string | null = null): DailyLevel {
  const level = study ?? (languageLevel && languageLevel !== 'A0' ? languageLevel : (placement ?? self));
  if (level === 'A2') return 'A2';
  if (level === 'B1') return 'B1';
  if (level && ['B2', 'C1', 'C2'].includes(level)) return 'B2';
  return 'A1';
}

export const personLevel = (p: DailyPerson) => quizLevel(p.languageLevel, p.placementLevel, p.selfLevel, p.studyLevel);
export const personLang = (p: DailyPerson): UiLang => pickLang(p.uiLanguage, p.contactLang);

type Raw = Record<string, number | string | null>;
const date = (v: unknown) => (v === null || v === undefined ? null : new Date(Number(v)));
const toPerson = (r: Raw): DailyPerson => ({
  telegramId: Number(r.telegram_id),
  userId: (r.user_id as string | null) ?? null,
  banned: Number(r.banned ?? 0) === 1,
  uiLanguage: (r.ui_language as string | null) ?? null,
  contactLang: (r.contact_lang as string | null) ?? null,
  blockedAt: date(r.blocked_at),
  contactSeenAt: date(r.contact_seen_at),
  contactFirstSeenAt: date(r.contact_first_seen_at),
  appSeenAt: date(r.app_seen_at),
  writeAllowedAt: date(r.write_allowed_at),
  pushEnabled: r.push_enabled === null || r.push_enabled === undefined ? null : Number(r.push_enabled) === 1,
  ignored: Number(r.ignored ?? 0),
  lastSentAt: date(r.last_sent_at),
  lastPushAt: date(r.last_push_at),
  pushIgnored: Number(r.push_ignored ?? 0),
  noChatAt: date(r.no_chat_at),
  languageLevel: (r.language_level as string | null) ?? null,
  placementLevel: (r.placement_level as string | null) ?? null,
  selfLevel: (r.self_level as string | null) ?? null,
  studyLevel: (r.study_level as string | null) ?? null,
  streakCurrent: r.streak_current === null || r.streak_current === undefined ? null : Number(r.streak_current),
  lastActiveDay: (r.last_active_day as string | null) ?? null,
  timezone: (r.timezone as string | null) ?? null,
  firstName: String(r.u_first || r.c_first || ''),
  username: ((r.u_username || r.c_username) as string | null) ?? null,
  createdAt: date(r.created_at),
  lessonsCompleted: Number(r.lessons_completed ?? 0),
  cardOptedOutAt: date(r.card_opted_out_at),
  channelInvitedAt: date(r.channel_invited_at),
  channelJoinedAt: date(r.channel_joined_at),
});

/**
 * Люди с telegram_id > after, по порядку, не больше limit (-1 — все). Каждая таблица отдаёт свои первые `limit` id, общий список
 * обрезается до `limit`: так ни один id не пропускается, а запрос читает несколько сотен строк, а не всю базу.
 */
function selectPeople(after: number, limit: number) {
  return sql`
    WITH ids AS (
      SELECT telegram_id FROM (SELECT telegram_id FROM bot_contacts WHERE telegram_id > ${after} ORDER BY telegram_id LIMIT ${limit})
      UNION
      SELECT telegram_id FROM (SELECT telegram_id FROM users WHERE telegram_id > ${after} ORDER BY telegram_id LIMIT ${limit})
      ORDER BY telegram_id LIMIT ${limit}
    )
    SELECT ids.telegram_id AS telegram_id, u.id AS user_id, u.is_banned AS banned, u.last_seen_at AS app_seen_at, w.allowed_at AS write_allowed_at, u.first_name AS u_first, u.username AS u_username,
      s.ui_language AS ui_language, s.timezone AS timezone,
      c.language_code AS contact_lang, c.blocked_at AS blocked_at, c.last_seen_at AS contact_seen_at, c.first_seen_at AS contact_first_seen_at, c.first_name AS c_first, c.username AS c_username,
      q.push_enabled AS push_enabled, d.ignored AS ignored, d.last_sent_at AS last_sent_at, d.last_push_at AS last_push_at, d.push_ignored AS push_ignored, d.no_chat_at AS no_chat_at,
      p.language_level AS language_level, p.study_level AS study_level, p.streak_current AS streak_current, p.last_active_day AS last_active_day,
      pr.placement_level AS placement_level, pr.self_level AS self_level,
      u.created_at AS created_at, p.lessons_completed AS lessons_completed, e.opted_out_at AS card_opted_out_at,
      e.channel_at AS channel_invited_at, u.channel_joined_at AS channel_joined_at
    FROM ids
    LEFT JOIN users u ON u.telegram_id = ids.telegram_id
    LEFT JOIN user_settings s ON s.user_id = u.id
    LEFT JOIN bot_contacts c ON c.telegram_id = ids.telegram_id
    LEFT JOIN bot_write_access w ON w.telegram_id = ids.telegram_id
    LEFT JOIN bot_quiz_players q ON q.telegram_id = ids.telegram_id
    LEFT JOIN daily_quiz_people d ON d.telegram_id = ids.telegram_id
    LEFT JOIN player_progress p ON p.user_id = u.id
    LEFT JOIN user_profiles pr ON pr.user_id = u.id
    LEFT JOIN engage_people e ON e.telegram_id = ids.telegram_id
    ORDER BY ids.telegram_id`;
}

export async function scanPeople(after: number, limit: number): Promise<DailyPerson[]> {
  return (await db.all<Raw>(selectPeople(Math.max(0, after), limit))).map(toPerson);
}

export async function allPeople(): Promise<DailyPerson[]> {
  return scanPeople(0, -1);
}

export async function personByTelegramId(telegramId: number): Promise<DailyPerson | null> {
  const rows = await scanPeople(telegramId - 1, 1);
  return rows[0]?.telegramId === telegramId ? rows[0] : null;
}

/** Охват рассылки для админки: сколько получат (по уровням и языкам) и сколько исключено и почему. */
export async function dailyAudience(now = new Date()) {
  const people = await allPeople();
  const byLevel: Record<DailyLevel, number> = { A1: 0, A2: 0, B1: 0, B2: 0 };
  const byLang: Record<string, number> = {};
  const excluded = Object.fromEntries(EXCLUSIONS.map((e) => [e, 0])) as Record<(typeof EXCLUSIONS)[number], number>;
  let total = 0;
  for (const p of people) {
    const e = dailyEligibility(p, now);
    if (e !== 'ok') {
      excluded[e]++;
      continue;
    }
    total++;
    byLevel[personLevel(p)]++;
    const lang = personLang(p);
    byLang[lang] = (byLang[lang] ?? 0) + 1;
  }
  return { total, byLevel, byLang, excluded };
}
