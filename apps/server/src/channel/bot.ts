/**
 * Бот и канал: привязка владельца командой «/kanal КОД» (код из админки «Канал», 10 минут, один раз) и кнопки карточек
 * предпросмотра «✅ Опублікувати» / «⚡ Зараз» / «🔁 Інший» / «⏭ Пропустити» / «🕒 Перенести». Кнопки принимаются только от привязанного владельца
 * и только на актуальной карточке; после нажатия карточка становится строкой статуса.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { channelPosts } from '../db/schema';
import { botApi } from '../lib/telegram';
import { approvedKeyboard, contentOf, missedKeyboard, moveKeyboard, previewKeyboard, statusKeyboard } from './content';
import { moveRow, parseMoveCode, whenLabel } from './move';
import { pickItem, TAKEN, type ChannelRow } from './plan';
import { claimPublish, publishRow, sendPreview } from './tick';
import { consumeLinkCode, readChannelSettings, rowAt, type ChannelSlot } from './state';
import { addDays } from '../bot/daily/state';
import { CHANNEL_POSTS } from './bank';

type CallbackQuery = { id: string; from: { id: number }; data?: string; message?: { message_id: number; chat: { id: number } } };

export const LINK_OK = '✅ Готово: сюди щоранку надходитимуть пости каналу на схвалення.';
export const LINK_BAD = '❌ Код неправильний або застарів. Створіть новий в адмінці, розділ «Канал».';

/** «/kanal 123456» в личке бота. */
export async function handleChannelLink(telegramId: number, name: string | null, chatId: number, code: string, now = new Date()): Promise<boolean> {
  const ok = /^\d{6}$/.test(code.trim()) && (await consumeLinkCode(code, telegramId, name, now));
  await botApi('sendMessage', { chat_id: chatId, text: ok ? LINK_OK : LINK_BAD });
  return ok;
}

const answer = (cb: CallbackQuery, text: string, alert = false) => botApi('answerCallbackQuery', { callback_query_id: cb.id, text, show_alert: alert }).catch(() => {});

const markCard = (cb: CallbackQuery, text: string, day: string, slot: ChannelSlot) =>
  cb.message ? botApi('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: statusKeyboard(text, day, slot) }).catch(() => {}) : Promise.resolve();

const setKeyboard = (cb: CallbackQuery, reply_markup: Record<string, unknown>) =>
  cb.message ? botApi('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup }).catch(() => {}) : Promise.resolve();

const DATA = /^ch:([anrsxmbt]):(\d{4}-\d{2}-\d{2}):(test1|post|test2)(?::(\d{12}))?$/;

/** Кнопка карточки канала. null — это не кнопка канала (обрабатывает остальной бот). */
export async function handleChannelCallback(cb: CallbackQuery, now = new Date()): Promise<string | null> {
  const m = cb.data ? DATA.exec(cb.data) : null;
  if (!m) return null;
  const [, action, day, slot, code] = m as unknown as [string, string, string, ChannelSlot, string | undefined];
  const s = await readChannelSettings();
  if (action === 'x' && cb.from.id !== s.ownerTelegramId) {
    await answer(cb, '');
    return 'channel_noop';
  }
  if (!s.ownerTelegramId || cb.from.id !== s.ownerTelegramId) {
    await answer(cb, 'Ці кнопки — лише для власника каналу.', true);
    return 'channel_forbidden';
  }
  const row = await db.select().from(channelPosts).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot))).get();
  if (!row || (cb.message && row.previewMessageId !== cb.message.message_id)) {
    if (action === 'x') {
      await answer(cb, '');
      return 'channel_noop';
    }
    await markCard(cb, '🔁 Замінено', day, slot);
    await answer(cb, 'Ця картка вже неактуальна.');
    return 'channel_stale';
  }
  const when = whenLabel(rowAt(row, s), now);
  const at = rowAt(row, s).getTime();
  const open = row.status === 'planned' || row.status === 'approved';
  const missed = row.status === 'missed';

  if (action === 'x') {
    // Карточка не вышедшего поста, присланная до появления переноса: по нажатию на статус у неё появляются кнопки.
    if (missed) await setKeyboard(cb, missedKeyboard(when, day, slot));
    await answer(cb, '');
    return missed ? 'channel_missed_menu' : 'channel_noop';
  }
  if (missed || open) {
    if (action === 'm') {
      await setKeyboard(cb, moveKeyboard(day, slot, now));
      await answer(cb, 'Оберіть новий час');
      return 'channel_move_menu';
    }
    if (action === 'b') {
      await setKeyboard(cb, missed ? missedKeyboard(when, day, slot) : row.status === 'approved' ? approvedKeyboard(`✅ Вийде: ${when}`, day, slot) : previewKeyboard(day, slot, when));
      await answer(cb, '');
      return 'channel_move_back';
    }
    if (action === 't') {
      const to = parseMoveCode(code ?? '');
      const res = await moveRow(row, to, now);
      if (res === 'moved') {
        const label = whenLabel(to, now);
        await setKeyboard(cb, approvedKeyboard(`🕒 Вийде: ${label}`, day, slot));
        await answer(cb, `Перенесено: вийде ${label}`);
        return 'channel_moved';
      }
      if (res === 'bad_time') {
        await setKeyboard(cb, moveKeyboard(day, slot, now));
        await answer(cb, 'Цей час уже минув — оберіть інший.', true);
        return 'channel_late';
      }
      await answer(cb, res === 'taken' ? 'Цей пост уже стоїть у плані на інший день.' : 'Цей пост уже не чекає рішення.', true);
      return res === 'taken' ? 'channel_taken' : 'channel_closed';
    }
  }
  if (missed && action === 'n') {
    const content = contentOf(row.itemId, row.edit);
    if (!content || !(await claimPublish(row, ['missed']))) {
      await answer(cb, 'Не вдалося: цей пост уже вийшов або стоїть у плані на інший день.', true);
      return 'channel_taken';
    }
    const ok = await publishRow(row, content, now);
    await answer(cb, ok ? 'Опубліковано' : 'Помилка Telegram — деталі в повідомленні');
    return ok ? 'channel_published' : 'channel_failed';
  }
  if (!open) {
    await answer(cb, 'Цей пост уже не чекає рішення.');
    return 'channel_closed';
  }

  if (action === 'a') {
    if (now.getTime() >= at) {
      await setKeyboard(cb, moveKeyboard(day, slot, now));
      await answer(cb, 'Час цього поста вже минув — оберіть новий.');
      return 'channel_late';
    }
    await db.update(channelPosts).set({ status: 'approved' }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot), eq(channelPosts.status, 'planned')));
    await setKeyboard(cb, approvedKeyboard(`✅ Схвалено — вийде: ${when}`, day, slot));
    await answer(cb, 'Схвалено');
    return 'channel_approved';
  }

  if (action === 'n') {
    const content = contentOf(row.itemId, row.edit);
    if (!content || !(await claimPublish(row, ['planned', 'approved']))) {
      await answer(cb, 'Не вдалося опублікувати.');
      return 'channel_closed';
    }
    const ok = await publishRow(row, content, now);
    await answer(cb, ok ? 'Опубліковано' : 'Помилка Telegram — деталі в повідомленні');
    return ok ? 'channel_published' : 'channel_failed';
  }

  if (action === 's') {
    await db.update(channelPosts).set({ status: 'skipped' }).where(and(eq(channelPosts.day, day), eq(channelPosts.slot, slot), inArray(channelPosts.status, ['planned', 'approved'])));
    await markCard(cb, '⏭ Пропущено — повернувся в запас', day, slot);
    await answer(cb, 'Пропущено');
    return 'channel_skipped';
  }

  // «🔁 Інший»: следующий свободный пост того же вида — новая карточка, старая помечается «замінено».
  if (now.getTime() >= at) {
    await answer(cb, 'Час цього поста вже минув.');
    return 'channel_late';
  }
  const next = await replaceItem(row);
  if (next === 'taken') {
    await answer(cb, 'Цей пост уже не чекає рішення.');
    return 'channel_closed';
  }
  if (next === 'empty') {
    await answer(cb, 'Запас для цього слота закінчився.', true);
    return 'channel_empty';
  }
  await markCard(cb, '🔁 Замінено', day, slot);
  const content = contentOf(next.itemId, null)!;
  try {
    await sendPreview(next, content, s, now);
  } catch {
    // карточку не прислали — пост остаётся в плане, его видно в админке
  }
  await answer(cb, 'Ось інший');
  return 'channel_replaced';
}

/**
 * Заменить пост слота следующим свободным из запаса (без правки, снова «на одобрении»). Замены подряд идут по кругу через весь
 * свободный запас слота, прежние посты возвращаются только после полного круга. 'empty' — запас кончился; 'taken' —
 * строку уже забрали (cron начал публикацию, пост пропущен): замена меняет строку, только если в ней всё ещё тот же пост,
 * ждущий решения.
 */
export async function replaceItem(row: ChannelRow): Promise<ChannelRow | 'empty' | 'taken'> {
  const taken = new Set((await db.select({ id: channelPosts.itemId }).from(channelPosts).where(inArray(channelPosts.status, [...TAKEN]))).map((r) => r.id));
  taken.add(row.itemId);
  const prev = row.slot === 'post'
    ? await db.select({ itemId: channelPosts.itemId }).from(channelPosts).where(and(eq(channelPosts.slot, 'post'), eq(channelPosts.day, addDays(row.day, -1)))).get()
    : undefined;
  const prevPost = prev ? (CHANNEL_POSTS.find((p) => p.id === prev.itemId) ?? null) : null;
  const item = pickItem(row.slot, row.day, taken, prevPost, undefined, row.itemId);
  if (!item) return 'empty';
  const patch = { itemId: item.id, edit: null, status: 'planned' as const, previewChatId: null, previewMessageId: null, remindedAt: null, error: null };
  const won = await db
    .update(channelPosts)
    .set(patch)
    .where(and(eq(channelPosts.day, row.day), eq(channelPosts.slot, row.slot), eq(channelPosts.itemId, row.itemId), inArray(channelPosts.status, ['planned', 'approved'])))
    .returning({ day: channelPosts.day });
  return won.length ? { ...row, ...patch } : 'taken';
}
