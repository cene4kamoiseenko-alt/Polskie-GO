/**
 * Как часто бот пишет человеку сам (решение владельца 10.12: «не раз в сутки, а раз в три дня, чтобы не надоедать»).
 * Одно правило на все сообщения, о которых человек не просил: вопрос дня, карточка бота, напоминание о занятии, приглашение к
 * быстрому вопросу, рассылка из админки. После любого из них — тишина: следующее не раньше чем через PUSH_EVERY_DAYS дней по
 * Варшаве (пришло в понедельник — следующее в четверг). Ответы на сообщения человека и поздравления лиги правило не трогает.
 *
 * Лестница тишины (10.12, «реши, почему блокируют бота»): кто не откликается, тому пишем ещё реже. Отклик — человек написал боту,
 * нажал кнопку, ответил на вопрос или открыл приложение после последнего сообщения. Без отклика подряд:
 * 0–1 сообщение — раз в 3 дня, 2–3 — раз в неделю, 4–5 — раз в 2 недели, 6 и больше — раз в месяц. Любой отклик возвращает к
 * «раз в 3 дня». Так бот не долбит тех, кому сейчас не до польского (а именно они чаще всего и блокируют), но и не теряет их.
 *
 * Отметки — daily_quiz_people (по telegram_id: один человек в боте и в приложении — одна строка): last_push_at, push_ignored
 * (сообщений подряд без отклика, включая последнее), last_push_kind (что пришло последним — для журнала блокировок).
 */
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { dailyQuizPeople } from '../db/schema';
import { addDays, warsawDay, zonedTime } from './daily/state';

export const PUSH_EVERY_DAYS = 3;

/** Что пришло от бота без просьбы человека. */
export const PUSH_KINDS = ['daily', 'card', 'reminder', 'invite', 'campaign'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** Ступени лестницы: от скольких сообщений подряд без отклика — пауза в днях (по убыванию порога). */
export const PUSH_LADDER: readonly { ignored: number; days: number }[] = [
  { ignored: 6, days: 30 },
  { ignored: 4, days: 14 },
  { ignored: 2, days: 7 },
];

/** Пауза в днях после `ignored` сообщений подряд без отклика. */
export function pushGapDays(ignored: number): number {
  return PUSH_LADDER.find((s) => ignored >= s.ignored)?.days ?? PUSH_EVERY_DAYS;
}

/** С этого момента (полночь по Варшаве) сообщение считается «недавним» для паузы в `days` дней: пришло позже — сегодня не пишем. */
export function pushQuietSince(now: Date, days = PUSH_EVERY_DAYS): Date {
  return zonedTime(addDays(warsawDay(now), -(days - 1)), '00:00');
}

/**
 * Человек отдыхает от бота: последнее сообщение пришло недавно — меньше паузы его ступени. `activeAt` — последний отклик
 * (писал боту, открывал приложение); отклик после сообщения возвращает к обычной паузе.
 */
export function pushResting(lastPushAt: Date | null, now: Date, ignored = 0, activeAt: Date | null = null): boolean {
  if (!lastPushAt) return false;
  const responded = !!activeAt && activeAt.getTime() > lastPushAt.getTime();
  return lastPushAt.getTime() >= pushQuietSince(now, pushGapDays(responded ? 0 : ignored)).getTime();
}

/**
 * SQL: был ли отклик после последнего сообщения (`row` — строка daily_quiz_people с колонками telegram_id и last_push_at):
 * написал или нажал кнопку в боте, вошёл в приложение или занимался в приложении в день сообщения и позже (11.12: вход
 * обновляется не при каждом открытии — приложение держит токен днями, поэтому занятия считаются отдельно, иначе каждый день
 * занимающийся игрок выглядел бы «молчащим» и получал бы сообщения реже).
 */
const respondedSql = (row: string) =>
  sql.raw(
    `(EXISTS (SELECT 1 FROM bot_contacts bc WHERE bc.telegram_id = ${row}.telegram_id AND bc.last_seen_at > ${row}.last_push_at)` +
      ` OR EXISTS (SELECT 1 FROM users ux WHERE ux.telegram_id = ${row}.telegram_id AND ux.last_seen_at > ${row}.last_push_at)` +
      ` OR EXISTS (SELECT 1 FROM users ux JOIN player_progress pp ON pp.user_id = ux.id WHERE ux.telegram_id = ${row}.telegram_id` +
      ` AND pp.last_active_day >= date(${row}.last_push_at / 1000, 'unixepoch')))`,
  );

/**
 * Последний отклик человека для `pushResting`: бот, вход в приложение или день занятий (как в `respondedSql`).
 * `ref` — сообщение, отклик на которое ищем (по умолчанию последнее сообщение бота).
 */
export function lastResponseAt(
  p: { contactSeenAt: Date | null; appSeenAt: Date | null; lastActiveDay: string | null; lastPushAt: Date | null },
  ref: Date | null = p.lastPushAt,
): Date | null {
  const seen = Math.max(p.contactSeenAt?.getTime() ?? 0, p.appSeenAt?.getTime() ?? 0);
  const studied = !!ref && !!p.lastActiveDay && p.lastActiveDay >= ref.toISOString().slice(0, 10);
  const at = studied ? Math.max(seen, ref!.getTime() + 1) : seen;
  return at ? new Date(at) : null;
}

/**
 * Тихое сообщение (без звука и вибрации, `disable_notification`): прошлое сообщение бота осталось без отклика. Сообщение
 * приходит как обычно, но не дёргает телефон человека, которому сейчас не до польского, — меньше поводов заблокировать бота.
 */
export function pushQuiet(p: { pushIgnored: number; lastPushAt: Date | null }, respondedAt: Date | null): boolean {
  return !!p.lastPushAt && p.pushIgnored >= 1 && !(respondedAt && respondedAt.getTime() > p.lastPushAt.getTime());
}

/** SQL-вариант `pushQuiet` для выборок напоминаний и приглашений (1 — тихо). */
export const pushQuietSql = (telegramIdColumn: unknown): SQL =>
  sql`EXISTS (SELECT 1 FROM daily_quiz_people dqp WHERE dqp.telegram_id = ${telegramIdColumn} AND dqp.last_push_at IS NOT NULL AND dqp.push_ignored >= 1 AND NOT ${respondedSql('dqp')})`;

/**
 * Отметить сообщение (для db.batch или await): время, вид и счёт «без отклика» — 1, если это первое сообщение или человек
 * откликнулся на прошлое, иначе +1. `extra` — поля вопроса дня (его собственный счёт пропусков и время отправки).
 */
export function markPushed(telegramId: number, now: Date, kind: PushKind, extra: { ignored?: number; lastSentAt?: Date } = {}) {
  const next = sql`CASE WHEN "daily_quiz_people"."last_push_at" IS NULL OR ${respondedSql('"daily_quiz_people"')} THEN 1 ELSE "daily_quiz_people"."push_ignored" + 1 END`;
  return db
    .insert(dailyQuizPeople)
    .values({ telegramId, lastPushAt: now, lastPushKind: kind, pushIgnored: 1, ...extra })
    .onConflictDoUpdate({
      target: dailyQuizPeople.telegramId,
      set: { lastPushAt: now, lastPushKind: kind, pushIgnored: next, ...extra, updatedAt: now },
    });
}

/** Условие SQL для выборок по telegram_id: человеку сегодня можно написать (с учётом его ступени лестницы). */
export function pushAllowedSql(telegramIdColumn: unknown, now: Date): SQL {
  const since = (days: number) => pushQuietSince(now, days).getTime();
  const steps = PUSH_LADDER.map((s) => sql`WHEN dqp.push_ignored >= ${s.ignored} THEN ${since(s.days)}`);
  return sql`NOT EXISTS (SELECT 1 FROM daily_quiz_people dqp WHERE dqp.telegram_id = ${telegramIdColumn} AND dqp.last_push_at >= CASE WHEN ${respondedSql('dqp')} THEN ${since(PUSH_EVERY_DAYS)} ${sql.join(steps, sql` `)} ELSE ${since(PUSH_EVERY_DAYS)} END)`;
}
