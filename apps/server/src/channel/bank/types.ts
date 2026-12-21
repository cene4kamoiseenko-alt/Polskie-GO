/**
 * Запас канала @polskigoo (1.0, этап 4; docs/specs/2026-11-23-channel-autopost-design.md).
 * Тексты — на украинском, как в канале. Тест — викторина Telegram (sendPoll, type quiz), пост — картинка Бобека с подписью
 * в HTML Telegram (sendPhoto). Проверки качества — test/channel-bank.test.ts.
 */
import type { ChannelArt } from './art';

/** Утренний тест — A2–B1, вечерний — B2–C1. */
export const CHANNEL_TEST_LEVELS = ['A2-B1', 'B2-C1'] as const;
export type ChannelTestLevel = (typeof CHANNEL_TEST_LEVELS)[number];

/** Рубрики познавательных постов; две одинаковые подряд в плане не ставятся. */
export const CHANNEL_RUBRICS = ['rule', 'niche', 'native', 'false-friends', 'pronunciation'] as const;
export type ChannelRubric = (typeof CHANNEL_RUBRICS)[number];

export const RUBRIC_LABELS: Record<ChannelRubric, string> = {
  rule: 'Правило',
  niche: 'Нішеві слова',
  native: 'Як кажуть поляки',
  'false-friends': 'Фальшиві друзі',
  pronunciation: 'Вимова',
};

export type ChannelTest = {
  id: string;
  kind: 'test';
  level: ChannelTestLevel;
  /** Вопрос викторины: ≤ 300 знаков (лимит Telegram). */
  question: string;
  /** 2–4 варианта по ≤ 100 знаков; верный — первый (при публикации варианты перемешиваются, см. pollOf). */
  options: string[];
  /** Пояснение, которое Telegram показывает после ответа: ≤ 200 знаков. */
  explanation: string;
  /** Варианты разной длины по сути (предлоги, формы слова): проверка «длины похожи» к ним не применяется. */
  lengthNote?: string;
  /**
   * Новый тест: в план (новые дни) ставится через день, по чётным дням, по очереди со старыми — партия «нішеве й корисне»
   * 2026-12-18 (tests-9.ts), чтобы вечер был не только пословицами, но и пословицы не пропали. На «🔁 Інший» не влияет.
   */
  soon?: true;
};

export type ChannelPost = {
  id: string;
  kind: 'post';
  rubric: ChannelRubric;
  /** Картинка канала (art.ts, public/channel/posts): по теме поста, раскладка — scripts/channel-post-art.ts. */
  image: ChannelArt;
  /** Подпись в HTML Telegram: ≤ 1024 знаков после разметки. */
  html: string;
  /**
   * Новый пост к сезону: в план (новые дни) ставится раньше остальных — с учётом правил «рубрика и картинка не как вчера».
   * На замену «🔁 Інший» не влияет. Зимние карточки «Міні-правило» (2026-12-16) — чтобы вышли зимой, а не весной.
   */
  soon?: true;
};

export type ChannelItem = ChannelTest | ChannelPost;
