/**
 * Разовое приглашение в канал с уроками (2026-12-14, docs/CHANNEL_MISSION_RU.md, bot/engage/channel.ts): владелец — «чтобы бот
 * каждому отправил одно сообщение с предложением подписаться на канал, если уроки не интересны».
 * Уходит вместо вопроса дня в обычный день отправки, один раз; уже в канале — не уходит (а миссия открывается); первые 3 дня, выключил
 * карточки или вопросы, заблокировал — не уходит; на паузе вопросов — уходит, без звука; свой переключатель в админке.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../src/db';
import { adminAuditLogs, appState, botContacts, botQuizPlayers, dailyQuizPeople, dailyQuizSends, engagePeople, engageSends, users } from '../src/db/schema';
import { runDailyQuizTick } from '../src/bot/daily/send';
import { addDays, warsawDay, writeDailyRun, writeDailyState } from '../src/bot/daily/state';
import { readEngageState, writeEngageState } from '../src/bot/engage/state';
import { cardView } from '../src/bot/engage/views';
import { ENGAGE_COPY } from '../src/bot/engage/copy';
import { disposeEnv, getEnv, login, request } from './helpers';
import { fakeTelegram, tgError, type TgCall } from './tg-fake';

beforeAll(async () => {
  const { env } = await getEnv();
  env.WEB_APP_URL = 'https://polski.example/app/';
  env.TELEGRAM_BOT_USERNAME = 'Polski_Go_Bot';
  env.TELEGRAM_BOT_TOKEN = env.TELEGRAM_BOT_TOKEN || 'test-token';
});
afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());

const longAgo = new Date('2026-09-01T10:00:00Z');
/** 12:00 по Варшаве зимой = 11:00 UTC. */
const at = (day: string, utc = '11:01') => new Date(`${day}T${utc}:00Z`);
const toChat = (calls: TgCall[], id: number) => calls.filter((c) => c.params.chat_id === id);
const memberChecks = (calls: TgCall[], id: number) => calls.filter((c) => c.method === 'getChatMember' && c.params.user_id === id);
/** Ответ Telegram на getChatMember: статус человека в канале. */
const membership = (status: string) => (c: TgCall) =>
  c.method === 'getChatMember' ? new Response(JSON.stringify({ ok: true, result: { status } }), { headers: { 'content-type': 'application/json' } }) : undefined;

async function launch(day: string, opts: { cards?: boolean; channel?: boolean } = {}) {
  await writeDailyState({ enabled: true, sendAt: '12:00', startDay: day });
  // Каждый тест проходит день отправки заново (ход дня прошлого теста не мешает; захват и «раз в 3 дня» не дают повторов).
  await writeDailyRun({ day: 'reset', cursor: 0, done: false, startedAt: 0 });
  await writeEngageState({ enabled: opts.cards ?? false, channel: opts.channel ?? true });
}

/** Игрок приложения: давно с нами, урок пройден, занимался давно (вопрос дня ему положен). */
async function player(extra: { created?: Date; lastActiveDay?: string } = {}) {
  const u = await login();
  await db.update(users).set({ lastSeenAt: longAgo, createdAt: extra.created ?? longAgo }).where(eq(users.id, u.user.id));
  return u;
}

const invitedAt = async (tg: number) => (await db.select({ at: engagePeople.channelAt }).from(engagePeople).where(eq(engagePeople.telegramId, tg)).get())?.at ?? null;
const sendRow = (day: string, tg: number) => db.select().from(engageSends).where(and(eq(engageSends.day, day), eq(engageSends.telegramId, tg))).get();
const quizRow = (day: string, tg: number) => db.select().from(dailyQuizSends).where(and(eq(dailyQuizSends.day, day), eq(dailyQuizSends.telegramId, tg))).get();

describe('приглашение в канал в рассылке вопроса дня', () => {
  it('с нами давно, не в канале — один раз приходит приглашение вместо вопроса; кнопки: канал, миссия, «не присылать»', async () => {
    const u = await player();
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(memberChecks(calls, u.telegramId)).toHaveLength(1);
    expect(memberChecks(calls, u.telegramId)[0].params.chat_id).toBe('@polskigoo');
    const mine = toChat(calls, u.telegramId);
    expect(mine).toHaveLength(1);
    expect(mine[0].method).toBe('sendPhoto');
    expect(new URL(mine[0].params.photo as string).pathname).toMatch(/^\/channel\/(detektyw-1|detektyw-2|lekcja)\.jpg$/);
    expect(mine[0].params.caption).toMatch(/Polski Go/);
    expect(mine[0].params.caption).toMatch(/Тайна Твардовского|Таємниця Твардовського|Twardowski/);
    const rows = mine[0].params.reply_markup.inline_keyboard as Record<string, any>[][];
    expect(rows[0][0]).toMatchObject({ url: 'https://t.me/polskigoo' });
    const app = new URL(rows[1][0].web_app.url);
    expect(app.searchParams.get('bot_screen')).toBe('channel');
    expect(app.searchParams.get('src')).toBe('card_channel');
    expect(rows[2][0]).toMatchObject({ callback_data: 'eg:off' });
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
    expect(await quizRow('2026-12-14', u.telegramId)).toBeUndefined();
    expect(await invitedAt(u.telegramId)).toBeInstanceOf(Date);

    // Следующий день отправки (через 3 дня): обычный вопрос, Telegram о подписке больше не спрашиваем.
    const later = fakeTelegram(membership('left'));
    await writeDailyRun({ day: 'reset', cursor: 0, done: false, startedAt: 0 });
    await runDailyQuizTick(at('2026-12-17'));
    expect(memberChecks(later, u.telegramId)).toEqual([]);
    expect(toChat(later, u.telegramId)).toHaveLength(1);
    expect(toChat(later, u.telegramId)[0].params.caption).toContain('Pytanie dnia');
    expect(await sendRow('2026-12-17', u.telegramId)).toBeUndefined();
  });

  it('уже в канале — приглашения нет, приходит вопрос; подписка записана — секретная миссия открыта', async () => {
    const u = await player();
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('member'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(memberChecks(calls, u.telegramId)).toHaveLength(1);
    const mine = toChat(calls, u.telegramId);
    expect(mine).toHaveLength(1);
    expect(mine[0].params.caption).toContain('Pytanie dnia');
    expect(await sendRow('2026-12-14', u.telegramId)).toBeUndefined();
    expect(await invitedAt(u.telegramId)).toBeInstanceOf(Date);
    expect((await db.select({ at: users.channelJoinedAt }).from(users).where(eq(users.id, u.user.id)).get())!.at).toBeInstanceOf(Date);
    expect((await u.call('GET', '/api/me')).body.channelJoined).toBe(true);
  });

  it('подписка уже подтверждена в приложении — Telegram не спрашиваем, приглашения нет', async () => {
    const u = await player();
    await db.update(users).set({ channelJoinedAt: longAgo }).where(eq(users.id, u.user.id));
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(memberChecks(calls, u.telegramId)).toEqual([]);
    expect(toChat(calls, u.telegramId)[0].params.caption).toContain('Pytanie dnia');
  });

  it('проверка подписки недоступна (бот не администратор канала) — приглашение всё равно уходит', async () => {
    const u = await player();
    await launch('2026-12-14');
    const calls = fakeTelegram((c) => (c.method === 'getChatMember' ? tgError(400, 'Bad Request: member list is inaccessible') : undefined));
    await runDailyQuizTick(at('2026-12-14'));
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
    expect(toChat(calls, u.telegramId)).toHaveLength(1);
  });

  it('первые 3 дня — знакомство с игрой: приглашения нет, на 3-й день — есть', async () => {
    const u = await player({ created: new Date('2026-12-12T09:00:00Z') });
    await launch('2026-12-14');
    const early = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(memberChecks(early, u.telegramId)).toEqual([]);
    expect(toChat(early, u.telegramId)[0].params.caption).toContain('Pytanie dnia');
    const calls = fakeTelegram(membership('left'));
    await writeDailyRun({ day: 'reset', cursor: 0, done: false, startedAt: 0 });
    await runDailyQuizTick(at('2026-12-17'));
    expect(await sendRow('2026-12-17', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
    expect(toChat(calls, u.telegramId)).toHaveLength(1);
  });

  it('только писал боту (в игру не заходил) — тоже приглашение', async () => {
    const tg = 7_310_001;
    await db.insert(botContacts).values({ telegramId: tg, firstName: 'Bot', languageCode: 'uk', firstSeenAt: longAgo, lastSeenAt: longAgo });
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    const mine = toChat(calls, tg);
    expect(mine).toHaveLength(1);
    expect(mine[0].params.caption).toContain('Таємниця Твардовського');
    expect(await sendRow('2026-12-14', tg)).toMatchObject({ kind: 'channel', status: 'SENT', userId: null, lang: 'uk' });
  });

  it('вопросы дня на паузе (три без ответа) — приглашение уходит, без звука; потом снова тишина', async () => {
    const u = await player();
    const lastSent = new Date('2026-12-01T11:00:00Z');
    await db.insert(dailyQuizPeople).values({ telegramId: u.telegramId, ignored: 3, lastSentAt: lastSent, lastPushAt: lastSent, pushIgnored: 1 });
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    const mine = toChat(calls, u.telegramId);
    expect(mine).toHaveLength(1);
    expect(mine[0].params.disable_notification).toBe(true);
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
    // Пауза вопросов осталась: в следующий день отправки — ничего.
    const later = fakeTelegram(membership('left'));
    await writeDailyRun({ day: 'reset', cursor: 0, done: false, startedAt: 0 });
    await runDailyQuizTick(at('2026-12-20'));
    expect(toChat(later, u.telegramId)).toEqual([]);
  });

  it('выключил карточки, выключил вопросы, заблокировал бота — приглашения нет', async () => {
    const off = await player();
    await db.insert(engagePeople).values({ telegramId: off.telegramId, optedOutAt: longAgo });
    const noPush = await player();
    await db.insert(botQuizPlayers).values({ telegramId: noPush.telegramId, pushEnabled: false });
    const blocked = 7_310_002;
    await db.insert(botContacts).values({ telegramId: blocked, firstName: 'B', languageCode: 'ru', firstSeenAt: longAgo, lastSeenAt: longAgo, blockedAt: longAgo });
    await launch('2026-12-14');
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    for (const tg of [off.telegramId, noPush.telegramId, blocked]) expect(memberChecks(calls, tg), String(tg)).toEqual([]);
    expect(toChat(calls, off.telegramId)[0].params.caption).toContain('Pytanie dnia');
    expect(toChat(calls, noPush.telegramId)).toEqual([]);
    expect(toChat(calls, blocked)).toEqual([]);
    expect(await sendRow('2026-12-14', off.telegramId)).toBeUndefined();
  });

  it('не дошло (403) — BLOCKED, второй попытки нет', async () => {
    const u = await player();
    await launch('2026-12-14');
    fakeTelegram((c) => (c.method === 'getChatMember' ? membership('left')(c) : c.params.chat_id === u.telegramId ? tgError(403, 'Forbidden: bot was blocked by the user') : undefined));
    await runDailyQuizTick(at('2026-12-14'));
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'BLOCKED' });
    expect(await invitedAt(u.telegramId)).toBeInstanceOf(Date);
    expect(await quizRow('2026-12-14', u.telegramId)).toBeUndefined();
  });

  it('429 на проверке подписки — запуск останавливается перед человеком, следующий запуск продолжает', async () => {
    const u = await player();
    await launch('2026-12-14');
    fakeTelegram((c) => (c.method === 'getChatMember' ? tgError(429, 'Too Many Requests: retry after 5', 5) : undefined));
    await runDailyQuizTick(at('2026-12-14'));
    expect(await sendRow('2026-12-14', u.telegramId)).toBeUndefined();
    expect(await invitedAt(u.telegramId)).toBeNull();
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14', '11:02'));
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
    expect(toChat(calls, u.telegramId)).toHaveLength(1);
  });

  it('выключено в админке — приглашений нет, Telegram о подписке не спрашиваем', async () => {
    const u = await player();
    await launch('2026-12-14', { channel: false });
    const calls = fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(memberChecks(calls, u.telegramId)).toEqual([]);
    expect(toChat(calls, u.telegramId)[0].params.caption).toContain('Pytanie dnia');
    expect(await invitedAt(u.telegramId)).toBeNull();
  });

  it('карточки включены — приглашение раньше остальных карточек, один раз', async () => {
    const u = await player();
    await launch('2026-12-14', { cards: true });
    fakeTelegram(membership('left'));
    await runDailyQuizTick(at('2026-12-14'));
    expect(await sendRow('2026-12-14', u.telegramId)).toMatchObject({ kind: 'channel', status: 'SENT' });
  });
});

describe('приглашение в канал: тексты, открытие, админка', () => {
  it('три варианта на трёх языках: про канал с уроками, миссию и «пишу один раз»; кнопки подписаны', () => {
    for (const lang of ['ru', 'uk', 'en'] as const) {
      const texts = new Set<string>();
      for (let v = 0; v < 3; v++) {
        const view = cardView({ kind: 'channel' }, lang, v);
        texts.add(view.text);
        expect(view.text, `${lang}/${v}`).toMatch(/Polski Go/);
        expect(view.text.length, `${lang}/${v}`).toBeLessThan(1000);
        expect(view.keyboard.inline_keyboard.flat().map((b) => b.text)).toEqual([ENGAGE_COPY[lang].channelBtn, ENGAGE_COPY[lang].channelMissionBtn, ENGAGE_COPY[lang].off]);
      }
      expect(texts.size, lang).toBe(3);
    }
    expect(cardView({ kind: 'channel' }, 'ru', 0).text).toContain('один раз');
    expect(cardView({ kind: 'channel' }, 'uk', 0).text).toContain('лише раз');
    expect(cardView({ kind: 'channel' }, 'en', 0).text).toContain('only mention the channel once');
  });

  it('кнопка «Открыть миссию» отмечает карточку открытой', async () => {
    const u = await login();
    const day = addDays(warsawDay(new Date()), -1);
    await db.insert(engageSends).values({ day, telegramId: u.telegramId, userId: u.user.id, kind: 'channel', lang: 'ru', status: 'SENT', sentAt: new Date() });
    expect((await u.call('POST', '/api/engage/opened', { src: 'card_channel' })).status).toBe(200);
    expect((await sendRow(day, u.telegramId))!.openedAt).toBeInstanceOf(Date);
  });

  it('по умолчанию включено; переключатель — у главного админа, в журнале; карточки не трогает; образцы на трёх языках', async () => {
    const signIn = async (email: string, password: string) => (await request('POST', '/api/admin/login', { email, password })).body;
    const root = (await signIn('admin@test.dev', 'admin-password-123')).token;
    const as = (method: 'GET' | 'PATCH', path: string, body?: unknown) => request(method, `/api/admin${path}`, body, { authorization: `Bearer ${root}` });
    await db.delete(appState).where(eq(appState.key, 'engage'));
    expect(await readEngageState()).toEqual({ enabled: false, channel: true, lesson: true });
    await writeEngageState({ enabled: true });
    const off = await as('PATCH', '/engage/state', { channel: false });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.state).toEqual({ enabled: true, channel: false, lesson: true });
    const log = await db.select().from(adminAuditLogs).where(eq(adminAuditLogs.action, 'engage_settings')).orderBy(desc(adminAuditLogs.createdAt)).limit(1);
    expect(log[0]?.details).toMatchObject({ before: { channel: true }, after: { channel: false } });
    expect((await as('PATCH', '/engage/state', {})).status).toBe(400);
    const overview = await as('GET', '/engage?days=7');
    expect(overview.body.state).toEqual({ enabled: true, channel: false, lesson: true });
    for (const lang of ['ru', 'uk', 'en']) expect(overview.body.previews[lang].channel.buttons).toHaveLength(3);
    expect(overview.body.kinds.channel).toMatchObject({ sent: expect.any(Number) });
    await as('PATCH', '/engage/state', { enabled: false, channel: true });
  });
});
