/**
 * Админка «Канал» (1.0, этап 4): права, план на 14 дней, предупреждения, привязка Telegram владельца, правка (= одобрение) с
 * проверкой лимитов Telegram, свой пост, замена и пропуск, время слотов, журнал действий. Telegram подменён.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../src/db';
import { adminAuditLogs, channelPosts, userSources } from '../src/db/schema';
import { addDays, warsawDay } from '../src/bot/daily/state';
import { handleChannelLink } from '../src/channel/bot';
import { readChannelSettings } from '../src/channel/state';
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
    expect(post.imageUrl).toMatch(/\/bot\/quiz\/[a-z-]+\.jpg/);
    expect(test.imageUrl).toBeNull();
    expect(r.body.scenes).toHaveLength(16);
    expect(r.body.scenes[0]).toMatchObject({ id: expect.any(String), label: expect.any(String), imageUrl: expect.stringContaining('/bot/quiz/') });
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
    const own = await root('PUT', `/channel/plan/${day}/post`, { html: '<b>Свій пост</b>\n\nТекст для каналу про польську мову, достатньо довгий для підпису.', image: 'urzad' });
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
});
