/**
 * Автопостинг канала (1.0, этап 4): план на 14 дней, привязка владельца, тик (предпросмотр, напоминание, публикация, «не вийшов»),
 * кнопки карточек, ошибки Telegram, летнее время. Главное правило: без одобрения владельца в канал не уходит ничего.
 * Telegram подменён (`fakeTelegram`) — в настоящий канал тесты ничего не отправляют.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/db';
import { appState, channelPosts } from '../src/db/schema';
import { CHANNEL_ITEM_BY_ID, CHANNEL_POSTS, CHANNEL_TESTS, pollOf, type ChannelPost } from '../src/channel/bank';
import { ensureChannelPlan, planRows, soonDay, stockDays } from '../src/channel/plan';
import { runChannelTick } from '../src/channel/tick';
import { handleChannelCallback, handleChannelLink, LINK_BAD, LINK_OK, replaceItem } from '../src/channel/bot';
import { createLinkCode, readChannelSettings, slotAt, writeChannelSettings, type ChannelSlot } from '../src/channel/state';
import { moveOptions, moveRow } from '../src/channel/move';
import { rebuildChannelPlan } from '../src/channel/plan';
import { disposeEnv, getEnv } from './helpers';
import { fakeTelegram, tgError, type TgCall } from './tg-fake';

const OWNER = 555_000_111;
const STRANGER = 555_000_222;
const CHANNEL = '@polskigoo';

beforeAll(async () => {
  const { env } = await getEnv();
  env.TELEGRAM_BOT_USERNAME = 'Polski_Go_Bot';
});
afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());
beforeEach(async () => {
  await db.delete(channelPosts);
  await db.delete(appState).where(eq(appState.key, 'channel'));
  await db.delete(appState).where(eq(appState.key, 'channel_link'));
});

const toChannel = (calls: TgCall[]) => calls.filter((c) => c.params.chat_id === CHANNEL);
const toOwner = (calls: TgCall[]) => calls.filter((c) => c.params.chat_id === OWNER);
const row = (day: string, slot: ChannelSlot) => db.select().from(channelPosts).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot))).get();
const press = async (action: string, day: string, slot: ChannelSlot, from = OWNER, now = slotAt(day, '09:00')) => {
  const r = await row(day, slot);
  return handleChannelCallback({ id: 'cb', from: { id: from }, data: `ch:${action}:${day}:${slot}`, message: { message_id: r?.previewMessageId ?? 0, chat: { id: from } } }, now);
};
async function launch(day: string) {
  await writeChannelSettings({ enabled: true, ownerTelegramId: OWNER, ownerName: 'Owner' });
  await ensureChannelPlan(day);
}

describe('план на 14 дней', () => {
  it('3 слота в день: утром тест A2–B1, днём пост, вечером B2–C1; без повторов; рубрика постов не повторяется подряд; повторный вызов ничего не меняет', async () => {
    expect((await ensureChannelPlan('2027-01-10')).added).toBe(42);
    const rows = await planRows('2027-01-10', 14);
    expect(rows).toHaveLength(42);
    for (const r of rows) {
      const item = CHANNEL_ITEM_BY_ID.get(r.itemId)!;
      expect(r.status).toBe('planned');
      if (r.slot === 'post') expect(item.kind).toBe('post');
      else expect(item.kind === 'test' && item.level).toBe(r.slot === 'test1' ? 'A2-B1' : 'B2-C1');
    }
    expect(new Set(rows.map((r) => r.itemId)).size).toBe(42);
    const posts = rows.filter((r) => r.slot === 'post').sort((a, b) => a.day.localeCompare(b.day)).map((r) => CHANNEL_ITEM_BY_ID.get(r.itemId) as ChannelPost);
    for (let i = 1; i < posts.length; i++) {
      expect(posts[i].rubric, posts[i].id).not.toBe(posts[i - 1].rubric);
      expect(posts[i].image, posts[i].id).not.toBe(posts[i - 1].image);
    }
    expect((await ensureChannelPlan('2027-01-10')).added).toBe(0);
    expect(await planRows('2027-01-10', 14)).toEqual(rows);
  });

  it('новые посты к сезону (soon: зимние «Міні-правило» и каток) — первыми, но рубрика и картинка не как вчера', async () => {
    const soon = CHANNEL_POSTS.filter((p) => p.soon);
    expect(soon.length).toBeGreaterThanOrEqual(6);
    await ensureChannelPlan('2027-01-10');
    const posts = (await planRows('2027-01-10', 14)).filter((r) => r.slot === 'post').sort((a, b) => a.day.localeCompare(b.day));
    const placed = new Set<string>();
    posts.forEach((r, i) => {
      const before = i ? (CHANNEL_ITEM_BY_ID.get(posts[i - 1].itemId) as ChannelPost) : null;
      const post = CHANNEL_ITEM_BY_ID.get(r.itemId) as ChannelPost;
      if (before) expect(post.rubric, r.day).not.toBe(before.rubric);
      // Обычный пост — только когда каждый оставшийся сезонный совпал бы со вчерашним рубрикой или картинкой.
      const open = soon.filter((p) => !placed.has(p.id) && (!before || (p.rubric !== before.rubric && p.image !== before.image)));
      if (post.soon) placed.add(post.id);
      else expect(open.map((p) => p.id), r.day).toEqual([]);
    });
    expect(placed.size).toBe(soon.length);
  });

  it('новые вечерние тесты (soon, «нішеве й корисне» 2026-12-18) — через вечер, по очереди со старыми', async () => {
    const soon = CHANNEL_TESTS.filter((t) => t.soon);
    expect(soon.length).toBeGreaterThanOrEqual(40);
    for (const t of soon) expect(t.level, t.id).toBe('B2-C1');
    await ensureChannelPlan('2027-01-10');
    const rows = await planRows('2027-01-10', 14);
    const evenings = rows.filter((r) => r.slot === 'test2');
    expect(evenings.filter((r) => soonDay('test2', r.day))).toHaveLength(7);
    for (const r of evenings) if (soonDay('test2', r.day)) expect(CHANNEL_ITEM_BY_ID.get(r.itemId)!.soon, r.day).toBe(true);
    // В остальные вечера — обычный порядок: старые тесты (идиомы, сленг) не пропадают.
    const old = evenings.filter((r) => !CHANNEL_ITEM_BY_ID.get(r.itemId)!.soon);
    expect(old.length).toBeGreaterThanOrEqual(3);
    // Утро — как раньше: новые тесты только вечерние.
    for (const r of rows.filter((x) => x.slot === 'test1')) expect(CHANNEL_ITEM_BY_ID.get(r.itemId)!.soon, r.day).toBeUndefined();
  });

  it('запас кончился — новые дни не планируются (повторов нет), «осталось дней» = 0', async () => {
    const pools = [CHANNEL_TESTS.filter((t) => t.level === 'A2-B1').length, CHANNEL_POSTS.length, CHANNEL_TESTS.filter((t) => t.level === 'B2-C1').length];
    const days = Math.max(...pools) + 5;
    const res = await ensureChannelPlan('2027-02-01', days);
    expect(res.added).toBe(pools.reduce((a, b) => a + b, 0));
    expect(res.empty).toBe(pools.reduce((a, b) => a + days - b, 0));
    const rows = await planRows('2027-02-01', days);
    expect(new Set(rows.map((r) => r.itemId)).size).toBe(rows.length);
    expect((await stockDays()).days).toBe(0);
  });

  it('пропущенный пост возвращается в запас', async () => {
    await ensureChannelPlan('2027-03-01', 1);
    const before = (await stockDays()).free.post;
    await db.update(channelPosts).set({ status: 'skipped' }).where(and(eq(channelPosts.day, '2027-03-01'), eq(channelPosts.slot, 'post')));
    expect((await stockDays()).free.post).toBe(before + 1);
  });
});

describe('привязка владельца', () => {
  it('«/kanal КОД»: верный код — один раз; чужой или просроченный — отказ', async () => {
    const calls = fakeTelegram();
    const now = new Date('2027-01-10T08:00:00Z');
    const { code } = await createLinkCode(now);
    expect(await handleChannelLink(OWNER, 'Owner', OWNER, '000000' === code ? '111111' : '000000', now)).toBe(false);
    expect(await handleChannelLink(OWNER, 'Owner', OWNER, code, now)).toBe(true);
    expect((await readChannelSettings()).ownerTelegramId).toBe(OWNER);
    expect(await handleChannelLink(STRANGER, 'X', STRANGER, code, now)).toBe(false);
    expect((await readChannelSettings()).ownerTelegramId).toBe(OWNER);
    const late = await createLinkCode(now);
    expect(await handleChannelLink(STRANGER, 'X', STRANGER, late.code, new Date(now.getTime() + 11 * 60_000))).toBe(false);
    expect(calls.map((c) => c.params.text)).toEqual([LINK_BAD, LINK_OK, LINK_BAD, LINK_BAD]);
  });

  // Аудит 2026-12: код — 6 цифр (миллион вариантов), а владелец кода решает, что уходит в канал. Без предела попыток код можно
  // перебирать сообщениями «/kanal …» все 10 минут его жизни.
  const otherThan = (code: string, i: number) => String((Number(code) + 1 + i) % 1_000_000).padStart(6, '0');

  it('подбор кода: после 5 неверных попыток код сгорает — верный больше не принимается, владелец прежний', async () => {
    const calls = fakeTelegram();
    const now = new Date('2027-01-10T08:00:00Z');
    await writeChannelSettings({ ownerTelegramId: OWNER, ownerName: 'Owner' });
    const { code } = await createLinkCode(now);
    for (let i = 0; i < 5; i++) expect(await handleChannelLink(STRANGER, 'X', STRANGER, otherThan(code, i), now)).toBe(false);
    expect(await handleChannelLink(STRANGER, 'X', STRANGER, code, now)).toBe(false);
    expect((await readChannelSettings()).ownerTelegramId).toBe(OWNER);
    expect(calls.every((c) => c.params.text === LINK_BAD)).toBe(true);
    // Новый код из админки снова работает; четыре опечатки владельца код не сжигают.
    const fresh = await createLinkCode(now);
    for (let i = 0; i < 4; i++) expect(await handleChannelLink(OWNER, 'Owner', OWNER, otherThan(fresh.code, i), now)).toBe(false);
    expect(await handleChannelLink(OWNER, 'Owner', OWNER, fresh.code, now)).toBe(true);
  });

  it('параллельный подбор не обходит предел: 30 одновременных неверных попыток сжигают код', async () => {
    fakeTelegram();
    const now = new Date('2027-01-10T08:00:00Z');
    await writeChannelSettings({ ownerTelegramId: OWNER, ownerName: 'Owner' });
    const { code } = await createLinkCode(now);
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => handleChannelLink(STRANGER, 'X', STRANGER, otherThan(code, i), now)));
    expect(results.every((r) => r === false)).toBe(true);
    expect(await handleChannelLink(STRANGER, 'X', STRANGER, code, now)).toBe(false);
    expect((await readChannelSettings()).ownerTelegramId).toBe(OWNER);
  });
});

describe('тик', () => {
  const DAY = '2027-01-11';

  it('выключено, без владельца или вне окна — ничего не отправляется', async () => {
    const calls = fakeTelegram();
    await ensureChannelPlan(DAY);
    expect(await runChannelTick(slotAt(DAY, '08:30'))).toMatchObject({ previews: 0 });
    await writeChannelSettings({ enabled: true });
    expect(await runChannelTick(slotAt(DAY, '08:30'))).toMatchObject({ previews: 0 });
    await writeChannelSettings({ ownerTelegramId: OWNER });
    expect(await runChannelTick(slotAt(DAY, '07:00'))).toMatchObject({ previews: 0 });
    expect(await runChannelTick(slotAt(DAY, '21:00'))).toMatchObject({ previews: 0 });
    expect(calls).toEqual([]);
  });

  it('08:30 — вступление и 3 карточки владельцу «как выйдет»; повторный тик ничего не шлёт', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    expect((await runChannelTick(slotAt(DAY, '08:30'))).previews).toBe(3);
    const mine = toOwner(calls);
    expect(mine).toHaveLength(4);
    expect(mine[0].params.text).toContain('Пости на сьогодні');
    const t1 = (await row(DAY, 'test1'))!;
    const test = CHANNEL_ITEM_BY_ID.get(t1.itemId)!;
    const card = mine.find((c) => c.method === 'sendMessage' && String(c.params.text).includes('A2–B1'))!;
    expect(test.kind).toBe('test');
    if (test.kind === 'test') expect(card.params.text).toContain(`✅ ${test.options[0]}`);
    const buttons = (card.params.reply_markup.inline_keyboard as { callback_data: string }[][]).flat().map((b) => b.callback_data);
    expect(buttons).toEqual([`ch:a:${DAY}:test1`, `ch:n:${DAY}:test1`, `ch:r:${DAY}:test1`, `ch:s:${DAY}:test1`, `ch:m:${DAY}:test1`]);
    const post = (await row(DAY, 'post'))!;
    const photo = mine.find((c) => c.method === 'sendPhoto')!;
    expect(photo.params.caption).toBe((CHANNEL_ITEM_BY_ID.get(post.itemId) as ChannelPost).html);
    expect(toChannel(calls)).toEqual([]);
    expect((await runChannelTick(slotAt(DAY, '08:31'))).previews).toBe(0);
    expect(calls).toHaveLength(4);
  });

  it('без одобрения в канал не уходит ничего: весь день — только «не вийшов»', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    for (const hhmm of ['08:30', '09:00', '10:00', '12:00', '13:00', '18:00', '19:00', '19:30']) await runChannelTick(slotAt(DAY, hhmm));
    expect(toChannel(calls)).toEqual([]);
    for (const slot of ['test1', 'post', 'test2'] as const) expect((await row(DAY, slot))!.status).toBe('missed');
  });

  it('одобренный тест выходит викториной в своё время, ровно один раз; без кнопок под публикацией', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    expect(await press('a', DAY, 'test1')).toBe('channel_approved');
    expect((await row(DAY, 'test1'))!.status).toBe('approved');
    await runChannelTick(slotAt(DAY, '09:59'));
    expect(toChannel(calls)).toEqual([]);
    expect((await runChannelTick(slotAt(DAY, '10:00'))).published).toBe(1);
    await runChannelTick(slotAt(DAY, '10:01'));
    const polls = toChannel(calls);
    expect(polls).toHaveLength(1);
    const r = (await row(DAY, 'test1'))!;
    const item = CHANNEL_ITEM_BY_ID.get(r.itemId)!;
    expect(polls[0].method).toBe('sendPoll');
    expect(polls[0].params).toMatchObject({ type: 'quiz', is_anonymous: true, correct_option_id: pollOf(item as never).correct });
    expect(polls[0].params.options.length).toBeLessThanOrEqual(4);
    expect(polls[0].params.reply_markup).toBeUndefined();
    expect(r.status).toBe('published');
    expect(r.channelMessageId).toBeGreaterThan(0);
  });

  it('напоминание о неодобренном — одно, за час; кнопки — только от владельца', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    expect(await press('a', DAY, 'test2', STRANGER)).toBe('channel_forbidden');
    expect((await row(DAY, 'test2'))!.status).toBe('planned');
    expect((await runChannelTick(slotAt(DAY, '18:00'))).reminded).toBe(1);
    expect((await runChannelTick(slotAt(DAY, '18:01'))).reminded).toBe(0);
    const reminders = toOwner(calls).filter((c) => String(c.params.text ?? '').startsWith('⏰'));
    expect(reminders).toHaveLength(1);
  });

  it('«⚡ Зараз» публикует сразу, «⏭ Пропустити» возвращает в запас, «🔁 Інший» присылает новую карточку', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    expect(await press('n', DAY, 'post')).toBe('channel_published');
    expect(toChannel(calls).map((c) => c.method)).toEqual(['sendPhoto']);
    expect(String(toChannel(calls)[0].params.photo)).toMatch(/\/channel\/posts\/[a-z-]+\.jpg\?v=[0-9a-f]{10}$/);
    expect(toChannel(calls)[0].params.reply_markup).toBeUndefined();
    expect(await press('s', DAY, 'test2')).toBe('channel_skipped');
    expect((await row(DAY, 'test2'))!.status).toBe('skipped');
    const before = (await row(DAY, 'test1'))!;
    const sent = calls.length;
    expect(await press('r', DAY, 'test1')).toBe('channel_replaced');
    const after = (await row(DAY, 'test1'))!;
    expect(after.itemId).not.toBe(before.itemId);
    expect(after.status).toBe('planned');
    expect(after.previewMessageId).not.toBe(before.previewMessageId);
    expect(calls.slice(sent).some((c) => c.method === 'sendMessage' && c.params.chat_id === OWNER)).toBe(true);
    // Старая карточка неактуальна: её кнопки ничего не делают.
    const stale = await handleChannelCallback({ id: 'cb', from: { id: OWNER }, data: `ch:a:${DAY}:test1`, message: { message_id: before.previewMessageId!, chat: { id: OWNER } } }, slotAt(DAY, '09:00'));
    expect(stale).toBe('channel_stale');
    expect((await row(DAY, 'test1'))!.status).toBe('planned');
  });

  it('«🔁 Інший» после времени поста — отказ; замена не трогает пост, который уже уходит в канал', async () => {
    await launch(DAY);
    fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    await press('a', DAY, 'test1');
    const approved = (await row(DAY, 'test1'))!;
    expect(await press('r', DAY, 'test1', OWNER, slotAt(DAY, '10:00'))).toBe('channel_late');
    expect((await row(DAY, 'test1'))!).toMatchObject({ itemId: approved.itemId, status: 'approved' });
    // Гонка: cron уже захватил строку на публикацию (published), а замена читала её раньше — строка не меняется.
    await db.update(channelPosts).set({ status: 'published' }).where(and(eq(channelPosts.day, DAY), eq(channelPosts.slot, 'test1')));
    expect(await replaceItem(approved)).toBe('taken');
    expect((await row(DAY, 'test1'))!).toMatchObject({ itemId: approved.itemId, status: 'published', previewMessageId: approved.previewMessageId });
  });

  it('«🔁 Інший» подряд перебирает весь запас слота: без кругов из 2–3 постов, прежний вернётся только после полного круга', async () => {
    await launch(DAY);
    const others = (await planRows(DAY, 14)).filter((r) => r.slot === 'test1' && r.day !== DAY).map((r) => r.itemId);
    const free = CHANNEL_TESTS.filter((t) => t.level === 'A2-B1' && !others.includes(t.id)).length;
    const first = (await row(DAY, 'test1'))!.itemId;
    const seen = [first];
    for (let i = 0; i < free; i++) {
      const next = await replaceItem((await row(DAY, 'test1'))!);
      if (typeof next === 'string') throw new Error(`замена ${i + 1}: ${next}`);
      seen.push(next.itemId);
    }
    // Каждый тест слота показан один раз, другие дни плана не задеты, после полного круга — снова первый.
    expect(new Set(seen.slice(0, free)).size).toBe(free);
    expect(seen.slice(0, free).some((id) => others.includes(id))).toBe(false);
    expect(seen[free]).toBe(first);
  });

  it('Telegram не принял (бот не админ канала) — failed, подсказка владельцу и в настройках, повторно не публикуется', async () => {
    await launch(DAY);
    const calls = fakeTelegram((c) => (c.params.chat_id === CHANNEL ? tgError(403, 'Forbidden: bot is not a member of the channel chat') : undefined));
    await runChannelTick(slotAt(DAY, '08:30'));
    await press('a', DAY, 'test1');
    expect((await runChannelTick(slotAt(DAY, '10:00'))).failed).toBe(1);
    await runChannelTick(slotAt(DAY, '10:01'));
    expect(toChannel(calls)).toHaveLength(1);
    expect((await row(DAY, 'test1'))!.status).toBe('failed');
    expect((await readChannelSettings()).botError).toContain('адміністратор');
    expect(toOwner(calls).some((c) => String(c.params.text ?? '').includes('не вийшов'))).toBe(true);
  });

  it('летнее время: 10:00 по Варшаве в июле — 08:00 UTC (зимой — 09:00 UTC)', async () => {
    expect(slotAt('2027-07-12', '10:00').toISOString()).toBe('2027-07-12T08:00:00.000Z');
    expect(slotAt('2027-01-11', '10:00').toISOString()).toBe('2027-01-11T09:00:00.000Z');
    const SUMMER = '2027-07-12';
    await launch(SUMMER);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(SUMMER, '08:30'));
    await press('a', SUMMER, 'test1', OWNER, slotAt(SUMMER, '09:00'));
    await runChannelTick(new Date('2027-07-12T07:59:00Z'));
    expect(toChannel(calls)).toEqual([]);
    await runChannelTick(new Date('2027-07-12T08:00:00Z'));
    expect(toChannel(calls)).toHaveLength(1);
  });
});

// Просьба владельца 26.12: не успел нажать «Опублікувати» — тест пропадал совсем. Теперь пост можно перенести на другое время.
describe('перенос на другое время', () => {
  const DAY = '2027-01-11';
  const NEXT = '2027-01-12';
  const keyboard = (c: TgCall) => (c.params.reply_markup?.inline_keyboard ?? []) as { text: string; callback_data: string }[][];
  const data = (c: TgCall) => keyboard(c).flat().map((b) => b.callback_data);

  it('не одобрен вовремя — новая карточка «Не вийшов» с тем же постом; «Перенести» → сегодня 20:00 → выходит в 20:00 один раз', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    const old = (await row(DAY, 'test1'))!;
    expect((await runChannelTick(slotAt(DAY, '10:00'))).missed).toBe(1);
    const r = (await row(DAY, 'test1'))!;
    expect(r).toMatchObject({ status: 'missed', itemId: old.itemId });
    expect(r.previewMessageId).not.toBe(old.previewMessageId);
    const card = calls.find((c) => c.method === 'sendMessage' && data(c).includes(`ch:x:${DAY}:test1`))!;
    expect(keyboard(card)[0][0].text).toBe('⏳ Не вийшов о 10:00');
    expect(data(card)).toEqual([`ch:x:${DAY}:test1`, `ch:n:${DAY}:test1`, `ch:m:${DAY}:test1`]);
    // Вторая такая карточка не приходит.
    const sent = calls.length;
    await runChannelTick(slotAt(DAY, '10:01'));
    expect(calls).toHaveLength(sent);

    expect(await press('m', DAY, 'test1', OWNER, slotAt(DAY, '18:47'))).toBe('channel_move_menu');
    const menu = calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!;
    expect(keyboard(menu).flat().map((b) => b.text)).toEqual(['Через годину · 19:50', 'Сьогодні 20:00', 'Сьогодні 21:00', 'Сьогодні 22:00', 'Завтра 11:30', 'Завтра 16:00', 'Завтра 21:00', '← Назад']);
    expect(data(menu)).toContain(`ch:t:${DAY}:test1:202701112000`);
    for (const d of data(menu)) expect(d.length).toBeLessThanOrEqual(64);
    const now = slotAt(DAY, '18:48');
    const to20 = { id: 'cb', from: { id: OWNER }, data: `ch:t:${DAY}:test1:202701112000`, message: { message_id: r.previewMessageId!, chat: { id: OWNER } } };
    expect(await handleChannelCallback({ ...to20, from: { id: STRANGER } }, now)).toBe('channel_forbidden');
    expect(await handleChannelCallback(to20, now)).toBe('channel_moved');
    expect((await row(DAY, 'test1'))!).toMatchObject({ status: 'approved', publishAt: slotAt(DAY, '20:00') });
    expect(keyboard(calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!)[0][0].text).toBe('🕒 Вийде: 20:00');

    await runChannelTick(slotAt(DAY, '19:59'));
    expect(toChannel(calls)).toEqual([]);
    expect((await runChannelTick(slotAt(DAY, '20:00'))).published).toBe(1);
    await runChannelTick(slotAt(DAY, '20:01'));
    expect(toChannel(calls)).toHaveLength(1);
    expect((await row(DAY, 'test1'))!.status).toBe('published');
  });

  it('не вышедший вечерний тест — на завтра 21:00: выходит вне обычного окна, план завтрашнего дня не задет', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    await runChannelTick(slotAt(DAY, '19:00'));
    const tomorrow = (await planRows(NEXT, 1)).map((r) => [r.slot, r.itemId, r.status]);
    const r = (await row(DAY, 'test2'))!;
    expect(r.status).toBe('missed');
    expect(await handleChannelCallback({ id: 'cb', from: { id: OWNER }, data: `ch:t:${DAY}:test2:202701122100`, message: { message_id: r.previewMessageId!, chat: { id: OWNER } } }, slotAt(DAY, '23:10'))).toBe('channel_moved');
    expect((await planRows(NEXT, 1)).map((x) => [x.slot, x.itemId, x.status])).toEqual(tomorrow);
    // Пересборка плана с завтра перенесённый пост не теряет и второй раз не ставит.
    await rebuildChannelPlan(NEXT, 13);
    expect((await planRows(NEXT, 13)).some((x) => x.itemId === r.itemId)).toBe(false);
    expect((await runChannelTick(slotAt(NEXT, '20:59'))).published).toBe(0);
    expect((await runChannelTick(slotAt(NEXT, '21:00'))).published).toBe(1);
    expect(toChannel(calls)).toHaveLength(1);
  });

  it('пост, который ещё ждёт, можно перенести заранее; в старое время он не выходит; время меняется ещё раз', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    const r = (await row(DAY, 'test1'))!;
    const move = (code: string, now: Date) => handleChannelCallback({ id: 'cb', from: { id: OWNER }, data: `ch:t:${DAY}:test1:${code}`, message: { message_id: r.previewMessageId!, chat: { id: OWNER } } }, now);
    expect(await move('202701111430', slotAt(DAY, '09:00'))).toBe('channel_moved');
    await runChannelTick(slotAt(DAY, '10:00'));
    expect(toChannel(calls)).toEqual([]);
    expect((await row(DAY, 'test1'))!.status).toBe('approved');
    expect(await move('202701111600', slotAt(DAY, '11:00'))).toBe('channel_moved');
    await runChannelTick(slotAt(DAY, '14:30'));
    expect(toChannel(calls)).toEqual([]);
    await runChannelTick(slotAt(DAY, '16:00'));
    expect(toChannel(calls)).toHaveLength(1);
  });

  it('«← Назад» возвращает прежние кнопки; прошедшее время не принимается', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    const last = () => data(calls.filter((c) => c.method === 'editMessageReplyMarkup').at(-1)!);
    await press('m', DAY, 'test1');
    expect(await press('b', DAY, 'test1')).toBe('channel_move_back');
    expect(last()).toContain(`ch:a:${DAY}:test1`);
    await press('a', DAY, 'test1');
    await press('b', DAY, 'test1');
    expect(last()).toEqual([`ch:x:${DAY}:test1`, `ch:m:${DAY}:test1`]);
    const r = (await row(DAY, 'test1'))!;
    const past = await handleChannelCallback({ id: 'cb', from: { id: OWNER }, data: `ch:t:${DAY}:test1:202701110900`, message: { message_id: r.previewMessageId!, chat: { id: OWNER } } }, slotAt(DAY, '09:30'));
    expect(past).toBe('channel_late');
    expect((await row(DAY, 'test1'))!).toMatchObject({ status: 'approved', publishAt: null });
    expect(await moveRow(r, new Date(NaN), slotAt(DAY, '09:30'))).toBe('bad_time');
    expect(await moveRow(r, slotAt('2027-02-20', '10:00'), slotAt(DAY, '09:30'))).toBe('bad_time');
  });

  it('не вышедший пост: «⚡ Зараз» публикует сразу; если он уже стоит на другом дне — ни сейчас, ни перенос (без повторов)', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    await runChannelTick(slotAt(DAY, '13:00'));
    expect(await press('n', DAY, 'post', OWNER, slotAt(DAY, '15:00'))).toBe('channel_published');
    expect(toChannel(calls)).toHaveLength(1);
    const r = (await row(DAY, 'test1'))!;
    await db.update(channelPosts).set({ itemId: r.itemId }).where(and(eq(channelPosts.day, NEXT), eq(channelPosts.slot, 'test1')));
    expect(await press('n', DAY, 'test1', OWNER, slotAt(DAY, '15:00'))).toBe('channel_taken');
    expect(await moveRow(r, slotAt(DAY, '20:00'), slotAt(DAY, '15:00'))).toBe('taken');
    expect((await row(DAY, 'test1'))!.status).toBe('missed');
    expect(toChannel(calls)).toHaveLength(1);
  });

  it('карточка «не вийшов» из прошлых версий: нажатие на статус открывает кнопки переноса', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    await db.update(channelPosts).set({ status: 'missed' }).where(and(eq(channelPosts.day, DAY), eq(channelPosts.slot, 'test1')));
    expect(await press('x', DAY, 'test1', OWNER, slotAt(NEXT, '09:00'))).toBe('channel_missed_menu');
    expect(data(calls.at(-2)!)).toEqual([`ch:x:${DAY}:test1`, `ch:n:${DAY}:test1`, `ch:m:${DAY}:test1`]);
    expect(await press('x', DAY, 'test2', OWNER, slotAt(DAY, '09:00'))).toBe('channel_noop');
    expect(await press('x', DAY, 'test1', STRANGER, slotAt(DAY, '09:00'))).toBe('channel_noop');
  });

  it('cron не работал больше часа после нового времени — снова «не вийшов», а не поздняя публикация', async () => {
    await launch(DAY);
    const calls = fakeTelegram();
    await runChannelTick(slotAt(DAY, '08:30'));
    expect(await moveRow((await row(DAY, 'test1'))!, slotAt(DAY, '21:00'), slotAt(DAY, '09:00'))).toBe('moved');
    expect((await runChannelTick(slotAt(DAY, '22:00'))).missed).toBe(1);
    expect(toChannel(calls)).toEqual([]);
    expect((await row(DAY, 'test1'))!.status).toBe('missed');
  });

  it('кнопки времени: только будущее, «через годину» не предлагает ночь', () => {
    for (const t of ['00:10', '06:50', '09:55', '14:29', '21:20', '21:55', '23:30']) {
      const now = slotAt(DAY, t);
      const o = moveOptions(now);
      expect(o.every((x) => x.at.getTime() >= now.getTime() + 10 * 60_000), t).toBe(true);
      expect(new Set(o.map((x) => x.at.getTime())).size, t).toBe(o.length);
      expect(o.filter((x) => x.label.startsWith('Завтра')), t).toHaveLength(3);
      const hour = o.find((x) => x.label.startsWith('Через'));
      if (hour) expect(hour.label.slice(-5) >= '08:00' && hour.label.slice(-5) <= '22:30', `${t} ${hour.label}`).toBe(true);
    }
    expect(moveOptions(slotAt(DAY, '23:30')).map((x) => x.label)).toEqual(['Завтра 11:30', 'Завтра 16:00', 'Завтра 21:00']);
  });
});
