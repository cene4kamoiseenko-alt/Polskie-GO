/**
 * Обработка сообщений бота: девять команд (/start /lesson /map /words /quests /profile /settings /help /stop) и быстрый вопрос /quiz
 * (также `/start quiz` и кнопка панели); /paysupport и /terms для оплат в Stars; неизвестные команды и обычный текст в личном чате
 * получают справку (кроме текста сразу после /paysupport — это обращение в поддержку).
 * Язык: настройка пользователя → язык Telegram → язык продукта. Сбой базы не лишает ответа:
 * текст уходит без персональных данных, а /stop и прогресс честно сообщают о неудаче.
 */
import { botApi } from '../lib/telegram';
import { handleChannelCallback, handleChannelLink } from '../channel/bot';
import { config } from '../env';
import { upsertTelegramUser } from '../services/users';
import { captureSupportText, openSupport } from '../services/support';
import { commandImage, isCommand, startBackImage, type CommandName } from './catalog';
import { COPY, type Card, type Vars } from './copy';
import { activeQuestsOf, disableReminders, findBotUser, nextLessonOf, pickLang, profileOf, type BotUser } from './data';
import { commandForLabel, sendPanel } from './panel';
import { sendCard, type Sent } from './send';
import { QUIZ_COPY } from './quiz/copy';
import { handleQuizCallback, sendQuizBlocked, startQuiz, type CallbackQuery } from './quiz/engine';
import { handleEngageCallback } from './engage/callbacks';
import { handleNotifyCallback } from './notify';
import { readEngageState } from './engage/state';
import { handleLessonCallback, sendLevelCard, sendWelcomeCard } from './lesson/engine';
import { LESSON_START } from './lesson/types';
import { setQuizPush } from './daily/answer';
import { INLINE_SOURCE, inlineEnabled, wordFromStart } from './inline';
import { VOCAB } from '../content/vocab';

export type BotMessage = {
  message_id?: number;
  chat: { id: number; type?: string };
  from?: { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string; is_bot?: boolean };
  text?: string;
};

/** `/cmd`, `/cmd@Bot`, `/cmd payload`; регистр команды не важен. */
export function parseCommand(text: string | undefined): { name: string; mention: string | null; arg: string } | null {
  const m = /^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]{3,64}))?(?:\s+(\S+))?/.exec((text ?? '').trim());
  return m ? { name: m[1].toLowerCase(), mention: m[2] ?? null, arg: m[3] ?? '' } : null;
}

/** Параметр `/start` по правилам Telegram: латиница, цифры, `_` и `-`, до 64 знаков. */
const startPayload = (arg: string) => (/^[A-Za-z0-9_-]{1,64}$/.test(arg) ? arg : undefined);
const isReferral = (arg: string) => /^ref_[A-Za-z0-9]{1,32}$/.test(arg);

const log = (what: string, e: unknown) => console.warn(`bot: ${what}`, (e as Error)?.message ?? e);

/** Выполняет шаг, который лишь обогащает ответ: сбой не мешает ответить. */
async function soft<T>(what: string, fn: () => Promise<T>, fallback: T): Promise<{ value: T; failed: boolean }> {
  try {
    return { value: await fn(), failed: false };
  } catch (e) {
    log(what, e);
    return { value: fallback, failed: true };
  }
}

export type Handled = { command: CommandName | 'quiz' | 'paysupport' | 'terms' | 'support_text' | 'kanal' | 'unknown'; sent: Sent | null; ignored?: string };

export async function handleBotMessage(msg: BotMessage, now = new Date()): Promise<Handled> {
  const from = msg.from;
  if (!from || from.is_bot || typeof msg.text !== 'string') return { command: 'unknown', sent: null, ignored: 'no_sender_or_text' };
  const chatType = msg.chat.type ?? 'private';
  const priv = chatType === 'private';
  // Кнопка постоянной панели приходит обычным текстом («🗺 Карта») и обрабатывается как соответствующая команда.
  const labelCommand = priv ? commandForLabel(msg.text) : null;
  const cmd = parseCommand(msg.text) ?? (labelCommand ? { name: labelCommand, mention: null, arg: '' } : null);
  // В группах отвечаем только на команды, адресованные этому боту.
  if (!priv && !cmd) return { command: 'unknown', sent: null, ignored: 'group_text' };
  if (!priv && cmd?.mention && config.botUsernameConfigured && cmd.mention.toLowerCase() !== config.botUsername.toLowerCase()) {
    return { command: 'unknown', sent: null, ignored: 'other_bot' };
  }
  const arg = cmd?.arg ?? '';
  const quiz = cmd?.name === 'quiz' || (cmd?.name === 'start' && arg === 'quiz');
  // Ссылка t.me/<бот>?start=paysupport (кнопка поддержки в приложении, если бот не смог написать первым) — то же, что /paysupport.
  const paySupport = cmd?.name === 'paysupport' || (cmd?.name === 'start' && arg === 'paysupport');
  const command: CommandName | 'unknown' = cmd && isCommand(cmd.name) ? cmd.name : 'unknown';

  let { value: user, failed: dbDown } = await soft<BotUser | null>('find user', () => findBotUser(from.id), null);
  // Реферальная ссылка t.me/<бот>?start=ref_CODE: реферера фиксирует сервер по подписанному webhook, а не URL кнопки.
  if (command === 'start' && priv && isReferral(arg) && !dbDown) {
    const reg = await soft<BotUser | null>(
      'referral',
      async () => {
        await upsertTelegramUser({ id: from.id, first_name: from.first_name ?? '', last_name: from.last_name, username: from.username, language_code: from.language_code }, arg);
        return findBotUser(from.id);
      },
      user,
    );
    user = reg.value;
    dbDown = dbDown || reg.failed;
  }
  if (user?.banned) return { command, sent: null, ignored: 'banned' };
  // Канал (1.0, этап 4): «/kanal КОД» из админки — привязка Telegram владельца для предпросмотра постов канала.
  if (priv && cmd?.name === 'kanal') {
    await handleChannelLink(from.id, from.first_name ?? null, msg.chat.id, arg, now);
    return { command: 'kanal', sent: { method: 'sendMessage', messageId: null, photoError: null } };
  }

  const lang = pickLang(user?.lang, from.language_code);
  const copy = COPY[lang];

  // Оплати в Stars: /paysupport (підтримка) і /terms (умови) — вимоги Telegram до ботів з оплатами. Лише в особистому чаті.
  if (priv && (paySupport || cmd?.name === 'terms')) {
    if (paySupport) {
      const opened = await soft('support', () => openSupport(from.id, user?.id ?? null, now), undefined);
      // База недоступна — звернення не збережеться: просимо написати пізніше, а не обіцяємо відповідь.
      await botApi('sendMessage', { chat_id: msg.chat.id, text: opened.failed ? copy.premium.supportFailed : copy.premium.paySupport });
      return { command: 'paysupport', sent: { method: 'sendMessage', messageId: null, photoError: null } };
    }
    await botApi('sendMessage', { chat_id: msg.chat.id, text: copy.premium.terms });
    return { command: 'terms', sent: { method: 'sendMessage', messageId: null, photoError: null } };
  }
  // Звичайне повідомлення одразу після /paysupport — текст звернення в підтримку, а не запит довідки.
  if (priv && !cmd && !dbDown && (await soft('support text', () => captureSupportText(from.id, msg.text!, now), false)).value) {
    await botApi('sendMessage', { chat_id: msg.chat.id, text: copy.premium.supportReceived });
    return { command: 'support_text', sent: { method: 'sendMessage', messageId: null, photoError: null } };
  }
  const vars: Vars = { name: from.first_name ?? user?.firstName ?? '' };
  const tz = user?.timezone ?? 'Europe/Warsaw';
  const target = { chatId: msg.chat.id, chatType };

  if (quiz) {
    // Быстрый вопрос — только в личном чате: в группе подсказка и ссылка на личный чат с ботом.
    if (!priv) {
      await botApi('sendMessage', { chat_id: msg.chat.id, text: QUIZ_COPY[lang].group, reply_markup: { inline_keyboard: [[{ text: '🧠 /quiz', url: `https://t.me/${config.botUsername}?start=quiz` }]] } });
      return { command: 'quiz', sent: { method: 'sendMessage', messageId: null, photoError: null } };
    }
    const t = { telegramId: from.id, chatId: msg.chat.id, lang, user: dbDown ? null : user, source: 'command' as const };
    const res = await startQuiz(t, now);
    if (res.status !== 'sent') await sendQuizBlocked(t, res);
    return { command: 'quiz', sent: { method: res.status === 'sent' ? 'sendPhoto' : 'sendMessage', messageId: null, photoError: null } };
  }

  /** Разговор в чате включён (выключатель в админке) и возможен здесь: только личный чат и живая база. */
  const chatLesson = async () => priv && !dbDown && (await soft('chat lesson flag', async () => (await readEngageState()).lesson, false)).value;

  let card: Card;
  let image: string = commandImage(command === 'unknown' ? 'help' : command, lang);
  let startapp: string | undefined;

  switch (command) {
    case 'start': {
      startapp = startPayload(arg);
      // Пришёл по карточке слова из inline-режима: приветствие называет слово; в приложение — общая метка inline.
      const word = wordFromStart(arg);
      if (word) {
        vars.word = { pl: word.pl, tr: word.tr[lang] ?? word.tr.uk, total: Math.floor(VOCAB.length / 100) * 100 };
        startapp = INLINE_SOURCE;
      }
      // Новичок видит саму игру и две кнопки: открыть её или сначала поговорить в чате (2026-12-22). Ссылка ?start=lekcja — сразу к уровню.
      const newcomer = !user?.onboarded;
      const talk = arg === LESSON_START;
      if ((newcomer || talk) && (await chatLesson())) {
        const target = { chatId: msg.chat.id, startapp };
        const sent = talk ? await sendLevelCard(target, vars, lang) : await sendWelcomeCard(target, vars, lang);
        // Меню внизу новичок получает сразу: кто не договорил, тоже остаётся с кнопками.
        if (newcomer) await sendPanel(msg.chat.id, lang, true);
        return { command, sent };
      }
      if (user?.onboarded && !dbDown) {
        vars.lesson = (await soft('next lesson', () => nextLessonOf(user!.id, lang), null)).value;
        card = copy.startBack(vars);
        image = startBackImage(lang);
      } else {
        card = copy.start(vars);
      }
      break;
    }
    case 'lesson': {
      if (user && !dbDown) vars.lesson = (await soft('next lesson', () => nextLessonOf(user!.id, lang), null)).value;
      vars.chatLesson = await chatLesson();
      card = copy.lesson(vars);
      break;
    }
    case 'quests': {
      if (user && !dbDown) vars.quests = (await soft('quests', () => activeQuestsOf(user!.id, tz, lang, now), [])).value;
      card = copy.quests(vars);
      break;
    }
    case 'profile': {
      if (dbDown) {
        card = copy.profileUnavailable;
      } else if (!user) {
        card = copy.profile(vars);
      } else {
        const p = await soft('profile', () => profileOf(user!.id, tz, now), null);
        card = p.failed ? copy.profileUnavailable : copy.profile({ ...vars, profile: p.value });
      }
      break;
    }
    case 'stop': {
      // Выключаем учебные напоминания (у игрока приложения) и вопрос дня по Telegram ID (у всех, и без аккаунта);
      // о выполненном сообщаем лишь после успешной записи.
      if (dbDown) return failStop(target.chatId, copy.stopFailed);
      try {
        if (user) await disableReminders(user.id);
        await setQuizPush(from.id, false, now);
      } catch (e) {
        log('stop', e);
        return failStop(target.chatId, copy.stopFailed);
      }
      card = copy.stop(vars);
      break;
    }
    case 'map':
    case 'words':
    case 'settings':
      card = copy[command](vars);
      break;
    default:
      // Справка (и ответ на непонятный текст): подсказка «@бот слово» — когда inline-режим уже включён в BotFather.
      if ((await soft('inline flag', () => inlineEnabled(), false)).value) vars.inlineBot = config.botUsername;
      card = copy.help(vars);
  }

  const sent = await sendCard({ ...target, startapp }, card, image);
  // Быстрая панель внизу ставится после /start и /help в личном чате (после карточки: сбой панели не должен повторять ответ).
  if (priv && (command === 'start' || command === 'help')) await sendPanel(msg.chat.id, lang);
  return { command, sent };
}

async function failStop(chatId: number, text: string): Promise<Handled> {
  await botApi('sendMessage', { chat_id: chatId, text });
  return { command: 'stop', sent: { method: 'sendMessage', messageId: null, photoError: null } };
}

/**
 * Нажатие inline-кнопки (callback_query). Сейчас кнопки с данными есть только у быстрых вопросов.
 * Заблокированному пользователю — только снять «часики» с кнопки, без ответа по существу.
 */
export async function handleBotCallback(cb: CallbackQuery, now = new Date()): Promise<string> {
  if (cb.from.is_bot) return 'bot';
  const { value: user, failed } = await soft<BotUser | null>('find user', () => findBotUser(cb.from.id), null);
  if (user?.banned) {
    await botApi('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    return 'banned';
  }
  // Кнопки карточек канала (1.0, этап 4): только от привязанного владельца — проверка внутри.
  const channel = await handleChannelCallback(cb, now);
  if (channel) return channel;
  const lang = pickLang(user?.lang, cb.from.language_code);
  // Карточки бота (2026-11-24): «🔕 Не присылать такие сообщения» / «🔔 Присылать снова».
  const engage = await handleEngageCallback(cb, lang, now);
  if (engage) return engage;
  // Разговор в чате (2026-12-21): уровень, звук, плитки, цифры, «Сказать», «Дальше».
  const lesson = await handleLessonCallback(cb, failed ? null : user, lang, now);
  if (lesson) return lesson;
  // Напоминания и рассылки (11.12): «🔕 Отключить уведомления» / «🔔 Включить уведомления».
  const notify = await handleNotifyCallback(cb, failed ? null : user, failed, lang);
  if (notify) return notify;
  return handleQuizCallback(cb, failed ? null : user, lang, now);
}

