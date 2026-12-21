/**
 * Первый урок прямо в чате (2026-12-21, docs/CHAT_LESSON_RU.md) — живой разговор, а не тест.
 *
 * Владелец: «Механика должна отличаться от тех тестов, которые в канале, чтобы канал и бот имели место на существование в связке».
 * Разделение ролей: в канале — тесты, слова и правила; в боте — разговор. Человек говорит за Бобека: собеседник произносит реплику,
 * а ответ надо сказать самому. Ходы трёх видов:
 *  • build — собрать реплику из слов: среди плиток лежат лишние (другая форма, похожее слово), вариантов ответа нет;
 *  • dial  — на слух набрать на клавиатуре сумму, время, номер или дату;
 *  • fork  — ответить на услышанное: четыре живые реплики, у каждой своё продолжение, а решает только то, о чём спросили.
 * Угадать исключением нечего: у build и dial вариантов нет, а у fork каждая реплика уместна в этой же сцене.
 * Правила проверяет test/chat-lesson-bank.test.ts (сборка, шанс случайного ответа, готовый звук, длина, языки).
 */
import type { UiLang } from '@polski-go/shared';

/** Ссылка t.me/<бот>?start=lekcja: выбор уровня для любого, не только для новичка. */
export const LESSON_START = 'lekcja';
/** Кнопка «сценка в чате» в карточках бота. */
export const LESSON_OPEN = 'fl:open';

export type L3 = Record<UiLang, string>;
export type T3 = readonly [ru: string, uk: string, en: string];
export const LESSON_LEVELS = ['A1', 'A2', 'B1'] as const;
export type LessonLevel = (typeof LESSON_LEVELS)[number];

export type LessonPhrase = { pl: string; tr: L3 };
/** Кто говорит: значок и имя или роль. */
export type Partner = { emoji: string; name: L3 };

type MoveBase = {
  id: string;
  /** Реплика собеседника — всегда из готовой библиотеки звука. */
  line: LessonPhrase;
  /** Собеседник этого хода, если он не главный (аптекарь, друг по телефону). */
  who?: Partner;
  /** Что сделать: на языке человека. */
  task: L3;
  explain: L3;
};

export type BuildMove = MoveBase & {
  kind: 'build';
  /** Картинка хода; без неё реплика приходит голосовым. */
  image?: string;
  reply: LessonPhrase;
  /** Плитки ответа в верном порядке; вместе они и есть reply. */
  tiles: string[];
  /** Лишние плитки: другая форма, похожее слово. */
  extra: string[];
  /** Другие верные ответы из этих же плиток (порядок слов в польском свободный). */
  also?: string[];
};

export type DialMove = MoveBase & {
  kind: 'dial';
  /** Верные цифры подряд. */
  digits: string;
  /** Как они выглядят: «_,__ zł», «__:__». Число мест совпадает с числом цифр. */
  mask: string;
};

export type ForkOption = LessonPhrase & {
  /** Что будет, если так ответить. */
  then: L3;
};
export type ForkMove = MoveBase & {
  kind: 'fork';
  /** Верная реплика — первая; порядок перемешивается при отправке. */
  options: ForkOption[];
  /** Готовая озвучка верной реплики, если она есть в библиотеке. */
  say?: string;
};

export type LessonMove = BuildMove | DialMove | ForkMove;

export type LessonScene = {
  id: string;
  level: LessonLevel;
  emoji: string;
  title: L3;
  image: string;
  partner: Partner;
  /** Где мы и с кем говорим. */
  intro: L3;
  /** Что известно о Бобеке в этой сцене: по этим фактам и отвечать. */
  facts: L3;
  /** Шпаргалка: фразы той же сцены с готовой озвучкой. Готовых ответов в ней нет. */
  phrases: LessonPhrase[];
  moves: LessonMove[];
  /** Посты канала на ту же тему (id из запаса): в финале — ссылка на вышедший. */
  posts: string[];
};

export const l3 = ([ru, uk, en]: T3): L3 => ({ ru, uk, en });
export const p = (pl: string, ru: string, uk: string, en: string): LessonPhrase => ({ pl, tr: { ru, uk, en } });
export const who = (emoji: string, ...name: T3): Partner => ({ emoji, name: l3(name) });
/** Реплика развилки: польский, значение, что будет дальше. */
export const way = (pl: string, tr: T3, then: T3): ForkOption => ({ pl, tr: l3(tr), then: l3(then) });

type Text = { task: T3; explain: T3; who?: Partner };
const base = (id: string, line: LessonPhrase, x: Text) => ({ id, line, task: l3(x.task), explain: l3(x.explain), ...(x.who ? { who: x.who } : {}) });
export const build = (id: string, line: LessonPhrase, reply: LessonPhrase, x: Text & { image?: string; tiles: string[]; extra: string[]; also?: string[] }): BuildMove => ({
  kind: 'build', ...base(id, line, x), reply, tiles: x.tiles, extra: x.extra, ...(x.image ? { image: x.image } : {}), ...(x.also ? { also: x.also } : {}),
});
export const dial = (id: string, line: LessonPhrase, digits: string, mask: string, x: Text): DialMove => ({ kind: 'dial', ...base(id, line, x), digits, mask });
export const fork = (id: string, line: LessonPhrase, options: [ForkOption, ForkOption, ForkOption, ForkOption], x: Text & { say?: string }): ForkMove => ({
  kind: 'fork', ...base(id, line, x), options, ...(x.say ? { say: x.say } : {}),
});

// ───────────────────────────── Проверка ответа ─────────────────────────────

/** Плитки хода: сначала верные, потом лишние. Номера плиток в базе — места в этом списке. */
export const tilesOf = (m: BuildMove) => [...m.tiles, ...m.extra];
/** Для сравнения: без знаков и регистра. */
export const flat = (s: string) => s.toLowerCase().replace(/[.,!?—–:;„”"]/g, ' ').replace(/\s+/g, ' ').trim();

/** Все верные ответы хода. Вопрос с czy верен и без czy: в речи его часто опускают. */
export function accepted(m: BuildMove): string[] {
  const all = [m.tiles.join(' '), ...(m.also ?? [])].map(flat);
  return [...new Set(all.flatMap((x) => (x.startsWith('czy ') ? [x, x.slice(4)] : [x])))];
}
export const said = (m: BuildMove, line: number[]) => line.map((i) => tilesOf(m)[i]).join(' ');

/** Сколько первых плиток уже верны: после первой ошибки они остаются на месте. */
export function goodPrefix(m: BuildMove, line: number[]): number {
  const right = accepted(m);
  for (let n = line.length; n > 0; n--) {
    const start = flat(said(m, line.slice(0, n)));
    if (right.some((x) => x === start || x.startsWith(`${start} `))) return n;
  }
  return 0;
}
