/**
 * Місії «Польська в житті».
 * Клієнт отримує кроки без правильних відповідей; кожну відповідь перевіряє сервер.
 * Помилка — пояснення й нова спроба того самого кроку (історія не починається заново).
 * Перше проходження дає повну нагороду, повторні — невеликий XP раз на день.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { dayKey, diagnoseOrder, hasSpareTiles, normalize, orderVariants, seededRandom, shuffle, spareWords, type I18n } from '@polski-go/shared';
import { atomic, chunks, db, type Stmt } from '../db';
import { cosmeticItems, missionRuns, newId, reviewSchedule, subscriptions, userMissionSteps, userMissions, userSettings, userVocabulary, users, vocabularyEntries, xpEvents } from '../db/schema';
import { activeSubWhere, isPremium } from './premium';
import { MISSIONS, MISSIONS_SOON, missionBySlug, type Mission, type MissionStep } from '../content/missions';
import { SEASONS, isFreeSeasonMission, seasonBySlug, seasonState, type Season, type SeasonState } from '../content/seasons';
import { ACHIEVEMENTS } from '../content/gamification';
import { badRequest, forbidden, notFound, HttpError } from '../lib/errors';
import { evaluateAchievements } from './achievements';
import { applyQuestEvents } from './quests';
import { grantItem, grantXp, grantZlotki, loadCtx, touchActivity } from './rewards';

const REPEAT_XP = 10;
type Run = typeof missionRuns.$inferSelect;

const hashSeed = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

/** Слова фрази для збирання (без розділових знаків; багатослівні «пастки» лишаються одним блоком). */
export const tokensOf = (answer: string) => answer.replace(/[.,!?;:„”"]/g, ' ').split(/\s+/).filter(Boolean);
const cleanPhrase = (s: string) => normalize(s.replace(/[.,!?;:„”"]/g, ' '));

/**
 * Усі правильні фрази кроку «build»: еталон, вказані автором варіанти (`accept`) і допустимі порядки слів із запису (orderVariants.ts).
 * У польській порядок слів вільний, тому «Poproszę wodę i hot doga» так само вірно, як «Poproszę hot doga i wodę».
 */
const acceptedCache = new WeakMap<MissionStep, string[]>();
export function acceptedPhrases(step: MissionStep): string[] {
  let hit = acceptedCache.get(step);
  if (!hit) {
    hit = [step.answer!, ...(step.accept ?? []), ...orderVariants(step.answer!)];
    acceptedCache.set(step, hit);
  }
  return hit;
}

/**
 * Слова для збирання: слова еталона + слова, потрібні іншим правильним варіантам (інакше такий варіант не зібрати: «tutaj» замість «tu»)
 * + «пастки» (`extra`: форми, яких немає в жодному правильному варіанті).
 */
export function bankTokens(step: MissionStep): string[] {
  const out = tokensOf(step.answer!);
  const need = new Map<string, number>();
  for (const w of out) need.set(normalize(w), (need.get(normalize(w)) ?? 0) + 1);
  for (const phrase of acceptedPhrases(step).slice(1)) {
    const have = new Map<string, number>();
    for (const w of tokensOf(phrase)) {
      const k = normalize(w);
      have.set(k, (have.get(k) ?? 0) + 1);
      if ((have.get(k) ?? 0) > (need.get(k) ?? 0)) {
        out.push(w);
        need.set(k, have.get(k)!);
      }
    }
  }
  const known = new Set(out.map((w) => normalize(w)));
  for (const w of step.extra ?? []) if (!known.has(normalize(w))) out.push(w);
  return out;
}

/**
 * Крок для клієнта: без позначок правильності; порядок варіантів і слів стабільний для проходження.
 * `spare` — у банку є слова, не потрібні жодній правильній фразі (клієнт попереджає «потрібні не всі слова»; скарга 2026-12, spareTiles.ts).
 */
export function publicStep(m: Mission, step: MissionStep, seed: string) {
  const rnd = seededRandom(hashSeed(`${seed}:${step.id}`));
  const base = { id: step.id, kind: step.kind, line: step.line ?? null, task: step.task };
  if (step.kind === 'build') {
    const bank = bankTokens(step);
    const spare = hasSpareTiles(bank, acceptedPhrases(step).map((p) => [p]));
    return { ...base, tokens: shuffle(bank, rnd), ...(spare ? { spare: true } : {}) };
  }
  const order = shuffle(step.options!.map((_, i) => i), rnd);
  return { ...base, options: order.map((i) => ({ id: i, pl: step.options![i].pl ?? null, text: step.options![i].text ?? null })) };
}

function summaryOf(m: Mission) {
  return {
    slug: m.slug, category: m.category, tags: m.tags, city: m.city, scene: m.scene, title: m.title, goal: m.goal,
    minutes: m.minutes, xp: m.xp, zlotki: m.zlotki, steps: m.steps.length, rewardItem: m.rewardItem ?? null, premium: !!m.premium, season: m.season ?? null, channel: !!m.channel,
  };
}

/**
 * Доступ до місії сезонного пропуску: майбутній сезон — закритий для всіх; поточний — перша місія для всіх, решта з Premium;
 * минулий (архів) — лише з Premium. `locked` — бракує саме Premium (картка веде на екран Premium).
 */
export function seasonAccess(s: Season, slug: string, day: string, premium: boolean): { state: SeasonState; open: boolean; locked: boolean } {
  const state = seasonState(s, day);
  if (state === 'upcoming') return { state, open: false, locked: false };
  const free = state === 'active' && isFreeSeasonMission(s, slug);
  return { state, open: premium || free, locked: !premium && !free };
}

const dayNum = (day: string) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / 86_400_000;

export type MissionLock = 'premium' | 'channel' | null;

export async function listMissions(userId: string, now = new Date()) {
  const [mine, active, sub, settings, me] = await db.batch([
    db.select().from(userMissions).where(eq(userMissions.userId, userId)),
    db.select({ slug: missionRuns.missionSlug, step: missionRuns.step }).from(missionRuns).where(and(eq(missionRuns.userId, userId), eq(missionRuns.status, 'ACTIVE'))),
    db.select({ id: subscriptions.id }).from(subscriptions).where(activeSubWhere(userId, now)).limit(1),
    db.select({ timezone: userSettings.timezone }).from(userSettings).where(eq(userSettings.userId, userId)),
    db.select({ channelJoinedAt: users.channelJoinedAt }).from(users).where(eq(users.id, userId)),
  ]);
  const premium = sub.length > 0;
  const channelJoined = !!me[0]?.channelJoinedAt;
  const day = dayKey(now, settings[0]?.timezone ?? 'Europe/Warsaw');
  const item = (m: Mission) => {
    const u = mine.find((x) => x.missionSlug === m.slug);
    const a = active.find((x) => x.slug === m.slug);
    // lock — чего не хватает: 'premium' (сцена Premium без Premium — картка веде на екран Premium) або 'channel'
    // (миссия канала без подтверждённой подписки — картка открывает панель подписки). locked — есть ли замок.
    const lock: MissionLock = m.premium && !premium ? 'premium' : m.channel && !channelJoined ? 'channel' : null;
    return { ...summaryOf(m), locked: lock !== null, lock, completions: u?.completions ?? 0, flawless: (u?.flawless ?? 0) > 0, inProgress: a ? a.step : null };
  };
  const season = (s: Season) => {
    const state = seasonState(s, day);
    const missions = s.missions.map((slug) => {
      const access = seasonAccess(s, slug, day, premium);
      return { ...item(missionBySlug(slug)!), locked: access.locked, lock: access.locked ? ('premium' as const) : null, open: access.open, free: isFreeSeasonMission(s, slug) };
    });
    const done = missions.filter((m) => m.completions > 0).length;
    const ach = ACHIEVEMENTS.find((a) => a.slug === s.achievement);
    return {
      slug: s.slug, title: s.title, tagline: s.tagline, city: s.city, scene: s.scene, color: s.color, start: s.start, end: s.end, state,
      // Днів до кінця, включно з сьогоднішнім; до початку — для майбутнього сезону.
      daysLeft: state === 'active' ? dayNum(s.end) - dayNum(day) + 1 : null,
      startsIn: state === 'upcoming' ? dayNum(s.start) - dayNum(day) : null,
      done, total: missions.length,
      reward: { achievement: s.achievement, zlotki: ach?.zlotki ?? 0, done: done === missions.length },
      missions,
    };
  };
  const seasons = SEASONS.map(season);
  return {
    // Місії пропусків — лише в `pass`: у загальному списку їх немає.
    missions: MISSIONS.filter((m) => !m.season).map(item),
    soon: MISSIONS_SOON,
    pass: {
      premium,
      current: seasons.find((s) => s.state === 'active') ?? null,
      upcoming: seasons.filter((s) => s.state === 'upcoming').sort((a, b) => a.start.localeCompare(b.start)),
      archive: seasons.filter((s) => s.state === 'archive').sort((a, b) => b.start.localeCompare(a.start)),
    },
  };
}

async function activeRun(userId: string, slug: string): Promise<Run | undefined> {
  const [run] = await db
    .select()
    .from(missionRuns)
    .where(and(eq(missionRuns.userId, userId), eq(missionRuns.missionSlug, slug), eq(missionRuns.status, 'ACTIVE')))
    .orderBy(desc(missionRuns.startedAt))
    .limit(1);
  return run;
}

function runView(m: Mission, run: Run) {
  return {
    runId: run.id, step: run.step, mistakes: run.mistakes, hints: run.hints,
    mission: { ...summaryOf(m), intro: m.intro, note: m.note ?? null, npc: m.npc, steps: m.steps.map((s) => publicStep(m, s, run.id)) },
  };
}

/** Почати місію або продовжити незавершене проходження. */
export async function startMission(userId: string, slug: string, now = new Date()) {
  const m = missionBySlug(slug);
  if (!m) throw notFound('mission_not_found');
  if (m.premium && !(await isPremium(userId))) throw forbidden('premium_required');
  if (m.channel) {
    const me = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { channelJoinedAt: true } });
    if (!me?.channelJoinedAt) throw forbidden('channel_required');
  }
  if (m.season) {
    const ctx = await loadCtx(userId, now);
    const access = seasonAccess(seasonBySlug(m.season)!, slug, ctx.day, ctx.premium);
    if (access.state === 'upcoming') throw forbidden('season_not_started');
    if (!access.open) throw forbidden('premium_required');
  }
  const existing = await activeRun(userId, slug);
  if (existing) return runView(m, existing);
  const run: Run = { id: newId(), userId, missionSlug: slug, step: 0, mistakes: 0, hints: 0, stepFailed: false, status: 'ACTIVE', version: 0, startedAt: new Date(), finishedAt: null };
  await db.insert(missionRuns).values(run);
  return runView(m, run);
}

async function loadRun(userId: string, runId: string) {
  const [run] = await db.select().from(missionRuns).where(and(eq(missionRuns.id, runId), eq(missionRuns.userId, userId)));
  if (!run) throw notFound('run_not_found');
  if (run.status !== 'ACTIVE') throw badRequest('run_finished');
  const m = missionBySlug(run.missionSlug);
  if (!m) throw notFound('mission_not_found');
  return { run, m };
}

const bump = (run: Run, set: Partial<Run>) =>
  db.update(missionRuns).set({ ...set, version: run.version + 1 }).where(eq(missionRuns.id, run.id));

/** Підказка до поточного кроку: позначає крок як «не з першої спроби». */
export async function missionHint(userId: string, runId: string, stepIdx: number) {
  const { run, m } = await loadRun(userId, runId);
  if (stepIdx !== run.step) throw new HttpError(409, 'conflict', 'Крок уже змінився');
  const step = m.steps[run.step];
  await atomic([bump(run, { hints: run.hints + 1, stepFailed: true })]);
  return { hint: step.hint };
}

function isCorrect(step: MissionStep, answer: { option?: number; text?: string }) {
  if (step.kind === 'build') {
    const given = cleanPhrase(answer.text ?? '');
    return acceptedPhrases(step).some((a) => cleanPhrase(a) === given);
  }
  const opt = step.options![answer.option ?? -1];
  if (!opt) throw badRequest('bad_option');
  return opt.ok;
}

const WHY_ORDER: I18n = {
  uk: 'Слова вибрано правильно, але порядок не підходить. Спробуй переставити їх.',
  ru: 'Слова выбраны правильно, но порядок не подходит. Попробуй переставить их.',
  en: 'The words are right, but the order doesn’t work. Try rearranging them.',
};
const WHY_MISSING: I18n = {
  uk: 'Усі вибрані слова потрібні, але їх бракує: у фразі слів більше.',
  ru: 'Все выбранные слова нужны, но их не хватает: во фразе слов больше.',
  en: 'Every word you chose belongs, but some are missing: the phrase has more words.',
};
const WHY_MIXED: I18n = {
  uk: 'Не зовсім: слова з різних варіантів змішалися. Склади фразу ще раз.',
  ru: 'Не совсем: слова из разных вариантов перемешались. Собери фразу ещё раз.',
  en: 'Not quite: words from different versions got mixed. Build the phrase again.',
};

/**
 * Клієнт надсилає фразу текстом (плашки через пробіл). Плашки з кількох слів («hot dog») знаходимо в тексті назад, щоб назвати зайву плашку
 * цілою, а не по словах.
 */
function tilesIn(text: string, bank: readonly string[]): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const multi = bank.map((t) => normalize(t).split(' ')).filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    const hit = multi.find((w) => w.every((x, k) => i + k < words.length && normalize(words[i + k]) === x));
    const n = hit?.length ?? 1;
    out.push(words.slice(i, i + n).join(' '));
    i += n;
  }
  return out;
}

/** Зайві плашки у відповіді «build»: без них фраза правильна (spareTiles.ts); null, якщо помилка в іншому. */
export function buildExtras(step: MissionStep, text: string): string[] | null {
  return spareWords(acceptedPhrases(step).map((p) => [p]), tilesIn(text, bankTokens(step)));
}

const quote = (ws: string[], open: string, close: string) => ws.map((w) => `${open}${w}${close}`).join(', ');
function extraWhy(ws: string[]): I18n {
  const many = ws.length > 1;
  return {
    uk: `${many ? 'Зайві слова' : 'Зайве слово'}: ${quote(ws, '«', '»')}. Без ${many ? 'них' : 'нього'} фраза правильна.`,
    ru: `${many ? 'Лишние слова' : 'Лишнее слово'}: ${quote(ws, '«', '»')}. Без ${many ? 'них' : 'него'} фраза верна.`,
    en: `${many ? 'Extra words' : 'Extra word'}: ${quote(ws, '“', '”')}. The phrase is right without ${many ? 'them' : 'it'}.`,
  };
}

/**
 * Пояснення до неправильної відповіді «build»: за словами відповіді, а не за самим фактом помилки. Пояснення форми («після poproszę —
 * знахідний відмінок») лишається лише тоді, коли вибрано хибну форму (woda замість wodę); якщо форми правильні, а порядок інший або слів бракує,
 * про відмінок не мовимо (скарга власника 2026-11-07: «приложение не должно объяснять ошибку падежом, если падеж использован правильно»).
 */
export function buildWhy(step: MissionStep, text: string): I18n {
  const accepted = acceptedPhrases(step).map((p) => [p]);
  const given = text.split(/\s+/).filter(Boolean);
  const diagnosis = diagnoseOrder(accepted, given);
  // Зайві плашки називаємо; якщо серед них хибна форма («woda» поруч із «wodę»), пояснення форми лишається поруч.
  const extras = buildExtras(step, text);
  if (extras) {
    const why = extraWhy(extras);
    return diagnosis === 'trap' ? { uk: `${why.uk} ${step.explain.uk}`, ru: `${why.ru} ${step.explain.ru}`, en: `${why.en} ${step.explain.en}` } : why;
  }
  switch (diagnosis) {
    case 'trap': return step.explain;
    case 'order': return WHY_ORDER;
    case 'missing': return WHY_MISSING;
    default: return WHY_MIXED;
  }
}

/** Відповідь на крок. Правильна — перехід далі (на останньому кроці — завершення й нагороди). */
export async function answerMission(userId: string, runId: string, stepIdx: number, answer: { option?: number; text?: string }) {
  const { run, m } = await loadRun(userId, runId);
  if (stepIdx !== run.step) throw new HttpError(409, 'conflict', 'Крок уже змінився');
  const step = m.steps[run.step];
  const correct = isCorrect(step, answer);
  const reveal = { line: step.line ?? null, explain: step.explain };

  if (!correct) {
    await atomic([bump(run, { mistakes: run.mistakes + 1, stepFailed: true })]);
    const why: I18n | undefined = step.kind === 'build' ? buildWhy(step, answer.text ?? '') : (step.options![answer.option!].why ?? step.explain);
    return { correct: false, why, mistakes: run.mistakes + 1 };
  }

  const firstTry = !run.stepFailed;
  const stepKey = `${m.slug}:${step.id}`;
  const stepStmt = db
    .insert(userMissionSteps)
    .values({ userId, stepKey, firstTry })
    .onConflictDoUpdate({ target: [userMissionSteps.userId, userMissionSteps.stepKey], set: { firstTry: sql`max(${userMissionSteps.firstTry}, ${firstTry ? 1 : 0})` } });
  const last = run.step === m.steps.length - 1;
  if (!last) {
    await atomic([bump(run, { step: run.step + 1, stepFailed: false }), stepStmt]);
    return { correct: true, firstTry, ...reveal, next: run.step + 1 };
  }
  const finished = await finishMission(userId, run, m, firstTry, stepStmt);
  return { correct: true, firstTry, ...reveal, next: null, finished };
}

async function finishMission(userId: string, run: Run, m: Mission, lastFirstTry: boolean, stepStmt: Stmt) {
  const ctx = await loadCtx(userId);
  const now = ctx.now;
  const flawless = run.mistakes === 0 && run.hints === 0 && lastFirstTry;
  const [prevRow, vocab, rewardRow] = await Promise.all([
    db.select().from(userMissions).where(and(eq(userMissions.userId, userId), eq(userMissions.missionSlug, m.slug))),
    db.select({ id: vocabularyEntries.id, pl: vocabularyEntries.pl, translations: vocabularyEntries.translations }).from(vocabularyEntries)
      .where(inArray(vocabularyEntries.pl, [...new Set(m.steps.flatMap((s) => s.words ?? []))].concat('-'))),
    m.rewardItem
      ? db.select({ id: cosmeticItems.id, slug: cosmeticItems.slug, name: cosmeticItems.name, slot: cosmeticItems.slot }).from(cosmeticItems).where(and(eq(cosmeticItems.slug, m.rewardItem), eq(cosmeticItems.isActive, true)))
      : Promise.resolve([]),
  ]);
  const prev = prevRow[0];
  const first = !prev;
  // Перше проходження — повна нагорода; повторне — невеликий XP раз на день за місію.
  const xpKey = first ? `mission:${userId}:${m.slug}` : `mission:${userId}:${m.slug}:${ctx.day}`;
  const already = await db.query.xpEvents.findFirst({ where: eq(xpEvents.idempotencyKey, xpKey), columns: { id: true } });
  const xp = grantXp(ctx, already ? 0 : first ? m.xp : REPEAT_XP, 'mission', xpKey);
  const zl = grantZlotki(userId, first ? m.zlotki : 0, 'mission', `mission:${userId}:${m.slug}`, now);
  const elapsed = Math.min(Math.round((now.getTime() - run.startedAt.getTime()) / 1000), 1800);
  const activity = touchActivity(ctx, { exercises: m.steps.length + run.mistakes, correct: m.steps.length, seconds: elapsed });
  // XP миссии засчитывается в задания «Получи N XP» так же, как XP урока. Миссия — это диалог с жителем города, поэтому
  // она засчитывается и в задания «Поговори» / «Собеседник» (раньше считались только диалоги в уроках; владелец 2026-11-15 решил,
  // что задание требует говорить вслух, хотя проверки речи в игре нет).
  const quests = await applyQuestEvents(ctx, { XP: xp.granted, DIALOGUES: 1 });

  const known = new Set(
    vocab.length
      ? (await db.select({ id: userVocabulary.entryId }).from(userVocabulary).where(and(eq(userVocabulary.userId, userId), inArray(userVocabulary.entryId, vocab.map((v) => v.id))))).map((r) => r.id)
      : [],
  );
  const fresh = vocab.filter((v) => !known.has(v.id));

  const stmts: Stmt[] = [
    // Першим — закриття проходження з перевіркою версії: паралельне завершення відкотить пакет.
    bump(run, { step: m.steps.length, status: 'FINISHED', finishedAt: now }),
    stepStmt,
    db
      .insert(userMissions)
      .values({ userId, missionSlug: m.slug, completions: 1, flawless: flawless ? 1 : 0, bestMistakes: run.mistakes, firstCompletedAt: now, lastCompletedAt: now })
      .onConflictDoUpdate({
        target: [userMissions.userId, userMissions.missionSlug],
        set: {
          completions: sql`${userMissions.completions} + 1`,
          flawless: sql`${userMissions.flawless} + ${flawless ? 1 : 0}`,
          bestMistakes: sql`min(${userMissions.bestMistakes}, ${run.mistakes})`,
          lastCompletedAt: now,
        },
      }),
    ...xp.stmts,
    ...zl.stmts,
    ...activity.stmts,
    ...quests.stmts,
  ];
  // Костюм за місію — лише за перше проходження (повторна видача ігнорується первинним ключем).
  const reward = first ? (rewardRow[0] ?? null) : null;
  if (reward) stmts.push(grantItem(userId, reward.id, `mission:${m.slug}`));
  // Вирази місії → словник і розклад повторень (перше повторення — завтра).
  if (fresh.length) {
    for (const part of chunks(fresh)) {
      stmts.push(
        db.insert(userVocabulary).values(part.map((v) => ({ userId, entryId: v.id, status: 'LEARNING' as const, timesSeen: 1 }))).onConflictDoNothing(),
        db
          .insert(reviewSchedule)
          .values(part.map((v) => ({ userId, itemType: 'WORD', itemId: v.id, intervalDays: 1, repetitions: 1, dueAt: new Date(now.getTime() + 86_400_000) })))
          .onConflictDoNothing(),
      );
    }
  }
  await atomic(stmts);

  // Досягнення — після запису, щоб метрики місій уже враховували це проходження. XP дня вже в daily_activity:
  // додатковий TODAY_XP рахував би його вдруге (денна мета «виконувалась» раніше, ніж насправді).
  const ach = await evaluateAchievements(userId, null);
  if (ach.stmts.length) await atomic(ach.stmts);

  return {
    first, flawless, mistakes: run.mistakes, hints: run.hints, xp: xp.granted, zlotki: zl.granted,
    levelUp: xp.levelAfter > xp.levelBefore ? xp.levelAfter : null, streak: activity.streak, streakIncreased: activity.streakChanged,
    phrases: m.phrases, newWords: fresh.map((v) => ({ id: v.id, pl: v.pl, translations: v.translations })), achievements: ach.unlocked,
    reward: reward ? { slug: reward.slug, name: reward.name, slot: reward.slot } : null,
  };
}
