/** Авторизація, профіль, налаштування, онбординг, приватність. */
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { UI_LANGS, CEFR_LEVELS, STUDY_LEVELS, shiftLastDayForZone } from '@polski-go/shared';
import { config } from '../env';
import { atomic, db } from '../db';
import {
  aiConversations, aiUsage, botQuizPlayers, botQuizRounds, dailyActivity, gameWallets, languageSkills, learningSessions, notificationLog, paymentEvents, playerProgress, subscriptions,
  userAchievements, userCities, userInventory, userLessonProgress, userProfiles, userQuests, userSettings, userVocabulary, users, walletTransactions, exerciseReports, botWriteAccess, botLessons, userSources } from '../db/schema';
import { body, edgeRateLimit, query, rateLimit, type AppEnv } from '../hono';
import { forgetUser } from '../auth';
import { HttpError, badRequest } from '../lib/errors';
import { validateInitData } from '../lib/telegram';
import { signToken } from '../lib/token';
import { upsertTelegramUser } from '../services/users';
import { PLATFORMS, createGuest, createLinkCode, issueDeviceKey, loginWithDevice, redeemLinkCode } from '../services/standalone-auth';
import { getDiary, getMe, getStats } from '../services/profile';
import { claimComeback, markTourDone } from '../services/comeback';
import { recordClientSample } from '../services/perf';
import { markCardOpened } from '../bot/engage/opened';
import type { EngageKind } from '../db/schema';
import { setQuizPush } from '../bot/daily/answer';
import { grantLessonXp } from '../bot/lesson/engine';

const TOKEN_TTL = 7 * 24 * 3600;

export const authRoutes = new Hono<AppEnv>();

/** Вхід через підписані Telegram initData. */
authRoutes.post('/auth/telegram', edgeRateLimit('RL_AUTH'), rateLimit(30, 60_000, 'auth'), async (c) => {
  const { initData } = z.object({ initData: z.string().min(10).max(8192) }).parse(await body(c));
  let data;
  try {
    data = validateInitData(initData, config.botToken, config.initDataMaxAgeSec);
  } catch (e) {
    throw new HttpError(401, 'invalid_init_data', (e as Error).message);
  }
  const user = await upsertTelegramUser(data.user, data.startParam);
  if (user.isBanned) throw new HttpError(403, 'banned');
  return c.json({ token: signToken({ uid: user.id, typ: 'user' }, TOKEN_TTL), startParam: data.startParam ?? null });
});

/** Вхід без Telegram для локальної розробки (вимкнено в production). */
authRoutes.post('/auth/dev', async (c) => {
  if (!config.devAuth) throw new HttpError(404, 'not_found');
  const b = z
    .object({ id: z.number().int().positive().default(100001), firstName: z.string().default('Dev'), username: z.string().optional(), startParam: z.string().optional() })
    .parse(await body(c));
  const user = await upsertTelegramUser({ id: b.id, first_name: b.firstName, username: b.username, language_code: 'uk' }, b.startParam);
  return c.json({ token: signToken({ uid: user.id, typ: 'user' }, TOKEN_TTL), dev: true });
});

/**
 * Вход вне Telegram (Android-приложение и веб, services/standalone-auth.ts). Ограничения: общий лимит Cloudflare на вход и отдельный счётчик на создание гостей
 * и подбор кода. `STANDALONE_AUTH=off` выключает всё это разом.
 */
const standalone = async () => {
  if (!config.standaloneAuth) throw new HttpError(404, 'not_found');
};
const platformField = z.enum(PLATFORMS as [string, ...string[]]).default('web');

/** Новый гость: аккаунт на этом устройстве. Ответ содержит ключ устройства — он показывается один раз. */
authRoutes.post('/auth/guest', edgeRateLimit('RL_AUTH'), rateLimit(10, 60_000, 'guest'), async (c) => {
  await standalone();
  const b = z.object({ platform: platformField, language: z.string().max(8).optional(), startParam: z.string().max(64).optional() }).parse(await body(c));
  const user = await createGuest({ language: b.language, startParam: b.startParam });
  const deviceKey = await issueDeviceKey(user.id, b.platform as 'web' | 'twa');
  return c.json({ token: signToken({ uid: user.id, typ: 'user' }, TOKEN_TTL), deviceKey, guest: true });
});

/** Повторный вход по ключу устройства (токен истёк). */
authRoutes.post('/auth/device', edgeRateLimit('RL_AUTH'), rateLimit(30, 60_000, 'device'), async (c) => {
  await standalone();
  const { deviceKey } = z.object({ deviceKey: z.string().min(20).max(80) }).parse(await body(c));
  const user = await loginWithDevice(deviceKey);
  return c.json({ token: signToken({ uid: user.id, typ: 'user' }, TOKEN_TTL), guest: user.telegramId < 0 });
});

/** Вход по одноразовому коду переноса (его выдаёт `/me/link-code` в Telegram или на другом устройстве). */
authRoutes.post('/auth/link', edgeRateLimit('RL_AUTH'), rateLimit(10, 60_000, 'link'), async (c) => {
  await standalone();
  const b = z.object({ code: z.string().min(6).max(16), platform: platformField }).parse(await body(c));
  const { user, deviceKey } = await redeemLinkCode(b.code, b.platform as 'web' | 'twa');
  return c.json({ token: signToken({ uid: user.id, typ: 'user' }, TOKEN_TTL), deviceKey, guest: user.telegramId < 0 });
});

/** Маршрути користувача (requireUser підключено в app.ts). */
export const meRoutes = new Hono<AppEnv>();
const me = meRoutes;

me.get('/me', async (c) => c.json(await getMe(c.get('userId'))));

// Замеры приложения (1.0, этап 1.2; services/perf.ts): запуск до первого экрана и открытие урока. Выборку делает само приложение;
// без персональных данных; не чаще 30 в минуту с одного игрока.
me.post('/metrics', rateLimit(30, 60_000, 'metrics'), async (c) => {
  const m = z.object({ kind: z.enum(['start', 'lesson']), ms: z.number().int().min(0).max(120_000), warm: z.boolean().optional() }).parse(await body(c));
  await recordClientSample(m.kind, m.ms, m.warm);
  return c.body(null, 204);
});

// Вовлечённость (2026-11-24): подарок за возвращение, отметка тура, «открыл карточку бота» (для отчёта в админке).
me.post('/comeback/claim', rateLimit(10, 60_000, 'comeback'), async (c) => c.json(await claimComeback(c.get('userId'))));
me.post('/flags/tour', async (c) => {
  await markTourDone(c.get('userId'));
  return c.json({ ok: true });
});
me.post('/engage/opened', rateLimit(20, 60_000, 'engage-opened'), async (c) => {
  const { src } = z.object({ src: z.enum(['card_newcomer', 'card_comeback', 'card_mission', 'card_start', 'card_channel']) }).parse(await body(c));
  await markCardOpened(c.get('userId'), src.slice(5) as EngageKind);
  return c.json({ ok: true });
});

/** Код переноса: ввести на другом устройстве (Android-приложение, веб), чтобы войти в этот же аккаунт. Действует 10 минут, один раз. */
me.post('/me/link-code', rateLimit(10, 60_000, 'link-code'), async (c) => {
  await standalone();
  return c.json(await createLinkCode(c.get('userId')));
});

me.patch('/me/settings', async (c) => {
  const b = z
    .object({
      uiLanguage: z.enum(UI_LANGS).optional(),
      theme: z.enum(['auto', 'light', 'dark']).optional(),
      timezone: z.string().max(64).optional(),
      learningGoal: z.enum(['life', 'work', 'study', 'exam', 'travel', 'fun']).optional(),
      dailyGoalMinutes: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20)]).optional(),
      reminderHour: z.number().int().min(0).max(23).nullable().optional(),
      notificationsEnabled: z.boolean().optional(),
      soundEnabled: z.boolean().optional(),
      reducedMotion: z.boolean().optional(),
      pronHint: z.enum(['simple', 'ipa', 'off']).optional(),
      publicProfile: z.boolean().optional(),
      showInLeaderboard: z.boolean().optional(),
      // Вопрос дня в боте: хранится по Telegram ID (bot_quiz_players), у гостя бота нет.
      dailyQuiz: z.boolean().optional(),
    })
    .parse(await body(c));
  const { dailyQuiz, ...settings } = b;
  if (b.timezone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: b.timezone });
    } catch {
      throw badRequest('bad_timezone');
    }
  }
  const userId = c.get('userId');
  if (dailyQuiz !== undefined) {
    const u = await db.select({ telegramId: users.telegramId }).from(users).where(eq(users.id, userId)).get();
    if (!u || u.telegramId <= 0) throw badRequest('no_telegram');
    await setQuizPush(u.telegramId, dailyQuiz);
  }
  if (Object.keys(settings).length) await atomic([db.update(userSettings).set(settings).where(eq(userSettings.userId, userId)), ...(await rebaseStreakDay(userId, settings.timezone))]);
  return c.json(await getMe(userId));
});

/**
 * Зміна часового пояса не повинна обнуляти серію: останній день активності зсувається на різницю «сьогодні» між поясами.
 * Умова на старі значення робить запис безпечним при паралельних запитах (урок, що саме завершується, не перезапишеться).
 */
async function rebaseStreakDay(userId: string, timezone: string | undefined) {
  if (!timezone) return [];
  const [s, p] = await db.batch([
    db.select({ timezone: userSettings.timezone }).from(userSettings).where(eq(userSettings.userId, userId)),
    db.select({ lastActiveDay: playerProgress.lastActiveDay }).from(playerProgress).where(eq(playerProgress.userId, userId)),
  ]);
  const from = s[0]?.timezone ?? 'Europe/Warsaw';
  const last = p[0]?.lastActiveDay ?? null;
  const next = shiftLastDayForZone(last, new Date(), from, timezone);
  if (!last || next === last) return [];
  return [db.update(playerProgress).set({ lastActiveDay: next }).where(and(eq(playerProgress.userId, userId), eq(playerProgress.lastActiveDay, last)))];
}

me.patch('/me/profile', async (c) => {
  const b = z
    .object({ displayName: z.string().trim().min(1).max(32).nullable().optional(), beaverName: z.string().trim().min(1).max(20).optional(), bio: z.string().max(140).nullable().optional() })
    .parse(await body(c));
  if (Object.keys(b).length) await db.update(userProfiles).set(b).where(eq(userProfiles.userId, c.get('userId')));
  return c.json(await getMe(c.get('userId')));
});

/** Завершення онбордингу: мова, самооцінка рівня, мета, час занять. */
me.post('/me/onboarding', async (c) => {
  const b = z
    .object({
      uiLanguage: z.enum(UI_LANGS),
      selfLevel: z.enum(CEFR_LEVELS),
      learningGoal: z.enum(['life', 'work', 'study', 'exam', 'travel', 'fun']),
      dailyGoalMinutes: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20)]),
      reminderHour: z.number().int().min(0).max(23).nullable(),
      timezone: z.string().max(64).optional(),
    })
    .parse(await body(c));
  const userId = c.get('userId');
  await atomic([
    ...(await rebaseStreakDay(userId, b.timezone)),
    db
      .update(userSettings)
      .set({
        uiLanguage: b.uiLanguage, learningGoal: b.learningGoal, dailyGoalMinutes: b.dailyGoalMinutes,
        reminderHour: b.reminderHour, notificationsEnabled: b.reminderHour !== null, ...(b.timezone ? { timezone: b.timezone } : {}),
      })
      .where(eq(userSettings.userId, userId)),
    db.update(userProfiles).set({ selfLevel: b.selfLevel }).where(eq(userProfiles.userId, userId)),
    db.update(users).set({ onboardedAt: new Date() }).where(eq(users.id, userId)),
  ]);
  // Первый урок был в чате бота: заработанные там XP ждали знакомства. Сбой не мешает войти — начислятся на следующем финише в чате.
  try {
    const tg = await db.select({ telegramId: users.telegramId }).from(users).where(eq(users.id, userId)).get();
    if (tg) await grantLessonXp(userId, tg.telegramId);
  } catch (e) {
    console.warn('onboarding: chat lesson xp not granted', (e as Error).message);
  }
  return c.json(await getMe(userId));
});

/** Уровень заданий (2026-11-16): игрок выбирает сам — A2/B1/B2 (трудные версии уроков) или null (обычные). Счётчики автоподстройки — с нуля. */
me.patch('/me/study-level', async (c) => {
  const { level } = z.object({ level: z.enum(STUDY_LEVELS).nullable() }).parse(await body(c));
  const userId = c.get('userId');
  await db.update(playerProgress).set({ studyLevel: level, levelUpRun: 0, levelDownRun: 0 }).where(eq(playerProgress.userId, userId));
  return c.json(await getMe(userId));
});

me.get('/me/stats', async (c) => {
  const { days } = z.object({ days: z.coerce.number().refine((d) => [7, 30, 90].includes(d)).default(7) }).parse(query(c));
  return c.json(await getStats(c.get('userId'), days));
});

me.get('/me/diary', async (c) => c.json(await getDiary(c.get('userId'))));

/** Експорт усіх персональних даних (JSON). */
me.get('/me/export', async (c) => {
  const id = c.get('userId');
  const [user, settings, profile, progress, wallet, skills, vocabulary, achievements, inventory, quests, transactions, subs, payments, ai, activity, lessons, cities, sessions, reports] =
    await db.batch([
      db.select().from(users).where(eq(users.id, id)),
      db.select().from(userSettings).where(eq(userSettings.userId, id)),
      db.select().from(userProfiles).where(eq(userProfiles.userId, id)),
      db.select().from(playerProgress).where(eq(playerProgress.userId, id)),
      db.select().from(gameWallets).where(eq(gameWallets.userId, id)),
      db.select().from(languageSkills).where(eq(languageSkills.userId, id)),
      db.select().from(userVocabulary).where(eq(userVocabulary.userId, id)),
      db.select().from(userAchievements).where(eq(userAchievements.userId, id)),
      db.select().from(userInventory).where(eq(userInventory.userId, id)),
      db.select().from(userQuests).where(eq(userQuests.userId, id)),
      db.select().from(walletTransactions).where(eq(walletTransactions.userId, id)),
      db.select().from(subscriptions).where(eq(subscriptions.userId, id)),
      db.select().from(paymentEvents).where(eq(paymentEvents.userId, id)),
      db.select().from(aiConversations).where(eq(aiConversations.userId, id)),
      db.select().from(dailyActivity).where(eq(dailyActivity.userId, id)),
      db.select().from(userLessonProgress).where(eq(userLessonProgress.userId, id)),
      db.select().from(userCities).where(eq(userCities.userId, id)),
      db
        .select({
          id: learningSessions.id, mode: learningSessions.mode, lessonId: learningSessions.lessonId, correct: learningSessions.correct, total: learningSessions.total,
          xpAwarded: learningSessions.xpAwarded, startedAt: learningSessions.startedAt, finishedAt: learningSessions.finishedAt,
        })
        .from(learningSessions)
        .where(eq(learningSessions.userId, id)),
      // Сообщения игрока об ошибках в заданиях: что за задание, причина, комментарий, последний ответ, статус.
      db
        .select({
          target: exerciseReports.target, source: exerciseReports.source, lessonSlug: exerciseReports.lessonSlug, reason: exerciseReports.reason, comment: exerciseReports.comment,
          answer: exerciseReports.answer, status: exerciseReports.status, createdAt: exerciseReports.createdAt, updatedAt: exerciseReports.updatedAt,
        })
        .from(exerciseReports)
        .where(eq(exerciseReports.userId, id)),
    ]);
  // Откуда пришёл (services/traffic.ts): первое касание и метка ссылки. Таблицы может не быть в старой копии базы — тогда пусто.
  const source = user[0] ? ((await db.select().from(userSources).where(eq(userSources.telegramId, user[0].telegramId)).catch(() => []))[0] ?? null) : null;
  c.header('content-disposition', 'attachment; filename="polski-go-data.json"');
  return c.json({
    ...user[0], settings: settings[0], profile: profile[0], progress: progress[0], wallet: wallet[0], skills, vocabulary, achievements, inventory, quests,
    transactions, subscriptions: subs, payments, aiConversations: ai, dailyActivity: activity, lessonProgress: lessons, cities, sessions, exerciseReports: reports, source,
  });
});

/** Видалення акаунта та всіх пов'язаних даних (каскадно). */
me.delete('/me', async (c) => {
  z.object({ confirm: z.literal('DELETE') }).parse(await body(c));
  const id = c.get('userId');
  const tg = await db.select({ telegramId: users.telegramId }).from(users).where(eq(users.id, id)).get();
  await atomic([
    db.update(paymentEvents).set({ userId: null }).where(eq(paymentEvents.userId, id)),
    db.delete(aiUsage).where(eq(aiUsage.userId, id)),
    db.delete(notificationLog).where(eq(notificationLog.userId, id)),
    db.delete(exerciseReports).where(eq(exerciseReports.userId, id)),
    // Быстрые вопросы бота привязаны к Telegram id, а не к аккаунту: удаляем их отдельно.
    ...(tg ? [db.delete(botQuizRounds).where(eq(botQuizRounds.telegramId, tg.telegramId)), db.delete(botQuizPlayers).where(eq(botQuizPlayers.telegramId, tg.telegramId)), db.delete(botWriteAccess).where(eq(botWriteAccess.telegramId, tg.telegramId))] : []),
    db.delete(users).where(eq(users.id, id)),
  ]);
  // Уроки в чате бота — тоже по Telegram id.
  if (tg) await db.delete(botLessons).where(eq(botLessons.telegramId, tg.telegramId)).catch(() => undefined);
  // Первое касание (источник трафика) — тоже про этого человека; отдельно от atomic: в старой копии базы таблицы может не быть.
  if (tg) await db.delete(userSources).where(eq(userSources.telegramId, tg.telegramId)).catch(() => undefined);
  forgetUser(id);
  return c.json({ deleted: true });
});

