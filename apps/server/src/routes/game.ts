/** Квести, магазин, досягнення, соціальне, Premium, AI. */
import { Hono } from 'hono';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { UiLang } from '@polski-go/shared';
import { config } from '../env';
import { db } from '../db';
import { achievements, playerProgress, REPORT_REASONS, userAchievements, userSettings, users, walletTransactions } from '../db/schema';
import { body, query, rateLimit, type AppEnv } from '../hono';
import { advanceStory, claimDailyChest, claimQuest, listQuests, startStory, storyState } from '../services/quests';
import { buyItem, equipItem, listShop, outfit } from '../services/shop';
import { claimHouseBonus, houseState } from '../services/house';
import { addFriendByCode, leaderboard, listFriends, respondFriend } from '../services/social';
import { markLeagueAwardSeen } from '../services/league';
import { inviteLink, prepareInvite } from '../services/invite';
import { buyStreakFreeze, repairStreak } from '../services/spend';
import { reportPlayer } from '../services/reports';
import { playerProfile } from '../services/player';
import { cancelSubscription, createInvoice, listPlans } from '../services/payments';
import { activeSubscription } from '../services/premium';
import { claimPremiumGift, premiumBonuses, premiumGift } from '../services/premium-gift';
import { openSupportFromApp } from '../services/support';
import { achievementMetrics } from '../services/achievements';
import { badgesView, setShowcase } from '../services/badges';
import { answerMission, listMissions, missionHint, startMission } from '../services/missions';
import { verifyChannel } from '../services/channel';
import { passport } from '../services/passport';
import { recap, shareRecap } from '../services/recap';
import { SLANG, SLANG_GROUPS } from '../content/slang';

export const gameRoutes = new Hono<AppEnv>();
const r = gameRoutes;

// ── Квести ──
r.get('/quests', async (c) => c.json(await listQuests(c.get('userId'))));
r.post('/quests/daily-chest/claim', async (c) => c.json(await claimDailyChest(c.get('userId'))));
r.post('/quests/:id/claim', async (c) => c.json(await claimQuest(c.get('userId'), c.req.param('id'))));
r.get('/story/:slug', async (c) => c.json(await storyState(c.get('userId'), c.req.param('slug'))));
r.post('/story/:slug/start', async (c) => c.json(await startStory(c.get('userId'), c.req.param('slug'))));
r.post('/story/:slug/advance', async (c) => {
  const { choice } = z.object({ choice: z.number().int().min(0).max(10).optional() }).parse(await body(c));
  return c.json(await advanceStory(c.get('userId'), c.req.param('slug'), choice));
});

// ── Місії «Польська в житті» ──
r.get('/missions', async (c) => c.json(await listMissions(c.get('userId'))));
r.post('/missions/:slug/start', async (c) => c.json(await startMission(c.get('userId'), c.req.param('slug'))));
// Подписка на канал @polskigoo открывает миссию канала (services/channel.ts). Лимит — Telegram Bot API не для частых опросов.
r.post('/channel/verify', rateLimit(10, 60_000, 'channel'), async (c) => c.json(await verifyChannel(c.get('userId'))));
r.post('/missions/runs/:id/answer', rateLimit(90, 60_000, 'mission'), async (c) => {
  const b = z.object({ step: z.number().int().min(0).max(30), option: z.number().int().min(0).max(10).optional(), text: z.string().max(300).optional() }).parse(await body(c));
  return c.json(await answerMission(c.get('userId'), c.req.param('id'), b.step, b));
});
r.post('/missions/runs/:id/hint', rateLimit(60, 60_000, 'mission-hint'), async (c) => {
  const { step } = z.object({ step: z.number().int().min(0).max(30) }).parse(await body(c));
  return c.json(await missionHint(c.get('userId'), c.req.param('id'), step));
});

// ── Żywy polski: розмовник живої мови (статичний контент) ──
r.get('/slang', (c) => {
  c.header('cache-control', 'private, max-age=3600');
  return c.json({ groups: SLANG_GROUPS, items: SLANG });
});

// ── Паспорт мандрівника ──
r.get('/passport', async (c) => c.json(await passport(c.get('userId'))));

// ── Итоги года с Бобеком (2026-12-21, services/recap.ts): только в сезон, иначе { open: false } ──
r.get('/recap', rateLimit(30, 60_000, 'recap'), async (c) => c.json(await recap(c.get('userId'))));
r.post('/recap/share', rateLimit(20, 60_000, 'invite'), async (c) => c.json(await shareRecap(c.get('userId'))));

// ── Досягнення ──
r.get('/achievements', async (c) => {
  const userId = c.get('userId');
  const [all, mine, progress] = await db.batch([
    db.select().from(achievements).where(eq(achievements.isActive, true)).orderBy(asc(achievements.order)),
    db.select().from(userAchievements).where(eq(userAchievements.userId, userId)),
    db.select().from(playerProgress).where(eq(playerProgress.userId, userId)),
  ]);
  const owned = new Set(mine.map((m) => m.achievementId));
  // Позначка «переглянуто» не впливає на метрики — пишеться паралельно з їх підрахунком (isNew береться з уже прочитаних рядків).
  const [metrics] = await Promise.all([
    achievementMetrics(userId, progress[0], all.filter((a) => !owned.has(a.id)).map((a) => a.metric)),
    db.update(userAchievements).set({ seen: true }).where(and(eq(userAchievements.userId, userId), eq(userAchievements.seen, false))),
  ]);
  return c.json(
    all.map((a) => {
      const m = mine.find((x) => x.achievementId === a.id);
      return {
        slug: a.slug, title: a.title, description: a.description, icon: a.icon, threshold: a.threshold,
        metric: a.metric, progress: m ? a.threshold : Math.min(metrics[a.metric] ?? 0, a.threshold), unlockedAt: m?.unlockedAt ?? null, isNew: m ? !m.seen : false, zlotki: a.zlotkiReward,
      };
    }),
  );
});

// ── Значки й вітрина профілю (2026-11-30, services/badges.ts) ──
r.get('/badges', async (c) => c.json(await badgesView(c.get('userId'))));
r.put('/profile/showcase', async (c) => {
  const { badges } = z.object({ badges: z.array(z.string().max(40)).max(3) }).parse(await body(c));
  return c.json(await setShowcase(c.get('userId'), badges));
});

// ── Магазин і гардероб ──
r.get('/shop', async (c) => c.json(await listShop(c.get('userId'))));
r.post('/shop/buy', async (c) => c.json(await buyItem(c.get('userId'), z.object({ itemId: z.string() }).parse(await body(c)).itemId)));
r.post('/inventory/equip', async (c) => {
  const { itemId, equipped } = z.object({ itemId: z.string(), equipped: z.boolean() }).parse(await body(c));
  return c.json(await equipItem(c.get('userId'), itemId, equipped));
});
r.get('/outfit', async (c) => c.json(await outfit(c.get('userId'))));
// Домик: состояние дня и домашний бонус (services/house.ts).
r.get('/house', async (c) => {
  const { day: _day, ...state } = await houseState(c.get('userId'));
  return c.json(state);
});
r.post('/house/bonus', async (c) => c.json(await claimHouseBonus(c.get('userId'))));
r.get('/wallet/transactions', async (c) =>
  c.json(await db.select().from(walletTransactions).where(eq(walletTransactions.userId, c.get('userId'))).orderBy(desc(walletTransactions.createdAt)).limit(50)),
);

// ── Соціальне ──
r.get('/leaderboard', async (c) => {
  const { scope } = z.object({ scope: z.enum(['league', 'friends', 'all']).default('league') }).parse(query(c));
  return c.json(await leaderboard(c.get('userId'), scope));
});
// Окно «Итоги недели» показано: награда больше не всплывает (Złotki начислены при подведении недели).
r.post('/leaderboard/award/seen', async (c) => {
  const { week } = z.object({ week: z.string().regex(/^\d{4}-W\d{2}$/) }).parse(await body(c));
  await markLeagueAwardSeen(c.get('userId'), week);
  return c.json({ ok: true });
});
// Траты Złotki (2026-11-16): заморозка и восстановление серии (services/spend.ts).
r.post('/streak/freeze', rateLimit(20, 60_000, 'spend'), async (c) => {
  const { key } = z.object({ key: z.string().min(6).max(64) }).parse(await body(c));
  return c.json(await buyStreakFreeze(c.get('userId'), key));
});
r.post('/streak/repair', rateLimit(10, 60_000, 'spend'), async (c) => c.json(await repairStreak(c.get('userId'))));
r.get('/friends', async (c) => {
  const me = await db.query.users.findFirst({ where: eq(users.id, c.get('userId')) });
  return c.json({
    friends: await listFriends(c.get('userId')),
    referralCode: me!.referralCode,
    inviteLink: inviteLink(me!.referralCode),
  });
});
// Приглашение картинкой: сообщение, сохранённое у бота, приложение отдаёт в Telegram.WebApp.shareMessage (services/invite.ts).
r.post('/friends/invite/prepare', rateLimit(20, 60_000, 'invite'), async (c) => c.json(await prepareInvite(c.get('userId'))));
r.post('/friends', async (c) => c.json(await addFriendByCode(c.get('userId'), z.object({ code: z.string().min(4).max(16) }).parse(await body(c)).code)));
r.post('/friends/:id/respond', async (c) => {
  const { accept } = z.object({ accept: z.boolean() }).parse(await body(c));
  return c.json(await respondFriend(c.get('userId'), c.req.param('id'), accept));
});
// Профиль игрока (2026-11-30, services/player.ts): нажатие на игрока в лиге, у друзей, среди победителей; доступ — там же.
r.get('/players/:id', async (c) => c.json(await playerProfile(c.get('userId'), c.req.param('id'))));
// Жалоба на игрока (имя или фото в рейтинге и у друзей): требование Google Play к приложениям, где игроки видят чужие имена.
r.post('/players/:id/report', rateLimit(10, 60_000, 'report'), async (c) => {
  const { reason } = z.object({ reason: z.enum(REPORT_REASONS) }).parse(await body(c));
  return c.json(await reportPlayer(c.get('userId'), c.req.param('id'), reason));
});

// ── Premium ──
r.get('/premium', async (c) => {
  const [plans, sub, gift, bonuses] = await Promise.all([listPlans(), activeSubscription(c.get('userId')), premiumGift(c.get('userId')), premiumBonuses(c.get('userId'))]);
  return c.json({
    plans: plans.map((p) => ({ code: p.code, months: p.months, priceStars: p.priceStars, recurring: p.recurring, title: p.title })),
    subscription: sub ? { planCode: sub.planCode, expiresAt: sub.expiresAt, recurring: sub.isRecurring, cancelled: sub.status === 'CANCELLED' } : null,
    // Купить можно, пока нет действующей автопродлеваемой подписки: с ней второй счёт дал бы двойное списание (409 на сервере).
    // После отмены или с разовым тарифом можно продлить: срок прибавляется к текущему.
    canBuy: !sub || sub.status === 'CANCELLED' || !sub.isRecurring,
    bonuses,
    paymentsConfigured: !!config.botToken,
    gift,
    /** Бот для /terms і /paysupport (умови й підтримка з оплат — вимоги Telegram). */
    bot: config.botUsername || null,
  });
});
r.post('/premium/gift', async (c) => c.json(await claimPremiumGift(c.get('userId'))));
r.post('/premium/invoice', rateLimit(10, 60_000, 'invoice'), async (c) => {
  const { plan } = z.object({ plan: z.string() }).parse(await body(c));
  const settings = await db.query.userSettings.findFirst({ where: eq(userSettings.userId, c.get('userId')) });
  return c.json(await createInvoice(c.get('userId'), plan, (settings?.uiLanguage ?? 'uk') as UiLang));
});
r.post('/premium/cancel', async (c) => c.json(await cancelSubscription(c.get('userId'))));
// Кнопка «Підтримка з оплати»: звернення відкривається, підказка іде в чат бота; відповідь — `sent` (див. services/support.ts).
r.post('/support/open', rateLimit(5, 10 * 60_000, 'support-open'), async (c) => c.json(await openSupportFromApp(c.get('userId'))));
