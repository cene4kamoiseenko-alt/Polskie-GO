/**
 * «🔕 Отключить уведомления» / «🔔 Включить уведомления» под напоминанием и рассылкой (`nt:off` / `nt:on`, 11.12).
 * Тот же выключатель, что в настройках приложения (user_settings.notifications_enabled): учебные напоминания и рассылки из
 * админки. Раньше у напоминания была только подсказка «/stop» текстом, у рассылки — ничего, и выключить их одним нажатием можно
 * было лишь блокировкой бота, после которой до человека не доходит уже ничего. Вопрос дня и карточки — своими кнопками.
 * Кнопка в сообщении меняется на противоположную; о выключении сообщаем, только когда запись в базу удалась.
 */
import { eq } from 'drizzle-orm';
import type { UiLang } from '@polski-go/shared';
import { db } from '../db';
import { userSettings } from '../db/schema';
import { botApi } from '../lib/telegram';
import { COPY, NOTIFY_OFF, NOTIFY_ON } from './copy';
import type { BotUser } from './data';
import type { CallbackQuery, InlineKeyboard } from './quiz/engine';

export const notifyToggle = (lang: UiLang, enabled: boolean) =>
  enabled ? { text: COPY[lang].notify.off, callback_data: NOTIFY_OFF } : { text: COPY[lang].notify.on, callback_data: NOTIFY_ON };

/** Обрабатывает `nt:off` / `nt:on`; остальные нажатия — не наши (null). `user` — null, если аккаунта нет или база не ответила (`failed`). */
export async function handleNotifyCallback(
  cb: CallbackQuery,
  user: BotUser | null,
  failed: boolean,
  lang: UiLang,
): Promise<'notify_off' | 'notify_on' | 'notify_failed' | null> {
  const data = cb.data ?? '';
  if (data !== NOTIFY_OFF && data !== NOTIFY_ON) return null;
  const enabled = data === NOTIFY_ON;
  const copy = COPY[lang].notify;
  const answer = (text: string) => botApi('answerCallbackQuery', { callback_query_id: cb.id, text }).catch(() => {});
  // Без аккаунта напоминаний и рассылок не бывает: выключать нечего, включить — некому.
  if (failed || (!user && enabled)) {
    await answer(copy.failed);
    return 'notify_failed';
  }
  if (user) {
    try {
      await db.update(userSettings).set({ notificationsEnabled: enabled }).where(eq(userSettings.userId, user.id));
    } catch (e) {
      console.warn('notify toggle failed', (e as Error).message);
      await answer(copy.failed);
      return 'notify_failed';
    }
  }
  await answer(enabled ? copy.onDone : copy.offDone);
  const msg = cb.message as { message_id: number; chat: { id: number }; reply_markup?: InlineKeyboard } | undefined;
  const rows = msg?.reply_markup?.inline_keyboard ?? [];
  if (msg && rows.length) {
    const updated = rows.map((r) => r.map((b) => ('callback_data' in b && b.callback_data.startsWith('nt:') ? notifyToggle(lang, enabled) : b)));
    await botApi('editMessageReplyMarkup', { chat_id: msg.chat.id, message_id: msg.message_id, reply_markup: { inline_keyboard: updated } }).catch(() => {});
  }
  return enabled ? 'notify_on' : 'notify_off';
}
