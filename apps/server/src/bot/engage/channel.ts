/**
 * Разовое приглашение в канал с уроками (2026-12-14, docs/CHANNEL_MISSION_RU.md). Владелец: «чтобы бот каждому отправил одно
 * сообщение с предложением подписаться на канал, если уроки не интересны».
 * Как уходит: в обычный день отправки вопроса дня, вместо него (одно сообщение в день, «не чаще раза в 3 дня» и лестница тишины —
 * те же, bot/cadence.ts), один раз на человека — отметка engage_people.channel_at.
 * Кому: с нами хотя бы 3 дня (первые дни — знакомство с игрой и свои карточки), не выключал карточки («🔕 Не присылать такие
 * сообщения»), не выключал вопросы и уведомления, не заблокировал бота, подписка на канал не подтверждена. Тому, кому вопросы дня
 * на паузе (три без ответа), — тоже: канал и есть вариант полегче; молчащим сообщение приходит без звука.
 * Перед отправкой бот спрашивает Telegram (getChatMember), не в канале ли человек уже: в канале — отметка, миссия открывается
 * (users.channel_joined_at), приглашения нет. Проверка недоступна (бот не администратор канала, сбой сети) — приглашение уходит:
 * в тексте есть «Уже подписан — жми «Открыть миссию»».
 */
import { and, eq, isNull } from 'drizzle-orm';
import { dayDiff, dayKey } from '@polski-go/shared';
import { config } from '../../env';
import { db } from '../../db';
import { engagePeople, users } from '../../db/schema';
import { botApi, TelegramError } from '../../lib/telegram';
import { isChannelMember } from '../../services/channel';
import { dailyEligibility, type DailyPerson } from '../daily/audience';
import { warsawDay } from '../daily/state';

/** Через сколько дней после первого знакомства (регистрация в игре или «Старт» в боте) бот предлагает канал. */
export const CHANNEL_AFTER_DAYS = 3;

/** Положено ли человеку приглашение сегодня (без проверки подписки в Telegram — её делает `channelMembership`). */
export function channelInviteDue(p: DailyPerson, now: Date): boolean {
  if (p.channelInvitedAt || p.channelJoinedAt || p.cardOptedOutAt) return false;
  const first = [p.createdAt, p.contactFirstSeenAt].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
  if (!first || dayDiff(dayKey(first, 'Europe/Warsaw'), warsawDay(now)) < CHANNEL_AFTER_DAYS) return false;
  // Пауза вопросов дня (три без ответа) приглашению не мешает; всё остальное (блок, выключил, отдых по лестнице) — мешает.
  return dailyEligibility({ ...p, ignored: 0 }, now) === 'ok';
}

export type Membership = 'member' | 'not_member' | 'unknown' | 'rate_limited';

/** Состоит ли человек в канале. Один вызов Bot API (учитывается в лимите запуска). */
export async function channelMembership(telegramId: number, stats: { calls: number }): Promise<Membership> {
  stats.calls++;
  try {
    const m = await botApi<{ status: string; is_member?: boolean }>('getChatMember', { chat_id: config.channelChat, user_id: telegramId });
    return isChannelMember(m) ? 'member' : 'not_member';
  } catch (e) {
    if (e instanceof TelegramError && e.code === 429) return 'rate_limited';
    console.warn('channel invite: membership check unavailable', telegramId, (e as Error).message);
    return 'unknown';
  }
}

/** Отметка «приглашение больше не нужно» (в батч вместе с итогом отправки). */
export function channelDone(telegramId: number, now: Date) {
  return db
    .insert(engagePeople)
    .values({ telegramId, channelAt: now })
    .onConflictDoUpdate({ target: engagePeople.telegramId, set: { channelAt: now, updatedAt: now } });
}

/** Уже в канале: приглашение не шлём, подписку записываем — секретная миссия открыта, как после «Проверить» в приложении. */
export async function markChannelMember(p: Pick<DailyPerson, 'telegramId' | 'userId'>, now: Date): Promise<void> {
  const done = channelDone(p.telegramId, now);
  if (!p.userId) {
    await done;
    return;
  }
  await db.batch([done, db.update(users).set({ channelJoinedAt: now }).where(and(eq(users.id, p.userId), isNull(users.channelJoinedAt)))]);
}
