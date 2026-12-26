/**
 * Админка «Канал» (1.0, этап 4): права, план на 14 дней, предупреждения, привязка Telegram владельца, правка (= одобрение) с
 * проверкой лимитов Telegram, свой пост, замена и пропуск, время слотов, журнал действий. Telegram подменён.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, desc, eq, lt } from 'drizzle-orm';
import { db } from '../src/db';
import { adminAuditLogs, channelPosts, userSources } from '../src/db/schema';
import { addDays, warsawDay } from '../src/bot/daily/state';
import { handleChannelLink } from '../src/channel/bot';
import { readChannelSettings, slotAt } from '../src/channel/state';
import { CHANNEL_ART, CHANNEL_TESTS } from '../src/channel/bank';
import { TAKEN } from '../src/channel/plan';
import { disposeEnv, getEnv, login, request } from './helpers';
import { fakeTelegram } from './tg-fake';

afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());

let seq = 0;
let rootToken = '';
const signIn = async (email: string, password: string) => (await request('POST', '/api/admin/login', { email, password })).body;
type Call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown) => ReturnType<typeof request>;
const as = (token: string): Call => (method, path, body) => request(method, `/api/admin${path}`, body, { authorization: `Bearer ${token}` });
async function makeAdmin(role: 'SUPERADMIN' | 'EDITOR' | 'SUPPORT') {
  const email = `${role.toLowerCase()}-channel-${++seq}@test.dev`;
  const r = await as(rootToken)('POST', '/admins', { email, name: `${role} ${seq}`, role, password: 'role-password-123' });
  expect(r.status).toBe(200);
  return as((await signIn(email, 'role-password-123')).token);
}
let root: Call;
beforeAll(async () => {
  await getEnv();
  rootToken = (await signIn('admin@test.dev', 'admin-password-123')).token;
  root = as(rootToken);
});

const tomorrow = () => addDays(warsawDay(new Date()), 1);
const row = (day: string, slot: string) => db.select().from(channelPosts).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot as 'post'))).get();
const lastAudit = async (action: string) => (await db.select().from(adminAuditLogs).where(eq(adminAuditLogs.action, action)).orderBy(desc(adminAuditLogs.createdAt)).limit(1))[0];

describe('админка «Канал»', () => {
  it('права: редактор — 403; поддержка видит, но не меняет', async () => {
    const editor = await makeAdmin('EDITOR');
    expect((await editor('GET', '/channel')).status).toBe(403);
    const support = await makeAdmin('SUPPORT');
    expect((await support('GET', '/channel')).status).toBe(200);
    expect((await support('PATCH', '/channel/settings', { enabled: true })).status).toBe(403);
    expect((await support('POST', '/channel/link')).status).toBe(403);
  });

  it('обзор: план на 14 дней по 3 слота «в виде поста», выключено по умолчанию, предупреждение «не привязан»', async () => {
    const r = await root('GET', '/channel');
    expect(r.status).toBe(200);
    expect(r.body.settings).toMatchObject({ enabled: false, preview: '08:30', times: { test1: '10:00', post: '13:00', test2: '19:00' }, owner: { linked: false } });
    expect(r.body.plan).toHaveLength(42);
    const test = r.body.plan.find((p: { slot: string }) => p.slot === 'test1');
    expect(test.content.kind).toBe('test');
    expect(test.content.options.length).toBeLessThanOrEqual(4);
    const post = r.body.plan.find((p: { slot: string }) => p.slot === 'post');
    expect(post.content.kind).toBe('post');
    expect(post.rubric).toBeTruthy();
    expect(post.imageUrl).toMatch(/\/channel\/posts\/[a-z-]+\.jpg\?v=/);
    expect(test.imageUrl).toBeNull();
    expect(r.body.scenes).toHaveLength(CHANNEL_ART.length);
    expect(r.body.scenes[0]).toMatchObject({ id: expect.any(String), label: expect.any(String), imageUrl: expect.stringContaining('/channel/posts/') });
    expect(r.body.warnings.join(' ')).toContain('не привязан');
    expect(r.body.channel).toBe('@polskigoo');
  });

  it('привязка: код из админки → «/kanal КОД» в боте; отвязка', async () => {
    fakeTelegram();
    const link = await root('POST', '/channel/link');
    expect(link.body.code).toMatch(/^\d{6}$/);
    expect(link.body.command).toBe(`/kanal ${link.body.code}`);
    expect(await handleChannelLink(4242, 'Ola', 4242, link.body.code)).toBe(true);
    expect((await root('GET', '/channel')).body.settings.owner).toEqual({ linked: true, name: 'Ola' });
    expect((await lastAudit('channel_link_code'))).toBeTruthy();
    expect((await root('DELETE', '/channel/link')).status).toBe(200);
    expect((await readChannelSettings()).ownerTelegramId).toBeNull();
  });

  it('правка теста — это и одобрение; лимиты Telegram и ≤ 4 варианта проверяются', async () => {
    const day = tomorrow();
    await root('GET', '/channel');
    const ok = await root('PATCH', `/channel/plan/${day}/test1`, { content: { question: 'Що означає «kanapa»?', options: ['диван', 'канапка', 'килим'], explanation: '«Kanapa» — диван, а канапка — «kanapka».' } });
    expect(ok.status).toBe(200);
    const r = (await row(day, 'test1'))!;
    expect(r.status).toBe('approved');
    expect(r.edit).toMatchObject({ question: 'Що означає «kanapa»?', options: ['диван', 'канапка', 'килим'] });
    expect((await root('PATCH', `/channel/plan/${day}/test1`, { content: { options: ['a', 'b', 'c', 'd', 'e'] } })).status).toBe(400);
    expect((await root('PATCH', `/channel/plan/${day}/test1`, { content: { options: ['так', 'так'] } })).body.error).toBe('channel_invalid');
    expect((await root('PATCH', `/channel/plan/${day}/post`, { content: { html: '<script>alert(1)</script>' } })).body.error).toBe('channel_invalid');
    // В журнал попадает только принятая правка; отклонённые (400) — нет.
    expect((await lastAudit('channel_plan'))?.entityId).toBe(`${day}:test1`);
  });

  it('свой пост — сразу одобрен; замена и пропуск; прошедший слот не меняется', async () => {
    const day = addDays(tomorrow(), 1);
    await root('GET', '/channel');
    const html = '<b>Свій пост</b>\n\nТекст для каналу про польську мову, достатньо довгий для підпису.';
    // Сцены бота (старый набор) для постов канала больше не принимаются — только картинки канала.
    expect((await root('PUT', `/channel/plan/${day}/post`, { html, image: 'urzad' })).body.error).toBe('channel_bad_image');
    const own = await root('PUT', `/channel/plan/${day}/post`, { html, image: 'poczta' });
    expect(own.status).toBe(200);
    const p = (await row(day, 'post'))!;
    expect(p.itemId).toMatch(/^own-/);
    expect(p.status).toBe('approved');
    const before = (await row(day, 'test2'))!;
    expect((await root('PATCH', `/channel/plan/${day}/test2`, { action: 'replace' })).status).toBe(200);
    expect((await row(day, 'test2'))!.itemId).not.toBe(before.itemId);
    expect((await root('PATCH', `/channel/plan/${day}/test1`, { action: 'skip' })).status).toBe(200);
    expect((await row(day, 'test1'))!.status).toBe('skipped');
    expect((await root('PATCH', `/channel/plan/${day}/test1`, { action: 'approve' })).body.error).toBe('channel_slot_locked');
  });

  it('переходы из канала (кнопка «Вчити з Бобеком», метка tg_channel): за 7 дней и всего, сколько открыли приложение', async () => {
    await login({ start_param: 'tg_channel' });
    await db.insert(userSources).values([
      { telegramId: 991_000_001, param: 'tg_channel', via: 'bot', firstSeenAt: new Date(Date.now() - 30 * 86_400_000) },
      { telegramId: 991_000_002, param: 'tt_video', via: 'bot', firstSeenAt: new Date() },
    ]);
    expect((await root('GET', '/channel')).body.visits).toEqual({ week: 1, total: 2, app: 1, lesson: 0 });
  });

  it('время слотов: по порядку, иначе 400; включение пишется в журнал', async () => {
    expect((await root('PATCH', '/channel/settings', { times: { test1: '14:00' } })).body.error).toBe('channel_bad_times');
    expect((await root('PATCH', '/channel/settings', { preview: '08:00', times: { test1: '09:30', post: '12:00', test2: '20:00' } })).status).toBe(200);
    expect((await readChannelSettings()).times).toEqual({ test1: '09:30', post: '12:00', test2: '20:00' });
    expect((await root('PATCH', '/channel/settings', { enabled: true })).status).toBe(200);
    expect(await lastAudit('channel_start')).toBeTruthy();
    expect((await root('PATCH', '/channel/settings', { enabled: false })).status).toBe(200);
  });

  it('перенос: не вышедший вчера виден в «Не вышли» и переносится (= одобрен); прошлое время, чужая роль и занятый пост — отказ', async () => {
    const calls = fakeTelegram();
    const today = warsawDay(new Date());
    const yesterday = addDays(today, -1);
    const day2 = addDays(today, 5);
    await root('GET', '/channel');
    const evening = (await row(day2, 'test2'))!;
    const used = new Set((await db.select({ id: channelPosts.itemId }).from(channelPosts)).map((r) => r.id));
    const [a, b] = CHANNEL_TESTS.filter((t) => t.level === 'A2-B1' && !used.has(t.id));
    await db.insert(channelPosts).values([
      { day: yesterday, slot: 'test1', itemId: a.id, status: 'missed', previewChatId: 9, previewMessageId: 77 },
      // Уже снова стоит в плане — в списке его нет и перенести нельзя.
      { day: addDays(today, -2), slot: 'test1', itemId: (await row(day2, 'test1'))!.itemId, status: 'missed' },
      { day: addDays(today, -9), slot: 'test1', itemId: b.id, status: 'missed' },
    ]);
    const carried = async () => (await root('GET', '/channel')).body.carried as { day: string; slot: string; itemId: string; movable: boolean; editable: boolean; moved: boolean; outDay: string; time: string; status: string }[];
    expect(await carried()).toMatchObject([{ day: yesterday, slot: 'test1', itemId: a.id, movable: true, editable: false, status: 'missed' }]);

    const support = await makeAdmin('SUPPORT');
    const path = `/channel/plan/${yesterday}/test1`;
    expect((await support('PATCH', path, { move: { day: day2, time: '20:30' } })).status).toBe(403);
    expect((await root('PATCH', path, { move: { day: yesterday, time: '20:30' } })).body.error).toBe('channel_bad_move');
    expect((await root('PATCH', path, { move: { day: day2, time: '25:00' } })).status).toBe(400);
    expect((await root('PATCH', `/channel/plan/${addDays(today, -2)}/test1`, { move: { day: day2, time: '20:30' } })).body.error).toBe('channel_item_taken');

    expect((await root('PATCH', path, { move: { day: day2, time: '20:30' } })).status).toBe(200);
    expect(await row(yesterday, 'test1')).toMatchObject({ status: 'approved', publishAt: slotAt(day2, '20:30') });
    expect(calls.some((c) => c.method === 'editMessageReplyMarkup' && c.params.message_id === 77)).toBe(true);
    expect(await carried()).toMatchObject([{ day: yesterday, outDay: day2, time: '20:30', moved: true, editable: true, status: 'approved' }]);
    expect((await lastAudit('channel_plan'))?.entityId).toBe(`${yesterday}:test1`);
    // Пост плана тоже переносится, его соседи — нет.
    expect((await root('PATCH', `/channel/plan/${day2}/test2`, { move: { day: day2, time: '21:15' } })).status).toBe(200);
    const plan = (await root('GET', '/channel')).body.plan as { day: string; slot: string; time: string; status: string }[];
    expect(plan.find((p) => p.day === day2 && p.slot === 'test2')).toMatchObject({ time: '21:15', status: 'approved' });
    // Следующий тест считает план с начала: свои строки убрать, вечерний тест вернуть как был.
    await db.delete(channelPosts).where(lt(channelPosts.day, today));
    await db.update(channelPosts).set(evening).where(and(eq(channelPosts.day, day2), eq(channelPosts.slot, 'test2')));
  });

  it('пересборка с завтра: не вышедшие посты — первыми, одобренные и свои остаются, сегодня не меняется', async () => {
    const today = warsawDay(new Date());
    const t1 = tomorrow();
    const t2 = addDays(t1, 1);
    const t3 = addDays(t1, 2);
    await root('GET', '/channel');
    const todayBefore = await db.select().from(channelPosts).where(eq(channelPosts.day, today));
    // Прошлые дни: два теста A2–B1 не вышли (владелец не нажал), третий не вышел, но позже вышел — его не ставим.
    const taken = new Set((await db.select({ id: channelPosts.itemId, status: channelPosts.status }).from(channelPosts)).filter((r) => (TAKEN as readonly string[]).includes(r.status)).map((r) => r.id));
    const [a, b, c] = CHANNEL_TESTS.filter((x) => x.level === 'A2-B1' && !taken.has(x.id)).slice(-3);
    await db.insert(channelPosts).values([
      { day: addDays(today, -40), slot: 'test1', itemId: c.id, status: 'missed' },
      { day: addDays(today, -39), slot: 'test1', itemId: c.id, status: 'published' },
      { day: addDays(today, -6), slot: 'test1', itemId: a.id, status: 'missed' },
      { day: addDays(today, -5), slot: 'test1', itemId: b.id, status: 'missed' },
      { day: addDays(today, -4), slot: 'test1', itemId: a.id, status: 'missed' },
    ]);
    const support = await makeAdmin('SUPPORT');
    expect((await support('POST', '/channel/rebuild')).status).toBe(403);
    const r = await root('POST', '/channel/rebuild');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ from: t1, returned: 2, empty: 0 });
    // Завтра test1 одобрен с правкой (тест выше) — остаётся; пропущенный test1 послезавтра заменён первым не вышедшим.
    expect((await row(t1, 'test1'))!).toMatchObject({ status: 'approved', edit: expect.objectContaining({ question: 'Що означає «kanapa»?' }) });
    expect((await row(t2, 'post'))!.itemId).toMatch(/^own-/);
    expect((await row(t2, 'test1'))!).toMatchObject({ itemId: a.id, status: 'planned' });
    expect((await row(t3, 'test1'))!).toMatchObject({ itemId: b.id, status: 'planned' });
    expect(await db.select().from(channelPosts).where(eq(channelPosts.day, today))).toEqual(todayBefore);
    const plan = (await root('GET', '/channel')).body.plan as { itemId: string; status: string }[];
    expect(plan).toHaveLength(42);
    expect(plan.some((p) => p.itemId === c.id)).toBe(false);
    expect(plan.filter((p) => p.status === 'skipped')).toHaveLength(0);
    const ids = plan.map((p) => p.itemId);
    expect(new Set(ids).size).toBe(ids.length);
    expect((await lastAudit('channel_rebuild'))?.entityId).toBe(t1);
  });
});
