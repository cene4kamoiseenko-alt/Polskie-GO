/**
 * Ответ на вопрос дня: XP (+10, только с аккаунтом, вне дневного лимита наград /quiz), запись ответа для отчёта в админке,
 * счётчики человека (пропуски обнуляются, серия вопросов с ответом подряд растёт) и данные для итога (процент верных по уровню за день).
 */
import { and, count, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../../db';
import { botQuizPlayers, dailyQuizPeople, dailyQuizSends, type botQuizRounds } from '../../db/schema';
import type { BotUser } from '../data';
import { awardXp } from '../quiz/engine';
import { addDays, warsawDay } from './state';
import type { DailyResult } from './views';

type Round = typeof botQuizRounds.$inferSelect;

/** Процент верных показываем, когда на уровне за день ответили хотя бы столько человек. */
export const PERCENT_MIN_ANSWERS = 5;

/** «Присылать / не присылать» вопрос дня (и приглашения бота) по Telegram ID — работает и без аккаунта. */
export async function setQuizPush(telegramId: number, enabled: boolean, now = new Date()) {
  await db
    .insert(botQuizPlayers)
    .values({ telegramId, pushEnabled: enabled })
    .onConflictDoUpdate({ target: botQuizPlayers.telegramId, set: { pushEnabled: enabled, ignoredPushes: 0, updatedAt: now } });
}

/** XP за неверный ответ на вопрос дня — «за попытку» (2026-11-24): попытка тоже засчитывается активным днём. Верный — QUIZ_XP (10). */
export const DAILY_TRY_XP = 3;
/** Серия ответов не тянется через паузу дольше двух недель (человек долго не получал вопросов — начинаем заново). */
const STREAK_WINDOW_DAYS = 14;

/** Записать ответ на вопрос дня. Возвращает начисленные XP (0 без аккаунта или если XP уже были; неверный ответ — DAILY_TRY_XP). */
export async function recordDailyAnswer(round: Round, chosen: number, correct: boolean, user: BotUser | null, now: Date): Promise<number> {
  const send = await db.select({ day: dailyQuizSends.day }).from(dailyQuizSends).where(eq(dailyQuizSends.roundId, round.id)).get();
  let xp = 0;
  if (user) {
    try {
      xp = await awardXp(user.id, round.id, now, correct ? undefined : DAILY_TRY_XP);
    } catch (e) {
      console.warn('daily quiz: xp not granted', (e as Error).message);
    }
  }
  const day = send?.day ?? warsawDay(now);
  const prev = await db.select().from(dailyQuizPeople).where(eq(dailyQuizPeople.telegramId, round.telegramId)).get();
  // Серия — вопросы подряд с ответом (с 10.12 вопрос приходит раз в 3 дня, `bot/cadence.ts`): растёт, если с прошлого ответа
  // человеку не приходил вопрос, оставшийся без ответа. Дни отдыха и карточки бота вместо вопроса серию не обрывают.
  let streak = 1;
  if (prev?.streakDay === day) streak = prev.streak;
  else if (prev?.streakDay && prev.streakDay < day && prev.streakDay >= addDays(day, -STREAK_WINDOW_DAYS)) {
    const missed = await db
      .select({ day: dailyQuizSends.day })
      .from(dailyQuizSends)
      .where(and(eq(dailyQuizSends.telegramId, round.telegramId), gt(dailyQuizSends.day, prev.streakDay), lt(dailyQuizSends.day, day), eq(dailyQuizSends.status, 'SENT'), isNull(dailyQuizSends.answeredAt)))
      .limit(1)
      .get();
    if (!missed) streak = prev.streak + 1;
  }
  await db.batch([
    db
      .insert(dailyQuizPeople)
      .values({ telegramId: round.telegramId, ignored: 0, streak, streakDay: day })
      .onConflictDoUpdate({ target: dailyQuizPeople.telegramId, set: { ignored: 0, streak, streakDay: day, updatedAt: now } }),
    db.update(dailyQuizSends).set({ answeredAt: now, chosen, correct }).where(eq(dailyQuizSends.roundId, round.id)),
  ]);
  return xp;
}

/** Данные итога: процент верных по уровню за день (с пятого ответившего), серия, включена ли рассылка человеку. */
export async function dailyResultFor(round: Round, user: BotUser | null): Promise<DailyResult> {
  const [send, people, player] = await Promise.all([
    db.select({ day: dailyQuizSends.day, level: dailyQuizSends.level }).from(dailyQuizSends).where(eq(dailyQuizSends.roundId, round.id)).get(),
    db.select().from(dailyQuizPeople).where(eq(dailyQuizPeople.telegramId, round.telegramId)).get(),
    db.select({ pushEnabled: botQuizPlayers.pushEnabled }).from(botQuizPlayers).where(eq(botQuizPlayers.telegramId, round.telegramId)).get(),
  ]);
  let percent: number | null = null;
  if (send) {
    const [stat] = await db
      .select({ n: count(), right: sql<number>`coalesce(sum(${dailyQuizSends.correct}), 0)` })
      .from(dailyQuizSends)
      .where(and(eq(dailyQuizSends.day, send.day), eq(dailyQuizSends.level, send.level), isNotNull(dailyQuizSends.answeredAt)));
    if (Number(stat.n) >= PERCENT_MIN_ANSWERS) percent = Math.round((Number(stat.right) * 100) / Number(stat.n));
  }
  return {
    hasUser: !!user,
    xp: round.xp,
    percent,
    dailyStreak: send && people?.streakDay === send.day ? people.streak : 0,
    pushEnabled: player?.pushEnabled ?? true,
  };
}
