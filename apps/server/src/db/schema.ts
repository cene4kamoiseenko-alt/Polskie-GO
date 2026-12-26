/**
 * POLSKI GO — схема бази даних (Cloudflare D1 / SQLite, Drizzle ORM).
 * Таблиці й колонки — snake_case, поля в коді — camelCase.
 * Усі нагороди, прогрес і покупки зберігаються лише сервером.
 */
import { relations, sql } from 'drizzle-orm';
import { blob, check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { I18n } from '@polski-go/shared';

export const newId = () => crypto.randomUUID().replace(/-/g, '');

const id = () => text('id').primaryKey().$defaultFn(newId);
const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = (name = 'created_at') => ts(name).notNull().default(sql`(cast(unixepoch('subsec') * 1000 as integer))`).$defaultFn(() => new Date());
const updatedAt = () => createdAt('updated_at').$onUpdateFn(() => new Date());
const bool = (name: string) => integer(name, { mode: 'boolean' });
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

export const CEFR = ['A0', 'A1', 'A2', 'B1', 'B2'] as const;
export const CONTENT_STATUS = ['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED'] as const;
export const LESSON_KIND = ['LESSON', 'BOSS', 'EXAM', 'PLACEMENT'] as const;
export const SESSION_MODE = ['LESSON', 'REVIEW', 'MISTAKES', 'FIVE_MIN', 'SPEED', 'EXAM', 'PLACEMENT', 'GRAMMAR', 'WARMUP'] as const;
export const SESSION_STATUS = ['ACTIVE', 'FINISHED', 'ABANDONED'] as const;
export const VOCAB_STATUS = ['NEW', 'LEARNING', 'LEARNED'] as const;
export const QUEST_KIND = ['DAILY', 'WEEKLY', 'STORY', 'EVENT'] as const;
export const QUEST_STATUS = ['ACTIVE', 'COMPLETED', 'CLAIMED'] as const;
// FRAME — рамки профиля, убранные из игры 2026-11-14: их строки остались в БД выключенными (seed.ts → retireItemsSql), новых нет.
export const ITEM_SLOT = ['HAT', 'GLASSES', 'SCARF', 'JACKET', 'BACKPACK', 'SHOES', 'ACCESSORY', 'COSTUME', 'FURNITURE', 'DECOR', 'SOUVENIR', 'HOUSING', 'FRAME', 'OUTFIT'] as const;
export const FRIENDSHIP_STATUS = ['PENDING', 'ACCEPTED'] as const;
export const SUBSCRIPTION_STATUS = ['ACTIVE', 'CANCELLED', 'EXPIRED', 'REFUNDED'] as const;
export const ADMIN_ROLE = ['SUPERADMIN', 'EDITOR', 'SUPPORT'] as const;

// ───────────────────────── Користувачі ─────────────────────────

export const users = sqliteTable(
  'users',
  {
    id: id(),
    telegramId: integer('telegram_id').notNull().unique(),
    username: text('username'),
    firstName: text('first_name').notNull().default(''),
    lastName: text('last_name'),
    photoUrl: text('photo_url'),
    languageCode: text('language_code'),
    referralCode: text('referral_code').notNull().unique(),
    referredById: text('referred_by_id'),
    isBanned: bool('is_banned').notNull().default(false),
    banReason: text('ban_reason'),
    onboardedAt: ts('onboarded_at'),
    createdAt: createdAt(),
    lastSeenAt: createdAt('last_seen_at'),
    /** Подписка на канал @polskigoo подтверждена ботом (services/channel.ts): открывает миссию канала навсегда. */
    channelJoinedAt: ts('channel_joined_at'),
  },
  (t) => [index('users_created_at_idx').on(t.createdAt), index('users_last_seen_at_idx').on(t.lastSeenAt)],
);

export const userSettings = sqliteTable(
'user_settings',
{
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  uiLanguage: text('ui_language').notNull().default('uk'),
  theme: text('theme').notNull().default('auto'),
  timezone: text('timezone').notNull().default('Europe/Warsaw'),
  learningGoal: text('learning_goal'),
  dailyGoalMinutes: integer('daily_goal_minutes').notNull().default(10),
  reminderHour: integer('reminder_hour'),
  notificationsEnabled: bool('notifications_enabled').notNull().default(false),
  soundEnabled: bool('sound_enabled').notNull().default(true),
  reducedMotion: bool('reduced_motion').notNull().default(false),
  /** Підказка вимови: simple — приблизно кирилицею (лише ru/uk), ipa — транскрипція IPA, off — без підказки. */
  pronHint: text('pron_hint', { enum: ['simple', 'ipa', 'off'] }).notNull().default('simple'),
  publicProfile: bool('public_profile').notNull().default(true),
  showInLeaderboard: bool('show_in_leaderboard').notNull().default(true),
  updatedAt: updatedAt(),
},
// Отпечаток «настройки игроков менялись?» для минутного cron — max(updated_at) по индексу, одна строка (миграция 0028, лимит чтения D1).
(t) => [index('user_settings_updated_idx').on(t.updatedAt)],
);

export const userProfiles = sqliteTable('user_profiles', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  displayName: text('display_name'),
  bio: text('bio'),
  beaverName: text('beaver_name').notNull().default('Bobek'),
  /** Самооцінка рівня під час онбордингу (не підтверджений рівень). */
  selfLevel: text('self_level', { enum: CEFR }),
  /** Результат вхідного тесту (рекомендація, не сертифікація). */
  placementLevel: text('placement_level', { enum: CEFR }),
  /** Вітрина профілю (2026-11-30): до трьох значків (slug сімейства), JSON-масив; null — три вищі. */
  showcase: json<string[]>('showcase'),
  updatedAt: updatedAt(),
});

export const playerProgress = sqliteTable(
  'player_progress',
  {
    userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    xpTotal: integer('xp_total').notNull().default(0),
    playerLevel: integer('player_level').notNull().default(1),
    /** Підтверджений рівень польської (тільки через іспити). */
    languageLevel: text('language_level', { enum: CEFR }).notNull().default('A0'),
    currentCityId: text('current_city_id').references(() => cities.id, { onDelete: 'set null' }),
    streakCurrent: integer('streak_current').notNull().default(0),
    streakBest: integer('streak_best').notNull().default(0),
    lastActiveDay: text('last_active_day'),
    /** День, пропуск якого закрив щит серії Premium (не частіше, ніж раз на STREAK_SHIELD_DAYS днів). */
    streakShieldDay: text('streak_shield_day'),
    /** Заморозки серии, купленные за Złotki (0–2, CHECK в миграции 0022): каждая закрывает один пропущенный день. */
    streakFreezes: integer('streak_freezes').notNull().default(0),
    /** Уровень заданий (2026-11-16): A2/B1/B2 — трудные версии уроков; NULL — обычные. Ставят входной тест, сам игрок, автоподстройка. */
    studyLevel: text('study_level', { enum: CEFR }),
    /** Автоподстройка: лёгкие и трудные уроки своего уровня подряд (shared/levels.ts adaptLevel). */
    levelUpRun: integer('level_up_run').notNull().default(0),
    levelDownRun: integer('level_down_run').notNull().default(0),
    lessonsCompleted: integer('lessons_completed').notNull().default(0),
    perfectLessons: integer('perfect_lessons').notNull().default(0),
    wordsLearned: integer('words_learned').notNull().default(0),
    exercisesCorrect: integer('exercises_correct').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [index('player_progress_xp_idx').on(t.xpTotal)],
);

export const languageSkills = sqliteTable(
  'language_skills',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    skill: text('skill').notNull(),
    mastery: integer('mastery').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    correct: integer('correct').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('language_skills_user_skill').on(t.userId, t.skill)],
);

/** Агрегат активності за день — для графіків прогресу та щоденної мети. */
export const dailyActivity = sqliteTable(
  'daily_activity',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    xp: integer('xp').notNull().default(0),
    lessons: integer('lessons').notNull().default(0),
    exercises: integer('exercises').notNull().default(0),
    correct: integer('correct').notNull().default(0),
    newWords: integer('new_words').notNull().default(0),
    reviews: integer('reviews').notNull().default(0),
    seconds: integer('seconds').notNull().default(0),
    practiceXp: integer('practice_xp').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ───────────────────────── Контент: карта, міста, уроки ─────────────────────────

export const cities = sqliteTable('cities', {
  id: id(),
  slug: text('slug').notNull().unique(),
  order: integer('order').notNull().unique(),
  namePl: text('name_pl').notNull(),
  name: json<I18n>('name').notNull(),
  theme: json<I18n>('theme').notNull(),
  description: json<I18n>('description').notNull(),
  cefr: text('cefr', { enum: CEFR }).notNull(),
  mapX: real('map_x').notNull(),
  mapY: real('map_y').notNull(),
  emoji: text('emoji').notNull().default('🏙️'),
  color: text('color').notNull().default('#45C486'),
  /** Скільки уроків треба пройти, щоб отримати квиток до наступного міста. */
  ticketLessons: integer('ticket_lessons').notNull().default(0),
  status: text('status', { enum: CONTENT_STATUS }).notNull().default('DRAFT'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const cityRoutes = sqliteTable(
  'city_routes',
  {
    id: id(),
    cityId: text('city_id').notNull().references(() => cities.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull().unique(),
    order: integer('order').notNull(),
    title: json<I18n>('title').notNull(),
    description: json<I18n>('description').notNull(),
    icon: text('icon').notNull().default('📘'),
    status: text('status', { enum: CONTENT_STATUS }).notNull().default('DRAFT'),
  },
  (t) => [uniqueIndex('city_routes_city_order').on(t.cityId, t.order)],
);

export const lessons = sqliteTable(
  'lessons',
  {
    id: id(),
    routeId: text('route_id').references(() => cityRoutes.id, { onDelete: 'set null' }),
    slug: text('slug').notNull().unique(),
    order: integer('order').notNull().default(0),
    kind: text('kind', { enum: LESSON_KIND }).notNull().default('LESSON'),
    title: json<I18n>('title').notNull(),
    topic: json<I18n>('topic').notNull(),
    cefr: text('cefr', { enum: CEFR }).notNull().default('A0'),
    difficulty: integer('difficulty').notNull().default(1),
    /** Коротке пояснення граматики/теми перед вправами. */
    explanation: json<I18n>('explanation').notNull(),
    /** Приклади: [{pl, tr: I18n}] */
    examples: json<{ pl: string; tr: I18n }[]>('examples').notNull().default([]),
    /** Теория трудных версий урока (2026-11-16): {A2|B1|B2: {explanation, examples}}; источник — код (content/levels). */
    levelTexts: json<Partial<Record<'A2' | 'B1' | 'B2', { explanation: I18n; examples: { pl: string; tr: I18n }[] }>>>('level_texts'),
    isPremium: bool('is_premium').notNull().default(false),
    status: text('status', { enum: CONTENT_STATUS }).notNull().default('DRAFT'),
    /** Кількість вправ уроку. Підтримують тригери на exercises (міграція 0005), seed перераховує;
     *  getJourney читає це поле замість GROUP BY по всій таблиці вправ. */
    exerciseCount: integer('exercise_count').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('lessons_route_order_idx').on(t.routeId, t.order)],
);

export const lessonWords = sqliteTable(
  'lesson_words',
  {
    lessonId: text('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    entryId: text('entry_id').notNull().references(() => vocabularyEntries.id, { onDelete: 'cascade' }),
    order: integer('order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.entryId] })],
);

export const exercises = sqliteTable(
  'exercises',
  {
    id: id(),
    lessonId: text('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    order: integer('order').notNull(),
    type: text('type').notNull(),
    skill: text('skill').notNull(),
    /** Дані вправи, включно з правильною відповіддю. Ніколи не надсилаються клієнту повністю. */
    data: json<Record<string, unknown>>('data').notNull(),
    explanation: json<I18n>('explanation'),
    audioUrl: text('audio_url'),
    imageUrl: text('image_url'),
    /**
     * Уровень задания (2026-11-16): NULL — обычная версия урока (уровень города); A2/B1/B2 — трудная версия для игрока выше уровня урока
     * (порядок 100+/200+/300+). Во входном тесте — блок вопроса (A0…B2). docs/specs/2026-11-16-levels-design.md
     */
    level: text('level', { enum: CEFR }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('exercises_lesson_order').on(t.lessonId, t.order), index('exercises_skill_idx').on(t.skill)],
);

export const exerciseAttempts = sqliteTable(
  'exercise_attempts',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull().references(() => learningSessions.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id').references(() => exercises.id, { onDelete: 'set null' }),
    itemKey: text('item_key').notNull(),
    type: text('type').notNull(),
    skill: text('skill').notNull(),
    answer: json<unknown>('answer').notNull(),
    isCorrect: bool('is_correct').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('attempts_user_created_idx').on(t.userId, t.createdAt),
    index('attempts_user_correct_idx').on(t.userId, t.isCorrect),
    index('attempts_exercise_correct_idx').on(t.exerciseId, t.isCorrect),
  ],
);

export const userLessonProgress = sqliteTable(
  'user_lesson_progress',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    lessonId: text('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    completions: integer('completions').notNull().default(0),
    bestScore: integer('best_score').notNull().default(0),
    stars: integer('stars').notNull().default(0),
    firstCompletedAt: ts('first_completed_at'),
    lastCompletedAt: ts('last_completed_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.lessonId] })],
);

export const userCities = sqliteTable(
  'user_cities',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    cityId: text('city_id').notNull().references(() => cities.id, { onDelete: 'cascade' }),
    unlockedAt: createdAt('unlocked_at'),
    completedAt: ts('completed_at'),
    bossPassedAt: ts('boss_passed_at'),
    /** journey — відкрито квитком; placement — відкрито за вхідним тестом (усі уроки доступні) */
    source: text('source').notNull().default('journey'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.cityId] })],
);

export const learningSessions = sqliteTable(
  'learning_sessions',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    lessonId: text('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
    mode: text('mode', { enum: SESSION_MODE }).notNull(),
    status: text('status', { enum: SESSION_STATUS }).notNull().default('ACTIVE'),
    /** Знімок вправ сесії з відповідями (серверний). */
    items: json<unknown[]>('items').notNull(),
    /** Стан проходження: відповіді, кроки діалогів. */
    state: json<Record<string, unknown>>('state').notNull().default({}),
    /** Версія для оптимістичного блокування (тригер у міграції). */
    version: integer('version').notNull().default(0),
    correct: integer('correct').notNull().default(0),
    total: integer('total').notNull().default(0),
    xpAwarded: integer('xp_awarded').notNull().default(0),
    zlotkiAwarded: integer('zlotki_awarded').notNull().default(0),
    startedAt: createdAt('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [index('sessions_user_started_idx').on(t.userId, t.startedAt), index('sessions_user_lesson_idx').on(t.userId, t.lessonId, t.finishedAt)],
);

// ───────────────────────── Словник ─────────────────────────

export const vocabularyEntries = sqliteTable(
  'vocabulary_entries',
  {
    id: id(),
    pl: text('pl').notNull(),
    pos: text('pos').notNull(),
    translations: json<I18n>('translations').notNull(),
    pronunciation: text('pronunciation'),
    /** Граматичні форми: {"gen":"kota", ...} */
    forms: json<Record<string, string>>('forms').notNull().default({}),
    /** Приклади: [{pl, tr: I18n}] */
    examples: json<{ pl: string; tr: I18n }[]>('examples').notNull().default([]),
    cefr: text('cefr', { enum: CEFR }).notNull().default('A0'),
    topics: json<string[]>('topics').notNull().default([]),
    emoji: text('emoji'),
    audioUrl: text('audio_url'),
    imageUrl: text('image_url'),
    status: text('status', { enum: CONTENT_STATUS }).notNull().default('PUBLISHED'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('vocab_pl_pos').on(t.pl, t.pos), index('vocab_cefr_idx').on(t.cefr)],
);

export const userVocabulary = sqliteTable(
  'user_vocabulary',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    entryId: text('entry_id').notNull().references(() => vocabularyEntries.id, { onDelete: 'cascade' }),
    status: text('status', { enum: VOCAB_STATUS }).notNull().default('NEW'),
    favorite: bool('favorite').notNull().default(false),
    timesSeen: integer('times_seen').notNull().default(0),
    timesCorrect: integer('times_correct').notNull().default(0),
    timesWrong: integer('times_wrong').notNull().default(0),
    addedAt: createdAt('added_at'),
    lastSeenAt: ts('last_seen_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.entryId] }), index('user_vocab_status_idx').on(t.userId, t.status)],
);

export const reviewSchedule = sqliteTable(
  'review_schedule',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** WORD — слово словника, EXERCISE — вправа з помилкою */
    itemType: text('item_type').notNull(),
    itemId: text('item_id').notNull(),
    ease: real('ease').notNull().default(2.5),
    intervalDays: integer('interval_days').notNull().default(0),
    repetitions: integer('repetitions').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    dueAt: ts('due_at').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('review_user_item').on(t.userId, t.itemType, t.itemId), index('review_user_due_idx').on(t.userId, t.dueAt)],
);

// ───────────────────────── Квести та досягнення ─────────────────────────

export const quests = sqliteTable('quests', {
  id: id(),
  slug: text('slug').notNull().unique(),
  kind: text('kind', { enum: QUEST_KIND }).notNull(),
  title: json<I18n>('title').notNull(),
  description: json<I18n>('description').notNull(),
  /** Метрика прогресу: LESSONS, XP, NEW_WORDS, REVIEWS, PERFECT_STREAK, DIALOGUES, LISTENING, CITY_COMPLETED, STORY */
  metric: text('metric').notNull(),
  target: integer('target').notNull().default(1),
  xpReward: integer('xp_reward').notNull().default(0),
  zlotkiReward: integer('zlotki_reward').notNull().default(0),
  rewardItemId: text('reward_item_id'),
  cityId: text('city_id').references(() => cities.id, { onDelete: 'set null' }),
  icon: text('icon').notNull().default('⭐'),
  isPremium: bool('is_premium').notNull().default(false),
  status: text('status', { enum: CONTENT_STATUS }).notNull().default('PUBLISHED'),
  order: integer('order').notNull().default(0),
});

export const questSteps = sqliteTable(
  'quest_steps',
  {
    id: id(),
    questId: text('quest_id').notNull().references(() => quests.id, { onDelete: 'cascade' }),
    order: integer('order').notNull(),
    /** Граф сцени: {title, start, nodes: {id: {speaker, pl, tr, choices:[...]}}} */
    data: json<Record<string, unknown>>('data').notNull(),
  },
  (t) => [uniqueIndex('quest_steps_quest_order').on(t.questId, t.order)],
);

export const userQuests = sqliteTable(
  'user_quests',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    questId: text('quest_id').notNull().references(() => quests.id, { onDelete: 'cascade' }),
    /** Період: день (2026-10-24), тиждень (2026-W43) або "story". */
    periodKey: text('period_key').notNull(),
    progress: integer('progress').notNull().default(0),
    status: text('status', { enum: QUEST_STATUS }).notNull().default('ACTIVE'),
    state: json<Record<string, unknown>>('state').notNull().default({}),
    completedAt: ts('completed_at'),
    claimedAt: ts('claimed_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('user_quests_period').on(t.userId, t.questId, t.periodKey), index('user_quests_user_period_idx').on(t.userId, t.periodKey)],
);

export const achievements = sqliteTable('achievements', {
  id: id(),
  slug: text('slug').notNull().unique(),
  title: json<I18n>('title').notNull(),
  description: json<I18n>('description').notNull(),
  icon: text('icon').notNull(),
  /** Метрика: LESSONS, STREAK, WORDS, XP, PERFECT_LESSONS, CITIES, PURCHASES, FRIENDS, STORY_QUESTS */
  metric: text('metric').notNull(),
  threshold: integer('threshold').notNull(),
  zlotkiReward: integer('zlotki_reward').notNull().default(0),
  rewardItemId: text('reward_item_id'),
  order: integer('order').notNull().default(0),
  isActive: bool('is_active').notNull().default(true),
});

export const userAchievements = sqliteTable(
  'user_achievements',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    achievementId: text('achievement_id').notNull().references(() => achievements.id, { onDelete: 'cascade' }),
    unlockedAt: createdAt('unlocked_at'),
    seen: bool('seen').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementId] })],
);

/**
 * Значки з рівнями (2026-11-30, content/badges.ts): найвищий рівень сімейства (0–4). Рядок рівня 0 — лише позначка першого підрахунку
 * для гравців, зареєстрованих до запуску значків (рівні, досягнуті раніше, ставляться без Złotki: retro = 1).
 */
export const userBadges = sqliteTable(
  'user_badges',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    family: text('family').notNull(),
    level: integer('level').notNull().default(0),
    unlockedAt: ts('unlocked_at'),
    retro: bool('retro').notNull().default(false),
    seen: bool('seen').notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.userId, t.family] }), check('user_badges_level', sql`${t.level} BETWEEN 0 AND 4`)],
);

// ───────────────────────── Гардероб, домик, гаманець ─────────────────────────

export const cosmeticItems = sqliteTable('cosmetic_items', {
  id: id(),
  slug: text('slug').notNull().unique(),
  slot: text('slot', { enum: ITEM_SLOT }).notNull(),
  name: json<I18n>('name').notNull(),
  description: json<I18n>('description'),
  /** Ключ ассета для рендеру на бобрі/в домику. */
  assetKey: text('asset_key').notNull(),
  price: integer('price').notNull().default(0),
  rarity: text('rarity').notNull().default('common'),
  isPremium: bool('is_premium').notNull().default(false),
  /** Не продається — лише нагорода (досягнення, квест, місто). */
  rewardOnly: bool('reward_only').notNull().default(false),
  cityId: text('city_id').references(() => cities.id, { onDelete: 'set null' }),
  isActive: bool('is_active').notNull().default(true),
  order: integer('order').notNull().default(0),
});

export const userInventory = sqliteTable(
  'user_inventory',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull().references(() => cosmeticItems.id, { onDelete: 'cascade' }),
    equipped: bool('equipped').notNull().default(false),
    source: text('source').notNull().default('shop'),
    acquiredAt: createdAt('acquired_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

export const gameWallets = sqliteTable(
  'game_wallets',
  {
    userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    balance: integer('balance').notNull().default(0),
    updatedAt: updatedAt(),
  },
  // Баланс не може стати від'ємним: списання понад залишок відкочує весь пакет запитів.
  (t) => [check('game_wallets_balance_non_negative', sql`${t.balance} >= 0`)],
);

export const walletTransactions = sqliteTable(
  'wallet_transactions',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    /** Ключ ідемпотентності: одна нагорода за подію нараховується один раз. */
    idempotencyKey: text('idempotency_key').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index('wallet_tx_user_created_idx').on(t.userId, t.createdAt)],
);

/** Журнал нарахувань XP (з ключем ідемпотентності). */
export const xpEvents = sqliteTable(
  'xp_events',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    day: text('day').notNull(),
    week: text('week').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('xp_events_user_day_idx').on(t.userId, t.day), index('xp_events_week_idx').on(t.week)],
);

// ───────────────────────── Соціальне ─────────────────────────

export const friendships = sqliteTable(
  'friendships',
  {
    id: id(),
    requesterId: text('requester_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: text('addressee_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    status: text('status', { enum: FRIENDSHIP_STATUS }).notNull().default('PENDING'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('friendships_pair').on(t.requesterId, t.addresseeId), index('friendships_addressee_idx').on(t.addresseeId)],
);

/** Тижневі ліги: XP за тиждень. */
export const leaderboards = sqliteTable(
  'leaderboards',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    periodKey: text('period_key').notNull(),
    league: text('league').notNull().default('bronze'),
    xp: integer('xp').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.periodKey] }), index('leaderboards_period_xp_idx').on(t.periodKey, t.xp)],
);

/**
 * Итоги недельной лиги (2026-11-15): неделя подведена (захват строкой — повторный запуск cron ничего не делает).
 * `players` — сколько игроков было в таблице недели (с порогом входа).
 */
export const leagueWeeks = sqliteTable('league_weeks', {
  week: text('week').primaryKey(),
  settledAt: ts('settled_at').notNull(),
  players: integer('players').notNull().default(0),
});

/** Приз за место в неделе: Złotki начислены (ключ `league:<неделя>:<игрок>`), бот поздравил (`notified_at`), игрок видел окно (`seen_at`). */
export const leagueAwards = sqliteTable(
  'league_awards',
  {
    week: text('week').notNull(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    rank: integer('rank').notNull(),
    xp: integer('xp').notNull(),
    zlotki: integer('zlotki').notNull(),
    createdAt: ts('created_at').notNull(),
    notifiedAt: ts('notified_at'),
    seenAt: ts('seen_at'),
  },
  (t) => [primaryKey({ columns: [t.week, t.userId] }), index('league_awards_user_idx').on(t.userId, t.seenAt), index('league_awards_notify_idx').on(t.notifiedAt)],
);

// ───────────────────────── Монетизація ─────────────────────────

export const subscriptionPlans = sqliteTable('subscription_plans', {
  code: text('code').primaryKey(),
  months: integer('months').notNull(),
  priceStars: integer('price_stars').notNull(),
  /** true — щомісячна підписка Telegram Stars з автопродовженням. */
  recurring: bool('recurring').notNull().default(false),
  title: json<I18n>('title').notNull(),
  isActive: bool('is_active').notNull().default(true),
  order: integer('order').notNull().default(0),
  updatedAt: updatedAt(),
});

export const subscriptions = sqliteTable(
  'subscriptions',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    planCode: text('plan_code').notNull(),
    status: text('status', { enum: SUBSCRIPTION_STATUS }).notNull().default('ACTIVE'),
    startsAt: ts('starts_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
    isRecurring: bool('is_recurring').notNull().default(false),
    telegramChargeId: text('telegram_charge_id').unique(),
    cancelledAt: ts('cancelled_at'),
    grantedByAdminId: text('granted_by_admin_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('subscriptions_user_expires_idx').on(t.userId, t.expiresAt)],
);

/** Журнал платіжних подій. Унікальний charge id захищає від повторної обробки. */
export const paymentEvents = sqliteTable(
  'payment_events',
  {
    id: id(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    planCode: text('plan_code'),
    amount: integer('amount'),
    currency: text('currency'),
    chargeId: text('charge_id').unique(),
    payload: text('payload'),
    raw: json<unknown>('raw'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [index('payment_events_user_idx').on(t.userId, t.createdAt), index('payment_events_type_idx').on(t.type, t.createdAt), index('payment_events_payload_idx').on(t.payload)],
);

// ───────────────────────── AI ─────────────────────────

export const aiConversations = sqliteTable(
  'ai_conversations',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull().default('chat'),
    title: text('title'),
    messages: json<{ role: 'user' | 'assistant'; content: string; at: string }[]>('messages').notNull().default([]),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('ai_conv_user_updated_idx').on(t.userId, t.updatedAt)],
);

/** Лічильник AI-запитів за день (ліміти та контроль витрат). */
export const aiUsage = sqliteTable(
  'ai_usage',
  {
    userId: text('user_id').notNull(),
    day: text('day').notNull(),
    requests: integer('requests').notNull().default(0),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ───────────────────────── Адміністрування ─────────────────────────

export const adminUsers = sqliteTable('admin_users', {
  id: id(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: text('role', { enum: ADMIN_ROLE }).notNull().default('EDITOR'),
  isActive: bool('is_active').notNull().default(true),
  createdAt: createdAt(),
  lastLoginAt: ts('last_login_at'),
});

export const adminAuditLogs = sqliteTable(
  'admin_audit_logs',
  {
    id: id(),
    adminId: text('admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    details: json<unknown>('details'),
    createdAt: createdAt(),
  },
  // (entity, created_at) — очистка старых неудачных входов в cron читает только их, а не весь старый журнал (миграция 0028).
  (t) => [index('audit_created_idx').on(t.createdAt), index('audit_entity_created_idx').on(t.entity, t.createdAt)],
);

/** Налаштування гри, що редагуються в адмінці (нагороди, ліміти). */
export const gameConfig = sqliteTable('game_config', {
  key: text('key').primaryKey(),
  value: json<Record<string, unknown>>('value').notNull(),
  updatedAt: updatedAt(),
});

export const notificationCampaigns = sqliteTable('notification_campaigns', {
  id: id(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  message: json<Record<string, string>>('message').notNull(),
  status: text('status').notNull().default('DRAFT'),
  sentCount: integer('sent_count').notNull().default(0),
  /** Курсор розсилки: id останнього користувача, якому надіслано (розсилка частинами по cron). */
  cursor: text('cursor'),
  scheduledAt: ts('scheduled_at'),
  sentAt: ts('sent_at'),
  createdAt: createdAt(),
});

/** Файли, завантажені в адмінці (зображення, аудіо, Lottie). Рядок D1 вміщує до 2 МБ. */
export const uploads = sqliteTable('uploads', {
  name: text('name').primaryKey(),
  type: text('type').notNull(),
  data: blob('data', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
});

/** Кеш серверного синтезу польського мовлення: кожна фраза синтезується один раз. */
export const ttsCache = sqliteTable('tts_cache', {
  /** sha256(провайдер|голос|швидкість|текст) */
  key: text('key').primaryKey(),
  text: text('text').notNull(),
  voice: text('voice').notNull(),
  rate: text('rate').notNull(),
  mime: text('mime').notNull(),
  data: blob('data', { mode: 'buffer' }).notNull(),
  createdAt: createdAt(),
});

/**
 * Аудіобібліотека: облік заздалегідь створених MP3 у R2 (services/audio-library.ts). Сам файл — у R2 за `objectKey`,
 * тут — що це за текст, яким голосом і моделлю, скільки кредитів коштувало і чи файл готовий.
 * Один рядок на (текст за вимовою, голос): інший голос — інший рядок і інший файл, файли голосів не змішуються.
 */
/**
 * Очередь озвучки (2026-11-23, services/audio-jobs.ts): задание из админки озвучивается на сервере частями — cron каждую
 * минуту и tick, пока страница открыта; свёрнутое окно больше не останавливает генерацию.
 */
export const audioJobs = sqliteTable(
  'audio_jobs',
  {
    id: id(),
    title: text('title').notNull(),
    /** queued | running | done | stopped */
    status: text('status').notNull().default('queued'),
    /** admin | budget | auth — почему остановлено. */
    stopReason: text('stop_reason'),
    maxCredits: real('max_credits').notNull(),
    spent: real('spent').notNull().default(0),
    /** JSON ставок кредитов на символ по моделям (как в /audio/generate). */
    rates: json<Record<string, number>>('rates'),
    allowOtherVoice: bool('allow_other_voice').notNull().default(false),
    total: integer('total').notNull(),
    /** Счётчики фраз (миграция 0028): озвучено / не удалось и итоги по видам — без пересчёта всех фраз задания на каждом шаге (лимит чтения D1). */
    doneCount: integer('done_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    results: json<Record<string, number>>('results').notNull().default({}),
    lastError: text('last_error'),
    createdBy: text('created_by'),
    createdAt: createdAt(),
    updatedAt: createdAt('updated_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [index('audio_jobs_status_idx').on(t.status, t.createdAt)],
);

export const audioJobItems = sqliteTable(
  'audio_job_items',
  {
    jobId: text('job_id').notNull().references(() => audioJobs.id, { onDelete: 'cascade' }),
    unitId: text('unit_id').notNull(),
    text: text('text').notNull(),
    model: text('model').notNull(),
    /** pending | running | done | failed */
    status: text('status').notNull().default('pending'),
    /** generated | adopted | exists | failed — итог generateBatch. */
    result: text('result'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    claimedAt: ts('claimed_at'),
  },
  // Очередь — по (задание, статус, фраза): «следующие 10 ожидающих» читают ровно 10 строк индекса (миграция 0028).
  (t) => [primaryKey({ columns: [t.jobId, t.unitId] }), index('audio_job_items_queue_idx').on(t.jobId, t.status, t.unitId)],
);

export const audioAssets = sqliteTable(
  'audio_assets',
  {
    /** sha256(audioNorm(text)) + «:» + voice_id. */
    key: text('key').primaryKey(),
    unitId: text('unit_id').notNull(),
    text: text('text').notNull(),
    voiceId: text('voice_id').notNull(),
    modelId: text('model_id').notNull(),
    /** JSON налаштувань голосу ElevenLabs (stability, similarity_boost, speed) і формат файлу. */
    settings: text('settings').notNull(),
    version: text('version').notNull(),
    objectKey: text('object_key').notNull(),
    /** pending | generating | ready | failed */
    status: text('status').notNull().default('pending'),
    chars: integer('chars').notNull().default(0),
    /** Списані кредити ElevenLabs (0 — файл узято з наявного кешу без синтезу). */
    credits: real('credits').notNull().default(0),
    bytes: integer('bytes'),
    /** generated | adopted | uploaded — звідки файл. */
    source: text('source'),
    requestId: text('request_id'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    /** Захист від паралельної генерації того самого тексту: поки не минув, інший запит цей рядок не бере. */
    lockedUntil: integer('locked_until'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('audio_assets_unit_idx').on(t.unitId), index('audio_assets_status_idx').on(t.voiceId, t.status)],
);

/**
 * Тексти, яких клієнт попросив, а готового файлу в бібліотеці не знайшлося (режим бібліотеки синтез не викликає).
 * Звідси видно нові чи змінені тексти й те, що озвучувати не передбачено (відповіді ШІ-репетитора).
 */
/**
 * Журнал ошибок (2026-11-04, эксплуатация): падения сервера (500), ошибки Mini App у игроков и нарушения CSP (режим Report-Only).
 * Одна строка = одна ошибка за день: `id` = день + отпечаток (вид, сообщение, место), повтор увеличивает `count`. Хранится 30 дней (cron).
 * Админка показывает последние сутки (`/api/admin/dashboard` → appErrors). Без персональных данных: ни id игрока, ни initData, ни тела запроса.
 */
export const errorLog = sqliteTable(
  'error_log',
  {
    id: text('id').primaryKey(),
    day: text('day').notNull(),
    kind: text('kind', { enum: ['server', 'client', 'csp', 'job'] }).notNull(),
    message: text('message').notNull(),
    detail: text('detail'),
    path: text('path'),
    release: text('release'),
    count: integer('count').notNull().default(1),
    firstAt: integer('first_at').notNull(),
    lastAt: integer('last_at').notNull(),
  },
  (t) => [index('error_log_day_idx').on(t.day, t.lastAt)],
);

/**
 * Мониторинг скорости (1.0, этап 1.2; services/perf.ts): выборка запросов API и замеры приложения у игроков.
 * kind: api — запрос к Worker (route — метод и путь без id), client_start — запуск приложения (route: cold/warm), client_lesson — открытие урока.
 * Без персональных данных: ни id игрока, ни тел запросов. Хранится 14 дней.
 */
export const perfSamples = sqliteTable(
  'perf_samples',
  {
    id: integer('id').primaryKey(),
    at: integer('at').notNull(),
    kind: text('kind', { enum: ['api', 'client_start', 'client_lesson'] }).notNull(),
    route: text('route').notNull(),
    status: integer('status'),
    ms: integer('ms').notNull(),
    d1Ms: integer('d1_ms'),
    d1Calls: integer('d1_calls'),
  },
  (t) => [index('perf_samples_at_idx').on(t.at)],
);

export const audioMisses = sqliteTable('audio_misses', {
  unitId: text('unit_id').primaryKey(),
  text: text('text').notNull(),
  count: integer('count').notNull().default(1),
  lastAt: integer('last_at').notNull(),
});

/**
 * Стан доставки навчального нагадування.
 *  • PENDING — запис створено перед надсиланням, воркер тримає lease (`lease_until`);
 *  • SENT — Telegram прийняв повідомлення; FAILED — не доставлено (повтор до `NOTIFY_MAX_ATTEMPTS`, поки `next_attempt_at` задано);
 *  • BLOCKED — 403, користувач заблокував бота; SKIPPED — повтор уже не потрібен (інший день, згоду вимкнено, користувач вчився);
 *  • UNKNOWN — результат невідомий (тайм-аут або обрив після відправки, lease прострочено): автоматично не повторюється,
 *    щоб не надіслати двічі; LEGACY — рядки до міграції 0008 (записувалися перед надсиланням).
 */
export const NOTIFY_STATUS = ['PENDING', 'SENT', 'FAILED', 'BLOCKED', 'SKIPPED', 'UNKNOWN', 'LEGACY'] as const;

/**
 * Журнал навчальних нагадувань і ключ ідемпотентності: унікальний (user_id, kind, day) — одне нагадування на день користувача.
 * Рядок створює той воркер, чий INSERT виконався першим; решта паралельних запусків cron пропускає користувача.
 */
export const notificationLog = sqliteTable(
  'notification_log',
  {
    id: id(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    day: text('day').notNull(),
    createdAt: createdAt(),
    status: text('status', { enum: NOTIFY_STATUS }).notNull().default('LEGACY'),
    /** Сценарій тексту й картинки: lesson | streak | return. */
    template: text('template'),
    lang: text('lang'),
    /** Фактичний метод: sendPhoto або sendMessage (без картинки, якщо фото не пішло). */
    method: text('method'),
    attempts: integer('attempts').notNull().default(0),
    leaseUntil: ts('lease_until'),
    nextAttemptAt: ts('next_attempt_at'),
    sentAt: ts('sent_at'),
    telegramMessageId: integer('telegram_message_id'),
    error: text('error'),
    updatedAt: ts('updated_at'),
  },
  (t) => [uniqueIndex('notification_log_unique').on(t.userId, t.kind, t.day), index('notification_log_status_idx').on(t.status, t.nextAttemptAt)],
);

/** Оброблені update_id вебхука Telegram: повторна доставка того самого оновлення не відповідає вдруге. Старі рядки прибирає cron. */
export const telegramUpdates = sqliteTable(
  'telegram_updates',
  {
    updateId: integer('update_id').primaryKey(),
    createdAt: createdAt(),
  },
  // Очистка старых update_id по дате — по индексу, а не перебором всей таблицы (миграция 0028, лимит чтения D1).
  (t) => [index('telegram_updates_created_idx').on(t.createdAt)],
);

/**
 * Службовий стан сервера (ключ → JSON): секрет webhook і його покоління, версія налаштування бота в Telegram,
 * результат останньої перевірки webhook. Адмінка й API користувача цю таблицю не віддають.
 */
export const appState = sqliteTable('app_state', {
  key: text('key').primaryKey(),
  value: json<Record<string, unknown>>('value').notNull(),
  updatedAt: updatedAt(),
});

// ───────────────────────── Швидкі питання в боті (/quiz) ─────────────────────────

/**
 * Учасник швидких питань — за telegram_id: вікторина працює й до першого входу в Mini App (XP — лише з акаунтом).
 * day / day_count — ліміт на місцевий день, last_question_at — пауза між питаннями, recent — останні питання (без повторів).
 */
export const botQuizPlayers = sqliteTable('bot_quiz_players', {
  telegramId: integer('telegram_id').primaryKey(),
  pushEnabled: bool('push_enabled').notNull().default(true),
  /** Місцевий день і скільки питань за нього надіслано (захист від спаму, не обмеження навчання). */
  day: text('day'),
  dayCount: integer('day_count').notNull().default(0),
  lastQuestionAt: ts('last_question_at'),
  /** Місцевий день і скільки відповідей за нього отримали XP (не більше трьох). */
  rewardDay: text('reward_day'),
  rewardCount: integer('reward_count').notNull().default(0),
  answered: integer('answered').notNull().default(0),
  correct: integer('correct').notNull().default(0),
  /** Скільки запрошень поспіль користувач не відкрив: після двох запрошення зупиняються, доки він сам не відповість. */
  ignoredPushes: integer('ignored_pushes').notNull().default(0),
  recent: json<string[]>('recent').notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Хто писав боту в особистому чаті (/start, будь-яка команда, кнопка, відповідь на питання). Рядок users з'являється лише при
 * вході в Mini App, тож без цієї таблиці людина, яка натиснула /start і не відкрила застосунок, ніде не видна (адмінка
 * «Аудитория бота»). start_param — перший параметр /start (ref_…, quiz, screen_…): звідки прийшла людина.
 * blocked_at — бот заблоковано (my_chat_member: kicked); знімається, коли людина знову пише боту або розблоковує його.
 */
export const botContacts = sqliteTable(
  'bot_contacts',
  {
    telegramId: integer('telegram_id').primaryKey(),
    firstName: text('first_name').notNull().default(''),
    lastName: text('last_name'),
    username: text('username'),
    languageCode: text('language_code'),
    startParam: text('start_param'),
    lastCommand: text('last_command'),
    firstSeenAt: ts('first_seen_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull(),
    blockedAt: ts('blocked_at'),
  },
  (t) => [index('bot_contacts_first_seen_idx').on(t.firstSeenAt)],
);

/**
 * Источники трафика (2026-11-23, services/traffic.ts, админка «Источники»).
 * traffic_links — ссылки с метками, которые владелец ставит в TikTok, Instagram, рекламу, посты канала: код метки идёт в /start
 * бота (t.me/<бот>?start=<код>) или прямо в Mini App (startapp=<код>), канал задаёт сам владелец. cost — расход на ссылку в злотых
 * (по желанию), из него считается цена одного пришедшего.
 */
export const TRAFFIC_CHANNELS = ['tiktok', 'instagram', 'telegram', 'ads', 'youtube', 'invite', 'web', 'other', 'direct'] as const;
export const trafficLinks = sqliteTable('traffic_links', {
  id: id(),
  code: text('code').notNull().unique(),
  channel: text('channel', { enum: TRAFFIC_CHANNELS }).notNull(),
  title: text('title').notNull(),
  note: text('note'),
  cost: real('cost'),
  createdBy: text('created_by'),
  createdAt: createdAt(),
  archivedAt: ts('archived_at'),
});

/**
 * Первое касание человека (по Telegram id; гость вне Telegram — отрицательный id): где впервые увидели и с какой меткой.
 * Пишется при /start в боте, входе в Mini App и создании гостя; метка запоминается первая непустая (как bot_contacts.start_param),
 * а Mini App-метка (startapp) — тоже, чего раньше не было. Отдельная таблица: копии старых баз (migration-00xx.test.ts) входят в
 * приложение без неё — запись тогда просто пропускается.
 */
export const userSources = sqliteTable(
  'user_sources',
  {
    telegramId: integer('telegram_id').primaryKey(),
    param: text('param'),
    via: text('via', { enum: ['bot', 'app', 'web'] }).notNull(),
    firstSeenAt: ts('first_seen_at').notNull(),
    paramAt: ts('param_at'),
  },
  (t) => [index('user_sources_first_seen_idx').on(t.firstSeenAt), index('user_sources_param_idx').on(t.param)],
);

/**
 * Разрешение боту писать игроку: Telegram присылает allows_write_to_pm при каждом входе в Mini App. Отдельная таблица, а не колонка users:
 * запись нужна только тем, кто разрешил, и копии данных старых миграций (migration-00xx.test.ts) входят в приложение на старой схеме.
 */
export const botWriteAccess = sqliteTable('bot_write_access', {
  telegramId: integer('telegram_id').primaryKey(),
  allowedAt: ts('allowed_at').notNull(),
});

export const SUPPORT_STATUS = ['AWAITING', 'OPEN', 'DONE'] as const;

/**
 * Звернення в підтримку з бота (/paysupport — вимога Telegram для оплат у Stars). AWAITING — людина відкрила підтримку,
 * наступне її повідомлення стає текстом звернення (OPEN); відповідь з адмінки надсилається в бот і закриває звернення (DONE).
 */
export const supportRequests = sqliteTable(
  'support_requests',
  {
    id: id(),
    telegramId: integer('telegram_id').notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    topic: text('topic').notNull().default('payment'),
    text: text('text'),
    status: text('status', { enum: SUPPORT_STATUS }).notNull().default('AWAITING'),
    reply: text('reply'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('support_requests_tg_status_idx').on(t.telegramId, t.status), index('support_requests_status_idx').on(t.status, t.createdAt)],
);

export const REPORT_REASONS = ['name', 'photo', 'other'] as const;
export const REPORT_STATUS = ['OPEN', 'DONE'] as const;

/**
 * Жалобы игроков друг на друга (имя в рейтинге и у друзей, фото). Нужны Google Play: приложение, где игроки видят чужие имена, обязано
 * давать пожаловаться прямо в приложении. Одна жалоба от игрока на игрока; разбирает админка («Жалобы»).
 */
export const playerReports = sqliteTable(
  'player_reports',
  {
    id: id(),
    reporterId: text('reporter_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    reportedId: text('reported_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason', { enum: REPORT_REASONS }).notNull(),
    status: text('status', { enum: REPORT_STATUS }).notNull().default('OPEN'),
    createdAt: createdAt(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [uniqueIndex('player_reports_pair_uq').on(t.reporterId, t.reportedId), index('player_reports_status_idx').on(t.status, t.createdAt), index('player_reports_reported_idx').on(t.reportedId)],
);

export const EXERCISE_REPORT_REASONS = ['answer_rejected', 'answer_accepted', 'polish_error', 'translation_error', 'unclear', 'too_easy', 'audio', 'other'] as const;
export const EXERCISE_REPORT_STATUS = ['NEW', 'REVIEW', 'FIXED', 'REJECTED'] as const;
export const EXERCISE_REPORT_SOURCES = ['lesson', 'practice', 'exam', 'placement', 'mission'] as const;

/**
 * «Сообщить об ошибке в задании» (2026-11-14): игрок жалуется на задание урока, повторения, экзамена, входного теста или миссии.
 * Цель жалобы (`target`) — само задание (`exercise:<id>`, `item:<ключ>` для сгенерированных, `mission:<id шага>`), одна жалоба игрока на одно
 * задание; жалобы разных игроков складываются в одну строку админки. Снимок задания и последний ответ сервер сохраняет сам.
 */
export const exerciseReports = sqliteTable(
  'exercise_reports',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    target: text('target').notNull(),
    source: text('source', { enum: EXERCISE_REPORT_SOURCES }).notNull(),
    exerciseId: text('exercise_id'),
    lessonSlug: text('lesson_slug'),
    itemType: text('item_type'),
    reason: text('reason', { enum: EXERCISE_REPORT_REASONS }).notNull(),
    comment: text('comment'),
    answer: json<unknown>('answer'),
    snapshot: json<unknown>('snapshot'),
    uiLang: text('ui_lang'),
    status: text('status', { enum: EXERCISE_REPORT_STATUS }).notNull().default('NEW'),
    adminNote: text('admin_note'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at'),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [
    uniqueIndex('exercise_reports_user_target_uq').on(t.userId, t.target),
    index('exercise_reports_status_idx').on(t.status, t.createdAt),
    index('exercise_reports_target_idx').on(t.target),
  ],
);

export const QUIZ_ROUND_STATUS = ['OPEN', 'ANSWERED'] as const;

/** Одне надіслане питання: порядок варіантів, відповідь і нагорода. Відповідь приймається один раз (OPEN → ANSWERED). */
export const botQuizRounds = sqliteTable(
  'bot_quiz_rounds',
  {
    id: id(),
    telegramId: integer('telegram_id').notNull(),
    chatId: integer('chat_id').notNull(),
    messageId: integer('message_id'),
    questionId: text('question_id').notNull(),
    /** Індекси варіантів у порядку показу (A, B, C, D). */
    optionOrder: json<number[]>('option_order').notNull(),
    lang: text('lang').notNull(),
    /** command | push | next */
    source: text('source').notNull(),
    status: text('status', { enum: QUIZ_ROUND_STATUS }).notNull().default('OPEN'),
    hasPhoto: bool('has_photo').notNull().default(false),
    chosen: integer('chosen'),
    correct: bool('correct'),
    onTime: bool('on_time'),
    xp: integer('xp').notNull().default(0),
    sentAt: ts('sent_at').notNull(),
    answeredAt: ts('answered_at'),
  },
  // sent_at — очистка старых раундов в cron по индексу, а не перебором (миграция 0028, лимит чтения D1).
  (t) => [index('bot_quiz_rounds_tg_idx').on(t.telegramId, t.sentAt), index('bot_quiz_rounds_sent_idx').on(t.sentAt)],
);

/**
 * Первый урок прямо в чате (2026-12-21, docs/CHAT_LESSON_RU.md): одно прохождение сценки-разговора. Ключ — Telegram ID: новичок
 * учится до того, как у него появится аккаунт. step 0 — вступление, 1…5 — ходы; phase — ждём ответа (ASK), показан итог хода
 * (SHOWN), конец (DONE). xp — начислено за сцену: у новичка 0, пока не войдёт в приложение (`grantLessonXp` при знакомстве).
 */
export const LESSON_PHASES = ['INTRO', 'ASK', 'SHOWN', 'DONE'] as const;
/** pts: 3 — с первого раза, 2 — со второго, 0 — ответ показан. pick — выбранная реплика развилки. */
export type ChatLessonAnswer = { q: string; pts: number; pick?: number };
/** Набранное в текущем ходе: номера плиток или цифры; tries — сколько раз уже сказано неверно, kept — сколько плиток тогда осталось. */
export type ChatLessonDraft = { line: number[]; tries: number; kept?: number };
export const botLessons = sqliteTable(
  'bot_lessons',
  {
    id: id(),
    telegramId: integer('telegram_id').notNull(),
    chatId: integer('chat_id').notNull(),
    scene: text('scene').notNull(),
    level: text('level').notNull(),
    lang: text('lang').notNull(),
    /** start | more — первая сценка или «Ещё сценка». */
    source: text('source').notNull(),
    step: integer('step').notNull().default(0),
    phase: text('phase', { enum: LESSON_PHASES }).notNull().default('INTRO'),
    /** Порядок плиток или реплик на экране. */
    optionOrder: json<number[]>('option_order'),
    draft: json<ChatLessonDraft>('draft'),
    answers: json<ChatLessonAnswer[]>('answers').notNull(),
    score: integer('score').notNull().default(0),
    /** Чем ушёл ход: photo | voice | text — от этого зависит, подпись править или текст. */
    media: text('media'),
    /** Номер изменения: быстрые нажатия приходят параллельно, каждое пишет только поверх того, что прочитало. */
    rev: integer('rev').notNull().default(0),
    xp: integer('xp').notNull().default(0),
    startedAt: ts('started_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
    finishedAt: ts('finished_at'),
  },
  (t) => [index('bot_lessons_tg_idx').on(t.telegramId, t.startedAt), index('bot_lessons_started_idx').on(t.startedAt)],
);

// ───────────────────────── Вопрос дня (рассылка раз в день) ─────────────────────────

export const DAILY_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export const DAILY_STATUS = ['PENDING', 'SENT', 'BLOCKED', 'NO_CHAT', 'FAILED', 'UNKNOWN'] as const;

/** План публикаций: на день (по Варшаве) и уровень — вопрос и картинка; skipped — в этот день рассылки нет. edited_by — кто поменял в админке. */
export const dailyQuizPlan = sqliteTable(
  'daily_quiz_plan',
  {
    day: text('day').notNull(),
    level: text('level', { enum: DAILY_LEVELS }).notNull(),
    questionId: text('question_id').notNull(),
    image: text('image').notNull(),
    skipped: bool('skipped').notNull().default(false),
    editedBy: text('edited_by'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.day, t.level] })],
);

/**
 * Отправка вопроса дня человеку: ключ (день, telegram_id) — не больше одного вопроса в день (захват INSERT … ON CONFLICT DO NOTHING).
 * Доставка (status), ответ (answered_at, chosen — индекс варианта в банке, correct) — для отчёта в админке; раунд — bot_quiz_rounds.
 */
export const dailyQuizSends = sqliteTable(
  'daily_quiz_sends',
  {
    day: text('day').notNull(),
    telegramId: integer('telegram_id').notNull(),
    userId: text('user_id'),
    level: text('level', { enum: DAILY_LEVELS }).notNull(),
    lang: text('lang').notNull(),
    questionId: text('question_id').notNull(),
    status: text('status', { enum: DAILY_STATUS }).notNull().default('PENDING'),
    roundId: text('round_id'),
    error: text('error'),
    leaseUntil: ts('lease_until'),
    sentAt: ts('sent_at'),
    answeredAt: ts('answered_at'),
    chosen: integer('chosen'),
    correct: bool('correct'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.telegramId] }),
    index('daily_quiz_sends_level_idx').on(t.day, t.level, t.status),
    index('daily_quiz_sends_round_idx').on(t.roundId),
    index('daily_quiz_sends_tg_idx').on(t.telegramId, t.day),
  ],
);

/** Выключатель вопроса из админки (база вопросов — в коде): выключенный не попадает ни в план, ни в /quiz. */
export const dailyQuizQuestions = sqliteTable('daily_quiz_questions', {
  questionId: text('question_id').primaryKey(),
  disabled: bool('disabled').notNull().default(false),
  updatedBy: text('updated_by'),
  updatedAt: updatedAt(),
});

/**
 * Счётчики человека по вопросу дня (по Telegram ID — и для тех, у кого нет аккаунта): ignored — сколько вопросов подряд без ответа
 * (после трёх пауза), last_sent_at — последняя отправка, no_chat_at — Telegram отказал «нет чата с ботом», streak — дней подряд с ответом.
 * Отдельная таблица, а не столбцы bot_quiz_players: миграция только добавляет таблицы, прежние не меняются.
 */
export const dailyQuizPeople = sqliteTable('daily_quiz_people', {
  telegramId: integer('telegram_id').primaryKey(),
  ignored: integer('ignored').notNull().default(0),
  lastSentAt: ts('last_sent_at'),
  noChatAt: ts('no_chat_at'),
  streak: integer('streak').notNull().default(0),
  streakDay: text('streak_day'),
  /**
   * Последнее сообщение бота, о котором человек не просил: вопрос дня, карточка, напоминание о занятии, приглашение к быстрому
   * вопросу (решение владельца 10.12: не чаще раза в 3 дня, `bot/cadence.ts`).
   */
  lastPushAt: ts('last_push_at'),
  /** Сообщений бота подряд без отклика (включая последнее): лестница тишины `bot/cadence.ts` (10.12). */
  pushIgnored: integer('push_ignored').notNull().default(0),
  /** Что пришло последним: daily, card, reminder, invite, campaign (журнал блокировок bot_blocks). */
  lastPushKind: text('last_push_kind'),
  updatedAt: updatedAt(),
});

/**
 * Журнал блокировок бота (10.12, «почему блокируют бота»): событие my_chat_member «kicked» — строка со снимком того, что бот
 * прислал последним и сколько сообщений подряд человек не откликался. Админка «Обзор» → «Почему блокируют бота».
 */
export const botBlocks = sqliteTable(
  'bot_blocks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    telegramId: integer('telegram_id').notNull(),
    blockedAt: ts('blocked_at').notNull(),
    /** Последнее сообщение бота без просьбы человека; null — бот сам ему ещё не писал. */
    lastPushKind: text('last_push_kind'),
    lastPushAt: ts('last_push_at'),
    pushIgnored: integer('push_ignored').notNull().default(0),
    /** Открывал ли приложение (есть аккаунт). */
    inApp: bool('in_app').notNull().default(false),
    /** Когда впервые написал боту (bot_contacts.first_seen_at): блок через минуту после «Старт» и через месяц — разные истории. */
    botSince: ts('bot_since'),
  },
  (t) => [index('bot_blocks_blocked_at_idx').on(t.blockedAt)],
);

// ───────────────────────── Вовлечённость: карточки бота (2026-11-24) ─────────────────────────
// docs/specs/2026-11-24-engagement-design.md: карточка (новичок, возвращение, миссия недели) приходит в слот вопроса дня
// вместо него — одно сообщение в день.

// 'start' (2026-11-25) — нажал «Старт» в боте, в игру не заходил. Колонка kind — текст без ограничения в базе: миграция не нужна.
/** channel — разовое приглашение в канал с уроками (2026-12-14, docs/CHANNEL_MISSION_RU.md). */
export const ENGAGE_KINDS = ['newcomer', 'comeback', 'mission', 'start', 'channel'] as const;
export type EngageKind = (typeof ENGAGE_KINDS)[number];

/** Отправка карточки: одна на человека в день (захват строки, как у вопроса дня); opened_at — нажали кнопку карточки. */
export const engageSends = sqliteTable(
  'engage_sends',
  {
    day: text('day').notNull(),
    telegramId: integer('telegram_id').notNull(),
    userId: text('user_id'),
    kind: text('kind', { enum: ENGAGE_KINDS }).notNull(),
    variant: text('variant'),
    lang: text('lang').notNull(),
    status: text('status', { enum: DAILY_STATUS }).notNull().default('PENDING'),
    leaseUntil: ts('lease_until'),
    sentAt: ts('sent_at'),
    openedAt: ts('opened_at'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.telegramId] }),
    index('engage_sends_tg_idx').on(t.telegramId, t.day),
    index('engage_sends_kind_day_idx').on(t.kind, t.day),
  ],
);

/** «🔕 Не присылать такие сообщения» под карточкой (по Telegram ID): opted_out_at — выключил, null — включил обратно. */
export const engagePeople = sqliteTable('engage_people', {
  telegramId: integer('telegram_id').primaryKey(),
  optedOutAt: ts('opted_out_at'),
  /** Приглашение в канал больше не нужно: карточка ушла (или попытка закончилась ошибкой) либо человек уже в канале. Разово. */
  channelAt: ts('channel_at'),
  updatedAt: updatedAt(),
});

/** Разовые отметки игрока на сервере (например, «тур по вкладкам пройден»): одна строка на ключ. */
export const userFlags = sqliteTable(
  'user_flags',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    at: createdAt('at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

// ───────────────────────── Місії «Польська в житті» ─────────────────────────

/** Проходження місії. Відповіді перевіряє сервер; version захищає від паралельних запитів. */
export const missionRuns = sqliteTable(
  'mission_runs',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    missionSlug: text('mission_slug').notNull(),
    step: integer('step').notNull().default(0),
    /** Помилки та підказки за все проходження. */
    mistakes: integer('mistakes').notNull().default(0),
    hints: integer('hints').notNull().default(0),
    /** Поточний крок уже мав помилку чи підказку (тоді він не «з першої спроби»). */
    stepFailed: bool('step_failed').notNull().default(false),
    status: text('status', { enum: SESSION_STATUS }).notNull().default('ACTIVE'),
    version: integer('version').notNull().default(0),
    startedAt: createdAt('started_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [index('mission_runs_user_idx').on(t.userId, t.missionSlug, t.status)],
);

/** Підсумок місій користувача: скільки разів пройдено, скільки — без помилок і підказок. */
export const userMissions = sqliteTable(
  'user_missions',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    missionSlug: text('mission_slug').notNull(),
    completions: integer('completions').notNull().default(0),
    flawless: integer('flawless').notNull().default(0),
    bestMistakes: integer('best_mistakes').notNull().default(0),
    firstCompletedAt: ts('first_completed_at'),
    lastCompletedAt: ts('last_completed_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.missionSlug] })],
);

/** Розв'язані кроки місій («ситуації») — для досягнень на кшталт «5 різних ситуацій у транспорті». */
export const userMissionSteps = sqliteTable(
  'user_mission_steps',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** slug місії:id кроку */
    stepKey: text('step_key').notNull(),
    firstTry: bool('first_try').notNull().default(false),
    solvedAt: createdAt('solved_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.stepKey] })],
);

// ───────────────────────── Зв'язки (для db.query) ─────────────────────────

export const usersRelations = relations(users, ({ one, many }) => ({
  settings: one(userSettings, { fields: [users.id], references: [userSettings.userId] }),
  profile: one(userProfiles, { fields: [users.id], references: [userProfiles.userId] }),
  progress: one(playerProgress, { fields: [users.id], references: [playerProgress.userId] }),
  wallet: one(gameWallets, { fields: [users.id], references: [gameWallets.userId] }),
  subscriptions: many(subscriptions),
  payments: many(paymentEvents),
  cities: many(userCities),
  sessions: many(learningSessions),
  xpEvents: many(xpEvents),
  transactions: many(walletTransactions),
  achievements: many(userAchievements),
}));
export const userSettingsRelations = relations(userSettings, ({ one }) => ({ user: one(users, { fields: [userSettings.userId], references: [users.id] }) }));
export const userProfilesRelations = relations(userProfiles, ({ one }) => ({ user: one(users, { fields: [userProfiles.userId], references: [users.id] }) }));
export const playerProgressRelations = relations(playerProgress, ({ one }) => ({
  user: one(users, { fields: [playerProgress.userId], references: [users.id] }),
  currentCity: one(cities, { fields: [playerProgress.currentCityId], references: [cities.id] }),
}));
export const gameWalletsRelations = relations(gameWallets, ({ one }) => ({ user: one(users, { fields: [gameWallets.userId], references: [users.id] }) }));
export const citiesRelations = relations(cities, ({ many }) => ({ routes: many(cityRoutes) }));
export const cityRoutesRelations = relations(cityRoutes, ({ one, many }) => ({
  city: one(cities, { fields: [cityRoutes.cityId], references: [cities.id] }),
  lessons: many(lessons),
}));
export const lessonsRelations = relations(lessons, ({ one, many }) => ({
  route: one(cityRoutes, { fields: [lessons.routeId], references: [cityRoutes.id] }),
  exercises: many(exercises),
  words: many(lessonWords),
}));
export const exercisesRelations = relations(exercises, ({ one }) => ({ lesson: one(lessons, { fields: [exercises.lessonId], references: [lessons.id] }) }));
export const lessonWordsRelations = relations(lessonWords, ({ one }) => ({
  lesson: one(lessons, { fields: [lessonWords.lessonId], references: [lessons.id] }),
  entry: one(vocabularyEntries, { fields: [lessonWords.entryId], references: [vocabularyEntries.id] }),
}));
export const userCitiesRelations = relations(userCities, ({ one }) => ({
  user: one(users, { fields: [userCities.userId], references: [users.id] }),
  city: one(cities, { fields: [userCities.cityId], references: [cities.id] }),
}));
export const learningSessionsRelations = relations(learningSessions, ({ one }) => ({
  user: one(users, { fields: [learningSessions.userId], references: [users.id] }),
  lesson: one(lessons, { fields: [learningSessions.lessonId], references: [lessons.id] }),
}));
export const questsRelations = relations(quests, ({ many }) => ({ steps: many(questSteps) }));
export const questStepsRelations = relations(questSteps, ({ one }) => ({ quest: one(quests, { fields: [questSteps.questId], references: [quests.id] }) }));
export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({ user: one(users, { fields: [subscriptions.userId], references: [users.id] }) }));
export const paymentEventsRelations = relations(paymentEvents, ({ one }) => ({ user: one(users, { fields: [paymentEvents.userId], references: [users.id] }) }));
export const xpEventsRelations = relations(xpEvents, ({ one }) => ({ user: one(users, { fields: [xpEvents.userId], references: [users.id] }) }));
export const walletTransactionsRelations = relations(walletTransactions, ({ one }) => ({ user: one(users, { fields: [walletTransactions.userId], references: [users.id] }) }));
export const userAchievementsRelations = relations(userAchievements, ({ one }) => ({
  user: one(users, { fields: [userAchievements.userId], references: [users.id] }),
  achievement: one(achievements, { fields: [userAchievements.achievementId], references: [achievements.id] }),
}));
export const adminAuditLogsRelations = relations(adminAuditLogs, ({ one }) => ({ admin: one(adminUsers, { fields: [adminAuditLogs.adminId], references: [adminUsers.id] }) }));

/**
 * Постійні добові лічильники платних звернень користувача (розпізнавання мовлення, синтез без кешу).
 * Обмеження в пам'яті ізоляту Worker (rateLimit) — лише від сплесків: ізолятів багато, і вони перезапускаються.
 */
export const usageCounters = sqliteTable(
  'usage_counters',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['stt', 'tts'] }).notNull(),
    /** Доба UTC, YYYY-MM-DD. */
    day: text('day').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.day] }), index('usage_counters_day_idx').on(t.day)],
);

/**
 * Платний синтез озвучки на весь проєкт за добу UTC (символи, що пішли провайдеру; кеш не рахується).
 *  • user — синтез на запит гравця (/api/tts): обмежений TTS_GLOBAL_DAILY_CHARS, понад нього — голос пристрою;
 *  • admin — прогрів і порівняння голосів в адмінці: лише облік (кожен запуск власник підтверджує з оцінкою ціни).
 * Захищає гроші, коли квот на користувача замало: багато акаунтів × usage_counters.tts.
 */
export const ttsSpend = sqliteTable(
  'tts_spend',
  {
    day: text('day').notNull(),
    kind: text('kind', { enum: ['user', 'admin'] }).notNull(),
    chars: integer('chars').notNull().default(0),
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.kind] })],
);

/**
 * Вход вне Telegram (Android-приложение, веб): ключ устройства. Аккаунт без Telegram — «гость»: `users.telegram_id` отрицательный (настоящие id Telegram положительные,
 * ограничения NOT NULL / UNIQUE остаются прежними). В базе только sha-256 ключа; сам ключ — в хранилище устройства. Подробнее — services/standalone-auth.ts.
 */
export const deviceCredentials = sqliteTable(
  'device_credentials',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    keyHash: text('key_hash').notNull().unique(),
    platform: text('platform').notNull().default('web'),
    createdAt: createdAt(),
    lastUsedAt: createdAt('last_used_at'),
  },
  (t) => [index('device_credentials_user_idx').on(t.userId)],
);

/** Одноразовые коды переноса: «войти на другом устройстве как этот игрок». Живут 10 минут; в базе только sha-256 кода. */
export const linkCodes = sqliteTable(
  'link_codes',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull().unique(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('link_codes_user_idx').on(t.userId, t.expiresAt)],
);

// ───────────────────────── Автопостинг в канал @polskigoo (1.0, этап 4) ─────────────────────────

/** Слоты дня в канале: утренний тест, пост, вечерний тест (время — в настройках, app_state «channel»). */
export const CHANNEL_SLOTS = ['test1', 'post', 'test2'] as const;
/**
 * planned — ждёт одобрения; approved — одобрен, выйдет в своё время; published — вышел; skipped — владелец пропустил;
 * missed — не одобрен к своему времени (его можно перенести: channel/move.ts); failed — Telegram не принял (ошибка в error). skipped/missed/failed возвращают пост в запас.
 */
export const CHANNEL_STATUSES = ['planned', 'approved', 'published', 'skipped', 'missed', 'failed'] as const;

/** Правка поста владельцем поверх запаса (или свой пост целиком): только поля своего вида. */
export type ChannelEdit = { question?: string; options?: string[]; explanation?: string; html?: string; image?: string; kind?: 'test' | 'post' };

/**
 * План канала: ключ (день по Варшаве, слот). item_id — id из запаса (src/channel/bank) или «own-…» для своего поста (содержимое в edit).
 * preview_* — карточка предпросмотра у владельца в боте; channel_message_id — сообщение в канале.
 */
export const channelPosts = sqliteTable(
  'channel_posts',
  {
    day: text('day').notNull(),
    slot: text('slot', { enum: CHANNEL_SLOTS }).notNull(),
    itemId: text('item_id').notNull(),
    status: text('status', { enum: CHANNEL_STATUSES }).notNull().default('planned'),
    edit: json<ChannelEdit>('edit'),
    previewChatId: integer('preview_chat_id'),
    previewMessageId: integer('preview_message_id'),
    remindedAt: integer('reminded_at', { mode: 'timestamp_ms' }),
    /** Пост перенесён владельцем: выходит в этот момент, а не во время своего слота (2026-12-26). null — обычное время слота. */
    publishAt: integer('publish_at', { mode: 'timestamp_ms' }),
    channelMessageId: integer('channel_message_id'),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    error: text('error'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.day, t.slot] }), index('channel_posts_item_idx').on(t.itemId), index('channel_posts_publish_at_idx').on(t.publishAt)],
);

// ───────────────────────── Слово в любом чате: inline-режим @бота (2026-12-19) ─────────────────────────

/** query — запрос в inline-режиме (непустой); pick — человек отправил карточку (нужен /setinlinefeedback в BotFather). */
export const INLINE_KINDS = ['query', 'pick'] as const;

/**
 * Счётчики inline-режима по дням (Варшава): word — код слова (inlineCode) для pick, «» для query.
 * Сколько людей пришло по карточкам — в «Источниках» (метка inline), здесь не дублируется.
 */
export const botInlineStats = sqliteTable(
  'bot_inline_stats',
  {
    day: text('day').notNull(),
    kind: text('kind', { enum: INLINE_KINDS }).notNull(),
    word: text('word').notNull().default(''),
    n: integer('n').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.kind, t.word] })],
);
