/**
 * Значки с уровнями вместо плоских достижений (2026-11-30, docs/specs/2026-11-30-rewards-profile-design.md).
 * Семейство — один счётчик и пороги уровней Brąz → Srebro → Złoto → Diament. Значок показывает высший достигнутый уровень и прогресс
 * до следующего; за каждый уровень — Złotki (`BADGE_ZLOTKI`), один раз (ключ журнала `badge:<игрок>:<семейство>:<уровень>`).
 *
 * Счётчики — метрики движка достижений (`services/achievements.ts`). «Тяжёлые» (перебор всех ответов или всех уроков игрока)
 * считаются только при открытии значков, а не после каждого урока: так не растут чтения D1 (страж — test/d1-reads.test.ts).
 */
import type { I18n } from '@polski-go/shared';

const t = (uk: string, ru: string, en: string): I18n => ({ uk, ru, en });

/** Уровни: 1 Brąz, 2 Srebro, 3 Złoto, 4 Diament (польские названия — как у уровней магазина). */
export const BADGE_LEVEL_NAMES = ['Brąz', 'Srebro', 'Złoto', 'Diament'] as const;
/** Złotki за уровень 1–4. */
export const BADGE_ZLOTKI = [50, 150, 400, 1000] as const;
export type BadgeFamily = {
  slug: string;
  metric: string;
  /** Пороги уровней по возрастанию (3 или 4). */
  thresholds: readonly number[];
  icon: string;
  title: I18n;
  /** Что считается; `{n}` — порог. */
  description: I18n;
  /** Перебор истории игрока (все ответы или все уроки) — считается только при открытии значков, не после каждого урока. */
  heavy?: true;
};

export const BADGES: readonly BadgeFamily[] = [
  { slug: 'seria', metric: 'STREAK', thresholds: [7, 30, 100, 365], icon: '🔥', title: t('Серія', 'Серия', 'Streak'), description: t('Займайся {n} днів поспіль', 'Занимайся {n} дней подряд', 'Learn {n} days in a row') },
  { slug: 'lekcje', metric: 'LESSONS', thresholds: [10, 50, 150, 300], icon: '📘', title: t('Уроки', 'Уроки', 'Lessons'), description: t('Пройди {n} уроків', 'Пройди {n} уроков', 'Finish {n} lessons') },
  { slug: 'slowa', metric: 'WORDS', thresholds: [100, 500, 1500, 3000], icon: '📚', title: t('Слова', 'Слова', 'Words'), description: t('Вивчи {n} слів', 'Выучи {n} слов', 'Learn {n} words') },
  { slug: 'bez-bledow', metric: 'PERFECT_LESSONS', thresholds: [5, 25, 100, 250], icon: '💯', title: t('Без помилок', 'Без ошибок', 'Flawless'), description: t('Пройди {n} уроків без жодної помилки', 'Пройди {n} уроков без единой ошибки', 'Finish {n} lessons without mistakes') },
  { slug: 'miasta', metric: 'CITIES', thresholds: [1, 5, 10, 20], icon: '🎫', title: t('Міста', 'Города', 'Cities'), description: t('Склади іспит {n} міст', 'Сдай экзамен {n} городов', 'Pass the exam in {n} cities') },
  { slug: 'kolekcjoner', metric: 'GOLD_CARDS', thresholds: [1, 5, 10, 20], icon: 'map-pins', heavy: true, title: t('Колекціонер', 'Коллекционер', 'Collector'), description: t('Збери {n} золотих карток міст', 'Собери {n} золотых карточек городов', 'Collect {n} gold city cards') },
  { slug: 'misje', metric: 'MISSIONS', thresholds: [5, 15, 30, 45], icon: 'basket', title: t('Місії', 'Миссии', 'Missions'), description: t('Пройди {n} різних місій', 'Пройди {n} разных миссий', 'Complete {n} different missions') },
  { slug: 'sluchanie', metric: 'AUDIO', thresholds: [50, 200, 600, 1500], icon: 'headphones', heavy: true, title: t('Аудіювання', 'Аудирование', 'Listening'), description: t('Правильно виконай {n} різних аудіозавдань', 'Правильно выполни {n} разных аудиозаданий', 'Get {n} different listening tasks right') },
  { slug: 'gramatyka', metric: 'SKILL_OK:grammar', thresholds: [50, 250, 800, 2000], icon: 'receipt-check', heavy: true, title: t('Граматика', 'Грамматика', 'Grammar'), description: t('Правильно виконай {n} різних завдань на граматику', 'Правильно выполни {n} разных заданий на грамматику', 'Get {n} different grammar tasks right') },
  { slug: 'pamiec', metric: 'LONG_RECALL', thresholds: [50, 250, 800, 2000], icon: 'review', heavy: true, title: t('Пам’ять', 'Память', 'Memory'), description: t('Згадай {n} слів після паузи в повторенні', 'Вспомни {n} слов после паузы в повторении', 'Recall {n} words after a review interval') },
  { slug: 'cel-dnia', metric: 'GOAL_DAYS', thresholds: [7, 14, 30, 60], icon: 'paws', title: t('Мета дня', 'Цель дня', 'Daily goal'), description: t('Виконуй мету дня {n} днів поспіль', 'Выполняй цель дня {n} дней подряд', 'Hit your daily goal {n} days in a row') },
  { slug: 'przyjaciele', metric: 'FRIENDS', thresholds: [1, 3, 10, 25], icon: 'friends', title: t('Друзі', 'Друзья', 'Friends'), description: t('Додай {n} друзів із Telegram', 'Добавь {n} друзей из Telegram', 'Add {n} friends from Telegram') },
  { slug: 'liga', metric: 'LEAGUE_PODIUMS', thresholds: [1, 3, 10, 25], icon: '🏆', title: t('Ліга', 'Лига', 'League'), description: t('Займи 1–3 місце в лізі тижня {n} разів', 'Займи 1–3 место в лиге недели {n} раз', 'Finish top 3 in the weekly league {n} times') },
  { slug: 'historie', metric: 'STORY_QUESTS', thresholds: [1, 2, 3], icon: 'scroll', title: t('Історії', 'Истории', 'Stories'), description: t('Заверши {n} сюжетних квестів', 'Заверши {n} сюжетных квестов', 'Finish {n} story quests') },
  { slug: 'sezony', metric: 'SEASONS', thresholds: [1, 3, 5, 8], icon: 'season-gift', title: t('Сезони', 'Сезоны', 'Seasons'), description: t('Збери {n} сезонів у пропуску місяця', 'Собери {n} сезонов в пропуске месяца', 'Complete {n} seasons of the monthly pass') },
];

export const BADGE_BY_SLUG: ReadonlyMap<string, BadgeFamily> = new Map(BADGES.map((b) => [b.slug, b]));

/** Уровень (0–4) по значению счётчика. */
export const badgeLevel = (family: BadgeFamily, value: number) => family.thresholds.filter((n) => value >= n).length;

/** Витрина профиля: до трёх значков. */
export const SHOWCASE_MAX = 3;
