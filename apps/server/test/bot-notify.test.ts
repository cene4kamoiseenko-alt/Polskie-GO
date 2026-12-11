/**
 * Кнопки-действия в чате (11.12, «бот привлекает и меньше блокируют»):
 *  • «🔕 Отключить уведомления» под напоминанием и рассылкой выключает их одним нажатием (тот же выключатель, что в настройках
 *    приложения), кнопка меняется на «🔔 Включить уведомления» и обратно;
 *  • «🧠 Проверь себя: 1 вопрос» в приветствии /start присылает вопрос прямо в чат (источник — command, как /quiz).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db';
import { botQuizRounds, userSettings } from '../src/db/schema';
import { disposeEnv, getEnv, login, request } from './helpers';
import { fakeTelegram, type TgCall } from './tg-fake';

beforeAll(async () => {
  const { env } = await getEnv();
  env.WEB_APP_URL = 'https://polski.example/app/';
  env.TELEGRAM_BOT_USERNAME = 'Polski_Go_Bot';
});
afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());

let upd = 70_000;
type Btn = { text: string; callback_data?: string; web_app?: { url: string } };
const hook = (body: unknown) => request('POST', '/telegram/webhook', body, { 'x-telegram-bot-api-secret-token': 'hook-secret' });
const press = (tg: number, data: string, inline_keyboard: Btn[][] = [], lang = 'ru') =>
  hook({
    update_id: ++upd,
    callback_query: { id: `cb${upd}`, from: { id: tg, first_name: 'Ola', language_code: lang }, message: { message_id: 7, chat: { id: tg, type: 'private' }, reply_markup: { inline_keyboard } }, data },
  });
const enabled = async (userId: string) => (await db.select().from(userSettings).where(eq(userSettings.userId, userId)))[0].notificationsEnabled;
const toast = (calls: TgCall[]) => calls.find((c) => c.method === 'answerCallbackQuery')?.params.text as string | undefined;
const edited = (calls: TgCall[]) => (calls.find((c) => c.method === 'editMessageReplyMarkup')?.params.reply_markup.inline_keyboard as Btn[][] | undefined)?.flat();

const REMINDER: Btn[][] = [[{ text: '📚 Продолжить урок', web_app: { url: 'https://polski.example/app/?bot_screen=learn' } }], [{ text: '🔕 Отключить уведомления', callback_data: 'nt:off' }]];

describe('«🔕 Отключить уведомления»', () => {
  it('выключает напоминания и рассылки одним нажатием, кнопка меняется на «🔔», вторая — включает обратно', async () => {
    const u = await login();
    await db.update(userSettings).set({ notificationsEnabled: true, uiLanguage: 'ru' }).where(eq(userSettings.userId, u.user.id));

    let calls = fakeTelegram();
    expect((await press(u.telegramId, 'nt:off', REMINDER)).status).toBe(200);
    expect(await enabled(u.user.id)).toBe(false);
    expect(toast(calls)).toBe('Готово: напоминания и рассылки больше не придут. Вернуть — кнопкой «🔔» или в настройках приложения.');
    // Кнопка в приложение остаётся, выключатель — на противоположный.
    expect(edited(calls)).toEqual([REMINDER[0][0], { text: '🔔 Включить уведомления', callback_data: 'nt:on' }]);

    calls = fakeTelegram();
    await press(u.telegramId, 'nt:on', [[{ text: '🔔 Включить уведомления', callback_data: 'nt:on' }]]);
    expect(await enabled(u.user.id)).toBe(true);
    expect(toast(calls)).toBe('Уведомления снова включены');
    expect(edited(calls)).toEqual([{ text: '🔕 Отключить уведомления', callback_data: 'nt:off' }]);
  });

  it('язык подсказки — язык игрока в приложении; без аккаунта включать нечего — честный отказ', async () => {
    const u = await login();
    await db.update(userSettings).set({ notificationsEnabled: true, uiLanguage: 'uk' }).where(eq(userSettings.userId, u.user.id));
    let calls = fakeTelegram();
    await press(u.telegramId, 'nt:off', REMINDER);
    expect(toast(calls)).toMatch(/^Готово: нагадування й розсилки/);

    calls = fakeTelegram();
    await press(9_700_001, 'nt:on', [[{ text: '🔔 Включить уведомления', callback_data: 'nt:on' }]]);
    expect(toast(calls)).toBe('Не получилось — попробуй ещё раз чуть позже');
    expect(edited(calls)).toBeUndefined();
  });
});

describe('«🧠 Проверь себя: 1 вопрос» в приветствии', () => {
  it('присылает вопрос прямо в чат; в отчётах — как /quiz (command)', async () => {
    const tg = 9_700_101;
    const calls = fakeTelegram();
    expect((await press(tg, 'qz:start')).status).toBe(200);
    const q = calls.find((c) => c.method === 'sendPhoto' || c.method === 'sendMessage')!;
    expect(q.params.chat_id).toBe(tg);
    const answers = (q.params.reply_markup.inline_keyboard as Btn[][]).flat().filter((b) => b.callback_data?.startsWith('qa:'));
    expect(answers.length).toBeGreaterThanOrEqual(2);
    const [round] = await db.select().from(botQuizRounds).where(eq(botQuizRounds.telegramId, tg));
    expect(round).toMatchObject({ source: 'command', status: 'OPEN' });
  });
});
