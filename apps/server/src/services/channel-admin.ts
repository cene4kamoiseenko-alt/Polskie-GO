/**
 * Админка «Канал» (1.0, этап 4): план на 14 дней карточками, правка (= одобрение), замена, пропуск, перенос, свой пост, время слотов,
 * вкл/выкл, привязка Telegram владельца, история опубликованного со ссылками, предупреждения.
 */
import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { config } from '../env';
import { db } from '../db';
import { channelPosts, type ChannelEdit } from '../db/schema';
import { badRequest, notFound } from '../lib/errors';
import { botApi } from '../lib/telegram';
import { addDays, warsawDay } from '../bot/daily/state';
import { botImageUrl } from '../bot/catalog';
import { CHANNEL_ART, CHANNEL_ART_LABELS, channelArtFile, isChannelArt } from '../channel/bank';
import { approvedKeyboard, CHANNEL_SOURCE, contentError, contentOf, rubricLabel, slotKind, statusKeyboard, type ChannelContent } from '../channel/content';
import { ensureChannelPlan, planRows, rebuildChannelPlan, stockDays, type ChannelRow } from '../channel/plan';
import { replaceItem } from '../channel/bot';
import { clock, itemFree, moveRow } from '../channel/move';
import { sendPreview } from '../channel/tick';
import { CHANNEL_PLAN_DAYS, CHANNEL_SLOTS, createLinkCode, readChannelSettings, rowAt, slotAt, validTimes, writeChannelSettings, type ChannelSlot } from '../channel/state';

/** Ссылка на сообщение в канале: t.me/<имя>/<id> (для числового id канала ссылки нет). */
export function postLink(messageId: number | null): string | null {
  const chat = config.channelChat;
  if (!messageId || !chat.startsWith('@')) return null;
  return `https://t.me/${chat.slice(1)}/${messageId}`;
}

function view(r: ChannelRow, s: Awaited<ReturnType<typeof readChannelSettings>>, now: Date) {
  const content = contentOf(r.itemId, r.edit);
  const at = rowAt(r, s);
  const pending = r.status === 'planned' || r.status === 'approved';
  return {
    day: r.day,
    slot: r.slot,
    time: clock(at),
    at: at.getTime(),
    /** День, в который пост выйдет: у перенесённого может не совпадать с днём плана. */
    outDay: warsawDay(at),
    moved: !!r.publishAt,
    status: r.status,
    itemId: r.itemId,
    own: r.itemId.startsWith('own-'),
    edited: !!r.edit && !r.itemId.startsWith('own-'),
    rubric: content ? rubricLabel(content) : null,
    content,
    imageUrl: content?.kind === 'post' ? botImageUrl(channelArtFile(content.image)) : null,
    previewSent: !!r.previewMessageId,
    error: r.error,
    publishedAt: r.publishedAt ? r.publishedAt.getTime() : null,
    link: postLink(r.channelMessageId),
    editable: pending && now < at,
    /** Можно перенести: ждёт своего времени или не вышел. */
    movable: (pending && now < at) || r.status === 'missed',
  };
}

/**
 * Переходы из канала: люди, чьё первое касание — кнопка «🦫 Вчити з Бобеком» под постом (Telegram не сообщает о нажатиях, видно только тех, кто пришёл
 * впервые). За 7 дней и всего; сколько из них открыли приложение и закончили урок. Чтение — по индексу метки.
 */
async function channelVisits(now: Date) {
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const r = await db.get<{ total: number | null; week: number | null; app: number | null; lesson: number | null }>(sql`
    SELECT COUNT(*) AS total,
      SUM(CASE WHEN s.first_seen_at >= ${weekAgo} THEN 1 ELSE 0 END) AS week,
      SUM(CASE WHEN u.id IS NOT NULL THEN 1 ELSE 0 END) AS app,
      SUM(CASE WHEN u.id IS NOT NULL AND EXISTS (SELECT 1 FROM learning_sessions ls WHERE ls.user_id = u.id AND ls.mode = 'LESSON' AND ls.status = 'FINISHED') THEN 1 ELSE 0 END) AS lesson
    FROM user_sources s LEFT JOIN users u ON u.telegram_id = s.telegram_id
    WHERE s.param = ${CHANNEL_SOURCE}`);
  return { week: Number(r?.week ?? 0), total: Number(r?.total ?? 0), app: Number(r?.app ?? 0), lesson: Number(r?.lesson ?? 0) };
}

/** Прошлые дни: не вышедшие за неделю (кроме тех, что уже снова стоят в плане или вышли) и перенесённые на сегодня и дальше. */
const MISSED_DAYS = 7;
async function carriedRows(today: string, now: Date): Promise<ChannelRow[]> {
  return db
    .select()
    .from(channelPosts)
    .where(
      and(
        lt(channelPosts.day, today),
        gte(channelPosts.day, addDays(today, -CHANNEL_PLAN_DAYS)),
        or(
          and(eq(channelPosts.status, 'missed'), gte(channelPosts.day, addDays(today, -MISSED_DAYS)), itemFree),
          and(inArray(channelPosts.status, ['planned', 'approved']), gte(channelPosts.publishAt, now)),
        ),
      ),
    )
    .orderBy(desc(channelPosts.day));
}

export async function channelOverview(now = new Date()) {
  const today = warsawDay(now);
  await ensureChannelPlan(today);
  const [s, rows, stock, history, visits, carried] = await Promise.all([
    readChannelSettings(),
    planRows(today, CHANNEL_PLAN_DAYS),
    stockDays(),
    db.select().from(channelPosts).where(eq(channelPosts.status, 'published')).orderBy(desc(channelPosts.publishedAt)).limit(30),
    channelVisits(now).catch(() => ({ week: 0, total: 0, app: 0, lesson: 0 })),
    carriedRows(today, now),
  ]);
  const plannedDays = new Set(rows.map((r) => r.day)).size;
  const warnings: string[] = [];
  if (!s.ownerTelegramId) warnings.push('Telegram владельца не привязан: предпросмотр не приходит, ничего не публикуется.');
  if (s.botError) warnings.push(`Ошибка Telegram: ${s.botError}`);
  const left = plannedDays + stock.days;
  if (left <= 7) warnings.push(`Запас постов заканчивается: хватит примерно на ${left} дн. (с учётом плана).`);
  const missingSlots = CHANNEL_PLAN_DAYS * CHANNEL_SLOTS.length - rows.length;
  if (missingSlots > 0) warnings.push(`В плане ${missingSlots} пустых слотов: запас кончился, повторов нет.`);
  return {
    settings: {
      enabled: s.enabled,
      preview: s.preview,
      times: s.times,
      owner: s.ownerTelegramId ? { linked: true, name: s.ownerName } : { linked: false, name: null },
      botError: s.botError,
      botErrorAt: s.botErrorAt,
    },
    channel: config.channelChat,
    scenes: CHANNEL_ART.map((id) => ({ id, label: CHANNEL_ART_LABELS[id], imageUrl: botImageUrl(channelArtFile(id)) })),
    stock: { ...stock, daysWithPlan: left },
    visits,
    warnings,
    plan: rows.map((r) => view(r, s, now)),
    carried: carried.map((r) => view(r, s, now)),
    history: history.map((r) => {
      const c = contentOf(r.itemId, r.edit);
      return { day: r.day, slot: r.slot, publishedAt: r.publishedAt?.getTime() ?? null, link: postLink(r.channelMessageId), title: c ? titleOf(c) : r.itemId };
    }),
  };
}

const titleOf = (c: ChannelContent) => (c.kind === 'test' ? c.question : c.html.replace(/<[^>]+>/g, '').split('\n')[0]).slice(0, 120);

async function rowOf(day: string, slot: ChannelSlot) {
  const r = await db.select().from(channelPosts).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot))).get();
  if (!r) throw notFound('channel_slot_not_found');
  return r;
}

async function assertEditable(r: ChannelRow, now: Date) {
  const s = await readChannelSettings();
  if (!(r.status === 'planned' || r.status === 'approved') || now >= rowAt(r, s)) throw badRequest('channel_slot_locked');
  return s;
}

/** Карточка предпросмотра у владельца — строка статуса (кнопки больше не нужны). */
async function closeCard(r: ChannelRow, text: string) {
  if (!r.previewChatId || !r.previewMessageId) return;
  await botApi('editMessageReplyMarkup', { chat_id: r.previewChatId, message_id: r.previewMessageId, reply_markup: statusKeyboard(text, r.day, r.slot) }).catch(() => {});
}

export type ContentInput = { question?: string; options?: string[]; explanation?: string; html?: string; image?: string };

function buildEdit(kind: 'test' | 'post', b: ContentInput, own: boolean): ChannelEdit {
  if (kind === 'test') return { ...(own ? { kind } : {}), question: b.question?.trim(), options: b.options?.map((o) => o.trim()), explanation: b.explanation?.trim() ?? '' };
  if (b.image !== undefined && !isChannelArt(b.image)) throw badRequest('channel_bad_image');
  return { ...(own ? { kind } : {}), html: b.html?.trim(), ...(b.image ? { image: b.image } : {}) };
}

/** Правка текста: проверка лимитов Telegram; правка — это и одобрение (владелец сам смотрел пост). */
export async function editChannelPost(day: string, slot: ChannelSlot, b: ContentInput, now = new Date()) {
  const r = await rowOf(day, slot);
  await assertEditable(r, now);
  const own = r.itemId.startsWith('own-');
  const edit = { ...(r.edit ?? {}), ...stripUndefined(buildEdit(slotKind(slot), b, own)) };
  const content = contentOf(r.itemId, edit);
  if (!content) throw badRequest('channel_bad_content');
  const err = contentError(content);
  if (err) throw badRequest('channel_invalid', err);
  await db.update(channelPosts).set({ edit, status: 'approved' }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot)));
  await closeCard(r, '✏️ Змінено й схвалено в адмінці');
}

/** Свой пост вместо запаса: сразу одобрен. */
export async function ownChannelPost(day: string, slot: ChannelSlot, b: ContentInput, now = new Date()) {
  const r = await rowOf(day, slot);
  await assertEditable(r, now);
  const kind = slotKind(slot);
  const id = `own-${crypto.randomUUID().slice(0, 8)}`;
  const edit = stripUndefined(buildEdit(kind, b, true));
  const content = contentOf(id, edit);
  if (!content) throw badRequest('channel_bad_content');
  const err = contentError(content);
  if (err) throw badRequest('channel_invalid', err);
  await db.update(channelPosts).set({ itemId: id, edit, status: 'approved', error: null }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot)));
  await closeCard(r, '✏️ Замінено своїм постом в адмінці');
}

export async function setChannelPostStatus(day: string, slot: ChannelSlot, action: 'approve' | 'skip' | 'replace', now = new Date()) {
  const r = await rowOf(day, slot);
  const s = await assertEditable(r, now);
  if (action === 'approve') {
    await db.update(channelPosts).set({ status: 'approved' }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot)));
    await closeCard(r, `✅ Схвалено в адмінці — вийде о ${clock(rowAt(r, s))}`);
    return;
  }
  if (action === 'skip') {
    await db.update(channelPosts).set({ status: 'skipped' }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot)));
    await closeCard(r, '⏭ Пропущено в адмінці');
    return;
  }
  const next = await replaceItem(r);
  if (next === 'taken') throw badRequest('channel_slot_locked');
  if (next === 'empty') throw badRequest('channel_stock_empty');
  await closeCard(r, '🔁 Замінено в адмінці');
  // Карточка уже была у владельца — пришлём новую, чтобы в боте было видно актуальный пост.
  if (r.previewMessageId && s.ownerTelegramId && s.enabled) {
    const content = contentOf(next.itemId, null);
    if (content) await sendPreview(next, content, s).catch(() => {});
  }
}

/** Перенести пост на другой день и время по Варшаве; перенос — это и одобрение. Не вышедший пост тоже переносится. */
export async function moveChannelPost(day: string, slot: ChannelSlot, to: { day: string; time: string }, now = new Date()) {
  const r = await rowOf(day, slot);
  if (!contentOf(r.itemId, r.edit)) throw badRequest('channel_bad_content');
  const res = await moveRow(r, slotAt(to.day, to.time), now);
  if (res === 'bad_time') throw badRequest('channel_bad_move');
  if (res === 'taken') throw badRequest('channel_item_taken');
  if (res === 'closed') throw badRequest('channel_slot_locked');
  if (r.previewChatId && r.previewMessageId) {
    const text = `🕒 Перенесено в адмінці — вийде ${to.day.slice(8)}.${to.day.slice(5, 7)} о ${to.time}`;
    await botApi('editMessageReplyMarkup', { chat_id: r.previewChatId, message_id: r.previewMessageId, reply_markup: approvedKeyboard(text, r.day, r.slot) }).catch(() => {});
  }
}

export async function updateChannelSettings(b: { enabled?: boolean; preview?: string; times?: Partial<Record<ChannelSlot, string>> }) {
  const cur = await readChannelSettings();
  const preview = b.preview ?? cur.preview;
  const times = { ...cur.times, ...(b.times ?? {}) };
  if (!validTimes(preview, times)) throw badRequest('channel_bad_times');
  // Новое включение — сброс прошлой ошибки Telegram: владелец, скорее всего, уже исправил права бота.
  const reset = b.enabled === true && !cur.enabled ? { botError: null, botErrorAt: null } : {};
  return writeChannelSettings({ ...(b.enabled === undefined ? {} : { enabled: b.enabled }), preview, times, ...reset });
}

/** Пересобрать план с завтрашнего дня до конца окна в 14 дней (сегодняшние карточки не трогаются). */
export async function rebuildChannelPlanFromTomorrow(now = new Date()) {
  const tomorrow = addDays(warsawDay(now), 1);
  return { from: tomorrow, ...(await rebuildChannelPlan(tomorrow, CHANNEL_PLAN_DAYS - 1)) };
}

export async function channelLinkCode(now = new Date()) {
  const { code, expiresAt } = await createLinkCode(now);
  return { code, expiresAt, command: `/kanal ${code}`, botUrl: `https://t.me/${config.botUsername}` };
}

export async function unlinkChannelOwner() {
  return writeChannelSettings({ ownerTelegramId: null, ownerName: null });
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

export const channelDays = (today: string) => Array.from({ length: CHANNEL_PLAN_DAYS }, (_, i) => addDays(today, i));
