/**
 * Как часто бот пишет человеку сам (решение владельца 10.12: «не раз в сутки, а раз в три дня, чтобы не надоедать»).
 * Одно правило на все сообщения, о которых человек не просил: вопрос дня, карточка бота, напоминание о занятии, приглашение к
 * быстрому вопросу. После любого из них — тишина: следующее не раньше чем через PUSH_EVERY_DAYS дней по Варшаве (пришло в
 * понедельник — следующее в четверг). Ответы на сообщения человека, рассылки из админки и поздравления лиги правило не трогает.
 * Отметка — daily_quiz_people.last_push_at (по telegram_id: один человек в боте и в приложении — одна строка).
 */
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { dailyQuizPeople } from '../db/schema';
import { addDays, warsawDay, zonedTime } from './daily/state';

export const PUSH_EVERY_DAYS = 3;

/** С этого момента (полночь по Варшаве) сообщение считается «недавним»: пришло позже — сегодня человеку не пишем. */
export function pushQuietSince(now: Date): Date {
  return zonedTime(addDays(warsawDay(now), -(PUSH_EVERY_DAYS - 1)), '00:00');
}

/** Человек отдыхает от бота: последнее сообщение пришло меньше PUSH_EVERY_DAYS дней назад (по Варшаве). */
export function pushResting(lastPushAt: Date | null, now: Date): boolean {
  return !!lastPushAt && lastPushAt.getTime() >= pushQuietSince(now).getTime();
}

/** Отметить сообщение (для db.batch или await). */
export function markPushed(telegramId: number, now: Date) {
  return db
    .insert(dailyQuizPeople)
    .values({ telegramId, lastPushAt: now })
    .onConflictDoUpdate({ target: dailyQuizPeople.telegramId, set: { lastPushAt: now, updatedAt: now } });
}

/** Условие SQL для выборок по telegram_id: человеку сегодня можно написать. */
export const pushAllowedSql = (telegramIdColumn: unknown, now: Date) =>
  sql`NOT EXISTS (SELECT 1 FROM daily_quiz_people dqp WHERE dqp.telegram_id = ${telegramIdColumn} AND dqp.last_push_at >= ${pushQuietSince(now).getTime()})`;
