import type { Cefr, CheckResult, I18n, StudyLevel, UiLang } from '@polski-go/shared';

/** `home` — обране житло домика (assetKey `housing-…`; за замовчуванням безкоштовна кімната). */
export type Outfit = {
  wear: Partial<Record<string, string>>; house: string[]; home: string;
  /** Рождественский костюм уже забран (хоть раз надет): значок подарка на главной скрыт. Может отсутствовать у старого сервера. */
  giftTaken?: boolean;
};

export type Me = {
  id: string;
  firstName: string;
  username: string | null;
  photoUrl: string | null;
  referralCode: string;
  onboarded: boolean;
  /** Гостевой аккаунт (вход вне Telegram без кода из Telegram). Может отсутствовать, если сервер старше клиента. */
  guest?: boolean;
  /** Подписка на канал @polskigoo подтверждена ботом: миссия канала открыта, рекламу канала не показываем. */
  channelJoined?: boolean;
  /** Вход вне Telegram включён на сервере (код переноса можно получить). */
  standaloneAuth?: boolean;
  /** Вопрос дня в боте: присылать ли (null — гость, у него нет бота; поле может отсутствовать у старого сервера). */
  dailyQuiz?: boolean | null;
  createdAt: string;
  settings: {
    uiLanguage: UiLang;
    theme: 'auto' | 'light' | 'dark';
    timezone: string;
    learningGoal: string | null;
    dailyGoalMinutes: number;
    reminderHour: number | null;
    notificationsEnabled: boolean;
    soundEnabled: boolean;
    reducedMotion: boolean;
    /** Може бути відсутнім, якщо сервер старіший за клієнт. */
    pronHint?: 'simple' | 'ipa' | 'off';
    publicProfile: boolean;
    showInLeaderboard: boolean;
  };
  profile: { displayName: string | null; beaverName: string; bio: string | null; selfLevel: Cefr | null; placementLevel: Cefr | null };
  progress: {
    xpTotal: number;
    level: number;
    levelXp: number;
    levelXpNeeded: number;
    languageLevel: Cefr;
    streak: number;
    streakBest: number;
    activeToday: boolean;
    lessonsCompleted: number;
    perfectLessons: number;
    wordsLearned: number;
    currentCity: { id: string; slug: string; namePl: string; name: I18n; emoji: string } | null;
    /** Заморозки серии за Złotki (0–2) и предложение восстановить серию (2026-11-16). Могут отсутствовать у старого сервера. */
    streakFreezes?: number;
    /** Уровень заданий (2026-11-16): A2/B1/B2 — трудные версии уроков, null — обычные. */
    studyLevel?: StudyLevel | null;
    streakRepair?: { streak: number; price: number } | null;
  };
  today: { xp: number; goalXp: number; lessons: number; seconds: number };
  zlotki: number;
  premium: {
    active: boolean; expiresAt?: string; planCode?: string; recurring?: boolean; cancelled?: boolean;
    /** Щит серії: готовий чи вже спрацював цього тижня (usedOn) і коли знову готовий (readyOn). */
    shield?: { ready: boolean; usedOn: string | null; readyOn: string | null };
    /** Подарунок цього місяця ще не забрано. */
    giftReady?: boolean;
  };
  outfit: Outfit;
  counters: { dueReviews: number; mistakes: number; unseenAchievements: number };
  /** Итоги недели лиги: непросмотренная награда (окно на главной), иначе null. */
  leagueAward?: { week: string; rank: number; xp: number; zlotki: number } | null;
  /** Брошенный урок, который можно продолжить (2026-11-24): «Продолжить · осталось N». */
  activeLesson?: { lessonId: string; done: number; total: number } | null;
  /** Подарок за возвращение после 7+ дней без занятий (2026-11-24). */
  comeback?: { gift: number } | null;
  /** Тур по вкладкам пройден (2026-11-24). */
  tourDone?: boolean;
  /** Новый входной тест (2026-11-16): пройден ли он и какой уровень показал. */
  levelTest?: { done: boolean; placementLevel: Cefr | null };
  /** configured — ШІ-співрозмовник підключений на сервері (є ключ); інакше його входи в застосунку приховано. */
  /** Може бути відсутнім, якщо сервер старіший за клієнт. */
  rewards?: { exerciseXp: number };
  /** server — серверна польська озвучка доступна. */
  /** Озвучка — лише готові MP3 бібліотеки: base — /api/audio/<відбиток>/ (null — озвучки ще немає). */
  audio?: { server: boolean; library?: boolean; provider?: string | null; voice?: string | null; fingerprint?: string | null; base?: string | null; generation?: string };
};

export type LessonState = 'locked' | 'available' | 'completed';
export type JourneyLesson = {
  id: string;
  slug: string;
  kind: 'LESSON' | 'BOSS';
  title: I18n;
  topic: I18n;
  cefr: Cefr;
  difficulty: number;
  isPremium: boolean;
  exerciseCount: number;
  state: LessonState;
  stars: number;
  bestScore: number;
};
export type JourneyCity = {
  id: string;
  slug: string;
  order: number;
  namePl: string;
  name: I18n;
  theme: I18n;
  description: I18n;
  cefr: Cefr;
  mapX: number;
  mapY: number;
  emoji: string;
  color: string;
  hasContent: boolean;
  unlocked: boolean;
  completed: boolean;
  perfect: boolean;
  bossAvailable: boolean;
  lessonsTotal: number;
  lessonsDone: number;
  progress: number;
  /** chest — скриня теми (null — тема без звичайних уроків; відсутня — сервер старіший за клієнт). */
  routes: { id: string; slug: string; title: I18n; description: I18n; icon: string; lessons: JourneyLesson[]; chest?: { state: 'locked' | 'ready' | 'opened'; xp: number; zlotki: number } | null }[];
};
export type Journey = { cities: JourneyCity[]; currentCityId: string | null; nextLesson: JourneyLesson | null };

export type PublicItem = { key: string; type: string; skill: string; data: Record<string, unknown>; explanation?: I18n };

export type SessionStart = {
  sessionId: string;
  mode: string;
  lesson: null | { id: string; slug: string; kind: string; title: I18n; topic: I18n; explanation: I18n; examples: { pl: string; tr: I18n }[]; cefr: Cefr; variant?: Cefr | null };
  words: { id: string; pl: string; translations: I18n; pronunciation: string | null; emoji: string | null; audioUrl: string | null }[];
  items: PublicItem[];
  /** Де урок на карті: місто, локація, номер уроку в локації. */
  place?: null | { citySlug: string; cityName: string; color: string; routeSlug: string; routeTitle: I18n; routeIcon: string; index: number; count: number };
  timeLimitSec: number | null;
  /** Незавершений урок: уже виконані завдання. */
  resume?: { done: string[] } | null;
};

/** stop — входной тест закончен: блок не сдан, дальше слишком сложно (2026-11-16). */
export type AnswerResult = CheckResult & { explanation: I18n | null; retry: boolean; answered: number; total: number; stop?: boolean };

export type FinishResult = {
  mode: string;
  passed: boolean;
  perfect: boolean;
  correct: number;
  total: number;
  accuracy: number;
  mistakes: { key: string; type: string; skill: string }[];
  xp: number;
  zlotki: number;
  levelUp: number | null;
  streak: number;
  streakIncreased: boolean;
  /** Первый в жизни пройденный урок (2026-11-24): итог «Первая победа!». */
  firstWin?: boolean;
  newWords: { id: string; pl: string; translations: I18n }[];
  cityCompleted: null | { cityId: string; nextCity: null | { id: string; slug: string; name: I18n; namePl: string; emoji: string; hasLessons: boolean }; rewards: { slug: string; name: I18n; slot: string }[]; zlotki?: number };
  levelConfirmed: Cefr | null;
  /** Входной тест (2026-11-16): уровень A0…B2 и уровень заданий (A2+ — трудные версии уроков). */
  placement: null | { level: Cefr; studyLevel?: StudyLevel | null; unlocked: string[]; cities?: string[] };
  /** Автоподстройка уровня заданий после урока. */
  studyLevelChange?: null | { from: StudyLevel | null; to: StudyLevel | null; dir: 'up' | 'down' };
  questsCompleted: { id: string; title: I18n; icon: string }[];
  achievements: { slug: string; title: I18n; description?: I18n; icon: string; zlotki: number; level?: number; maxLevel?: number }[];
  durationSec: number;
};

export type Quest = {
  id: string | null;
  slug: string;
  kind: 'DAILY' | 'WEEKLY' | 'STORY';
  title: I18n;
  description: I18n;
  icon: string;
  progress: number;
  target: number;
  status: 'NEW' | 'ACTIVE' | 'COMPLETED' | 'CLAIMED';
  xp: number;
  zlotki: number;
  available?: boolean;
  stage?: number;
  stages?: number;
};

export type ShopItem = {
  id: string;
  slug: string;
  slot: string;
  name: I18n;
  assetKey: string;
  price: number;
  rarity: string;
  isPremium: boolean;
  rewardOnly: boolean;
  /** Снято с продажи (архив): приходит только тем, у кого это уже есть. */
  retired?: boolean;
  city: { slug: string; name: I18n } | null;
  /** Як отримати предмет-нагороду (з сервера). */
  unlock: { kind: 'mission' | 'city' | 'achievement' | 'quest'; title: I18n; slug?: string } | null;
  owned: boolean;
  equipped: boolean;
  /**
   * Живописний стан предмета (сервер, ADR-005 §12): за Złotki продаються лише `ready`, `legacy-whole-look`
   * і `not-wearable` (домик); `pending` і `unknown` — «візуал готується», купити не можна. Вже отримані такі речі
   * лишаються в гардеробі й надягаються, Бобек їх просто не малює. Старий сервер поля не віддає — див. shopVisualStatus.
   */
  visualStatus?: ShopVisualStatus;
  /**
   * Готовий образ (слот OUTFIT, 2026-11-02): з яких речей складається. `wear` — як `outfit.wear` профілю (слот каталогу → asset_key), для примірки;
   * `hoodie` — на картинці червоне худі; `starter` — стартовий «Podróżnik». Для інших предметів null (старий сервер поля не віддає).
   */
  outfit?: { wear: Record<string, string>; hoodie: boolean; starter: boolean; items: string[] } | null;
};
export type ShopVisualStatus = 'ready' | 'prerendered' | 'legacy-whole-look' | 'not-wearable' | 'pending' | 'unknown';

export type VocabEntry = {
  id: string;
  pl: string;
  pos: string;
  translations: I18n;
  pronunciation: string | null;
  forms: Record<string, string>;
  examples: { pl: string; tr: I18n }[];
  cefr: Cefr;
  topics: string[];
  emoji: string | null;
  audioUrl: string | null;
  mine: null | { status: 'NEW' | 'LEARNING' | 'LEARNED'; favorite: boolean; timesCorrect: number; timesWrong: number };
};

// ── Місії «Польська в житті» ──
/** name — кто говорит, если не главный собеседник миссии; без него — mission.npc.name. */
export type MissionLine = { who: 'npc' | 'beaver' | 'narrator'; pl: string; tr: I18n; hidden?: boolean; name?: string };
export type MissionStepPublic = {
  id: string;
  kind: 'listen' | 'choice' | 'build';
  line: MissionLine | null;
  task: I18n;
  options?: { id: number; pl: string | null; text: I18n | null }[];
  tokens?: string[];
  /** В банке есть слова, не нужные ни одной верной фразе: до ответа подсказка «Нужны не все слова». */
  spare?: boolean;
};
export type MissionSummary = {
  slug: string; category: string; tags: string[]; city: string; scene: string; title: I18n; goal: I18n;
  minutes: number; xp: number; zlotki: number; steps: number;
  /** Сцена Premium. */
  premium: boolean;
  /** Сезон пропуску місяця (slug) або null. */
  season?: string | null;
  /** Для подписчиков канала @polskigoo. */
  channel?: boolean;
};
/** locked — сцена Premium без активного Premium (картка веде на екран Premium). */
/** lock — чего не хватает: 'premium' (экран Premium) или 'channel' (панель подписки на канал). */
export type MissionListItem = MissionSummary & { locked: boolean; lock?: 'premium' | 'channel' | null; completions: number; flawless: boolean; inProgress: number | null };
/** Місія сезону: open — можна почати зараз; free — перша місія сезону, відкрита всім, поки сезон триває. */
export type PassMission = MissionListItem & { open: boolean; free: boolean };
/** Сезон пропуску місяця (GET /missions → pass). Дати — YYYY-MM-DD за поясом учня, включно. */
export type PassSeason = {
  slug: string; title: I18n; tagline: I18n; city: string; scene: string; color: string; start: string; end: string;
  state: 'active' | 'upcoming' | 'archive';
  daysLeft: number | null; startsIn: number | null; done: number; total: number;
  reward: { achievement: string; zlotki: number; done: boolean };
  missions: PassMission[];
};
export type PassData = { premium: boolean; current: PassSeason | null; upcoming: PassSeason[]; archive: PassSeason[] };
export type MissionRun = {
  runId: string; step: number; mistakes: number; hints: number;
  mission: MissionSummary & { intro: I18n; note: I18n | null; npc: { name: string; role: I18n }; steps: MissionStepPublic[] };
};
export type MissionFinish = {
  first: boolean; flawless: boolean; mistakes: number; hints: number; xp: number; zlotki: number; levelUp: number | null; streak: number; streakIncreased: boolean;
  phrases: { pl: string; tr: I18n }[]; newWords: { id: string; pl: string; translations: I18n }[];
  achievements: { slug: string; title: never; description: never; icon: string; zlotki: number; level?: number; maxLevel?: number }[];
};
export type MissionAnswer =
  | { correct: true; firstTry: boolean; line: MissionLine | null; explain: I18n; next: number | null; finished?: MissionFinish }
  | { correct: false; why: I18n; mistakes: number };

/** Значки з рівнями (2026-11-30, GET /api/badges). */
export type BadgeStep = { level: number; name: string; at: number; zlotki: number; description: I18n };
export type BadgeFamilyView = {
  slug: string;
  icon: string;
  title: I18n;
  level: number;
  levelName: string | null;
  maxLevel: number;
  value: number;
  levels: BadgeStep[];
  description: I18n;
  next: { level: number; name: string; at: number; zlotki: number } | null;
  unlockedAt: string | null;
  isNew: boolean;
};
export type BadgesView = { families: BadgeFamilyView[]; showcase: string[]; totals: { levels: number; max: number } };

/** Значок у профілі гравця (GET /api/players/:id): лише рівень, без прогресу. */
export type PlayerBadge = { slug: string; icon: string; title: I18n; level: number; levelName: string | null; maxLevel: number };
export type PlayerCollection = { score: number; badges: number; cards: number; looks: number };
/** Профіль гравця — свій або чужий, лише для читання. `hidden` — гравець вимкнув «Публічний профіль»: тільки ім'я й фото. */
export type PlayerProfile = { id: string; name: string; photoUrl: string | null; self: boolean; friend: boolean; premium: boolean } & (
  | { hidden: true }
  | {
      hidden: false;
      level: number;
      league: string;
      /** Місяць реєстрації, `YYYY-MM`. */
      joinedMonth: string;
      streakBest: number;
      words: number;
      citiesPassed: number;
      outfit: { wear: Me['outfit']['wear'] };
      collection: PlayerCollection;
      showcase: PlayerBadge[];
      badges: PlayerBadge[];
      cards: { slug: string; namePl: string; stop: number; tier: 0 | 1 | 2 | 3 }[];
      cardCounts: { bronze: number; silver: number; gold: number };
      looks: { shop: number; shopTotal: number; rewards: number; rewardsTotal: number; archive: number };
    }
);
