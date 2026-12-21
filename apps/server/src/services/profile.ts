/** Профіль, статистика, графіки прогресу, щоденник подорожей. */
import { addDays, dayKey, effectiveStreak, isUiLang, lastDays, levelFromXp, shieldReady, STREAK_SHIELD_DAYS, streakRepairOffer, uiLangFor, type Cefr } from '@polski-go/shared';
import { config } from '../env';
import { and, count, desc, eq, gt, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { db } from '../db';
import {
  botQuizPlayers, cities, cityRoutes, cosmeticItems, dailyActivity, gameWallets, languageSkills, learningSessions, lessons, playerProgress,
  quests, reviewSchedule, subscriptions, walletTransactions, userAchievements, userCities, userFlags, userInventory, userLessonProgress, userProfiles, userQuests, userSettings, userVocabulary, users,
} from '../db/schema';
import { getRewards } from './gameConfig';
import { dayCandidates } from './rewards';
import { giftKey, giftKeys } from './premium-gift';
import { libraryEnabled, libraryFingerprint, libraryVoice } from './audio-library';
import { audioGenerationMode } from './audio-policy';
import { activeSubWhere } from './premium';
import { profileOutfit } from './shop';
import { unseenLeagueAward } from './league';
import { activeLessonProgress } from './active-lesson';
import { comebackOffer } from './comeback';

/** Урок входного теста v2 (seed: id = `l_<slug>`). */
export const LEVEL_TEST_LESSON_ID = 'l_placement-test-v2';

export { goalXpFor as goalXp } from './goal';
import { goalXpFor as goalXp } from './goal';

export async function getMe(userId: string) {
  // Один пакет D1: «сьогоднішні» рядки (денна активність) читаються за всіма можливими ключами дня,
  // бо пояс користувача стає відомим лише з цього ж пакета. Вбрання (JOIN) і нагороди (кеш) — паралельно.
  const now = new Date();
  const days = dayCandidates(now);
  const [[userRow, settingsRow, profileRow, progressRow, cityRow, walletRow, subRow, activityRows, dueRow, mistakesRow, unseenRow, giftRows], look, cfg, quizRow] = await Promise.all([
    db.batch([
      db.select().from(users).where(eq(users.id, userId)),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)),
      db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
      db.select().from(playerProgress).where(eq(playerProgress.userId, userId)),
      db.select().from(cities).where(eq(cities.id, sql`(SELECT current_city_id FROM player_progress WHERE user_id = ${userId})`)),
      db.select().from(gameWallets).where(eq(gameWallets.userId, userId)),
      db.select().from(subscriptions).where(activeSubWhere(userId, now)).orderBy(desc(subscriptions.expiresAt)).limit(1),
      db.select().from(dailyActivity).where(and(eq(dailyActivity.userId, userId), inArray(dailyActivity.day, days))),
      db.select({ n: count() }).from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), lte(reviewSchedule.dueAt, now))),
      db
        .select({ n: count() })
        .from(reviewSchedule)
        .where(and(eq(reviewSchedule.userId, userId), or(eq(reviewSchedule.itemType, 'EXERCISE'), and(eq(reviewSchedule.itemType, 'WORD'), gt(reviewSchedule.lapses, 0))))),
      db.select({ n: sql<number>`(SELECT count(*) FROM user_achievements WHERE user_id = ${userId} AND seen = 0) + (SELECT count(*) FROM user_badges WHERE user_id = ${userId} AND seen = 0 AND level > 0)` }).from(users).where(eq(users.id, userId)),
      db.select({ key: walletTransactions.idempotencyKey }).from(walletTransactions).where(inArray(walletTransactions.idempotencyKey, giftKeys(userId, now))),
    ]),
    profileOutfit(userId),
    getRewards(),
    // Вопрос дня в боте — по Telegram ID игрока (нет строки — присылаем). Отдельным мягким запросом: на базе без таблиц бота
    // (до миграции 0009) профиль обязан открываться.
    db
      .select({ pushEnabled: botQuizPlayers.pushEnabled })
      .from(botQuizPlayers)
      .where(eq(botQuizPlayers.telegramId, sql`(SELECT telegram_id FROM users WHERE id = ${userId})`))
      .catch(() => [] as { pushEnabled: boolean }[]),
  ]);
  const lastActive = progressRow[0]?.lastActiveDay ?? null;
  const tzMe = settingsRow[0]?.timezone ?? 'Europe/Warsaw';
  // Дополнительные чтения главной — параллельно, одним заходом (D1 далеко: каждый последовательный запрос — сотни мс к запуску).
  // Все мягкие: на старой схеме (тесты миграций) профиль обязан открываться.
  const [leagueAward, activeLesson, comeback, tourDone, levelTestRows] = await Promise.all([
    // Итоги недели лиги: непросмотренная награда — окно на главной.
    unseenLeagueAward(userId, now).catch(() => null),
    // Брошенный урок, который можно продолжить (2026-11-24): «Продолжить · осталось N» на главной.
    activeLessonProgress(userId, now).catch(() => null),
    // Подарок за возвращение и отметка тура (2026-11-24).
    comebackOffer(userId, lastActive, dayKey(now, tzMe), now).catch(() => null),
    db
      .select({ key: userFlags.key })
      .from(userFlags)
      .where(and(eq(userFlags.userId, userId), eq(userFlags.key, 'tour')))
      .get()
      .then((r) => !!r)
      .catch(() => false),
    // Новый входной тест (2026-11-16): прошёл ли его игрок — карточка «Пройди тест уровня» на главной для тех, кто не проходил.
    db
      .select({ id: learningSessions.id })
      .from(learningSessions)
      .where(and(eq(learningSessions.userId, userId), eq(learningSessions.lessonId, LEVEL_TEST_LESSON_ID), eq(learningSessions.status, 'FINISHED')))
      .limit(1)
      .catch(() => [] as { id: string }[]),
    // «Последний вход» (2026-11-24): приложение открывается с сохранённым токеном без нового входа, поэтому отмечаем и здесь —
    // не чаще раза в час. По нему карточки бота не приходят тому, кто сегодня уже открывал приложение.
    !userRow[0]?.lastSeenAt || now.getTime() - userRow[0].lastSeenAt.getTime() > 3600_000
      ? db.update(users).set({ lastSeenAt: now }).where(eq(users.id, userId)).catch(() => undefined)
      : undefined,
  ]);
  const sub = subRow[0] ?? null;
  const user = { ...userRow[0], settings: settingsRow[0] ?? null, profile: profileRow[0] ?? null, wallet: walletRow[0] ?? null, progress: { ...progressRow[0], currentCity: cityRow[0] ?? null } };
  const tz = user.settings?.timezone ?? 'Europe/Warsaw';
  const today = dayKey(now, tz);
  const todayRow = activityRows.filter((r) => r.day === today);
  const todayAct = todayRow[0];
  const dueReviews = dueRow[0]?.n ?? 0;
  const mistakes = mistakesRow[0]?.n ?? 0;
  const unseenAch = unseenRow[0]?.n ?? 0;
  const p = user.progress!;
  const lvl = levelFromXp(p.xpTotal);
  const premium = !!sub;
  return {
    id: user.id,
    telegramId: user.telegramId.toString(),
    // Гостевой аккаунт (вход вне Telegram, services/standalone-auth.ts): id отрицательный. Напоминания и рассылки такому игроку не приходят.
    guest: user.telegramId < 0,
    // Подписка на канал @polskigoo подтверждена (services/channel.ts): миссия канала открыта, реклама канала больше не нужна.
    channelJoined: !!user.channelJoinedAt,
    // Вопрос дня в боте (переключатель в настройках): у гостя бота нет — null.
    dailyQuiz: user.telegramId < 0 ? null : (quizRow[0]?.pushEnabled ?? true),
    // Включён ли вход вне Telegram на сервере (STANDALONE_AUTH=on): без него карточка «Вход на другом устройстве» в настройках не показывается.
    standaloneAuth: config.standaloneAuth,
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    photoUrl: user.photoUrl,
    referralCode: user.referralCode,
    onboarded: !!user.onboardedAt,
    createdAt: user.createdAt,
    // Польська мова інтерфейсу могла лишитися в старому профілі до міграції 0012 — віддаємо мову, якою застосунок говорить.
    settings: user.settings && { ...user.settings, uiLanguage: isUiLang(user.settings.uiLanguage) ? user.settings.uiLanguage : uiLangFor(user.languageCode) },
    profile: user.profile,
    progress: {
      xpTotal: p.xpTotal,
      level: lvl.level,
      levelXp: lvl.current,
      levelXpNeeded: lvl.needed,
      languageLevel: p.languageLevel as Cefr,
      streak: effectiveStreak(p.streakCurrent, p.lastActiveDay, today, { premium, shieldDay: p.streakShieldDay, freezes: p.streakFreezes }),
      streakBest: p.streakBest,
      // Заморозки серии (купленные за Złotki) и предложение восстановить сгоревшую серию (2026-11-16).
      streakFreezes: p.streakFreezes,
      // Уровень заданий (2026-11-16): A2/B1/B2 — трудные версии уроков, null — обычные.
      studyLevel: p.studyLevel ?? null,
      streakRepair: streakRepairOffer(p.streakCurrent, p.lastActiveDay, today, effectiveStreak(p.streakCurrent, p.lastActiveDay, today, { premium, shieldDay: p.streakShieldDay, freezes: p.streakFreezes })),
      activeToday: p.lastActiveDay === today,
      lessonsCompleted: p.lessonsCompleted,
      perfectLessons: p.perfectLessons,
      wordsLearned: p.wordsLearned,
      currentCity: p.currentCity ? { id: p.currentCity.id, slug: p.currentCity.slug, namePl: p.currentCity.namePl, name: p.currentCity.name, emoji: p.currentCity.emoji } : null,
    },
    today: {
      xp: todayAct?.xp ?? 0,
      goalXp: goalXp(user.settings?.dailyGoalMinutes ?? 10),
      lessons: todayAct?.lessons ?? 0,
      seconds: todayAct?.seconds ?? 0,
    },
    zlotki: user.wallet?.balance ?? 0,
    premium: premium
      ? {
          active: true, expiresAt: sub!.expiresAt, planCode: sub!.planCode, recurring: sub!.isRecurring, cancelled: sub!.status === 'CANCELLED',
          // Щит серії: готовий (можна пропустити день) чи вже використаний цього тижня — і коли знову буде готовий.
          shield: { ready: shieldReady(p.streakShieldDay, today), usedOn: p.streakShieldDay ?? null, readyOn: p.streakShieldDay ? addDays(p.streakShieldDay, STREAK_SHIELD_DAYS) : null },
          // Подарунок цього місяця ще не забрано — банер на головній.
          giftReady: !giftRows.some((g) => g.key === giftKey(userId, today.slice(0, 7))),
        }
      : { active: false },
    outfit: look,
    counters: { dueReviews, mistakes, unseenAchievements: unseenAch },
    leagueAward,
    activeLesson,
    comeback,
    tourDone,
    levelTest: { done: levelTestRows.length > 0, placementLevel: user.profile?.placementLevel ?? null },
    rewards: { exerciseXp: cfg.exerciseXp },
    /**
     * Озвучка — лише готові MP3 голосу бібліотеки (Kamil): клієнт рахує audio_id = sha256(audioNorm(текст)) і бере
     * {base}{audio_id}.mp3. Відбиток у base відділяє файли й кеш клієнта від інших голосів і версій. Без R2 чи голосу —
     * server: false: кнопки показують «Озвучка скоро появится», голосу пристрою й синтезу немає.
     */
    audio: libraryEnabled()
      ? { server: true, library: true, provider: 'elevenlabs' as const, voice: 'Kamil', fingerprint: libraryFingerprint(libraryVoice()!), base: `/api/audio/${libraryFingerprint(libraryVoice()!)}/`, generation: audioGenerationMode() }
      : { server: false, library: true, provider: null, voice: null, fingerprint: null, base: null, generation: audioGenerationMode() },
  };
}

export async function getStats(userId: string, days: number) {
  const settings = await db.query.userSettings.findFirst({ where: eq(userSettings.userId, userId) });
  const tz = settings?.timezone ?? 'Europe/Warsaw';
  // Календарні ключі (не «мінус 24 години»): у день переходу на зимовий час інакше один день задвоювався, а найстаріший випадав.
  const keys = lastDays(new Date(), days, tz);
  const [rows, skills, vocab, sessions] = await Promise.all([
    db.select().from(dailyActivity).where(and(eq(dailyActivity.userId, userId), inArray(dailyActivity.day, keys))),
    db.select().from(languageSkills).where(eq(languageSkills.userId, userId)).orderBy(desc(languageSkills.mastery)),
    db.select({ status: userVocabulary.status, _count: count() }).from(userVocabulary).where(eq(userVocabulary.userId, userId)).groupBy(userVocabulary.status),
    db
      .select({ s: learningSessions, title: lessons.title, kind: lessons.kind })
      .from(learningSessions)
      .leftJoin(lessons, eq(lessons.id, learningSessions.lessonId))
      .where(and(eq(learningSessions.userId, userId), eq(learningSessions.status, 'FINISHED')))
      .orderBy(desc(learningSessions.finishedAt))
      .limit(20),
  ]);
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return {
    days: keys.map((d) => ({ day: d, xp: byDay.get(d)?.xp ?? 0, lessons: byDay.get(d)?.lessons ?? 0, minutes: Math.round((byDay.get(d)?.seconds ?? 0) / 60), correct: byDay.get(d)?.correct ?? 0, exercises: byDay.get(d)?.exercises ?? 0 })),
    totals: {
      xp: rows.reduce((s, r) => s + r.xp, 0),
      lessons: rows.reduce((s, r) => s + r.lessons, 0),
      minutes: Math.round(rows.reduce((s, r) => s + r.seconds, 0) / 60),
      accuracy: (() => {
        const ex = rows.reduce((s, r) => s + r.exercises, 0);
        return ex ? Math.round((rows.reduce((s, r) => s + r.correct, 0) / ex) * 100) : 0;
      })(),
    },
    skills: skills.map((s) => ({ skill: s.skill, mastery: s.mastery, attempts: s.attempts, accuracy: s.attempts ? Math.round((s.correct / s.attempts) * 100) : 0 })),
    vocabulary: Object.fromEntries(vocab.map((v) => [v.status, v._count])),
    history: sessions.map(({ s, title, kind }) => ({ id: s.id, mode: s.mode, lesson: title ? { title, kind } : null, correct: s.correct, total: s.total, xp: s.xpAwarded, finishedAt: s.finishedAt })),
  };
}

export async function getDiary(userId: string) {
  const [visits, lp, questRows, items, totals] = await Promise.all([
    db.select({ v: userCities, city: cities }).from(userCities).innerJoin(cities, eq(cities.id, userCities.cityId)).where(eq(userCities.userId, userId)).orderBy(userCities.unlockedAt),
    db
      .select({ topic: lessons.topic, cityId: cityRoutes.cityId })
      .from(userLessonProgress)
      .innerJoin(lessons, eq(lessons.id, userLessonProgress.lessonId))
      .leftJoin(cityRoutes, eq(cityRoutes.id, lessons.routeId))
      .where(and(eq(userLessonProgress.userId, userId), isNotNull(userLessonProgress.firstCompletedAt))),
    db
      .select({ slug: quests.slug, title: quests.title, icon: quests.icon, cityId: quests.cityId })
      .from(userQuests)
      .innerJoin(quests, eq(quests.id, userQuests.questId))
      .where(and(eq(userQuests.userId, userId), eq(userQuests.periodKey, 'story'), inArray(userQuests.status, ['COMPLETED', 'CLAIMED']))),
    db
      .select({ slug: cosmeticItems.slug, name: cosmeticItems.name, slot: cosmeticItems.slot, cityId: cosmeticItems.cityId })
      .from(userInventory)
      .innerJoin(cosmeticItems, eq(cosmeticItems.id, userInventory.itemId))
      .where(and(eq(userInventory.userId, userId), isNotNull(cosmeticItems.cityId))),
    db
      .select({ cityId: cityRoutes.cityId, n: count() })
      .from(lessons)
      .innerJoin(cityRoutes, eq(cityRoutes.id, lessons.routeId))
      .where(and(eq(lessons.status, 'PUBLISHED'), eq(cityRoutes.status, 'PUBLISHED')))
      .groupBy(cityRoutes.cityId),
  ]);
  return visits.map(({ v, city }) => {
    const total = totals.find((t) => t.cityId === v.cityId)?.n ?? 0;
    const done = lp.filter((l) => l.cityId === v.cityId);
    return {
      city: { id: city.id, slug: city.slug, namePl: city.namePl, name: city.name, emoji: city.emoji, color: city.color, theme: city.theme },
      unlockedAt: v.unlockedAt,
      completedAt: v.bossPassedAt,
      progress: total ? Math.round((done.length / total) * 100) : 0,
      topics: [...new Set(done.map((d) => JSON.stringify(d.topic)))].map((x) => JSON.parse(x)),
      quests: questRows.filter((q) => q.cityId === v.cityId).map((q) => ({ slug: q.slug, title: q.title, icon: q.icon })),
      souvenirs: items.filter((i) => i.cityId === v.cityId).map((i) => ({ slug: i.slug, name: i.name, slot: i.slot })),
    };
  });
}
