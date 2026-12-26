/**
 * Тик автопостинга внутри минутного cron вопроса дня (bot/daily/send.ts → worker.ts).
 * План дня — только между предпросмотром и концом окна последнего слота; вне этого времени читает настройки и перенесённые посты.
 *  • предпросмотр: каждый запланированный пост дня — карточкой владельцу в личку бота (один раз: захват preview_message_id);
 *  • напоминание: за час до времени неодобренного поста — одно (захват reminded_at);
 *  • публикация: только одобренный пост, в своё время (захват approved → published); повторный тик ничего не дублирует;
 *  • не одобрен к своему времени — «не вийшов»: пост возвращается в запас, а владелец получает его новой карточкой с кнопками
 *    «⚡ Зараз» и «🕒 Перенести»;
 *  • перенесённый пост (publish_at, channel/move.ts) выходит в выбранный момент в любой день и час.
 * Ничего не публикуется без одобрения владельца и без привязанного Telegram владельца.
 */
import { and, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { config } from '../env';
import { db } from '../db';
import { channelPosts } from '../db/schema';
import { botApi, TelegramError } from '../lib/telegram';
import { recordError } from '../services/error-log';
import { warsawDay } from '../bot/daily/state';
import { contentOf, missedKeyboard, previewRequest, publishRequest, SLOT_LABELS, statusKeyboard, type ChannelContent } from './content';
import { ensureChannelPlan, planRows, stockDays, type ChannelRow } from './plan';
import { itemFree, MOVE_MAX_MS, whenLabel } from './move';
import { CHANNEL_SLOTS, PUBLISH_GRACE_MS, readChannelSettings, REMIND_BEFORE_MS, rowAt, slotAt, writeChannelSettings, type ChannelSettings, type ChannelSlot } from './state';

export type TickResult = { previews: number; reminded: number; published: number; missed: number; failed: number };

const hhmm = (d: Date) => new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

/** Подсказка владельцу по ошибке Telegram. */
export function telegramHint(e: unknown): string {
  if (e instanceof TelegramError) {
    if (e.code === 403 || /not enough rights|administrator|kicked|not a member/i.test(e.description)) {
      return 'Бот не адміністратор каналу: додайте його адміністратором із правом «Публікація повідомлень».';
    }
    if (e.ambiguous) return 'Telegram не відповів: перевірте канал — пост міг вийти або ні. Повторно не публікую.';
    return `Telegram: ${e.description}`;
  }
  return (e as Error)?.message ?? String(e);
}

async function setCard(row: Pick<ChannelRow, 'previewChatId' | 'previewMessageId' | 'day' | 'slot'>, text: string) {
  if (!row.previewChatId || !row.previewMessageId) return;
  await botApi('editMessageReplyMarkup', { chat_id: row.previewChatId, message_id: row.previewMessageId, reply_markup: statusKeyboard(text, row.day, row.slot) }).catch(() => {});
}

const key = (row: Pick<ChannelRow, 'day' | 'slot'>) => and(eq(channelPosts.day, row.day), eq(channelPosts.slot, row.slot));

/** Отправить карточку предпросмотра (слот уже захвачен вызывающим или свободен); `missed` — карточка не вышедшего. Возвращает id сообщения или null. */
export async function sendPreview(row: ChannelRow, content: ChannelContent, s: ChannelSettings, now = new Date(), missed = false): Promise<number | null> {
  const req = previewRequest(content, s.ownerTelegramId!, row.day, row.slot, whenLabel(rowAt(row, s), now), missed);
  const sent = await botApi<{ message_id: number }>(req.method, req.params);
  await db.update(channelPosts).set({ previewChatId: s.ownerTelegramId, previewMessageId: sent.message_id }).where(key(row));
  return sent.message_id;
}

/**
 * Опубликовать пост в канал. Строка уже захвачена как published (вызывающий проверил одобрение); ошибка Telegram —
 * статус failed, текст ошибки в строке и в настройках, сообщение владельцу.
 */
export async function publishRow(row: ChannelRow, content: ChannelContent, now: Date): Promise<boolean> {
  const req = publishRequest(content);
  try {
    const sent = await botApi<{ message_id: number }>(req.method, req.params);
    await db.update(channelPosts).set({ channelMessageId: sent.message_id, publishedAt: now, error: null }).where(key(row));
    await setCard(row, `📢 Опубліковано о ${hhmm(now)}`);
    return true;
  } catch (e) {
    const hint = telegramHint(e);
    await db.update(channelPosts).set({ status: 'failed', error: hint }).where(key(row));
    await writeChannelSettings({ botError: hint, botErrorAt: now.getTime() });
    await recordError({ kind: 'server', message: `channel publish ${row.day} ${row.slot}: ${hint}`, path: 'cron:channel' }).catch(() => {});
    await setCard(row, '❌ Не вийшов — помилка Telegram');
    const s = await readChannelSettings();
    if (s.ownerTelegramId) await botApi('sendMessage', { chat_id: s.ownerTelegramId, text: `❌ ${SLOT_LABELS[row.slot]} не вийшов.\n${hint}` }).catch(() => {});
    return false;
  }
}

/** Время строки то же, что прочитал вызывающий: владелец не перенёс пост, пока шёл тик. */
const sameTime = (row: Pick<ChannelRow, 'publishAt'>) => (row.publishAt ? eq(channelPosts.publishAt, row.publishAt) : isNull(channelPosts.publishAt));

/**
 * Захватить строку для публикации: из одобренных (или, для «⚡ Зараз», и из запланированных и не вышедших) — ровно один раз.
 * Не вышедший пост вернулся в запас: если его уже поставили на другой день, захвата нет — повтора в канале не будет.
 */
export async function claimPublish(row: Pick<ChannelRow, 'day' | 'slot' | 'itemId' | 'publishAt'>, from: ('planned' | 'approved' | 'missed')[]): Promise<boolean> {
  const won = await db
    .update(channelPosts)
    .set({ status: 'published' })
    .where(and(key(row), eq(channelPosts.itemId, row.itemId), sameTime(row), inArray(channelPosts.status, from), from.includes('missed') ? itemFree : undefined))
    .returning({ day: channelPosts.day });
  return won.length > 0;
}

/**
 * Время поста прошло без публикации: «не вийшов», пост возвращается в запас. Владельцу, который уже видел карточку, — новая
 * карточка с этим же постом и кнопками «⚡ Зараз» / «🕒 Перенести»; не отправилась — те же кнопки на прежней карточке.
 */
async function markMissed(row: ChannelRow, content: ChannelContent, s: ChannelSettings, now: Date): Promise<boolean> {
  const gone = await db
    .update(channelPosts)
    .set({ status: 'missed' })
    .where(and(key(row), sameTime(row), inArray(channelPosts.status, ['planned', 'approved'])))
    .returning({ day: channelPosts.day });
  if (!gone.length) return false;
  if (!row.previewMessageId) return true;
  try {
    await sendPreview(row, content, s, now, true);
    await setCard(row, '⏳ Не вийшов — нова картка нижче');
  } catch {
    await botApi('editMessageReplyMarkup', { chat_id: row.previewChatId, message_id: row.previewMessageId, reply_markup: missedKeyboard(whenLabel(rowAt(row, s), now), row.day, row.slot) }).catch(() => {});
  }
  return true;
}

/** Перенесённые посты, чьё время пришло или придёт в течение часа (напоминание). Индекс по publish_at — читаются единицы строк. */
const movedRows = (now: Date): Promise<ChannelRow[]> =>
  db
    .select()
    .from(channelPosts)
    .where(and(gte(channelPosts.publishAt, new Date(now.getTime() - MOVE_MAX_MS)), lte(channelPosts.publishAt, new Date(now.getTime() + REMIND_BEFORE_MS)), inArray(channelPosts.status, ['planned', 'approved'])))
    .orderBy(channelPosts.publishAt);

export async function runChannelTick(now = new Date()): Promise<TickResult> {
  const out: TickResult = { previews: 0, reminded: 0, published: 0, missed: 0, failed: 0 };
  const s = await readChannelSettings();
  if (!s.enabled || !s.ownerTelegramId || !config.channelChat) return out;
  const today = warsawDay(now);
  const previewAt = slotAt(today, s.preview);
  const lastAt = slotAt(today, s.times.test2);
  // План дня — только между предпросмотром и концом окна последнего слота; перенесённые посты — в любое время.
  const open = now >= previewAt && now.getTime() < lastAt.getTime() + PUBLISH_GRACE_MS;
  const moved = await movedRows(now);
  if (!open && !moved.length) return out;

  let rows: ChannelRow[] = [];
  if (open) {
    rows = await planRows(today, 1);
    if (rows.length < CHANNEL_SLOTS.length) {
      await ensureChannelPlan(today);
      rows = await planRows(today, 1);
    }
  }
  const firstPreview = rows.every((r) => r.previewMessageId == null);
  let introSent = false;
  const todays = (CHANNEL_SLOTS as readonly ChannelSlot[]).flatMap((slot) => rows.filter((r) => r.slot === slot));
  const queue = [...todays, ...moved.filter((m) => !todays.some((r) => r.day === m.day && r.slot === m.slot))];

  for (const row of queue) {
    const slot = row.slot;
    const at = rowAt(row, s).getTime();
    const content = contentOf(row.itemId, row.edit);
    if (!content) continue;
    const t = now.getTime();

    if (row.status === 'planned' && row.previewMessageId == null && t < at) {
      const claimed = await db.update(channelPosts).set({ previewMessageId: 0 }).where(and(key(row), isNull(channelPosts.previewMessageId))).returning({ day: channelPosts.day });
      if (claimed.length) {
        try {
          if (open && row.day === today && firstPreview && !introSent) {
            introSent = true;
            const stock = await stockDays();
            const warn = stock.days <= 7 ? `\n⚠️ Запас постів закінчується: вистачить ще на ${stock.days} дн. після плану.` : '';
            await botApi('sendMessage', { chat_id: s.ownerTelegramId, text: `🦫 Пости на сьогодні. Натисніть «✅ Опублікувати» під кожним — без цього пост не вийде. Не встигаєте — «🕒 Перенести на інший час».${warn}` });
          }
          row.previewMessageId = await sendPreview(row, content, s, now);
          row.previewChatId = s.ownerTelegramId;
          out.previews++;
        } catch (e) {
          await writeChannelSettings({ botError: `Попередній перегляд не надіслано: ${telegramHint(e)}`, botErrorAt: t });
        }
      }
      continue;
    }

    if (row.status === 'planned' && t >= at - REMIND_BEFORE_MS && t < at && row.previewMessageId && !row.remindedAt) {
      const claimed = await db.update(channelPosts).set({ remindedAt: now }).where(and(key(row), isNull(channelPosts.remindedAt))).returning({ day: channelPosts.day });
      if (claimed.length) {
        await botApi('sendMessage', {
          chat_id: s.ownerTelegramId,
          text: `⏰ ${SLOT_LABELS[slot]} (${whenLabel(new Date(at), now)}) ще не схвалено. Без «✅ Опублікувати» він не вийде. Не встигаєте — «🕒 Перенести на інший час».`,
          reply_parameters: { message_id: row.previewMessageId, allow_sending_without_reply: true },
        }).catch(() => {});
        out.reminded++;
      }
      continue;
    }

    if (row.status === 'approved' && t >= at) {
      if (t >= at + PUBLISH_GRACE_MS) {
        // Тик не работал больше часа после времени поста: поздно, пост не выходит и возвращается в запас.
        if (await markMissed(row, content, s, now)) out.missed++;
        continue;
      }
      if (await claimPublish(row, ['approved'])) {
        if (await publishRow(row, content, now)) out.published++;
        else out.failed++;
      }
      continue;
    }

    if (row.status === 'planned' && t >= at && (await markMissed(row, content, s, now))) out.missed++;
  }
  return out;
}
