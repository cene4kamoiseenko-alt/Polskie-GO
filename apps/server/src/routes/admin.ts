/**
 * API адмін-панелі. Ролі: SUPERADMIN (усе), EDITOR (контент), SUPPORT (користувачі, платежі — перегляд).
 * Кожна зміна записується в admin_audit_logs.
 */
import { emptyIfNoTable, recentErrors } from '../services/error-log';
import { channelLinkCode, channelOverview, editChannelPost, moveChannelPost, ownChannelPost, rebuildChannelPlanFromTomorrow, setChannelPostStatus, unlinkChannelOwner, updateChannelSettings } from '../services/channel-admin';
import { CHANNEL_SLOTS, readChannelSettings, TIME_RE } from '../channel/state';
import { perfSummary } from '../services/perf';
import { contentReadiness, type ContentReadiness } from '../content/readiness';
import { CITY_CONTENT } from '../content/seed';
import { INSIGHT_DAYS, adminInsights, retentionReport, sourceKey } from '../services/admin-insights';
import { attention, auditLog, paymentsSummary } from '../services/admin-ops';
import { campaignAudience, campaignText, findTelegramPlayer, sendBotText } from '../services/campaigns';
import { leagueAdminReport } from '../services/league';
import { engagementFor, engagementReport, segmentWhere, SEGMENTS, type Segment } from '../services/admin-engagement';
import { DAY_FILTERS, dailyOverview, dailyQuestions, dayReport, explainPerson, userDailyQuiz } from '../services/daily-quiz-admin';
import { replacePlanItem, setDaySkipped, setQuestionDisabled } from '../bot/daily/plan';
import { sendDailyTest } from '../bot/daily/send';
import { readEngageState, writeEngageState } from '../bot/engage/state';
import { engageOverview, sendEngageTest } from '../services/engage-admin';
import { addDays, DAILY_LEVELS, isDayEditable, readDailyRun, readDailyState, SEND_AT_RE, warsawDay, writeDailyState } from '../bot/daily/state';
import type { QuizScene } from '../bot/quiz/scenes';
import { timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { and, asc, count, desc, eq, getTableColumns, gt, gte, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { z, type ZodTypeAny } from 'zod';
import { CEFR_LEVELS, EXERCISE_TYPES, DEFAULT_REWARDS } from '@polski-go/shared';
import { getBindings } from '../env';
import { atomic, chunks, db, isUniqueViolation } from '../db';
import { createAudioJob, listAudioJobs, resumeAudioJob, stopAudioJob, tickAudioJob } from '../services/audio-jobs';
import * as t from '../db/schema';
import { forgetUser, requireAdmin } from '../auth';
import { listReports, resolveReports } from '../services/reports';
import { listExerciseReports, resolveExerciseReports } from '../services/exercise-reports';
import { body, edgeRateLimit, query, rateLimit, type AppEnv } from '../hono';
import { HttpError, badRequest, notFound } from '../lib/errors';
import { hashPassword, verifyPassword, verifyPasswordDummy } from '../lib/password';
import { assertLoginAllowed, recordLoginFailure } from '../services/admin-guard';
import { signToken } from '../lib/token';
import { invalidateRewards } from '../services/gameConfig';
import {
  TTS_PROVIDER_IDS, buildProvider, cacheLabel, configuredProviders, contentPhrases, envVoice, listPolishVoices, migrateLegacyCacheKeys, synthesize, ttsCacheStats, ttsConfigured, ttsInputText, ttsProvider,
  ttsRuntime, ttsStatus,
} from '../services/tts';
import { AZURE_PL_VOICES, BENCHMARK_PHRASES, ELEVENLABS_PL_MODELS, GOOGLE_PL_VOICES, estimateUsd, priceFor } from '../services/tts-catalog';
import { pronunciationRisks } from '../services/tts-pronunciation';
import { ttsSpendSummary } from '../services/quota';
import { AUDIENCE_FILTERS, audience } from '../services/bot-audience';
import { refundPayment } from '../services/payments';
import { TRAFFIC_CHANNELS, createLink, linkUrls, newPlayerChannels, sourceOf, trafficReport, updateLink } from '../services/traffic';
import { closeSupport, listSupport, replySupport } from '../services/support';
import { benchmarkPlan } from '../services/tts-benchmark';
import { LIBRARY_MODELS, generateBatch, libraryAccount, libraryAvailable, libraryEnabled, librarySummary, libraryVoice, readyUnits, verifyUnits } from '../services/audio-library';
import { readBotConfig } from '../bot/maintain';
import { runSetup } from '../bot/setup';
import { inlineSummary } from '../bot/inline';

const i18n = z.object({ uk: z.string().min(1), ru: z.string().optional(), en: z.string().optional(), pl: z.string().optional() });
const status = z.enum(['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED']);
const campaignText4k = z.string().max(4000);
const campaignMessage = z.object({ uk: campaignText4k.min(1), ru: campaignText4k.optional(), en: campaignText4k.optional() });
const json = z.any();

type Role = 'SUPERADMIN' | 'EDITOR' | 'SUPPORT';

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function audit(c: Context<AppEnv>, action: string, entity: string, entityId?: string | null, details?: unknown) {
  await db.insert(t.adminAuditLogs).values({ adminId: c.get('admin')?.id ?? null, action, entity, entityId: entityId ?? null, details: details ?? null });
}

type Row = Record<string, unknown> & { id?: string };

type Resource = {
  table: SQLiteTable;
  schema: z.ZodObject<Record<string, ZodTypeAny>>;
  orderBy: string[];
  search?: string[];
  filters?: string[];
  /** Додаткові пов'язані дані для списку (як include у старому API). */
  enrich?: (rows: Row[]) => Promise<Row[]>;
  roles: ('EDITOR' | 'SUPPORT')[];
  idField?: string;
};

/**
 * D1 принимает не больше 100 параметров в запросе: «IN (…)» по странице в 500 строк падал (журнал ошибок 2026-11-22,
 * /api/admin/resources/lessons). Длинный список id — частями по IN_PART.
 */
const IN_PART = 90;
async function inParts<T>(ids: string[], run: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks([...new Set(ids)], IN_PART)) out.push(...(await run(part)));
  return out;
}

async function countBy(table: SQLiteTable, col: SQLiteColumn, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await inParts(ids, (part) => db.select({ k: col, n: count() }).from(table).where(inArray(col, part)).groupBy(col));
  return new Map(rows.map((r) => [r.k as string, r.n]));
}

/** Ресурси з універсальним CRUD. Поля поза схемою ігноруються. */
const RESOURCES: Record<string, Resource> = {
  cities: {
    table: t.cities, roles: ['EDITOR'], orderBy: ['order'], search: ['slug', 'namePl'],
    schema: z.object({ slug: z.string().regex(/^[a-z0-9-]+$/), order: z.number().int(), namePl: z.string(), name: i18n, theme: i18n, description: i18n, cefr: z.enum(CEFR_LEVELS), mapX: z.number(), mapY: z.number(), emoji: z.string(), color: z.string(), ticketLessons: z.number().int().min(0), status }),
  },
  routes: {
    table: t.cityRoutes, roles: ['EDITOR'], orderBy: ['cityId', 'order'], search: ['slug'], filters: ['cityId'],
    enrich: async (rows) => {
      const cityIds = [...new Set(rows.map((r) => r.cityId as string))];
      const cs = await inParts(cityIds, (part) => db.select({ id: t.cities.id, namePl: t.cities.namePl }).from(t.cities).where(inArray(t.cities.id, part)));
      const n = await countBy(t.lessons, t.lessons.routeId, rows.map((r) => r.id!));
      return rows.map((r) => ({ ...r, city: cs.find((c) => c.id === r.cityId) ?? null, _count: { lessons: n.get(r.id!) ?? 0 } }));
    },
    schema: z.object({ cityId: z.string(), slug: z.string().regex(/^[a-z0-9-]+$/), order: z.number().int(), title: i18n, description: i18n, icon: z.string(), status }),
  },
  lessons: {
    table: t.lessons, roles: ['EDITOR'], orderBy: ['routeId', 'order'], search: ['slug'], filters: ['routeId', 'kind', 'status'],
    enrich: async (rows) => {
      const routeIds = [...new Set(rows.map((r) => r.routeId as string).filter(Boolean))];
      const rs = await inParts(routeIds, (part) => db.select({ id: t.cityRoutes.id, slug: t.cityRoutes.slug }).from(t.cityRoutes).where(inArray(t.cityRoutes.id, part)));
      const n = await countBy(t.exercises, t.exercises.lessonId, rows.map((r) => r.id!));
      return rows.map((r) => ({ ...r, route: rs.find((x) => x.id === r.routeId) ?? null, _count: { exercises: n.get(r.id!) ?? 0 } }));
    },
    schema: z.object({ routeId: z.string().nullable(), slug: z.string().regex(/^[a-z0-9-]+$/), order: z.number().int(), kind: z.enum(['LESSON', 'BOSS', 'EXAM', 'PLACEMENT']), title: i18n, topic: i18n, cefr: z.enum(CEFR_LEVELS), difficulty: z.number().int().min(1).max(5), explanation: i18n, examples: json, isPremium: z.boolean(), status }),
  },
  exercises: {
    table: t.exercises, roles: ['EDITOR'], orderBy: ['lessonId', 'order'], filters: ['lessonId', 'type'],
    schema: z.object({ lessonId: z.string(), order: z.number().int(), type: z.enum(EXERCISE_TYPES), skill: z.string().min(1), data: z.record(z.string(), z.any()), explanation: i18n.nullable(), audioUrl: z.string().nullable(), imageUrl: z.string().nullable() }),
  },
  vocabulary: {
    table: t.vocabularyEntries, roles: ['EDITOR'], orderBy: ['pl'], search: ['pl'], filters: ['cefr', 'status'],
    schema: z.object({ pl: z.string().min(1), pos: z.string(), translations: i18n, pronunciation: z.string().nullable(), forms: json, examples: json, cefr: z.enum(CEFR_LEVELS), topics: z.array(z.string()), emoji: z.string().nullable(), audioUrl: z.string().nullable(), imageUrl: z.string().nullable(), status }),
  },
  quests: {
    table: t.quests, roles: ['EDITOR'], orderBy: ['kind', 'order'], search: ['slug'], filters: ['kind'],
    enrich: async (rows) => {
      const n = await countBy(t.questSteps, t.questSteps.questId, rows.map((r) => r.id!));
      return rows.map((r) => ({ ...r, _count: { steps: n.get(r.id!) ?? 0 } }));
    },
    schema: z.object({ slug: z.string(), kind: z.enum(['DAILY', 'WEEKLY', 'STORY', 'EVENT']), title: i18n, description: i18n, metric: z.enum(['LESSONS', 'XP', 'NEW_WORDS', 'REVIEWS', 'PERFECT_STREAK', 'DIALOGUES', 'LISTENING', 'CITY_COMPLETED', 'STORY']), target: z.number().int().min(1), xpReward: z.number().int().min(0), zlotkiReward: z.number().int().min(0), rewardItemId: z.string().nullable(), cityId: z.string().nullable(), icon: z.string(), isPremium: z.boolean(), status, order: z.number().int() }),
  },
  questSteps: {
    table: t.questSteps, roles: ['EDITOR'], orderBy: ['questId', 'order'], filters: ['questId'],
    schema: z.object({ questId: z.string(), order: z.number().int(), data: z.object({ title: i18n, start: z.string(), nodes: z.record(z.string(), z.any()) }) }),
  },
  achievements: {
    table: t.achievements, roles: ['EDITOR'], orderBy: ['order'], search: ['slug'],
    schema: z.object({ slug: z.string(), title: i18n, description: i18n, icon: z.string(), metric: z.enum(['LESSONS', 'STREAK', 'WORDS', 'XP', 'PERFECT_LESSONS', 'CITIES', 'PURCHASES', 'FRIENDS', 'STORY_QUESTS']), threshold: z.number().int().min(1), zlotkiReward: z.number().int().min(0), rewardItemId: z.string().nullable(), order: z.number().int(), isActive: z.boolean() }),
  },
  items: {
    table: t.cosmeticItems, roles: ['EDITOR'], orderBy: ['slot', 'order'], search: ['slug'], filters: ['slot'],
    schema: z.object({ slug: z.string(), slot: z.enum(['HAT', 'GLASSES', 'SCARF', 'JACKET', 'BACKPACK', 'SHOES', 'ACCESSORY', 'COSTUME', 'FURNITURE', 'DECOR', 'SOUVENIR', 'HOUSING', 'FRAME', 'OUTFIT']), name: i18n, assetKey: z.string(), price: z.number().int().min(0), rarity: z.enum(['common', 'rare', 'epic', 'legendary']), isPremium: z.boolean(), rewardOnly: z.boolean(), cityId: z.string().nullable(), isActive: z.boolean(), order: z.number().int() }),
  },
  plans: {
    table: t.subscriptionPlans, roles: [], orderBy: ['order'], idField: 'code',
    schema: z.object({ code: z.string().regex(/^[A-Z0-9_]+$/), months: z.number().int().min(1), priceStars: z.number().int().min(1).max(100000), recurring: z.boolean(), title: i18n, isActive: z.boolean(), order: z.number().int() }),
  },
  campaigns: {
    table: t.notificationCampaigns, roles: [], orderBy: ['-createdAt'],
    // Telegram принимает сообщение до 4096 символов — с запасом.
    schema: z.object({ kind: z.enum(['reminder', 'new_lessons', 'new_city', 'event', 'challenge']), title: z.string().min(1).max(100), message: campaignMessage }),
  },
};

const columnsOf = (r: Resource) => getTableColumns(r.table) as Record<string, SQLiteColumn>;
const idCol = (r: Resource) => columnsOf(r)[r.idField ?? 'id'];

function guard(c: Context<AppEnv>, name: string, write: boolean): Resource {
  const res = RESOURCES[name];
  if (!res) throw notFound();
  const role = c.get('admin')!.role;
  if (role === 'SUPERADMIN') return res;
  if (!res.roles.includes(role as 'EDITOR' | 'SUPPORT')) throw new HttpError(403, 'forbidden');
  if (write && role === 'SUPPORT') throw new HttpError(403, 'forbidden');
  return res;
}

function needRole(c: Context<AppEnv>, ...roles: Role[]) {
  if (!roles.includes(c.get('admin')!.role)) throw new HttpError(403, 'forbidden');
}

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.post('/login', edgeRateLimit('RL_ADMIN'), rateLimit(10, 5 * 60_000, 'admin-login'), async (c) => {
  const { email, password } = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).parse(await body(c));
  // Адрес пишется так, как его видит Cloudflare (подделать нельзя); без него (тесты, локально) все считаются одним адресом.
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  await assertLoginAllowed(email.toLowerCase(), ip);
  let admin = await db.query.adminUsers.findFirst({ where: eq(t.adminUsers.email, email) });
  // Перший вхід: суперадмін створюється з секретів ADMIN_EMAIL / ADMIN_PASSWORD Worker.
  const env = getBindings();
  if (!admin && env.ADMIN_EMAIL && env.ADMIN_PASSWORD && email === env.ADMIN_EMAIL && safeEqual(password, env.ADMIN_PASSWORD)) {
    [admin] = await db
      .insert(t.adminUsers)
      .values({ email, name: 'Super Admin', role: 'SUPERADMIN', passwordHash: await hashPassword(password) })
      .onConflictDoNothing()
      .returning();
    admin ??= await db.query.adminUsers.findFirst({ where: eq(t.adminUsers.email, email) });
  }
  const ok = admin && admin.isActive ? await verifyPassword(password, admin.passwordHash) : await verifyPasswordDummy(password);
  if (!admin || !ok) {
    await recordLoginFailure(email.toLowerCase(), ip);
    throw new HttpError(401, 'invalid_credentials');
  }
  await atomic([
    db.update(t.adminUsers).set({ lastLoginAt: new Date() }).where(eq(t.adminUsers.id, admin.id)),
    db.insert(t.adminAuditLogs).values({ adminId: admin.id, action: 'login', entity: 'admin', entityId: admin.id }),
  ]);
  return c.json({ token: signToken({ aid: admin.id, typ: 'admin' }, 12 * 3600), admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } });
});

const a = new Hono<AppEnv>();
a.use(requireAdmin());

a.get('/me', async (c) => {
  const me = await db.query.adminUsers.findFirst({ where: eq(t.adminUsers.id, c.get('admin')!.id), columns: { id: true, email: true, name: true, role: true } });
  return c.json(me);
});

// ── Dashboard ──
a.get('/dashboard', async (c) => {
  const now = Date.now();
  const d1 = new Date(now - 86_400_000);
  const d7 = new Date(now - 7 * 86_400_000);
  const d30 = new Date(now - 30 * 86_400_000);
  const nowD = new Date();
  const [users, active1, active7, new7, lessonsTotal, lessons7, avg, premium, revenue30, revenueAll] = await db.batch([
    db.select({ n: count() }).from(t.users),
    db.select({ n: count() }).from(t.users).where(gte(t.users.lastSeenAt, d1)),
    db.select({ n: count() }).from(t.users).where(gte(t.users.lastSeenAt, d7)),
    db.select({ n: count() }).from(t.users).where(gte(t.users.createdAt, d7)),
    db.select({ n: count() }).from(t.learningSessions).where(and(eq(t.learningSessions.mode, 'LESSON'), eq(t.learningSessions.status, 'FINISHED'))),
    db.select({ n: count() }).from(t.learningSessions).where(and(eq(t.learningSessions.mode, 'LESSON'), eq(t.learningSessions.status, 'FINISHED'), gte(t.learningSessions.finishedAt, d7))),
    db
      .select({ xp: sql<number>`avg(${t.playerProgress.xpTotal})`, lessons: sql<number>`avg(${t.playerProgress.lessonsCompleted})`, words: sql<number>`avg(${t.playerProgress.wordsLearned})` })
      .from(t.playerProgress),
    db
      .select({ n: sql<number>`count(DISTINCT ${t.subscriptions.userId})` })
      .from(t.subscriptions)
      .where(and(inArray(t.subscriptions.status, ['ACTIVE', 'CANCELLED']), gt(t.subscriptions.expiresAt, nowD))),
    db
      .select({ sum: sql<number>`coalesce(sum(${t.paymentEvents.amount}), 0)`, n: count() })
      .from(t.paymentEvents)
      .where(and(eq(t.paymentEvents.type, 'SUCCESSFUL_PAYMENT'), isNull(t.paymentEvents.error), gte(t.paymentEvents.createdAt, d30))),
    db.select({ sum: sql<number>`coalesce(sum(${t.paymentEvents.amount}), 0)` }).from(t.paymentEvents).where(and(eq(t.paymentEvents.type, 'SUCCESSFUL_PAYMENT'), isNull(t.paymentEvents.error))),
  ]);
  const day = (col: string) => sql.raw(`strftime('%Y-%m-%d', ${col} / 1000, 'unixepoch')`);
  const [signups, topLessons, errors, retention, appErrors] = await Promise.all([
    db.all<{ day: string; count: number }>(sql`SELECT ${day('created_at')} AS day, COUNT(*) AS count FROM users WHERE created_at >= ${d30.getTime()} GROUP BY 1 ORDER BY 1`),
    db.all<{ slug: string; title: string; count: number }>(sql`
      SELECT l.slug, l.title, COUNT(*) AS count FROM user_lesson_progress p JOIN lessons l ON l.id = p.lesson_id
      WHERE p.first_completed_at IS NOT NULL GROUP BY l.slug, l.title ORDER BY count DESC LIMIT 8`),
    db.all<{ exercise_id: string; lesson: string; type: string; wrong: number; total: number }>(sql`
      SELECT a.exercise_id, l.slug AS lesson, a.type, SUM(CASE WHEN a.is_correct THEN 0 ELSE 1 END) AS wrong, COUNT(*) AS total
      FROM exercise_attempts a JOIN exercises e ON e.id = a.exercise_id JOIN lessons l ON l.id = e.lesson_id
      GROUP BY a.exercise_id, l.slug, a.type HAVING COUNT(*) >= 3 ORDER BY (SUM(CASE WHEN a.is_correct THEN 0 ELSE 1 END) * 1.0 / COUNT(*)) DESC LIMIT 10`),
    // Удержание: точные D1 / D7 / D30 по дню регистрации (Варшава) и по неделям регистрации — services/admin-insights.ts (retentionReport).
    retentionReport(nowD),
    // Журнал ошибок за сутки (services/error-log.ts): сервер, Mini App, CSP. До миграции 0015 таблицы нет — пусто, а не 500.
    // Редактору контента журнал ошибок не показываем — как и /errors.
    c.get('admin')!.role === 'EDITOR' ? Promise.resolve(null) : recentErrors(new Date(now)).catch(emptyIfNoTable(24)),
  ]);
  const n = (r: { n: number }[]) => r[0]?.n ?? 0;
  /** Процент вернувшихся от тех, у кого нужный день уже закончился; пока таких нет — null. */
  const ratePct = (r: { n: number; base: number }) => (r.base > 0 ? Math.round((100 * r.n) / r.base) : null);
  return c.json({
    users: n(users), active1: n(active1), active7: n(active7), new7: n(new7), lessonsTotal: n(lessonsTotal), lessons7: n(lessons7),
    avgXp: Math.round(avg[0]?.xp ?? 0), avgLessons: Math.round((avg[0]?.lessons ?? 0) * 10) / 10, avgWords: Math.round(avg[0]?.words ?? 0),
    premium: n(premium), revenue30Stars: revenue30[0]?.sum ?? 0, payments30: revenue30[0]?.n ?? 0, revenueAllStars: revenueAll[0]?.sum ?? 0,
    signups: signups.map((s) => ({ day: s.day, count: Number(s.count) })),
    topLessons: topLessons.map((x) => ({ slug: x.slug, title: JSON.parse(x.title), count: Number(x.count) })),
    errors: errors.map((e) => ({ exerciseId: e.exercise_id, lesson: e.lesson, type: e.type, wrong: Number(e.wrong), total: Number(e.total), rate: Math.round((Number(e.wrong) / Number(e.total)) * 100) })),
    appErrors,
    retention: { d1: ratePct(retention.total.d1), d7: ratePct(retention.total.d7), d30: ratePct(retention.total.d30), weeks: retention.weeks },
  });
});

// Аналитика «Обзора»: графики по дням, воронка новичков, источники, входной тест, напоминания (services/admin-insights.ts). Только агрегаты.
// Только SUPERADMIN и SUPPORT: редактору контента хватает сводки /dashboard (популярные уроки, трудные упражнения).
a.get('/insights', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z.object({ days: z.coerce.number().int().refine((d) => (INSIGHT_DAYS as readonly number[]).includes(d)).default(30) }).parse(query(c));
  const now = new Date();
  const [insights, channels] = await Promise.all([adminInsights(now, q.days), newPlayerChannels(now, q.days)]);
  return c.json({ ...insights, channels });
});

// Источники трафика (services/traffic.ts): откуда пришли — каналы, ссылки с метками, воронка по каждому, последние пришедшие.
// Смотрят SUPERADMIN и SUPPORT (как «Обзор»); ссылки создаёт и меняет только SUPERADMIN.
a.get('/traffic', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z.object({ days: z.coerce.number().int().refine((d) => (INSIGHT_DAYS as readonly number[]).includes(d)).default(30) }).parse(query(c));
  return c.json(await trafficReport(new Date(), q.days));
});
const linkFields = {
  title: z.string().trim().min(1).max(80),
  channel: z.enum(TRAFFIC_CHANNELS),
  note: z.string().max(300).nullable().optional(),
  cost: z.number().min(0).max(10_000_000).nullable().optional(),
};
a.post('/traffic/links', rateLimit(30, 60_000, 'traffic-links'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const b = z.object({ ...linkFields, code: z.string().trim().min(2).max(40) }).parse(await body(c));
  const link = await createLink({ ...b, createdBy: c.get('admin')!.id });
  await audit(c, 'create', 'traffic_link', link.id, { code: link.code, channel: link.channel, title: link.title });
  return c.json({ ...link, urls: linkUrls(link.code) });
});
a.patch('/traffic/links/:id', async (c) => {
  needRole(c, 'SUPERADMIN');
  const b = z.object({ title: linkFields.title.optional(), channel: linkFields.channel.optional(), note: linkFields.note, cost: linkFields.cost, archived: z.boolean().optional() }).parse(await body(c));
  await updateLink(c.req.param('id'), b);
  await audit(c, 'update', 'traffic_link', c.req.param('id'), b);
  return c.json({ ok: true });
});

// Журнал ошибок за период: сутки, неделя или месяц (хранится 30 дней), с отбором по виду. Отбор и итоги — в SQL (services/error-log.ts).
a.get('/errors', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z
    .object({ hours: z.coerce.number().int().refine((h) => [24, 168, 720].includes(h)).default(24), kind: z.enum(['all', 'server', 'client', 'csp', 'job']).default('all') })
    .parse(query(c));
  return c.json(await recentErrors(new Date(), q.hours, { kind: q.kind, limit: 200 }).catch(emptyIfNoTable(q.hours)));
});

// Скорость (1.0, этап 1.2; services/perf.ts): p50/p95/p99 по маршрутам API, запуск приложения и открытие урока, ошибки по видам.
a.get('/perf', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z.object({ hours: z.coerce.number().int().refine((h) => [1, 24, 168].includes(h)).default(24) }).parse(query(c));
  return c.json(await perfSummary(q.hours));
});

// Готовность контента (1.0, этап 2; content/readiness.ts): версии уроков по городам, чего не хватает, замечания качества.
// Контент вшит в сборку и не меняется до выкладки — отчёт считается один раз на процесс Worker.
let readiness: ContentReadiness | undefined;
a.get('/content-readiness', (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  readiness ??= contentReadiness(CITY_CONTENT);
  return c.json(readiness);
});

// Числа на пунктах меню: открытые обращения, игроки с жалобами, ошибки за сутки (services/admin-ops.ts).
a.get('/attention', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await attention());
});

// ── Універсальний CRUD ──
a.get('/resources/:name', async (c) => {
  const res = guard(c, c.req.param('name'), false);
  const q = query(c);
  const cols = columnsOf(res);
  const conds: (SQL | undefined)[] = [];
  for (const f of res.filters ?? []) if (q[f]) conds.push(q[f] === 'null' ? isNull(cols[f]) : eq(cols[f], q[f]));
  if (q.search && res.search?.length) {
    const s = `%${q.search.toLowerCase()}%`;
    conds.push(or(...res.search.map((f) => sql`lower(${cols[f]}) LIKE ${s}`)));
  }
  const where = and(...conds);
  // Аудит 2026-12: take=-1 давал «LIMIT -1» (вся таблица), take=abc — ошибку 500. Админка шлёт 100 или 500.
  const { take, skip } = z
    .object({ take: z.coerce.number().int().min(1).max(500).default(100), skip: z.coerce.number().int().min(0).default(0) })
    .parse({ take: q.take, skip: q.skip });
  const order = res.orderBy.map((o) => (o.startsWith('-') ? desc(cols[o.slice(1)]) : asc(cols[o])));
  const [rows, total] = await db.batch([
    db.select().from(res.table).where(where).orderBy(...order).limit(take).offset(skip),
    db.select({ n: count() }).from(res.table).where(where),
  ]);
  const items = res.enrich ? await res.enrich(rows as Row[]) : rows;
  return c.json({ items, total: total[0]?.n ?? 0 });
});

a.get('/resources/:name/:id', async (c) => {
  const res = guard(c, c.req.param('name'), false);
  const [item] = await db.select().from(res.table).where(eq(idCol(res), c.req.param('id')));
  if (!item) throw notFound();
  return c.json(res.enrich ? (await res.enrich([item as Row]))[0] : item);
});

a.post('/resources/:name', async (c) => {
  const name = c.req.param('name');
  const res = guard(c, name, true);
  const data = res.schema.parse(await body(c));
  let item: Row;
  try {
    [item] = (await db.insert(res.table).values(data as never).returning()) as Row[];
  } catch (e) {
    if (isUniqueViolation(e)) throw badRequest('duplicate', 'Запис із таким ключем уже існує');
    throw e;
  }
  await audit(c, 'create', name, item[res.idField ?? 'id'] as string, data);
  if (name === 'plans') invalidateRewards();
  return c.json(item);
});

/** Отправленная или отправляемая рассылка — уже история: её не меняют и не удаляют, иначе журнал разойдётся с тем, что получили игроки. */
async function assertCampaignDraft(name: string, id: string) {
  if (name !== 'campaigns') return;
  const camp = await db.query.notificationCampaigns.findFirst({ where: eq(t.notificationCampaigns.id, id), columns: { status: true } });
  if (camp && camp.status !== 'DRAFT') throw badRequest('already_sent');
}

a.patch('/resources/:name/:id', async (c) => {
  const name = c.req.param('name');
  const res = guard(c, name, true);
  const id = c.req.param('id');
  await assertCampaignDraft(name, id);
  const data = res.schema.partial().parse(await body(c));
  const [item] = Object.keys(data).length
    ? await db.update(res.table).set(data as never).where(eq(idCol(res), id)).returning()
    : await db.select().from(res.table).where(eq(idCol(res), id));
  if (!item) throw notFound();
  await audit(c, 'update', name, id, data);
  return c.json(item);
});

a.delete('/resources/:name/:id', async (c) => {
  const name = c.req.param('name');
  const res = guard(c, name, true);
  const id = c.req.param('id');
  await assertCampaignDraft(name, id);
  await db.delete(res.table).where(eq(idCol(res), id));
  await audit(c, 'delete', name, id);
  return c.json({ ok: true });
});

// ── Налаштування нагород ──
a.get('/config/rewards', async (c) => {
  const row = await db.query.gameConfig.findFirst({ where: eq(t.gameConfig.key, 'rewards') });
  return c.json({ ...DEFAULT_REWARDS, ...(row?.value ?? {}) });
});
a.put('/config/rewards', async (c) => {
  needRole(c, 'SUPERADMIN');
  const shape = Object.fromEntries(Object.keys(DEFAULT_REWARDS).map((k) => [k, z.number().min(0).max(100000)]));
  const value = z.object(shape).partial().parse(await body(c));
  const row = await db.query.gameConfig.findFirst({ where: eq(t.gameConfig.key, 'rewards') });
  const merged = { ...DEFAULT_REWARDS, ...(row?.value ?? {}), ...value };
  await db.insert(t.gameConfig).values({ key: 'rewards', value: merged }).onConflictDoUpdate({ target: t.gameConfig.key, set: { value: merged, updatedAt: new Date() } });
  invalidateRewards();
  await audit(c, 'update', 'config.rewards', 'rewards', value);
  return c.json(merged);
});

// ── Користувачі ──
// Лига: текущая неделя, подведена ли прошлая, призёры с отметкой «зачислено в кошелёк» (services/league.ts).
a.get('/league', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await leagueAdminReport(new Date()));
});
// Вовлечённость: сегменты, липкость, глубина, интерес к разделам, когда играют, «лестница» уроков (services/admin-engagement.ts).
a.get('/engagement', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await engagementReport(new Date()));
});
a.get('/users', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z
    .object({ search: z.string().optional(), skip: z.coerce.number().default(0), filter: z.enum(['all', 'new', 'active', 'premium', 'guests', 'banned', ...SEGMENTS]).default('all') })
    .parse(query(c));
  const s = q.search ? `%${q.search.toLowerCase()}%` : null;
  const found = s
    ? or(sql`lower(${t.users.username}) LIKE ${s}`, sql`lower(${t.users.firstName}) LIKE ${s}`, /^\d+$/.test(q.search!) ? eq(t.users.telegramId, Number(q.search)) : undefined)
    : undefined;
  // Отбор списка: новые и активные — за сутки; Premium — с действующей подпиской; гости — вход вне Telegram (telegram_id < 0).
  const day = new Date(Date.now() - 86_400_000);
  const filtered =
    q.filter === 'new'
      ? gte(t.users.createdAt, day)
      : q.filter === 'active'
        ? gte(t.users.lastSeenAt, day)
        : q.filter === 'guests'
          ? sql`${t.users.telegramId} < 0`
          : q.filter === 'banned'
            ? eq(t.users.isBanned, true)
            : q.filter === 'premium'
              ? sql`EXISTS (SELECT 1 FROM subscriptions x WHERE x.user_id = ${t.users.id} AND x.status IN ('ACTIVE', 'CANCELLED') AND x.expires_at > ${Date.now()})`
              : (SEGMENTS as readonly string[]).includes(q.filter)
                ? segmentWhere(q.filter as Segment)
                : undefined;
  const where = and(found, filtered);
  const [rows, total] = await Promise.all([
    db.select({ u: t.users, progress: t.playerProgress }).from(t.users).leftJoin(t.playerProgress, eq(t.playerProgress.userId, t.users.id)).where(where).orderBy(desc(t.users.createdAt)).limit(50).offset(q.skip),
    db.select({ n: count() }).from(t.users).where(where),
  ]);
  const ids = rows.map((r) => r.u.id);
  const subs = ids.length
    ? await db.select().from(t.subscriptions).where(and(inArray(t.subscriptions.userId, ids), inArray(t.subscriptions.status, ['ACTIVE', 'CANCELLED']), gt(t.subscriptions.expiresAt, new Date())))
    : [];
  const engagement = await engagementFor(ids);
  return c.json({ items: rows.map((r) => ({ ...r.u, progress: r.progress, subscriptions: subs.filter((x) => x.userId === r.u.id), engagement: engagement.get(r.u.id) ?? null })), total: total[0]?.n ?? 0 });
});

// Аудитория бота: кто писал боту и кто открывал приложение, одним списком; счётчики за день, 7 и 30 дней.
a.get('/audience', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z
    .object({
      filter: z.enum(AUDIENCE_FILTERS).default('all'),
      days: z.coerce.number().int().refine((d) => [0, 1, 7, 30].includes(d)).default(0),
      search: z.string().trim().max(64).optional(),
      skip: z.coerce.number().int().min(0).default(0),
    })
    .parse(query(c));
  return c.json(await audience({ filter: q.filter, days: q.days || null, search: q.search || null, skip: q.skip, limit: 50 }));
});

a.get('/users/:id', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const id = c.req.param('id');
  const [user, settings, profile, progress, wallet, cities, subs, payments, sessions, xpEvents, transactions, achievements] = await Promise.all([
    db.select().from(t.users).where(eq(t.users.id, id)),
    db.select().from(t.userSettings).where(eq(t.userSettings.userId, id)),
    db.select().from(t.userProfiles).where(eq(t.userProfiles.userId, id)),
    db.select().from(t.playerProgress).where(eq(t.playerProgress.userId, id)),
    db.select().from(t.gameWallets).where(eq(t.gameWallets.userId, id)),
    db.select({ uc: t.userCities, namePl: t.cities.namePl }).from(t.userCities).innerJoin(t.cities, eq(t.cities.id, t.userCities.cityId)).where(eq(t.userCities.userId, id)),
    db.select().from(t.subscriptions).where(eq(t.subscriptions.userId, id)).orderBy(desc(t.subscriptions.createdAt)),
    db.select().from(t.paymentEvents).where(eq(t.paymentEvents.userId, id)).orderBy(desc(t.paymentEvents.createdAt)).limit(50),
    db
      .select({ s: t.learningSessions, slug: t.lessons.slug })
      .from(t.learningSessions)
      .leftJoin(t.lessons, eq(t.lessons.id, t.learningSessions.lessonId))
      .where(eq(t.learningSessions.userId, id))
      .orderBy(desc(t.learningSessions.startedAt))
      .limit(30),
    db.select().from(t.xpEvents).where(eq(t.xpEvents.userId, id)).orderBy(desc(t.xpEvents.createdAt)).limit(30),
    db.select().from(t.walletTransactions).where(eq(t.walletTransactions.userId, id)).orderBy(desc(t.walletTransactions.createdAt)).limit(30),
    db.select({ ua: t.userAchievements, slug: t.achievements.slug }).from(t.userAchievements).innerJoin(t.achievements, eq(t.achievements.id, t.userAchievements.achievementId)).where(eq(t.userAchievements.userId, id)),
  ]);
  if (!user[0]) throw notFound();
  // Откуда пришёл: первая метка /start в боте (реклама, экран, викторина) и блокировка бота — для карточки игрока.
  const bot = await db
    .select({ startParam: t.botContacts.startParam, lastCommand: t.botContacts.lastCommand, firstSeenAt: t.botContacts.firstSeenAt, blockedAt: t.botContacts.blockedAt })
    .from(t.botContacts)
    .where(eq(t.botContacts.telegramId, user[0].telegramId));
  // Вопросы дня за 14 дней (таблицы из миграции 0018: до неё — пусто).
  const dailyQuiz = await userDailyQuiz(user[0].telegramId, 'ru').catch(() => []);
  // Вовлечённость и активность по дням за 35 дней (тепловая полоса в карточке).
  const [engagement, activity] = await Promise.all([
    engagementFor([id]),
    db
      .select({ day: t.dailyActivity.day, xp: t.dailyActivity.xp, lessons: t.dailyActivity.lessons, seconds: t.dailyActivity.seconds })
      .from(t.dailyActivity)
      .where(and(eq(t.dailyActivity.userId, id), gte(t.dailyActivity.day, new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10)))),
  ]);
  return c.json({
    ...user[0],
    bot: bot[0] ?? null,
    dailyQuiz,
    engagement: engagement.get(id) ?? null,
    activity,
    source: sourceKey(user[0], bot[0]?.startParam),
    traffic: await sourceOf(user[0].telegramId, !!user[0].referredById),
    settings: settings[0] ?? null,
    profile: profile[0] ?? null,
    progress: progress[0] ?? null,
    wallet: wallet[0] ?? null,
    cities: cities.map((x) => ({ ...x.uc, city: { namePl: x.namePl } })),
    subscriptions: subs,
    payments,
    sessions: sessions.map(({ s, slug }) => ({
      id: s.id, mode: s.mode, status: s.status, correct: s.correct, total: s.total, xpAwarded: s.xpAwarded, startedAt: s.startedAt, finishedAt: s.finishedAt, lesson: slug ? { slug } : null,
    })),
    xpEvents,
    transactions,
    achievements: achievements.map((x) => ({ ...x.ua, achievement: { slug: x.slug } })),
  });
});

a.post('/users/:id/ban', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const id = c.req.param('id');
  const { banned, reason } = z.object({ banned: z.boolean(), reason: z.string().max(200).optional() }).parse(await body(c));
  await db.update(t.users).set({ isBanned: banned, banReason: banned ? (reason ?? null) : null }).where(eq(t.users.id, id));
  forgetUser(id);
  await audit(c, banned ? 'ban' : 'unban', 'user', id, { reason });
  return c.json({ ok: true });
});

a.post('/users/:id/premium', async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const { days, revoke } = z.object({ days: z.number().int().min(1).max(3650).optional(), revoke: z.boolean().optional() }).parse(await body(c));
  const now = new Date();
  if (revoke) {
    await db
      .update(t.subscriptions)
      .set({ status: 'EXPIRED', expiresAt: now })
      .where(and(eq(t.subscriptions.userId, id), inArray(t.subscriptions.status, ['ACTIVE', 'CANCELLED']), gt(t.subscriptions.expiresAt, now)));
    await audit(c, 'premium_revoke', 'user', id);
    return c.json({ ok: true });
  }
  if (!days) throw badRequest('days_required');
  await db.insert(t.subscriptions).values({ userId: id, planCode: 'ADMIN_GRANT', status: 'ACTIVE', startsAt: now, expiresAt: new Date(now.getTime() + days * 86_400_000), grantedByAdminId: c.get('admin')!.id });
  await audit(c, 'premium_grant', 'user', id, { days });
  return c.json({ ok: true });
});

// Написать игроку от имени бота (поддержка): обычное сообщение в чат с ботом, без кнопки. Гостям вне Telegram писать некуда.
a.post('/users/:id/message', rateLimit(30, 10 * 60_000, 'admin-user-message'), async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const id = c.req.param('id');
  const { text } = z.object({ text: z.string().trim().min(1).max(3500) }).parse(await body(c));
  const user = await db.query.users.findFirst({ where: eq(t.users.id, id), columns: { telegramId: true } });
  if (!user) throw notFound();
  if (user.telegramId <= 0) throw badRequest('no_telegram');
  if (!getBindings().TELEGRAM_BOT_TOKEN) throw badRequest('bot_not_configured');
  await sendBotText(user.telegramId, text, null);
  await audit(c, 'message', 'user', id, { chars: text.length });
  return c.json({ ok: true });
});

// ── Монетизація ──
a.get('/payments', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z
    .object({ type: z.enum(['INVOICE_CREATED', 'PRE_CHECKOUT', 'SUCCESSFUL_PAYMENT', 'REFUND', 'CANCEL']).optional(), user: z.string().max(64).optional(), skip: z.coerce.number().int().min(0).max(100_000).default(0) })
    .parse(query(c));
  const where = and(q.type ? eq(t.paymentEvents.type, q.type) : undefined, q.user ? eq(t.paymentEvents.userId, q.user) : undefined);
  // Уже возвращён ли платёж — по всему журналу, а не только по загруженной странице (кнопка «Вернуть звёзды» не появится второй раз).
  const refunded = sql<number>`EXISTS (SELECT 1 FROM payment_events r WHERE r.type = 'REFUND' AND r.payload = ${t.paymentEvents.chargeId})`;
  const [items, total, subs] = await Promise.all([
    db
      .select({ ev: t.paymentEvents, refunded, planTitle: t.subscriptionPlans.title, user: { id: t.users.id, firstName: t.users.firstName, username: t.users.username } })
      .from(t.paymentEvents)
      .leftJoin(t.users, eq(t.users.id, t.paymentEvents.userId))
      .leftJoin(t.subscriptionPlans, eq(t.subscriptionPlans.code, t.paymentEvents.planCode))
      .where(where)
      .orderBy(desc(t.paymentEvents.createdAt))
      .limit(100)
      .offset(q.skip),
    db.select({ n: count() }).from(t.paymentEvents).where(where),
    db.select({ status: t.subscriptions.status, planCode: t.subscriptions.planCode, count: count() }).from(t.subscriptions).groupBy(t.subscriptions.status, t.subscriptions.planCode),
  ]);
  return c.json({ items: items.map(({ ev: { raw: _raw, ...ev }, refunded: r, planTitle, user }) => ({ ...ev, planTitle: planTitle?.ru || planTitle?.uk || null, refunded: !!Number(r), user: user?.id ? user : null })), total: total[0]?.n ?? 0, subscriptions: subs });
});

// Деньги за период: выручка по дням, возвраты, тарифы, кто сейчас с Premium (services/admin-ops.ts).
a.get('/payments/summary', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z.object({ days: z.coerce.number().int().refine((d) => (INSIGHT_DAYS as readonly number[]).includes(d)).default(30) }).parse(query(c));
  return c.json(await paymentsSummary(new Date(), q.days));
});

// Повернення зірок за платіж (Telegram refundStarPayment): Premium за цим платежем знімається одразу.
a.post('/payments/refund', rateLimit(20, 10 * 60_000, 'admin-refund'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const { chargeId } = z.object({ chargeId: z.string().min(1).max(256) }).parse(await body(c));
  const res = await refundPayment(chargeId);
  await audit(c, 'payment_refund', 'payment', chargeId, { revoked: res.revoked });
  return c.json(res);
});

// ── Підтримка з оплат (/paysupport у боті) ──
a.get('/support', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const { status } = z.object({ status: z.enum(['OPEN', 'DONE', 'all']).default('OPEN') }).parse(query(c));
  return c.json({ items: await listSupport(status) });
});
a.post('/support/:id/reply', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const { text } = z.object({ text: z.string().min(1).max(3500) }).parse(await body(c));
  const res = await replySupport(c.req.param('id'), text);
  await audit(c, 'support_reply', 'support', c.req.param('id'));
  return c.json(res);
});
a.post('/support/:id/close', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const res = await closeSupport(c.req.param('id'));
  await audit(c, 'support_close', 'support', c.req.param('id'));
  return c.json(res);
});

// ── Жалобы игроков на имена и фото (требование Google Play) ──
a.get('/reports', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const { status } = z.object({ status: z.enum(['OPEN', 'DONE']).default('OPEN') }).parse(query(c));
  return c.json({ items: await listReports(status) });
});
a.post('/reports/:userId/resolve', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const userId = c.req.param('userId');
  const { action } = z.object({ action: z.enum(['dismiss', 'reset_name', 'ban']) }).parse(await body(c));
  const closed = await resolveReports(userId, action);
  if (action === 'ban') forgetUser(userId);
  await audit(c, `report_${action}`, 'user', userId, { closed });
  return c.json({ ok: true, closed });
});

// ── Ошибки в заданиях: жалобы игроков на задания уроков, экзаменов и миссий (группы по заданию) ──
a.get('/exercise-reports', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const { status } = z.object({ status: z.enum(t.EXERCISE_REPORT_STATUS).default('NEW') }).parse(query(c));
  return c.json({ items: await listExerciseReports(status) });
});
a.post('/exercise-reports/resolve', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const b = z.object({ target: z.string().min(1).max(160), status: z.enum(t.EXERCISE_REPORT_STATUS), note: z.string().max(500).optional() }).parse(await body(c));
  const changed = await resolveExerciseReports(b.target, b.status, b.note);
  await audit(c, `exercise_report_${b.status.toLowerCase()}`, 'exercise_report', b.target, { changed });
  return c.json({ ok: true, changed });
});

// ── Бот: перевірка та налаштування (команди, меню, webhook із callback_query, серверний секрет) ──
a.get('/bot', async (c) => {
  needRole(c, 'SUPERADMIN');
  const [report, maintenance, inline] = await Promise.all([runSetup('check'), readBotConfig(), inlineSummary(new Date()).catch(() => null)]);
  return c.json({ report, maintenance, inline });
});
a.post('/bot/setup', rateLimit(10, 10 * 60_000, 'admin-bot'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const { mode } = z.object({ mode: z.enum(['setup', 'rotate']) }).parse(await body(c));
  const report = await runSetup(mode);
  // У журнал — лише підсумок кроків: секретів у звіті немає.
  await audit(c, mode === 'rotate' ? 'bot_rotate_secret' : 'bot_setup', 'bot', report.bot?.username ?? null, { ok: report.ok, steps: report.steps, secretGeneration: report.secretGeneration });
  return c.json(report);
});

// ── Журнал дій: отбор по администратору, действию и объекту, постранично ──
a.get('/audit', async (c) => {
  needRole(c, 'SUPERADMIN');
  const q = z
    .object({
      admin: z.string().max(64).optional(),
      action: z.string().max(64).optional(),
      entity: z.string().max(64).optional(),
      before: z.string().regex(/^\d{1,15}_[\w-]{1,64}$/).optional(),
    })
    .parse(query(c));
  const before = q.before ? { at: Number(q.before.split('_')[0]), id: q.before.slice(q.before.indexOf('_') + 1) } : undefined;
  return c.json(await auditLog({ adminId: q.admin || undefined, action: q.action || undefined, entity: q.entity || undefined, before }));
});

// ── Адміністратори ──
a.get('/admins', async (c) => {
  needRole(c, 'SUPERADMIN');
  return c.json(
    await db
      .select({ id: t.adminUsers.id, email: t.adminUsers.email, name: t.adminUsers.name, role: t.adminUsers.role, isActive: t.adminUsers.isActive, lastLoginAt: t.adminUsers.lastLoginAt, createdAt: t.adminUsers.createdAt })
      .from(t.adminUsers)
      .orderBy(asc(t.adminUsers.createdAt)),
  );
});
a.post('/admins', async (c) => {
  needRole(c, 'SUPERADMIN');
  const b = z.object({ email: z.string().email().max(254), name: z.string().trim().min(1).max(80), role: z.enum(['SUPERADMIN', 'EDITOR', 'SUPPORT']), password: z.string().min(10).max(256) }).parse(await body(c));
  let created: typeof t.adminUsers.$inferSelect;
  try {
    [created] = await db.insert(t.adminUsers).values({ email: b.email, name: b.name, role: b.role, passwordHash: await hashPassword(b.password) }).returning();
  } catch (e) {
    if (isUniqueViolation(e)) throw badRequest('duplicate');
    throw e;
  }
  await audit(c, 'create', 'admin', created.id, { email: created.email, role: created.role });
  return c.json({ id: created.id });
});
// Имя, роль, доступ. Себя нельзя отключить или понизить, и в админке всегда остаётся хотя бы один активный главный администратор.
a.patch('/admins/:id', async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const b = z.object({ name: z.string().trim().min(1).max(80).optional(), role: z.enum(['SUPERADMIN', 'EDITOR', 'SUPPORT']).optional(), isActive: z.boolean().optional() }).parse(await body(c));
  const target = await db.query.adminUsers.findFirst({ where: eq(t.adminUsers.id, id) });
  if (!target) throw notFound();
  const demotes = (b.role !== undefined && b.role !== 'SUPERADMIN') || b.isActive === false;
  if (id === c.get('admin')!.id && demotes) throw badRequest('cannot_change_self');
  if (Object.keys(b).length) {
    // Проверка «останется ли другой главный» — в том же запросе: два главных, одновременно понижающие друг друга, не оставят админку без главного.
    const keepsSuper = demotes ? sql`(SELECT COUNT(*) FROM admin_users WHERE role = 'SUPERADMIN' AND is_active = 1 AND id <> ${id}) >= 1` : undefined;
    const rows = await db.update(t.adminUsers).set(b).where(and(eq(t.adminUsers.id, id), keepsSuper)).returning({ id: t.adminUsers.id });
    if (!rows.length) throw badRequest('last_superadmin');
  }
  await audit(c, 'update', 'admin', id, b);
  return c.json({ ok: true });
});
// Новый пароль администратору (забыл пароль). Свой пароль меняется так же.
a.post('/admins/:id/password', rateLimit(20, 10 * 60_000, 'admin-password'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const { password } = z.object({ password: z.string().min(10).max(256) }).parse(await body(c));
  const rows = await db.update(t.adminUsers).set({ passwordHash: await hashPassword(password) }).where(eq(t.adminUsers.id, id)).returning({ id: t.adminUsers.id });
  if (!rows.length) throw notFound();
  await audit(c, 'password_reset', 'admin', id);
  return c.json({ ok: true });
});

// ── Завантаження ассетів (зберігаються в D1) ──
const ALLOWED: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
  'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'audio/webm': '.webm',
  'application/json': '.json', // Lottie-анімації
};
/** Обмеження рядка D1 — 2 МБ. */
const MAX_UPLOAD = 1900 * 1024;

a.post('/upload', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File)) throw badRequest('no_file');
  const ext = ALLOWED[file.type];
  if (!ext) throw badRequest('unsupported_type', `Unsupported type ${file.type}`);
  if (file.size > MAX_UPLOAD) throw badRequest('file_too_large', 'Файл більший за 1,9 МБ');
  const name = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 12)}${ext}`;
  await db.insert(t.uploads).values({ name, type: file.type, data: Buffer.from(await file.arrayBuffer()) });
  await audit(c, 'upload', 'asset', name, { original: file.name, type: file.type });
  return c.json({ url: `/uploads/${name}` });
});

// ── Попередній синтез озвучки всього контенту (частинами — ліміт підзапитів Worker) ──
// Замінено аудіобібліотекою: гравці чують лише готові MP3 з R2, кеш D1 прогріву вже ніхто не слухає — кредити не витрачаються.
a.post('/tts/warm', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  if (libraryAvailable()) throw new HttpError(410, 'warm_replaced', 'Прогрев заменён аудиобиблиотекой: «🎧 Аудиобиблиотека»');
  if (!ttsConfigured()) throw badRequest('tts_not_configured', 'Додайте GOOGLE_TTS_API_KEY або AZURE_SPEECH_KEY + AZURE_SPEECH_REGION');
  const { offset } = z.object({ offset: z.number().int().min(0).default(0) }).parse(await body(c));
  const phrases = await contentPhrases();
  const chunk = phrases.slice(offset, offset + 12);
  let synthesized = 0;
  const failed: string[] = [];
  for (const text of chunk) {
    for (const rate of ['normal', 'slow'] as const) {
      try {
        if (!(await synthesize(text, rate, { payer: 'admin' })).cached) synthesized++;
      } catch {
        failed.push(text);
      }
    }
  }
  const next = offset + chunk.length;
  return c.json({ total: phrases.length, next, done: next >= phrases.length, synthesized, failed });
});

// ── Діагностика озвучки: що реально грає, кеш, оцінка прогріву. Без синтезу і без ключів у відповіді ──
a.get('/tts/status', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const p = ttsProvider();
  const [cache, phrases, spend] = await Promise.all([ttsCacheStats(), contentPhrases(), ttsSpendSummary()]);
  // Прогрів синтезує кожну фразу на двох швидкостях; уже закешоване поточним голосом не оплачується.
  const chars = phrases.reduce((n, text) => n + [...ttsInputText(text)].length, 0) * 2;
  const label = p ? cacheLabel(p) : null;
  const cachedChars = cache.groups.filter((g) => g.label === label).reduce((n, g) => n + g.chars, 0);
  const price = p ? priceFor(p.provider, p.model) : null;
  const left = Math.max(0, chars - cachedChars);
  return c.json({
    ...ttsStatus(),
    runtime: ttsRuntime(),
    cache,
    /** Платний синтез за добу й 30 днів: user — у межах TTS_GLOBAL_DAILY_CHARS, admin — прогрів і порівняння голосів. */
    spend,
    warm: { phrases: phrases.length, chars, cachedChars, left, price, usd: price ? { freeTierLeft: estimateUsd(left, price), freeTierUsed: estimateUsd(left, price, price.freeCharsPerMonth) } : null },
    /** Аудіобібліотека доступна (R2 + голос): масовий прогрів кешу замінено бібліотекою, кнопка прогріву ховається. */
    library: { available: libraryAvailable(), enabled: libraryEnabled() },
  });
});

/** План сліпого тесту голосів (dry-run): кандидати, попередження, ціни, приклад запиту без ключа. */
a.get('/tts/benchmark', (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  return c.json(benchmarkPlan({ region: getBindings().AZURE_SPEECH_REGION || undefined }));
});

/** Польські голоси, які реально віддає провайдер (список, не синтез). */
a.get('/tts/voices', rateLimit(10, 60_000, 'tts-voices'), async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const { provider } = z.object({ provider: z.enum(TTS_PROVIDER_IDS) }).parse(query(c));
  return c.json({ provider, voices: await listPolishVoices(provider) });
});

// ── Порівняння голосів на слух (адмінка → «Порівняння голосів»): власник слухає з телефона, без CLI і ключів у браузері ──
/** Голоси, які можна прослухати (лише провайдери з ключем), фрази бенчмарку і ризиковані фрази контенту. Без синтезу. */
a.get('/tts/compare', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const configured = configuredProviders();
  const current = ttsProvider();
  const voices: { provider: string; voice: string; model: string; gender: string | null; price: ReturnType<typeof priceFor>; current: boolean }[] = [];
  const push = (provider: (typeof TTS_PROVIDER_IDS)[number], voice: string, model: string, gender: string | null) =>
    voices.push({ provider, voice, model, gender, price: priceFor(provider, model), current: current?.provider === provider && current.voice === voice && current.model === model });
  if (configured.includes('google')) for (const v of GOOGLE_PL_VOICES) push('google', v.name, v.model, v.gender);
  if (configured.includes('azure')) for (const v of AZURE_PL_VOICES) push('azure', v.name, v.model, v.gender);
  if (configured.includes('elevenlabs')) {
    // Голос бібліотеки в обох моделях бібліотеки: власник порівнює якість Multilingual v2 і Flash v2.5 на слух перед вибором.
    const ev = envVoice('elevenlabs');
    for (const model of new Set([ev.model, 'eleven_multilingual_v2', 'eleven_flash_v2_5'])) push('elevenlabs', ev.voice, model, null);
  }
  // Поточний голос, якого немає в офіційному списку (pl-PL-Wavenet-A): теж можна прослухати — чи синтезується він узагалі.
  if (current && !voices.some((v) => v.current)) push(current.provider, current.voice, current.model, null);
  return c.json({
    configured,
    voices,
    phrases: BENCHMARK_PHRASES.map((p) => ({ id: p.id, text: p.text, focus: p.focus, required: !!p.required, rates: p.rates ?? ['normal', 'slow'] })),
    risks: pronunciationRisks(await contentPhrases()),
    spend: await ttsSpendSummary(),
  });
});

/**
 * Один зразок голосу (MP3). Текст — лише з набору бенчмарку або з контенту (ключ не синтезує довільний текст),
 * голос — з офіційного списку або поточний. Зразок кешується під своїм голосом: повторне прослуховування безкоштовне.
 * Платні символи йдуть в облік admin (tts_spend), квоти гравців не чіпають.
 */
a.post('/tts/sample', rateLimit(40, 60_000, 'tts-sample'), async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const q = z
    .object({ provider: z.enum(TTS_PROVIDER_IDS), voice: z.string().min(1).max(80), model: z.string().max(60).optional(), text: z.string().min(1).max(300), rate: z.enum(['normal', 'slow']).default('normal') })
    .parse(await body(c));
  if (!configuredProviders().includes(q.provider)) throw badRequest('provider_not_configured');
  const current = ttsProvider();
  const isCurrent = current?.provider === q.provider && current.voice === q.voice && (!q.model || current.model === q.model);
  const listed =
    q.provider === 'google' ? GOOGLE_PL_VOICES.some((v) => v.name === q.voice)
    : q.provider === 'azure' ? AZURE_PL_VOICES.some((v) => v.name === q.voice)
    : /^[A-Za-z0-9]{10,40}$/.test(q.voice) && (!q.model || (ELEVENLABS_PL_MODELS as readonly string[]).includes(q.model));
  if (!listed && !isCurrent) throw badRequest('voice_not_allowed', 'Голосу немає в офіційному польському списку');
  const known = BENCHMARK_PHRASES.some((p) => p.text === q.text) || (await contentPhrases()).includes(q.text);
  if (!known) throw badRequest('text_not_allowed', 'Лише фрази бенчмарку або контенту');
  const provider = buildProvider({ provider: q.provider, voice: q.voice, model: q.model });
  const audio = await synthesize(q.text, q.rate, { payer: 'admin', provider });
  return c.body(new Uint8Array(audio.data), 200, { 'content-type': audio.mime, 'cache-control': 'no-store', 'x-tts-cache': audio.cached ? 'hit' : 'miss' });
});

/** Перенос старих ключів кешу (до моделі й версії в ключі) без синтезу, частинами. */
a.post('/tts/migrate-cache', async (c) => {
  needRole(c, 'SUPERADMIN');
  const { cursor } = z.object({ cursor: z.string().max(80).nullish() }).parse(await body(c));
  return c.json(await migrateLegacyCacheKeys({ cursor, limit: 200 }));
});

// ── Аудіобібліотека ElevenLabs (services/audio-library.ts, scripts/audio-library.ts, docs/AUDIO_LIBRARY_RU.md) ──
/** Кредити, моделі з польською та їхня ціна, голос бібліотеки (Kamil?), R2 і режим. Без синтезу. */
a.get('/audio/account', rateLimit(20, 60_000, 'audio-account'), async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  return c.json(await libraryAccount());
});

/** Що з переданих одиниць каталогу вже готове (для dry-run і продовження генерації). */
a.post('/audio/status', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const q = z.object({ ids: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(1000), voice: z.string().max(60).nullish() }).parse(await body(c));
  const voice = q.voice || libraryVoice();
  return c.json({ voice, ready: voice ? await readyUnits(q.ids, voice) : [] });
});

/** Підсумок бібліотеки: файли за статусами, кредити, тексти без файлу, які просили користувачі. */
a.get('/audio/summary', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  return c.json(await librarySummary(libraryVoice()));
});

/**
 * Партія генерації (лише суперадмін): до 25 текстів, стеля кредитів на партію. Перед кожним запитом — R2 і кеш D1
 * цього голосу; рядок, який уже обробляє інший запит, пропускається (locked).
 */
a.post('/audio/generate', rateLimit(30, 60_000, 'audio-generate'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const q = z
    .object({
      items: z.array(z.object({ id: z.string().regex(/^[0-9a-f]{64}$/), text: z.string().min(1).max(300), model: z.enum(LIBRARY_MODELS) })).min(1).max(25),
      maxCredits: z.number().min(0).max(1_000_000),
      rates: z.partialRecord(z.enum(LIBRARY_MODELS), z.number().min(0).max(10)).optional(),
      /** Адмін підтвердив генерацію голосом, який ElevenLabs не описує як чоловічий Kamil. */
      allowOtherVoice: z.boolean().optional(),
    })
    .parse(await body(c));
  const results = await generateBatch(q.items, q.maxCredits, q.rates ?? {}, undefined, { allowOtherVoice: q.allowOtherVoice });
  const credits = results.reduce((n, r) => n + r.credits, 0);
  await audit(c, 'generate', 'audio', null, { items: q.items.length, credits, generated: results.filter((r) => r.status === 'generated').length });
  return c.json({ results, credits });
});

// Очередь озвучки (services/audio-jobs.ts): задание озвучивается на сервере — по cron и tick страницы, окно можно свернуть.
const audioItem = z.object({ id: z.string().regex(/^[0-9a-f]{64}$/), text: z.string().min(1).max(300), model: z.enum(LIBRARY_MODELS) });
a.get('/audio/jobs', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  return c.json({ jobs: await listAudioJobs(10) });
});
a.post('/audio/jobs', rateLimit(20, 60_000, 'audio-jobs'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const q = z
    .object({
      title: z.string().min(1).max(120),
      items: z.array(audioItem).min(1).max(20_000),
      maxCredits: z.number().min(0).max(10_000_000),
      rates: z.partialRecord(z.enum(LIBRARY_MODELS), z.number().min(0).max(10)).optional(),
      allowOtherVoice: z.boolean().optional(),
    })
    .parse(await body(c));
  const job = await createAudioJob({ ...q, createdBy: c.get('admin')!.id });
  await audit(c, 'create', 'audio_job', job.id, { title: q.title, items: job.total, maxCredits: q.maxCredits });
  return c.json(job);
});
/** Озвучить следующую часть сейчас (страница открыта) — до 10 фраз за запрос. */
a.post('/audio/jobs/:id/tick', rateLimit(40, 60_000, 'audio-tick'), async (c) => {
  needRole(c, 'SUPERADMIN');
  return c.json({ job: await tickAudioJob(c.req.param('id'), 10) });
});
a.post('/audio/jobs/:id/stop', async (c) => {
  needRole(c, 'SUPERADMIN');
  await stopAudioJob(c.req.param('id'));
  await audit(c, 'stop', 'audio_job', c.req.param('id'), {});
  return c.json({ ok: true });
});
a.post('/audio/jobs/:id/resume', async (c) => {
  needRole(c, 'SUPERADMIN');
  const { maxCredits } = z.object({ maxCredits: z.number().min(0).max(10_000_000).optional() }).parse((await body(c)) ?? {});
  await resumeAudioJob(c.req.param('id'), maxCredits);
  await audit(c, 'resume', 'audio_job', c.req.param('id'), { maxCredits: maxCredits ?? null });
  return c.json({ ok: true });
});

/** Перевірка файлів у R2: відсутні, порожні, не MP3, чужий голос. */
a.post('/audio/verify', async (c) => {
  needRole(c, 'SUPERADMIN', 'EDITOR');
  const { ids } = z.object({ ids: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(200) }).parse(await body(c));
  return c.json({ problems: await verifyUnits(ids) });
});

// ── Розсилки: надсилаються частинами за розкладом (cron) ──
// Список с ходом отправки и охват: сколько человек получат рассылку сейчас и на каком языке.
a.get('/campaigns', async (c) => {
  needRole(c, 'SUPERADMIN');
  const [items, audience] = await Promise.all([
    db.select().from(t.notificationCampaigns).orderBy(desc(t.notificationCampaigns.createdAt)).limit(100),
    campaignAudience(),
  ]);
  return c.json({ items: items.map(({ cursor: _cursor, ...x }) => x), audience });
});
a.post('/campaigns/:id/send', async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const camp = await db.query.notificationCampaigns.findFirst({ where: eq(t.notificationCampaigns.id, id) });
  if (!camp) throw notFound();
  if (camp.status !== 'DRAFT') throw badRequest('already_sent');
  if (!getBindings().TELEGRAM_BOT_TOKEN) throw badRequest('bot_not_configured');
  // Условие на статус в самом запросе: две одновременные кнопки «Отправить» не запустят рассылку дважды.
  const started = await db
    .update(t.notificationCampaigns)
    .set({ status: 'SENDING', cursor: null })
    .where(and(eq(t.notificationCampaigns.id, id), eq(t.notificationCampaigns.status, 'DRAFT')))
    .returning({ id: t.notificationCampaigns.id });
  if (!started.length) throw badRequest('already_sent');
  await audit(c, 'send', 'campaign', id, { audience: (await campaignAudience()).total });
  return c.json({ ok: true });
});
// Пробное сообщение одному игроку (обычно себе): тот же текст и та же кнопка, что получат все. Рассылка остаётся черновиком.
a.post('/campaigns/:id/test', rateLimit(20, 10 * 60_000, 'admin-campaign-test'), async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const { who, lang } = z.object({ who: z.string().min(1).max(64), lang: z.enum(['uk', 'ru', 'en']).optional() }).parse(await body(c));
  const camp = await db.query.notificationCampaigns.findFirst({ where: eq(t.notificationCampaigns.id, id) });
  if (!camp) throw notFound();
  if (!getBindings().TELEGRAM_BOT_TOKEN) throw badRequest('bot_not_configured');
  const player = await findTelegramPlayer(who);
  const used = lang ?? player.lang ?? 'uk';
  await sendBotText(player.telegramId, campaignText(camp.message, used), used);
  await audit(c, 'test', 'campaign', id, { userId: player.id, lang: used });
  return c.json({ ok: true, to: { id: player.id, firstName: player.firstName, username: player.username }, lang: used });
});
// Остановить идущую рассылку: кто уже получил — получил, остальным не уйдёт.
a.post('/campaigns/:id/cancel', async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const rows = await db
    .update(t.notificationCampaigns)
    .set({ status: 'CANCELLED' })
    .where(and(eq(t.notificationCampaigns.id, id), eq(t.notificationCampaigns.status, 'SENDING')))
    .returning({ sentCount: t.notificationCampaigns.sentCount });
  if (!rows.length) throw badRequest('not_sending');
  await audit(c, 'cancel', 'campaign', id, { sentCount: rows[0].sentCount });
  return c.json({ ok: true });
});

// ── Вопрос дня: план публикаций до запуска, запуск и остановка, отчёт по дню, банк вопросов с выключателем ──
const dqLang = (c: Context<AppEnv>) => z.enum(['ru', 'uk', 'en']).catch('ru').parse(query(c).lang);
const dqDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Менять можно будущие дни и сегодняшний, пока отправка не началась. */
async function assertDayEditable(day: string) {
  if (!isDayEditable(day, warsawDay(new Date()), await readDailyRun())) throw badRequest('day_locked');
}
a.get('/daily-quiz', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await dailyOverview(dqLang(c)));
});
a.get('/daily-quiz/questions', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await dailyQuestions(dqLang(c)));
});
a.get('/daily-quiz/day/:day', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const day = dqDay.parse(c.req.param('day'));
  const q = z.object({ filter: z.enum(DAY_FILTERS).catch('all'), after: z.coerce.number().int().positive().optional() }).parse(query(c));
  return c.json(await dayReport(day, dqLang(c), q.filter, q.after ?? null));
});
// «Почему не пришёл вопрос дня?» — разбор по человеку (telegram id, @ник или имя) за день.
a.get('/daily-quiz/person', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const q = z.object({ who: z.string().trim().min(1).max(64), day: dqDay.optional() }).parse(query(c));
  return c.json(await explainPerson(q.who, q.day ?? warsawDay(new Date()), dqLang(c)));
});
a.patch('/daily-quiz/state', async (c) => {
  needRole(c, 'SUPERADMIN');
  const b = z.object({ enabled: z.boolean().optional(), sendAt: z.string().regex(SEND_AT_RE).optional(), startDay: dqDay.nullable().optional() }).parse(await body(c));
  const before = await readDailyState();
  const today = warsawDay(new Date());
  // Запуск без даты — с сегодняшнего дня; дата в прошлом не принимается.
  if (b.enabled && !b.startDay && !before.startDay) b.startDay = today;
  if (b.startDay && b.startDay < today) throw badRequest('day_locked');
  const state = await writeDailyState(b);
  const action = b.enabled === true && !before.enabled ? 'daily_quiz_start' : b.enabled === false && before.enabled ? 'daily_quiz_stop' : 'daily_quiz_settings';
  await audit(c, action, 'daily_quiz', state.startDay, { before, after: state });
  return c.json({ state });
});
a.patch('/daily-quiz/plan/:day/:level', async (c) => {
  needRole(c, 'SUPERADMIN');
  const day = dqDay.parse(c.req.param('day'));
  const level = z.enum(DAILY_LEVELS).parse(c.req.param('level'));
  const b = z.object({ questionId: z.string().max(64).optional(), image: z.string().max(40).optional() }).parse(await body(c));
  await assertDayEditable(day);
  await replacePlanItem(day, level, b as { questionId?: string; image?: QuizScene }, c.get('admin')!.id);
  await audit(c, 'daily_quiz_plan', 'daily_quiz', day, { day, level, ...b });
  return c.json({ ok: true });
});
a.patch('/daily-quiz/plan/:day', async (c) => {
  needRole(c, 'SUPERADMIN');
  const day = dqDay.parse(c.req.param('day'));
  const { skipped } = z.object({ skipped: z.boolean() }).parse(await body(c));
  await assertDayEditable(day);
  await setDaySkipped(day, skipped, c.get('admin')!.id);
  await audit(c, 'daily_quiz_skip', 'daily_quiz', day, { day, skipped });
  return c.json({ ok: true });
});
// ───── Канал @polskigoo: автопостинг (1.0, этап 4) ─────
const chSlot = z.enum(CHANNEL_SLOTS);
const chTime = z.string().regex(TIME_RE);
const chContent = z.object({
  question: z.string().max(300).optional(),
  options: z.array(z.string().max(100)).min(2).max(4).optional(),
  explanation: z.string().max(200).optional(),
  html: z.string().max(4000).optional(),
  image: z.string().max(40).optional(),
});
a.get('/channel', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  return c.json(await channelOverview());
});
a.patch('/channel/settings', async (c) => {
  needRole(c, 'SUPERADMIN');
  const b = z.object({ enabled: z.boolean().optional(), preview: chTime.optional(), times: z.object({ test1: chTime, post: chTime, test2: chTime }).partial().optional() }).parse(await body(c));
  const before = await readChannelSettings();
  const after = await updateChannelSettings(b);
  const action = b.enabled === true && !before.enabled ? 'channel_start' : b.enabled === false && before.enabled ? 'channel_stop' : 'channel_settings';
  await audit(c, action, 'channel', null, { before: { enabled: before.enabled, preview: before.preview, times: before.times }, after: { enabled: after.enabled, preview: after.preview, times: after.times } });
  return c.json({ ok: true });
});
a.post('/channel/link', async (c) => {
  needRole(c, 'SUPERADMIN');
  const link = await channelLinkCode();
  await audit(c, 'channel_link_code', 'channel', null, { expiresAt: link.expiresAt });
  return c.json(link);
});
a.delete('/channel/link', async (c) => {
  needRole(c, 'SUPERADMIN');
  await unlinkChannelOwner();
  await audit(c, 'channel_unlink', 'channel', null, {});
  return c.json({ ok: true });
});
a.post('/channel/rebuild', async (c) => {
  needRole(c, 'SUPERADMIN');
  const r = await rebuildChannelPlanFromTomorrow();
  await audit(c, 'channel_rebuild', 'channel', r.from, r);
  return c.json(r);
});
a.patch('/channel/plan/:day/:slot', async (c) => {
  needRole(c, 'SUPERADMIN');
  const day = dqDay.parse(c.req.param('day'));
  const slot = chSlot.parse(c.req.param('slot'));
  const b = z.union([z.object({ action: z.enum(['approve', 'skip', 'replace']) }), z.object({ move: z.object({ day: dqDay, time: chTime }) }), z.object({ content: chContent })]).parse(await body(c));
  if ('action' in b) await setChannelPostStatus(day, slot, b.action);
  else if ('move' in b) await moveChannelPost(day, slot, b.move);
  else await editChannelPost(day, slot, b.content);
  await audit(c, 'channel_plan', 'channel', `${day}:${slot}`, b);
  return c.json({ ok: true });
});
a.put('/channel/plan/:day/:slot', async (c) => {
  needRole(c, 'SUPERADMIN');
  const day = dqDay.parse(c.req.param('day'));
  const slot = chSlot.parse(c.req.param('slot'));
  const b = chContent.parse(await body(c));
  await ownChannelPost(day, slot, b);
  await audit(c, 'channel_own_post', 'channel', `${day}:${slot}`, b);
  return c.json({ ok: true });
});
a.patch('/daily-quiz/questions/:id', async (c) => {
  needRole(c, 'SUPERADMIN');
  const id = c.req.param('id');
  const { disabled } = z.object({ disabled: z.boolean() }).parse(await body(c));
  const today = warsawDay(new Date());
  // Выключенный вопрос уходит из плана с первого дня, который ещё можно менять.
  const from = isDayEditable(today, today, await readDailyRun()) ? today : addDays(today, 1);
  await setQuestionDisabled(id, disabled, c.get('admin')!.id, from);
  await audit(c, 'daily_quiz_question', 'daily_quiz_question', id, { disabled });
  return c.json({ ok: true });
});
a.post('/daily-quiz/test', rateLimit(20, 10 * 60_000, 'admin-daily-test'), async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const b = z.object({ who: z.string().min(1).max(64), day: dqDay, level: z.enum(DAILY_LEVELS), lang: z.enum(['uk', 'ru', 'en']).optional() }).parse(await body(c));
  if (!getBindings().TELEGRAM_BOT_TOKEN) throw badRequest('bot_not_configured');
  const player = await findTelegramPlayer(b.who);
  await sendDailyTest(player.telegramId, (b.lang ?? player.lang ?? 'ru') as 'uk' | 'ru' | 'en', b.day, b.level);
  return c.json({ ok: true, sentTo: player.telegramId, to: { id: player.id, firstName: player.firstName, username: player.username } });
});

// ───────── Карточки бота (вовлечённость, 2026-11-24) ─────────
a.get('/engage', async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const { days } = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).catch(30) }).parse(query(c));
  return c.json(await engageOverview(days));
});
a.patch('/engage/state', async (c) => {
  needRole(c, 'SUPERADMIN');
  // channel — разовое приглашение в канал с уроками (2026-12-14), lesson — разговор в чате вместо приветствия (2026-12-21):
  // свои переключатели, от остальных карточек не зависят.
  const b = z
    .object({ enabled: z.boolean().optional(), channel: z.boolean().optional(), lesson: z.boolean().optional() })
    .refine((x) => Object.values(x).some((v) => v !== undefined))
    .parse(await body(c));
  const patch = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as { enabled?: boolean; channel?: boolean; lesson?: boolean };
  const before = await readEngageState();
  const state = await writeEngageState(patch);
  const { enabled } = state;
  await audit(c, enabled && !before.enabled ? 'engage_start' : !enabled && before.enabled ? 'engage_stop' : 'engage_settings', 'engage', null, { before, after: state });
  return c.json({ state });
});
a.post('/engage/test', rateLimit(20, 10 * 60_000, 'admin-engage-test'), async (c) => {
  needRole(c, 'SUPERADMIN', 'SUPPORT');
  const b = z
    .object({ who: z.string().min(1).max(64), kind: z.enum(t.ENGAGE_KINDS), lang: z.enum(['uk', 'ru', 'en']).optional(), variant: z.number().int().min(0).max(99).optional() })
    .parse(await body(c));
  if (!getBindings().TELEGRAM_BOT_TOKEN) throw badRequest('bot_not_configured');
  const player = await findTelegramPlayer(b.who);
  await sendEngageTest(player.telegramId, b.kind, (b.lang ?? player.lang ?? 'ru') as 'uk' | 'ru' | 'en', b.variant ?? 0);
  return c.json({ ok: true, sentTo: player.telegramId });
});

adminRoutes.route('/', a);
