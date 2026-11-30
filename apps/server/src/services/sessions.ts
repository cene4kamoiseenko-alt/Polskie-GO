/**
 * Навчальні сесії: урок, повторення, «Мої помилки», «5 хвилин», швидкий раунд, граматика, іспити.
 * Сервер зберігає знімок вправ із відповідями; клієнт отримує лише публічну версію.
 * Відповідь перевіряється одразу; нагороди рахуються тільки при завершенні.
 * Кожна зміна сесії — атомарний пакет із перевіркою версії (оптимістичне блокування).
 */
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql, type AnyColumn } from 'drizzle-orm';
import { buildWordItem, type VocabWord } from './word-review';
import {
  BOSS_PASS_RATIO, EXAM_PASS_RATIO, LESSON_PASS_RATIO, isMissionSlug,
  checkAnswer, dayDiff, lessonReward, maxCefr, nextReview, qualityFrom, isLearned,
  seededRandom, shuffle, spreadByType, toPublicItem, adaptLevel, placementProgress, studyLevelFor, variantLevel, STUDY_LEVELS,
  type AnswerPayload, type Cefr, type CheckResult, type ExerciseItem, type ExerciseType, type I18n, type StudyLevel,
} from '@polski-go/shared';
import { atomic, chunks, db, type Stmt } from '../db';
import {
  cities, cityRoutes, cosmeticItems, dailyActivity, exerciseAttempts, exercises, languageSkills, learningSessions, lessonWords, lessons,
  newId, playerProgress, reviewSchedule, subscriptions, userCities, userInventory, userLessonProgress, userProfiles, userVocabulary, vocabularyEntries,
} from '../db/schema';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors';
import { evaluateAchievements } from './achievements';
import { getRewards } from './gameConfig';
import { getJourney, journeyFrom, journeyReads, lessonStateIn, type JourneyCity } from './journey';
import { activeSubWhere } from './premium';
import { applyQuestEvents, questReads, type QuestEvents } from './quests';
import { ctxFrom, ctxReads, dayCandidates, grantItem, grantXp, grantZlotki, touchActivity } from './rewards';
import { CITY_REWARD_ZLOTKI, CITY_REWARDS } from '../content/gamification';
import { GRAMMAR } from '../content/grammar';
import { LESSON_RESUME_MS } from './active-lesson';
import { firstLessonItems } from './first-lesson';

type Mode = (typeof learningSessions.$inferSelect)['mode'];
type SessionRow = typeof learningSessions.$inferSelect;

type ItemState = { firstCorrect: boolean | null; done: boolean; mistakes: number; skipped?: boolean; fixed?: boolean; steps?: number[] };
/** variant — уровень версии урока (null — обычная), для автоподстройки уровня при завершении (2026-11-16). */
type SessionState = { answers: Record<string, ItemState>; run: number; variant?: Cefr | null };

/** Порядок заданий трудных версий урока: обычная версия — 0…99 (VARIANT_ORDER, content/seed.ts). */
const VARIANT_BASE_ORDER = 100;

/**
 * Практика и грамматика берут задания уроков: обычные версии и трудные версии не выше уровня заданий игрока
 * (игрок A1 не получает задания B2 из трудной версии, игрок B1 — получает A2 и B1).
 */
export function practiceVersions(level: StudyLevel | null) {
  const mine = level ? STUDY_LEVELS.slice(0, STUDY_LEVELS.indexOf(level) + 1) : [];
  const base = lt(exercises.order, VARIANT_BASE_ORDER);
  return mine.length ? or(base, inArray(exercises.level, mine)) : base;
}
const studyLevelOf = (userId: string) => db.select({ level: playerProgress.studyLevel }).from(playerProgress).where(eq(playerProgress.userId, userId));

/** Детермінований порядок варіантів для сесії (той самий після продовження). */
const sessionSeed = (id: string) => [...id].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 17);

const SESSION_TTL_MS = 3 * 60 * 60 * 1000;
/** Мінімальний час на одну вправу — захист від автоматичного проходження. */
const MIN_MS_PER_ITEM = 1000;
/** Больше этого на одно задание в учёт времени не идёт (урок, брошенный и продолженный через день). */
const MAX_SEC_PER_ITEM = 90;

type ExerciseRow = typeof exercises.$inferSelect;

function lessonToItems(rows: ExerciseRow[]): ExerciseItem[] {
  return rows.map((e) => {
    const data = { ...e.data };
    if (e.audioUrl) data.audioUrl = e.audioUrl;
    if (e.imageUrl) data.image = e.imageUrl;
    return {
      key: e.id,
      type: e.type as ExerciseType,
      skill: e.skill,
      data: data as ExerciseItem['data'],
      explanation: (e.explanation ?? undefined) as I18n | undefined,
      exerciseId: e.id,
      ...(e.level ? { level: e.level as Cefr } : {}),
    };
  });
}

type VocabRow = VocabWord & { emoji: string | null };

/**
 * Опубликованный словарь — кандидаты в неверные варианты повторения (services/word-review.ts): у новичка своих слов мало
 * и все из разных тем, поэтому варианты подбираются из всего словаря. Это контент, а не данные игрока: держится в памяти
 * Worker 10 минут (одно чтение ~1,5 тыс. строк на изолят), правки словаря в админке видны не позже чем через 10 минут.
 */
let vocabCache: { at: number; rows: VocabWord[]; real: Set<string> } | null = null;
const VOCAB_CACHE_MS = 10 * 60_000;
async function allVocab(): Promise<{ rows: VocabWord[]; real: Set<string> }> {
  if (vocabCache && Date.now() - vocabCache.at < VOCAB_CACHE_MS) return vocabCache;
  const rows = await db
    .select({ id: vocabularyEntries.id, pl: vocabularyEntries.pl, pos: vocabularyEntries.pos, translations: vocabularyEntries.translations, topics: vocabularyEntries.topics, audioUrl: vocabularyEntries.audioUrl })
    .from(vocabularyEntries)
    .where(eq(vocabularyEntries.status, 'PUBLISHED'));
  vocabCache = { at: Date.now(), rows, real: new Set(rows.map((r) => r.pl.toLowerCase())) };
  return vocabCache;
}

/** Задание на слово для повторения (правила — services/word-review.ts). */
function wordItem(w: VocabRow, vocab: { rows: VocabWord[]; real: Set<string> }, rnd: () => number, variant: number): ExerciseItem {
  return buildWordItem(w, vocab.rows.length ? vocab.rows : [w], rnd, variant, vocab.real);
}

const vocabCols = { id: vocabularyEntries.id, pl: vocabularyEntries.pl, pos: vocabularyEntries.pos, translations: vocabularyEntries.translations, topics: vocabularyEntries.topics, emoji: vocabularyEntries.emoji, audioUrl: vocabularyEntries.audioUrl };

async function vocabPool(userId: string): Promise<VocabRow[]> {
  const rows = await db.select(vocabCols).from(userVocabulary).innerJoin(vocabularyEntries, eq(vocabularyEntries.id, userVocabulary.entryId)).where(eq(userVocabulary.userId, userId)).limit(300);
  if (rows.length >= 6) return rows;
  const extra = await db.select(vocabCols).from(vocabularyEntries).where(and(eq(vocabularyEntries.cefr, 'A0'), eq(vocabularyEntries.status, 'PUBLISHED'))).limit(30);
  return [...rows, ...extra.filter((e) => !rows.some((r) => r.id === e.id))];
}

/** Граматичне тренування: вправи теми з уроків у відкритих користувачу містах. */
async function buildGrammarItems(userId: string, topicSlug: string | undefined, rnd: () => number): Promise<ExerciseItem[]> {
  const topic = GRAMMAR.find((g) => g.slug === topicSlug);
  if (!topic) throw notFound('topic_not_found');
  const myCities = db.select({ id: userCities.cityId }).from(userCities).where(eq(userCities.userId, userId));
  const [me] = await studyLevelOf(userId);
  const rows = await db
    .select({ e: exercises })
    .from(exercises)
    .innerJoin(lessons, eq(lessons.id, exercises.lessonId))
    .leftJoin(cityRoutes, eq(cityRoutes.id, lessons.routeId))
    .where(
      and(
        inArray(exercises.skill, topic.skills),
        practiceVersions((me?.level ?? null) as StudyLevel | null),
        eq(lessons.status, 'PUBLISHED'),
        eq(lessons.isPremium, false),
        or(inArray(cityRoutes.cityId, myCities), eq(lessons.kind, 'EXAM')),
      ),
    )
    .limit(60);
  if (!rows.length) throw badRequest('topic_locked', 'Вправи теми відкриються в наступних містах');
  return shuffle(lessonToItems(rows.map((r) => r.e)), rnd).slice(0, 10);
}

async function buildPracticeItems(userId: string, mode: Mode, seed: number, topic?: string): Promise<ExerciseItem[]> {
  const rnd = seededRandom(seed);
  if (mode === 'GRAMMAR') return buildGrammarItems(userId, topic, rnd);
  const now = new Date();
  const [pool, vocab] = await Promise.all([vocabPool(userId), allVocab()]);
  const byId = (id: string) => pool.find((p) => p.id === id);

  if (mode === 'REVIEW' || mode === 'SPEED') {
    const due = await db
      .select({ itemId: reviewSchedule.itemId })
      .from(reviewSchedule)
      .where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), mode === 'REVIEW' ? lte(reviewSchedule.dueAt, now) : undefined))
      .orderBy(asc(reviewSchedule.dueAt))
      .limit(mode === 'SPEED' ? 15 : 12);
    let words = due.map((d) => byId(d.itemId)).filter(Boolean) as VocabRow[];
    if (mode === 'SPEED' && words.length < 8) words = shuffle(pool, rnd).slice(0, 15);
    if (!words.length) throw badRequest('nothing_due', 'Немає слів для повторення');
    // Швидкий раунд — лише вибір варіанту, без введення тексту.
    return words.map((w, i) => wordItem(w, vocab, rnd, mode === 'SPEED' ? i % 2 : Math.floor(rnd() * 4)));
  }

  if (mode === 'MISTAKES') {
    const [dueEx, weakWords] = await db.batch([
      db.select({ itemId: reviewSchedule.itemId }).from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'EXERCISE'))).orderBy(desc(reviewSchedule.lapses), asc(reviewSchedule.dueAt)).limit(8),
      db.select({ itemId: reviewSchedule.itemId }).from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), gt(reviewSchedule.lapses, 0))).orderBy(desc(reviewSchedule.lapses)).limit(6),
    ]);
    const exRows = dueEx.length ? await db.select().from(exercises).where(inArray(exercises.id, dueEx.map((d) => d.itemId))) : [];
    const wordItems = weakWords
      .map((d) => byId(d.itemId))
      .filter(Boolean)
      .map((w, i) => wordItem(w as VocabRow, vocab, rnd, i));
    const items = [...lessonToItems(exRows), ...wordItems];
    if (!items.length) throw badRequest('no_mistakes', 'Помилок для повторення немає');
    return shuffle(items, rnd).slice(0, 12);
  }

  return buildQuickItems(userId, pool, vocab, rnd, mode === 'WARMUP' ? WARMUP_SIZE : FIVE_MIN_SIZE);
}

/** «5 минут»: до 10 заданий; разминка после вопроса дня (2026-11-24) — 5. */
const FIVE_MIN_SIZE = 10;
export const WARMUP_SIZE = 5;

/**
 * Короткое занятие: до половины — слова на повторение, остальное — задания уже пройденных (или первого доступного) уроков.
 * FIVE_MIN и разминка WARMUP после вопроса дня — одна логика, разный размер.
 */
async function buildQuickItems(userId: string, pool: VocabRow[], vocab: { rows: VocabWord[]; real: Set<string> }, rnd: () => number, size: number): Promise<ExerciseItem[]> {
  const now = new Date();
  const byId = (id: string) => pool.find((p) => p.id === id);
  const [due, done, [me]] = await db.batch([
    db.select({ itemId: reviewSchedule.itemId }).from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), lte(reviewSchedule.dueAt, now))).orderBy(asc(reviewSchedule.dueAt)).limit(Math.ceil(size / 2)),
    db.select({ lessonId: userLessonProgress.lessonId }).from(userLessonProgress).where(and(eq(userLessonProgress.userId, userId), isNotNull(userLessonProgress.firstCompletedAt))),
    studyLevelOf(userId),
  ]);
  const words = due.map((d) => byId(d.itemId)).filter(Boolean) as VocabRow[];
  let lessonIds = done.map((d) => d.lessonId);
  if (!lessonIds.length) {
    const j = await getJourney(userId);
    lessonIds = j.cities.flatMap((c) => c.routes.flatMap((r) => r.lessons)).filter((l) => l.state === 'available').slice(0, 1).map((l) => l.id);
  }
  const exRows = lessonIds.length
    ? await db
        .select()
        .from(exercises)
        .where(and(inArray(exercises.lessonId, lessonIds), notInArray(exercises.type, ['DIALOGUE', 'SITUATION', 'READING']), practiceVersions((me?.level ?? null) as StudyLevel | null)))
        .limit(80)
    : [];
  const exItems = shuffle(lessonToItems(exRows), rnd).slice(0, size - words.length);
  const items = [...words.map((w, i) => wordItem(w, vocab, rnd, i)), ...exItems];
  if (!items.length) throw badRequest('nothing_to_practice');
  return shuffle(items, rnd);
}

/** Де урок на карті (з уже побудованої карти — без запитів); урока на карті немає — null. */
function placeOnMap(map: JourneyCity[], lessonId: string) {
  for (const city of map)
    for (const route of city.routes) {
      const index = route.lessons.findIndex((l) => l.id === lessonId);
      if (index < 0) continue;
      return {
        citySlug: city.slug,
        cityName: city.namePl,
        color: city.color,
        routeSlug: route.slug,
        routeTitle: route.title as I18n,
        routeIcon: route.icon,
        index: index + 1,
        count: route.lessons.length,
      };
    }
  return null;
}

/** Де урок на карті: місто, локація (маршрут) і номер уроку в ній — для шапки екрана вправ. */
async function lessonPlace(lesson: typeof lessons.$inferSelect) {
  if (!lesson.routeId) return null;
  const [rows, siblings] = await Promise.all([
    db.select({ route: cityRoutes, city: cities }).from(cityRoutes).innerJoin(cities, eq(cities.id, cityRoutes.cityId)).where(eq(cityRoutes.id, lesson.routeId)),
    db.select({ id: lessons.id }).from(lessons).where(and(eq(lessons.routeId, lesson.routeId), eq(lessons.status, 'PUBLISHED'))).orderBy(asc(lessons.order)),
  ]);
  const r = rows[0];
  if (!r) return null;
  return {
    citySlug: r.city.slug,
    cityName: r.city.namePl,
    color: r.city.color,
    routeSlug: r.route.slug,
    routeTitle: r.route.title,
    routeIcon: r.route.icon,
    index: siblings.findIndex((x) => x.id === lesson.id) + 1,
    count: siblings.length,
  };
}

/**
 * Урок для экрана: в трудной версии — уровень версии и её теория с примерами (2026-11-16), чтобы перед заданиями B1 игрок
 * читал, что нового в теме на B1, а не теорию A0. Нет теории версии — теория урока.
 */
function lessonPayload(lesson: typeof lessons.$inferSelect, variant: Cefr | null) {
  const text = variant && variant !== 'A0' && variant !== 'A1' ? lesson.levelTexts?.[variant] : undefined;
  return {
    id: lesson.id, slug: lesson.slug, kind: lesson.kind, title: lesson.title, topic: lesson.topic,
    explanation: text?.explanation ?? lesson.explanation, examples: text?.examples ?? lesson.examples,
    cefr: variant ?? lesson.cefr, variant,
  };
}

export async function startSession(userId: string, input: { lessonId?: string; mode?: Mode; topic?: string }) {
  const mode: Mode = input.lessonId ? 'LESSON' : (input.mode ?? 'REVIEW');
  const seed = Math.floor(Math.random() * 2 ** 31);
  const rnd = seededRandom(seed);

  let items: ExerciseItem[];
  let lesson: typeof lessons.$inferSelect | undefined;
  let realMode = mode;
  let words: unknown[] = [];
  let place: Awaited<ReturnType<typeof lessonPlace>> = null;
  let variant: Cefr | null = null;

  if (input.lessonId) {
    const lessonId = input.lessonId;
    // Урок, карта (доступ і місце уроку), вправи, незавершена сесія і підписка — одним пакетом D1;
    // слова уроку (JOIN, у пакет не можна) — паралельно з ним.
    const [[lessonRows, exRows, prevRows, subRows, studyRows, ...journey], lw] = await Promise.all([
      db.batch([
        db.select().from(lessons).where(eq(lessons.id, lessonId)),
        db.select().from(exercises).where(eq(exercises.lessonId, lessonId)).orderBy(asc(exercises.order)),
        db
          .select()
          .from(learningSessions)
          .where(and(eq(learningSessions.userId, userId), eq(learningSessions.status, 'ACTIVE'), eq(learningSessions.lessonId, lessonId), eq(learningSessions.mode, 'LESSON')))
          .orderBy(desc(learningSessions.startedAt))
          .limit(1),
        db.select({ id: subscriptions.id }).from(subscriptions).where(activeSubWhere(userId)).limit(1),
        db.select({ studyLevel: playerProgress.studyLevel, lessonsCompleted: playerProgress.lessonsCompleted }).from(playerProgress).where(eq(playerProgress.userId, userId)),
        ...journeyReads(userId),
      ]),
      db
        .select({ id: vocabularyEntries.id, pl: vocabularyEntries.pl, translations: vocabularyEntries.translations, pronunciation: vocabularyEntries.pronunciation, emoji: vocabularyEntries.emoji, audioUrl: vocabularyEntries.audioUrl })
        .from(lessonWords)
        .innerJoin(vocabularyEntries, eq(vocabularyEntries.id, lessonWords.entryId))
        .where(eq(lessonWords.lessonId, lessonId))
        .orderBy(asc(lessonWords.order)),
    ]);
    lesson = lessonRows[0];
    if (!lesson || lesson.status !== 'PUBLISHED') throw notFound('lesson_not_found');
    if (lesson.isPremium && !subRows.length) throw forbidden('premium_required');
    const map = journeyFrom(journey).result;
    if (lesson.kind === 'EXAM') realMode = 'EXAM';
    if (lesson.kind === 'PLACEMENT') realMode = 'PLACEMENT';
    // Іспити й вхідний тест відкриті завжди; урок — лише доступний або пройдений (для повторення).
    const access = realMode === 'LESSON' ? lessonStateIn(map, lesson.id) : 'exam';
    if (access === 'locked') throw forbidden('lesson_locked');
    if (access === 'not_found') throw notFound('lesson_not_found');
    const lp = placeOnMap(map, lesson.id) ?? (await lessonPlace(lesson));
    // Версия урока под уровень заданий игрока (2026-11-16): трудная версия A2/B1/B2, если она есть и уровень игрока выше уровня урока.
    if (realMode === 'LESSON') {
      const available = [...new Set(exRows.filter((e) => e.order >= VARIANT_BASE_ORDER && e.level).map((e) => e.level as Cefr))];
      variant = variantLevel(lesson.cefr as Cefr, (studyRows[0]?.studyLevel ?? null) as StudyLevel | null, available);
    }
    const rows = realMode === 'PLACEMENT' ? exRows : exRows.filter((e) => (variant ? e.level === variant && e.order >= VARIANT_BASE_ORDER : e.order < VARIANT_BASE_ORDER));
    // Черга уроку: не більше трьох однакових механік поспіль (порядок у БД не змінюється). Входной тест — строго по блокам A0…B2.
    items = realMode === 'PLACEMENT' ? lessonToItems(rows) : spreadByType(lessonToItems(rows));
    // Новичок без пройденных уроков (2026-11-24): первое занятие — короткая версия урока (8 простых заданий).
    if (realMode === 'LESSON' && lesson.kind === 'LESSON' && variant === null && (studyRows[0]?.lessonsCompleted ?? 0) === 0) items = firstLessonItems(items);
    words = lw;
    place = lp;

    // Незавершений урок (у межах TTL сесії) продовжується з того самого завдання.
    if (realMode === 'LESSON') {
      const prev = prevRows[0];
      const st = prev?.state as unknown as SessionState | undefined;
      const prevItems = prev?.items as ExerciseItem[] | undefined;
      const done = prevItems?.filter((i) => st?.answers[i.key]?.done).map((i) => i.key) ?? [];
      // Урок продолжается с места до 7 дней (2026-11-24; раньше — 3 часа, и на следующий день урок начинался заново).
      if (prev && prevItems && Date.now() - prev.startedAt.getTime() < LESSON_RESUME_MS && done.length > 0 && done.length < prevItems.length) {
        const prnd = seededRandom(sessionSeed(prev.id));
        return {
          sessionId: prev.id,
          mode: realMode,
          lesson: lessonPayload(lesson, st?.variant ?? null),
          words: st?.variant ? [] : words,
          place,
          items: prevItems.map((i) => toPublicItem(i, prnd)),
          timeLimitSec: null,
          resume: { done },
        };
      }
    }
  } else {
    items = await buildPracticeItems(userId, mode, seed, input.topic);
  }
  if (!items.length) throw badRequest('empty_session');

  const id = newId();
  const prnd = seededRandom(sessionSeed(id));
  await atomic([
    // Не залишаємо «висячих» активних сесій того ж уроку.
    db
      .update(learningSessions)
      .set({ status: 'ABANDONED' })
      .where(and(eq(learningSessions.userId, userId), eq(learningSessions.status, 'ACTIVE'), lesson ? eq(learningSessions.lessonId, lesson.id) : isNull(learningSessions.lessonId), eq(learningSessions.mode, realMode))),
    db.insert(learningSessions).values({ id, userId, lessonId: lesson?.id ?? null, mode: realMode, items, state: { answers: {}, run: 0, variant } satisfies SessionState, total: items.length }),
  ]);

  return {
    sessionId: id,
    mode: realMode,
    lesson: lesson ? lessonPayload(lesson, variant) : null,
    // Новые слова урока — уровня урока (cześć, dziękuję…): игроку трудной версии их не показываем, в словарь они всё равно попадут.
    words: variant ? [] : words,
    place,
    items: items.map((i) => toPublicItem(i, prnd)),
    timeLimitSec: realMode === 'SPEED' ? 90 : null,
    resume: null as null | { done: string[] },
  };
}

async function loadSession(userId: string, sessionId: string): Promise<SessionRow> {
  return activeSession(userId, await db.query.learningSessions.findFirst({ where: eq(learningSessions.id, sessionId) }));
}

/** Сесія належить користувачу, активна й не прострочена. */
function activeSession(userId: string, s: SessionRow | undefined): SessionRow {
  if (!s || s.userId !== userId) throw notFound('session_not_found');
  if (s.status !== 'ACTIVE') throw badRequest('session_closed');
  if (Date.now() - s.startedAt.getTime() > (s.mode === 'LESSON' ? LESSON_RESUME_MS : SESSION_TTL_MS)) throw new HttpError(410, 'session_expired');
  return s;
}

const REVIEW_SKILLS = ['review.vocab', 'review.listening', 'review.writing', 'review.spelling'];

/**
 * Рядки, які знадобляться для запису відповіді, — за ключем завдання ще до читання сесії (один пакет D1 замість трьох
 * послідовних звернень): ключ завдання уроку — це id вправи, ключ слова — `w:<id слова>:<варіант>`.
 * Що саме прочитано, звіряється із завданням сесії (`prefetched`); якщо не збіглося — читаємо окремо.
 */
function answerReads(userId: string, key: string) {
  const word = key.startsWith('w:') ? key.split(':')[1] ?? '' : '';
  const exercise = word ? '' : key;
  return {
    word,
    exercise,
    reads: [
      db.select({ skill: exercises.skill }).from(exercises).where(eq(exercises.id, exercise)),
      db
        .select({ skill: languageSkills.skill, mastery: languageSkills.mastery })
        .from(languageSkills)
        .where(
          and(
            eq(languageSkills.userId, userId),
            or(inArray(languageSkills.skill, REVIEW_SKILLS), inArray(languageSkills.skill, db.select({ skill: exercises.skill }).from(exercises).where(eq(exercises.id, exercise)))),
          ),
        ),
      db.select().from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), eq(reviewSchedule.itemId, word))),
      db.select().from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'EXERCISE'), eq(reviewSchedule.itemId, exercise))),
    ] as const,
  };
}

/** Зберегти стан сесії з перевіркою версії: паралельна зміна відкотить увесь пакет. */
const saveSession = (s: SessionRow, data: Partial<SessionRow>) =>
  db.update(learningSessions).set({ ...data, version: s.version + 1 }).where(eq(learningSessions.id, s.id));

function skillStmt(userId: string, skill: string, existing: { mastery: number } | undefined, correct: boolean): Stmt {
  const mastery = Math.max(0, Math.min(100, (existing?.mastery ?? 0) + (correct ? 8 : -10)));
  return db
    .insert(languageSkills)
    .values({ userId, skill, mastery, attempts: 1, correct: correct ? 1 : 0 })
    .onConflictDoUpdate({
      target: [languageSkills.userId, languageSkills.skill],
      set: { mastery, attempts: sqlInc(languageSkills.attempts, 1), correct: sqlInc(languageSkills.correct, correct ? 1 : 0), updatedAt: new Date() },
    });
}

const sqlInc = (col: AnyColumn, n: number) => sql`${col} + ${n}`;

type ReviewRow = typeof reviewSchedule.$inferSelect;

function reviewStmts(userId: string, itemType: 'WORD' | 'EXERCISE', itemId: string, existing: ReviewRow | undefined, correct: boolean, almost = false): Stmt[] {
  if (!existing && correct && itemType === 'EXERCISE') return []; // вправи без помилок у розклад не додаємо
  if (!existing && correct) return [];
  const next = nextReview(existing ?? { ease: 2.5, intervalDays: 0, repetitions: 0, lapses: 0 }, qualityFrom(correct, almost));
  const data = { ease: next.ease, intervalDays: next.intervalDays, repetitions: next.repetitions, lapses: next.lapses, dueAt: next.dueAt, updatedAt: new Date() };
  if (existing && itemType === 'EXERCISE' && correct && next.repetitions >= 2) {
    // Помилку виправлено двічі поспіль — прибираємо з «Моїх помилок».
    return [db.delete(reviewSchedule).where(eq(reviewSchedule.id, existing.id))];
  }
  const stmts: Stmt[] = [
    db
      .insert(reviewSchedule)
      .values({ userId, itemType, itemId, ...data })
      .onConflictDoUpdate({ target: [reviewSchedule.userId, reviewSchedule.itemType, reviewSchedule.itemId], set: data }),
  ];
  if (itemType === 'WORD') {
    const now = new Date();
    stmts.push(
      db
        .insert(userVocabulary)
        .values({ userId, entryId: itemId, status: 'LEARNING', timesSeen: 1, timesCorrect: correct ? 1 : 0, timesWrong: correct ? 0 : 1, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [userVocabulary.userId, userVocabulary.entryId],
          set: {
            timesSeen: sqlInc(userVocabulary.timesSeen, 1),
            timesCorrect: sqlInc(userVocabulary.timesCorrect, correct ? 1 : 0),
            timesWrong: sqlInc(userVocabulary.timesWrong, correct ? 0 : 1),
            lastSeenAt: now,
            status: isLearned(next) ? 'LEARNED' : 'LEARNING',
          },
        }),
    );
  }
  return stmts;
}

export async function answerItem(userId: string, sessionId: string, key: string, answer: AnswerPayload) {
  // Усе для перевірки й запису — одним пакетом читань: сесія, контекст, навичка, розклад повторень і квести.
  const now = new Date();
  const pre = answerReads(userId, key);
  const [sessionRows, settings, progress, sub, exSkill, skills, wordRevs, exRevs, mine, all] = await db.batch([
    db.select().from(learningSessions).where(eq(learningSessions.id, sessionId)),
    ...ctxReads(userId, now),
    ...pre.reads,
    ...questReads(userId, now),
  ]);
  const s = activeSession(userId, sessionRows[0]);
  const ctx = ctxFrom(userId, now, settings, progress, sub);
  const items = s.items as ExerciseItem[];
  const item = items.find((i) => i.key === key);
  if (!item) throw badRequest('unknown_item');
  const state = structuredClone(s.state) as unknown as SessionState;
  const st: ItemState = state.answers[key] ?? { firstCorrect: null, done: false, mistakes: 0 };
  const isDialogue = item.type === 'DIALOGUE' || item.type === 'SITUATION';
  const retry = st.done;

  if (isDialogue && !retry) {
    const step = (answer as { step?: number }).step;
    const answered = st.steps ?? [];
    // Кроки діалогу проходяться по порядку.
    const expected = (item.data as { steps: { options?: unknown[] }[] }).steps.findIndex((x, i) => x.options?.length && !answered.includes(i));
    if (step !== expected) throw badRequest('wrong_step');
  }

  // Вимова: перевірки мовлення в застосунку немає — крок «послухай і повтори вголос» просто закривається, без XP і без помилки.
  if (item.type === 'PRONUNCIATION') answer = { skipped: true };

  const checked: CheckResult = checkAnswer(item, answer);
  const result: CheckResult = checked;

  if (isDialogue) {
    if (!result.correct) st.mistakes += 1;
    else st.steps = [...(st.steps ?? []), (answer as { step: number }).step];
    if (result.done && !retry) {
      st.done = true;
      st.firstCorrect = st.mistakes === 0;
    }
  } else if (!retry) {
    st.done = true;
    st.skipped = result.skipped;
    st.firstCorrect = result.skipped ? null : result.correct;
    if (!result.correct && !result.skipped) st.mistakes += 1;
  } else if (result.correct) {
    st.fixed = true;
  }

  // Серія правильних відповідей поспіль (для квесту «без помилок»).
  if (!result.skipped && (!isDialogue || result.done || !result.correct)) {
    state.run = result.correct ? state.run + 1 : 0;
  }
  state.answers[key] = st;

  // Входной тест по блокам (2026-11-16): несданный блок заканчивает тест — оставшиеся вопросы закрываются как пропущенные.
  let stop = false;
  if (s.mode === 'PLACEMENT' && !retry && st.done) {
    const answers = items.filter((i) => state.answers[i.key]?.done && !state.answers[i.key].skipped).map((i) => ({ level: i.level ?? 'A0', correct: state.answers[i.key].firstCorrect }));
    stop = placementProgress(answers).stop;
    if (stop) for (const i of items) if (!state.answers[i.key]?.done) state.answers[i.key] = { firstCorrect: null, done: true, mistakes: 0, skipped: true };
  }

  const firstDone = !retry && st.done;
  const stmts: Stmt[] = [saveSession(s, { state: state as unknown as Record<string, unknown> })];

  // Пропущений крок (вимова вголос не перевіряється, або гравець пропустив аудіювання) не є помилкою і не потрапляє в статистику.
  if (firstDone && !st.skipped) {
    const ok = !!st.firstCorrect;
    const events: QuestEvents = { PERFECT_STREAK: state.run };
    if ((item.type === 'LISTENING' || item.type === 'DICTATION') && st.firstCorrect) events.LISTENING = 1;
    const prefetched =
      (item.vocabId ?? '') === pre.word && (item.exerciseId ?? '') === pre.exercise && (REVIEW_SKILLS.includes(item.skill) || exSkill[0]?.skill === item.skill);
    const [skillRow, wordRev, exRev] = prefetched
      ? [skills.filter((x) => x.skill === item.skill), wordRevs, exRevs]
      : await db.batch([
          db.select({ skill: languageSkills.skill, mastery: languageSkills.mastery }).from(languageSkills).where(and(eq(languageSkills.userId, userId), eq(languageSkills.skill, item.skill))),
          db.select().from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'WORD'), eq(reviewSchedule.itemId, item.vocabId ?? ''))),
          db.select().from(reviewSchedule).where(and(eq(reviewSchedule.userId, userId), eq(reviewSchedule.itemType, 'EXERCISE'), eq(reviewSchedule.itemId, item.exerciseId ?? ''))),
        ]);
    const quests = await applyQuestEvents(ctx, events, { mine, all });
    stmts.push(
      db.insert(exerciseAttempts).values({ userId, sessionId: s.id, exerciseId: item.exerciseId ?? null, itemKey: key, type: item.type, skill: item.skill, answer, isCorrect: ok }),
      skillStmt(userId, item.skill, skillRow[0], ok),
    );
    if (item.vocabId) stmts.push(...reviewStmts(userId, 'WORD', item.vocabId, wordRev[0], ok, result.almost));
    if (item.exerciseId) stmts.push(...reviewStmts(userId, 'EXERCISE', item.exerciseId, exRev[0], ok, result.almost));
    stmts.push(...quests.stmts);
  }
  await atomic(stmts);

  const answeredCount = Object.values(state.answers).filter((a) => a.done).length;
  // Сборка предложения: объяснение формы («после X — винительный») показывается, только если выбрана неверная форма; при верных словах в другом
  // порядке или нехватке слов оно бы «объясняло» ошибку, которой нет.
  const { diagnosis, ...visible } = result;
  const note = diagnosis && diagnosis !== 'trap' ? null : (item.explanation ?? null);
  return { ...visible, explanation: note, retry, answered: answeredCount, total: items.length, ...(stop ? { stop: true } : {}) };
}

type FinishResult = Awaited<ReturnType<typeof finishOnce>>;

/**
 * Завершення сесії ідемпотентне: якщо відповідь загубилась у мережі й клієнт повторює запит,
 * повертається той самий збережений підсумок (replayed) — без нових нагород і без «session_closed».
 */
export async function finishSession(userId: string, sessionId: string): Promise<FinishResult & { replayed?: boolean }> {
  try {
    return await finishOnce(userId, sessionId);
  } catch (e) {
    if (!(e instanceof HttpError) || e.code !== 'session_closed') throw e;
    const s = await db.query.learningSessions.findFirst({ where: eq(learningSessions.id, sessionId) });
    const saved = s?.userId === userId && s.status === 'FINISHED' ? (s.state as { finishResult?: FinishResult }).finishResult : undefined;
    if (!saved) throw e;
    return { ...saved, replayed: true };
  }
}

async function finishOnce(userId: string, sessionId: string) {
  // Усе для підсумку — одним пакетом D1 (урок сесії — підзапитом за id сесії): сесія, контекст, урок і місто, прогрес уроку,
  // нагороджені проходження за добу, денна активність (за всіма можливими «сьогодні») і квести. Слова уроку (JOIN) — паралельно.
  const now = new Date();
  const lessonOf = sql`(SELECT lesson_id FROM learning_sessions WHERE id = ${sessionId})`;
  const [[sessionRows, settings, progress, sub, lessonRows, cityRows, ulpRows, rewardedRows, activityRows, mine, all], lw, cfg] = await Promise.all([
    db.batch([
      db.select().from(learningSessions).where(eq(learningSessions.id, sessionId)),
      ...ctxReads(userId, now),
      db.select().from(lessons).where(eq(lessons.id, lessonOf)),
      db.select({ cityId: cityRoutes.cityId }).from(cityRoutes).where(eq(cityRoutes.id, sql`(SELECT route_id FROM lessons WHERE id = ${lessonOf})`)),
      db.select().from(userLessonProgress).where(and(eq(userLessonProgress.userId, userId), eq(userLessonProgress.lessonId, lessonOf))),
      db
        .select({ finishedAt: learningSessions.finishedAt })
        .from(learningSessions)
        .where(
          and(
            eq(learningSessions.userId, userId),
            eq(learningSessions.lessonId, lessonOf),
            eq(learningSessions.status, 'FINISHED'),
            gt(learningSessions.xpAwarded, 0),
            gte(learningSessions.finishedAt, new Date(now.getTime() - 24 * 3600_000)),
          ),
        ),
      db.select().from(dailyActivity).where(and(eq(dailyActivity.userId, userId), inArray(dailyActivity.day, dayCandidates(now)))),
      ...questReads(userId, now),
    ]),
    db
      .select({ entryId: lessonWords.entryId, pl: vocabularyEntries.pl, translations: vocabularyEntries.translations, mine: userVocabulary.entryId })
      .from(lessonWords)
      .innerJoin(vocabularyEntries, eq(vocabularyEntries.id, lessonWords.entryId))
      .leftJoin(userVocabulary, and(eq(userVocabulary.entryId, lessonWords.entryId), eq(userVocabulary.userId, userId)))
      .where(eq(lessonWords.lessonId, lessonOf)),
    getRewards(),
  ]);
  const s = activeSession(userId, sessionRows[0]);
  const ctx = ctxFrom(userId, now, settings, progress, sub);
  const items = s.items as ExerciseItem[];
  const state = s.state as unknown as SessionState;
  const elapsed = Date.now() - s.startedAt.getTime();
  const isSpeed = s.mode === 'SPEED';
  // День останньої активності до цього уроку (для досягнення «Повернення в дорогу»).
  const prevActiveDay = ctx.progress.lastActiveDay;

  const answered = items.filter((i) => state.answers[i.key]?.done);
  if (!isSpeed && answered.length < items.length) throw badRequest('not_finished', 'Не всі вправи виконано');
  // Входной тест наград не даёт (нечего накручивать), а три «Не знаю» подряд честно занимают пару секунд: защита «слишком быстро» — только для уроков и тренировок.
  if (s.mode !== 'PLACEMENT' && elapsed < answered.length * MIN_MS_PER_ITEM) throw badRequest('too_fast');
  // Время занятия: урок можно продолжить через дни (2026-11-24), поэтому не больше 90 с на ответ — иначе «час» за 3-минутный урок.
  const spentSec = Math.min(Math.round(elapsed / 1000), answered.length * MAX_SEC_PER_ITEM, 3600);

  const counted = answered.filter((i) => !state.answers[i.key].skipped);
  const total = isSpeed ? items.length : counted.length;
  const correct = counted.filter((i) => state.answers[i.key].firstCorrect).length;
  const accuracy = total ? correct / total : 0;
  const p = ctx.progress;
  const key = `session:${s.id}`;
  const stmts: Stmt[] = [];

  const events: QuestEvents = {};
  let xp = 0;
  let zlotki = 0;
  let passed = true;
  let perfect = false;
  let newWords: { id: string; pl: string; translations: unknown }[] = [];
  let cityCompleted: null | { cityId: string; nextCity: unknown; rewards: unknown[] } = null;
  let levelConfirmed: Cefr | null = null;
  let placement: null | { level: Cefr; studyLevel: StudyLevel | null; unlocked: string[]; cities: string[] } = null;
  let studyLevelChange: null | { from: StudyLevel | null; to: StudyLevel | null; dir: 'up' | 'down' } = null;
  let firstWin = false;

  if (s.mode === 'LESSON' && s.lessonId) {
    const lesson = lessonRows[0];
    const cityId = cityRows[0]?.cityId ?? null;
    const ulp = ulpRows[0];
    const isBoss = lesson.kind === 'BOSS';
    passed = accuracy >= (isBoss || isMissionSlug(lesson.slug) ? BOSS_PASS_RATIO : LESSON_PASS_RATIO);
    // Автоподстройка уровня заданий (2026-11-16): считаются уроки в версии уровня игрока.
    const adapt = adaptLevel({ level: (p.studyLevel ?? null) as StudyLevel | null, up: p.levelUpRun, down: p.levelDownRun }, accuracy, state.variant ?? null);
    if (adapt.level !== p.studyLevel || adapt.up !== p.levelUpRun || adapt.down !== p.levelDownRun) {
      stmts.push(db.update(playerProgress).set({ studyLevel: adapt.level, levelUpRun: adapt.up, levelDownRun: adapt.down }).where(eq(playerProgress.userId, userId)));
      if (adapt.changed) studyLevelChange = { from: (p.studyLevel ?? null) as StudyLevel | null, to: adapt.level, dir: adapt.changed };
    }
    const firstCompletion = !ulp?.firstCompletedAt;
    // Повтори — це нагороджені проходження після першого, за останні 24 години.
    const replaysToday = firstCompletion ? 0 : rewardedRows.filter((r) => r.finishedAt && r.finishedAt > ulp!.firstCompletedAt!).length;
    const r = lessonReward({ cfg, correct, total, firstCompletion, replaysToday, isBoss, passed });
    xp = r.xp;
    zlotki = r.zlotki;
    perfect = r.perfect;

    if (passed) {
      const stars = accuracy === 1 ? 3 : accuracy >= 0.8 ? 2 : 1;
      const score = Math.round(accuracy * 100);
      stmts.push(
        db
          .insert(userLessonProgress)
          .values({ userId, lessonId: lesson.id, completions: 1, bestScore: score, stars, firstCompletedAt: now, lastCompletedAt: now })
          .onConflictDoUpdate({
            target: [userLessonProgress.userId, userLessonProgress.lessonId],
            set: {
              completions: sqlInc(userLessonProgress.completions, 1),
              bestScore: Math.max(ulp?.bestScore ?? 0, score),
              stars: Math.max(ulp?.stars ?? 0, stars),
              firstCompletedAt: ulp?.firstCompletedAt ?? now,
              lastCompletedAt: now,
            },
          }),
      );
      const newPerfect = perfect && (ulp?.stars ?? 0) < 3;
      const fresh = lw.filter((x) => !x.mine);
      stmts.push(
        db
          .update(playerProgress)
          .set({
            lessonsCompleted: sqlInc(playerProgress.lessonsCompleted, firstCompletion ? 1 : 0),
            perfectLessons: sqlInc(playerProgress.perfectLessons, newPerfect ? 1 : 0),
            exercisesCorrect: sqlInc(playerProgress.exercisesCorrect, correct),
            wordsLearned: sqlInc(playerProgress.wordsLearned, fresh.length),
          })
          .where(eq(playerProgress.userId, userId)),
      );
      // «Первая победа» (2026-11-24): первый в жизни пройденный урок (не повтор, не босс).
      firstWin = firstCompletion && !isBoss && p.lessonsCompleted === 0;
      p.lessonsCompleted += firstCompletion ? 1 : 0;
      p.perfectLessons += newPerfect ? 1 : 0;
      p.exercisesCorrect += correct;
      p.wordsLearned += fresh.length;
      events.LESSONS = 1;

      // Нові слова уроку → словник користувача + розклад повторень.
      if (fresh.length) {
        for (const part of chunks(fresh)) {
          stmts.push(
            db.insert(userVocabulary).values(part.map((x) => ({ userId, entryId: x.entryId, status: 'LEARNING' as const, timesSeen: 1 }))).onConflictDoNothing(),
            db
              .insert(reviewSchedule)
              .values(part.map((x) => ({ userId, itemType: 'WORD', itemId: x.entryId, intervalDays: 1, repetitions: 1, dueAt: new Date(now.getTime() + 86_400_000) })))
              .onConflictDoNothing(),
          );
        }
        newWords = fresh.map((x) => ({ id: x.entryId, pl: x.pl, translations: x.translations }));
        events.NEW_WORDS = fresh.length;
      }

      if (isBoss && cityId) {
        const done = await completeCity(userId, cityId, now);
        if (done) {
          cityCompleted = done.result;
          stmts.push(...done.stmts);
          events.CITY_COMPLETED = 1;
          if (done.currentCityId) p.currentCityId = done.currentCityId;
        }
      }
    }
  } else if (s.mode === 'EXAM' && s.lessonId) {
    const lesson = lessonRows[0];
    const prev = ulpRows[0];
    passed = accuracy >= EXAM_PASS_RATIO;
    if (passed) {
      const next = maxCefr(p.languageLevel, lesson.cefr);
      if (next !== p.languageLevel) {
        stmts.push(db.update(playerProgress).set({ languageLevel: next }).where(eq(playerProgress.userId, userId)));
        levelConfirmed = next;
      }
      // Нагорода за іспит — лише за перше складання.
      if (!prev?.firstCompletedAt) {
        xp = cfg.cityExamXp;
        zlotki = cfg.cityExamZlotki;
      }
    }
    const score = Math.round(accuracy * 100);
    stmts.push(
      db
        .insert(userLessonProgress)
        .values({ userId, lessonId: lesson.id, completions: 1, bestScore: score, stars: passed ? 3 : 0, firstCompletedAt: passed ? now : null, lastCompletedAt: now })
        .onConflictDoUpdate({
          target: [userLessonProgress.userId, userLessonProgress.lessonId],
          set: {
            completions: sqlInc(userLessonProgress.completions, 1),
            bestScore: Math.max(prev?.bestScore ?? 0, score),
            stars: passed ? 3 : (prev?.stars ?? 0),
            lastCompletedAt: now,
            firstCompletedAt: prev?.firstCompletedAt ?? (passed ? now : null),
          },
        }),
    );
  } else if (s.mode === 'PLACEMENT') {
    const res = applyPlacement(userId, items, state);
    placement = res.result;
    stmts.push(...res.stmts);
  } else {
    // Тренування: XP за правильні відповіді з денним лімітом.
    const act = activityRows.find((r) => r.day === ctx.day);
    // Premium — удвічі вищий денний ліміт XP за тренування.
    const left = Math.max(0, cfg.practiceXpDailyCap * (ctx.premium ? 2 : 1) - (act?.practiceXp ?? 0));
    xp = Math.min(left, correct * cfg.exerciseXp + (s.mode === 'FIVE_MIN' && total ? 5 : 0));
    // Разминка после вопроса дня (WARMUP) — как «5 минут»: в общем лимите XP тренировок и в заданиях «повтори» (находка проверки 2026-11-24).
    if (s.mode === 'REVIEW' || s.mode === 'MISTAKES' || s.mode === 'FIVE_MIN' || s.mode === 'WARMUP') events.REVIEWS = counted.filter((i) => i.vocabId || (s.mode !== 'FIVE_MIN' && s.mode !== 'WARMUP')).length;
  }

  const dialogues = answered.filter((i) => (i.type === 'DIALOGUE' || i.type === 'SITUATION') && state.answers[i.key].done).length;
  if (dialogues) events.DIALOGUES = dialogues;

  const reason = s.mode === 'LESSON' ? 'lesson' : s.mode.toLowerCase();
  const xpRes = grantXp(ctx, xp, reason, key);
  const zl = grantZlotki(userId, zlotki, reason, key, now);
  if (xpRes.granted) events.XP = xpRes.granted;
  const activity = touchActivity(ctx, {
    lessons: s.mode === 'LESSON' && passed ? 1 : 0,
    exercises: answered.length,
    correct,
    newWords: newWords.length,
    reviews: events.REVIEWS ?? 0,
    seconds: spentSec,
    practiceXp: ['REVIEW', 'MISTAKES', 'FIVE_MIN', 'SPEED', 'GRAMMAR', 'WARMUP'].includes(s.mode) ? xpRes.granted : 0,
  });

  const quests = await applyQuestEvents(ctx, events, { mine, all });

  await atomic([
    // Першим — закриття сесії з перевіркою версії: повторне завершення відкотить увесь пакет.
    saveSession(s, { status: 'FINISHED', finishedAt: now, correct, total, xpAwarded: xpRes.granted, zlotkiAwarded: zl.granted }),
    ...stmts,
    ...xpRes.stmts,
    ...zl.stmts,
    ...activity.stmts,
    ...quests.stmts,
  ]);

  // Досягнення — після запису: метрики (уроки, розділи міст, повторення) уже враховують цей урок.
  const returned = s.mode === 'LESSON' && passed && !!prevActiveDay && dayDiff(prevActiveDay, ctx.day) >= 7;
  const ach = await evaluateAchievements(userId, null, returned ? { RETURN: 1 } : {});

  const mistakes = counted.filter((i) => state.answers[i.key].firstCorrect === false).map((i) => ({ key: i.key, type: i.type, skill: i.skill }));

  const response = {
    mode: s.mode,
    passed,
    perfect,
    correct,
    total,
    accuracy: Math.round(accuracy * 100),
    mistakes,
    xp: xpRes.granted,
    zlotki: zl.granted,
    levelUp: xpRes.levelAfter > xpRes.levelBefore ? xpRes.levelAfter : null,
    streak: activity.streak,
    streakIncreased: activity.streakChanged,
    newWords,
    cityCompleted,
    levelConfirmed,
    placement,
    studyLevelChange,
    questsCompleted: quests.completed,
    achievements: ach.unlocked,
    firstWin,
    durationSec: spentSec,
  };
  // Нагороди досягнень і підсумок у сесії (для повторного запиту завершення; версія: +1 до вже закритої сесії) — одним пакетом.
  await atomic([
    ...ach.stmts,
    db
      .update(learningSessions)
      .set({ state: { ...state, finishResult: response } as unknown as Record<string, unknown>, version: s.version + 2 })
      .where(eq(learningSessions.id, s.id)),
  ]);
  return response;
}

/** Іспит міста складено: квиток до наступного міста, сувеніри, подорож. Експортовано для тестів нагород. */
export async function completeCity(userId: string, cityId: string, now: Date) {
  const [visit, cityRow] = await db.batch([
    db.select().from(userCities).where(and(eq(userCities.userId, userId), eq(userCities.cityId, cityId))),
    db.select().from(cities).where(eq(cities.id, cityId)),
  ]);
  if (visit[0]?.bossPassedAt) return null;
  const city = cityRow[0];
  const rewardSlugs = CITY_REWARDS[city.slug] ?? [];
  const [items, owned, ahead] = await db.batch([
    db.select().from(cosmeticItems).where(inArray(cosmeticItems.slug, rewardSlugs.length ? rewardSlugs : ['-'])),
    db.select({ itemId: userInventory.itemId }).from(userInventory).where(eq(userInventory.userId, userId)),
    db.select().from(cities).where(and(eq(cities.status, 'PUBLISHED'), gt(cities.order, city.order))).orderBy(asc(cities.order)),
  ]);
  const have = new Set(owned.map((o) => o.itemId));
  const stmts: Stmt[] = [
    db
      .insert(userCities)
      .values({ userId, cityId, bossPassedAt: now, completedAt: now })
      .onConflictDoUpdate({ target: [userCities.userId, userCities.cityId], set: { bossPassedAt: now, completedAt: now } }),
  ];
  const rewards = [];
  for (const item of items) {
    if (have.has(item.id)) continue;
    stmts.push(grantItem(userId, item.id, `city:${city.slug}`));
    rewards.push({ slug: item.slug, name: item.name, slot: item.slot });
  }
  // Złotki вместо прежних вещей (2026-11-30): ключ журнала — один раз на игрока и город.
  const zlotki = CITY_REWARD_ZLOTKI[city.slug] ?? 0;
  if (zlotki) stmts.push(...grantZlotki(userId, zlotki, `city-bonus:${city.slug}`, `city-bonus:${userId}:${cityId}`).stmts);
  let nextCity = null;
  let currentCityId: string | null = null;
  if (ahead.length) {
    const withLessons = new Set(
      (
        await db
          .selectDistinct({ cityId: cityRoutes.cityId })
          .from(lessons)
          .innerJoin(cityRoutes, eq(cityRoutes.id, lessons.routeId))
          .where(and(eq(lessons.status, 'PUBLISHED'), inArray(cityRoutes.cityId, ahead.map((c) => c.id))))
      ).map((r) => r.cityId),
    );
    // Наступна зупинка — найближче місто з уроками; міста без контенту дорогою відкриваються як «скоро»
    // і не блокують маршрут. Якщо уроків попереду немає взагалі — відкриваємо лише найближче.
    const targetIdx = ahead.findIndex((c) => withLessons.has(c.id));
    const opened = targetIdx < 0 ? ahead.slice(0, 1) : ahead.slice(0, targetIdx + 1);
    for (const c of opened) stmts.push(db.insert(userCities).values({ userId, cityId: c.id, unlockedAt: now }).onConflictDoNothing());
    const next = targetIdx < 0 ? ahead[0] : ahead[targetIdx];
    const hasLessons = targetIdx >= 0;
    if (hasLessons) {
      stmts.push(db.update(playerProgress).set({ currentCityId: next.id }).where(eq(playerProgress.userId, userId)));
      currentCityId = next.id;
    }
    nextCity = { id: next.id, slug: next.slug, name: next.name, namePl: next.namePl, emoji: next.emoji, hasLessons };
  }
  return { result: { cityId, nextCity, rewards, zlotki }, stmts, currentCityId };
}

/**
 * Итог входного теста v2 (2026-11-16): уровень — последний сданный блок (2 из 3), уровень заданий — A2 и выше.
 * Города не открываются: все начинают с первого города, задания — своего уровня (docs/superpowers/specs/2026-11-16-levels-design.md).
 */
function applyPlacement(userId: string, items: ExerciseItem[], state: SessionState) {
  const answers = items.filter((i) => state.answers[i.key]?.done && !state.answers[i.key].skipped).map((i) => ({ level: i.level ?? 'A0', correct: state.answers[i.key].firstCorrect }));
  const { level } = placementProgress(answers);
  const studyLevel = studyLevelFor(level);
  const stmts: Stmt[] = [
    db.update(userProfiles).set({ placementLevel: level }).where(eq(userProfiles.userId, userId)),
    db.update(playerProgress).set({ studyLevel, levelUpRun: 0, levelDownRun: 0 }).where(eq(playerProgress.userId, userId)),
  ];
  return { result: { level, studyLevel, unlocked: [] as string[], cities: [] as string[] }, stmts };
}
