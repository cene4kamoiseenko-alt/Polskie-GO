/**
 * План канала на 14 дней: (день, слот) → пост из запаса. Пост, который вышел или стоит в плане, повторно не ставится, пока
 * запас не кончился; пропущенный, не вышедший и не принятый Telegram возвращаются в запас. Рубрики постов не идут две подряд,
 * картинка не та же, что вчера. Запас кончился — слот остаётся пустым (повторов нет), админка и предпросмотр предупреждают.
 */
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db } from '../db';
import { channelPosts } from '../db/schema';
import { addDays } from '../bot/daily/state';
import { CHANNEL_POSTS, CHANNEL_TESTS, type ChannelItem, type ChannelPost } from './bank';
import { CHANNEL_PLAN_DAYS, CHANNEL_SLOTS, type ChannelSlot } from './state';

export type ChannelRow = typeof channelPosts.$inferSelect;

/** Статусы, при которых пост занят: стоит в плане или уже вышел. */
export const TAKEN = ['planned', 'approved', 'published'] as const;

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Запас для слота: утро — тесты A2–B1, вечер — B2–C1, день — посты. */
export function poolFor(slot: ChannelSlot): ChannelItem[] {
  if (slot === 'post') return CHANNEL_POSTS;
  return CHANNEL_TESTS.filter((t) => t.level === (slot === 'test1' ? 'A2-B1' : 'B2-C1'));
}

/**
 * Следующий пост для слота: не занятый; у поста — другая рубрика и другая картинка, чем у вчерашнего (если можно).
 * `prefer` — посты, которые ставятся первыми (по возрастанию ранга), например не вышедшие при пересборке плана. За ними —
 * посты `soon` (новые к сезону; тесты `soon` — через день, см. soonDay), тоже в порядке слота.
 * `after` — замена («🔁 Інший»): берётся следующий после этого поста в том же порядке слота, по кругу. Заменённый пост сразу
 * свободен, и без этого первый по порядку возвращался бы через замену — владелец видел бы по кругу одни и те же 2–3 поста.
 */
export function pickItem(slot: ChannelSlot, day: string, taken: Set<string>, prevPost: ChannelPost | null, prefer?: Map<string, number>, after?: string): ChannelItem | null {
  const free = poolFor(slot).filter((x) => !taken.has(x.id));
  if (!free.length) return null;
  let candidates = free;
  if (slot === 'post' && prevPost) {
    const both = free.filter((x) => x.kind === 'post' && x.rubric !== prevPost.rubric && x.image !== prevPost.image);
    const rubric = free.filter((x) => x.kind === 'post' && x.rubric !== prevPost.rubric);
    candidates = both.length ? both : rubric.length ? rubric : free;
  }
  if (prefer?.size) {
    const first = candidates.filter((x) => prefer.has(x.id)).sort((a, b) => prefer.get(a.id)! - prefer.get(b.id)!)[0];
    if (first) return first;
  }
  // Порядок слота: по хешу (день, слот, пост), при равенстве — по id.
  const order = (h1: number, id1: string, h2: number, id2: string) => h1 - h2 || (id1 < id2 ? -1 : id1 > id2 ? 1 : 0);
  const key = (id: string) => hash(`${day}|${slot}|${id}`);
  const ranked = candidates.map((x) => ({ x, h: key(x.id) })).sort((a, b) => order(a.h, a.x.id, b.h, b.x.id));
  if (after !== undefined) {
    const h0 = key(after);
    return (ranked.find((r) => order(r.h, r.x.id, h0, after) > 0) ?? ranked[0]).x;
  }
  return ((soonDay(slot, day) ? ranked.find((r) => r.x.soon) : undefined) ?? ranked[0]).x;
}

/**
 * Брать ли сегодня в слот новый (`soon`) пост первым: у постов — каждый день; у тестов — через день (чётный номер дня
 * от 1970-01-01), чтобы новые тесты шли по очереди со старыми.
 */
export function soonDay(slot: ChannelSlot, day: string): boolean {
  if (slot === 'post') return true;
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % 2 === 0;
}

export async function planRows(from: string, days: number): Promise<ChannelRow[]> {
  return db
    .select()
    .from(channelPosts)
    .where(and(gte(channelPosts.day, from), lt(channelPosts.day, addDays(from, days))))
    .orderBy(channelPosts.day);
}

async function takenIds(): Promise<Set<string>> {
  const rows = await db.select({ id: channelPosts.itemId }).from(channelPosts).where(inArray(channelPosts.status, [...TAKEN]));
  return new Set(rows.map((r) => r.id));
}

const postById = new Map(CHANNEL_POSTS.map((p) => [p.id, p]));

/** Дописать пустые слоты с `from` на `days` дней. Строки, которые уже есть, не трогает. Возвращает, сколько слотов осталось пустыми. */
export async function ensureChannelPlan(from: string, days = CHANNEL_PLAN_DAYS, prefer?: Map<string, number>): Promise<{ added: number; empty: number }> {
  const rows = await planRows(from, days);
  const have = new Set(rows.map((r) => `${r.day}|${r.slot}`));
  const missing: { day: string; slot: ChannelSlot }[] = [];
  for (let i = 0; i < days; i++) for (const slot of CHANNEL_SLOTS) if (!have.has(`${addDays(from, i)}|${slot}`)) missing.push({ day: addDays(from, i), slot });
  if (!missing.length) return { added: 0, empty: 0 };
  const taken = await takenIds();
  // Вчерашний пост для правила «не та же рубрика и картинка»: из плана (в том числе предыдущего дня до `from`).
  const prior = await db.select({ day: channelPosts.day, itemId: channelPosts.itemId }).from(channelPosts).where(and(eq(channelPosts.slot, 'post'), eq(channelPosts.day, addDays(from, -1)))).get();
  const postOfDay = new Map<string, ChannelPost | null>(rows.filter((r) => r.slot === 'post').map((r) => [r.day, postById.get(r.itemId) ?? null]));
  if (prior) postOfDay.set(prior.day, postById.get(prior.itemId) ?? null);
  const add: (typeof channelPosts.$inferInsert)[] = [];
  let empty = 0;
  for (const m of missing) {
    const item = pickItem(m.slot, m.day, taken, postOfDay.get(addDays(m.day, -1)) ?? null, prefer);
    if (!item) {
      empty++;
      continue;
    }
    taken.add(item.id);
    if (m.slot === 'post') postOfDay.set(m.day, item as ChannelPost);
    add.push({ day: m.day, slot: m.slot, itemId: item.id, status: 'planned' });
  }
  // D1: до 100 параметров на запрос.
  for (let i = 0; i < add.length; i += 20) await db.insert(channelPosts).values(add.slice(i, i + 20)).onConflictDoNothing();
  return { added: add.length, empty };
}

/**
 * Пересобрать план с `from` (просьба владельца 09.12: много постов не вышло, пока он не нажимал кнопки). Ждущие одобрения
 * (planned) и пропущенные (skipped) строки с этого дня удаляются, слоты заполняются заново; одобренные (правка, свой пост)
 * и вышедшие остаются на своих местах. Не вышедшие посты (missed) ставятся первыми — от самого давнего.
 * Дни до `from` (сегодня с уже присланными карточками) не трогаются.
 */
export async function rebuildChannelPlan(from: string, days = CHANNEL_PLAN_DAYS): Promise<{ removed: number; added: number; empty: number; returned: number }> {
  const removed = await db
    .delete(channelPosts)
    .where(and(gte(channelPosts.day, from), inArray(channelPosts.status, ['planned', 'skipped'])))
    .returning({ day: channelPosts.day });
  const missed = await db
    .select({ id: channelPosts.itemId, day: sql<string>`min(${channelPosts.day})` })
    .from(channelPosts)
    .where(eq(channelPosts.status, 'missed'))
    .groupBy(channelPosts.itemId);
  missed.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id < b.id ? -1 : 1));
  const prefer = new Map(missed.map((m, i) => [m.id, i]));
  const res = await ensureChannelPlan(from, days, prefer);
  const rows = await planRows(from, days);
  const returned = rows.filter((r) => r.status === 'planned' && prefer.has(r.itemId)).length;
  return { removed: removed.length, ...res, returned };
}

/** Сколько дней ещё хватит запаса: по самому бедному слоту (свободные посты, которых нет ни в плане, ни среди вышедших). */
export async function stockDays(): Promise<{ days: number; free: Record<ChannelSlot, number> }> {
  const taken = await takenIds();
  const free = Object.fromEntries(CHANNEL_SLOTS.map((s) => [s, poolFor(s).filter((x) => !taken.has(x.id)).length])) as Record<ChannelSlot, number>;
  return { days: Math.min(...CHANNEL_SLOTS.map((s) => free[s])), free };
}
