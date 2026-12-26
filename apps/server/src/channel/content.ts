/**
 * Содержимое слота канала: пост из запаса с правкой владельца поверх (или свой пост целиком), проверка правки по лимитам
 * Telegram, карточки предпросмотра владельцу и сообщения для канала (викторина или фото с подписью).
 */
import { config } from '../env';
import { botImageUrl } from '../bot/catalog';
import { isQuizScene } from '../bot/quiz/scenes';
import type { ChannelEdit } from '../db/schema';
import { ART_FOR_SCENE, CHANNEL_ITEM_BY_ID, captionLength, channelArtFile, isChannelArt, pollOf, RUBRIC_LABELS, type ChannelArt, type ChannelRubric } from './bank';
import { moveCode, moveOptions } from './move';
import type { ChannelSlot } from './state';

export type ChannelTestView = { kind: 'test'; id: string; question: string; options: string[]; explanation: string; level: string | null };
export type ChannelPostView = { kind: 'post'; id: string; html: string; image: ChannelArt; rubric: ChannelRubric | null };
export type ChannelContent = ChannelTestView | ChannelPostView;

/** Какой вид у слота: test1 и test2 — викторины, post — пост с картинкой. */
export const slotKind = (slot: ChannelSlot): 'test' | 'post' => (slot === 'post' ? 'post' : 'test');

export const SLOT_LABELS: Record<ChannelSlot, string> = { test1: 'Тест (A2–B1)', post: 'Пост', test2: 'Тест (B2–C1)' };

/** Итоговое содержимое: запас + правка. Нет такого поста в запасе и нет своего содержимого — null (строку плана пересоберут). */
export function contentOf(itemId: string, edit: ChannelEdit | null | undefined): ChannelContent | null {
  const item = CHANNEL_ITEM_BY_ID.get(itemId);
  const e = edit ?? {};
  if (item?.kind === 'test' || (!item && e.kind === 'test')) {
    const question = e.question ?? (item?.kind === 'test' ? item.question : undefined);
    const options = e.options ?? (item?.kind === 'test' ? item.options : undefined);
    const explanation = e.explanation ?? (item?.kind === 'test' ? item.explanation : undefined);
    if (!question || !options || explanation === undefined) return null;
    return { kind: 'test', id: itemId, question, options, explanation, level: item?.kind === 'test' ? item.level : null };
  }
  if (item?.kind === 'post' || (!item && e.kind === 'post')) {
    const html = e.html ?? (item?.kind === 'post' ? item.html : undefined);
    // Картинка — из набора канала (bank/art.ts). Старые правки хранят сцену бота: у поста из запаса тогда берётся его новая
    // картинка, у своего поста — ближайшая по смыслу (ART_FOR_SCENE), чтобы в канал всё шло в одном стиле.
    const image = isChannelArt(e.image)
      ? e.image
      : item?.kind === 'post'
        ? item.image
        : isQuizScene(e.image)
          ? ART_FOR_SCENE[e.image]
          : undefined;
    if (!html || !image) return null;
    return { kind: 'post', id: itemId, html, image, rubric: item?.kind === 'post' ? item.rubric : null };
  }
  return null;
}

const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'a', 'code', 'pre', 'tg-spoiler', 'blockquote']);

/** Ошибка правки (по-русски, для админки) или null, если её можно публиковать. */
export function contentError(c: ChannelContent): string | null {
  if (c.kind === 'test') {
    if (!c.question.trim()) return 'Пустой вопрос';
    if (c.question.length > 300) return 'Вопрос длиннее 300 знаков';
    if (c.options.length < 2 || c.options.length > 4) return 'Нужно от 2 до 4 вариантов';
    if (c.options.some((o) => !o.trim())) return 'Пустой вариант';
    if (c.options.some((o) => o.length > 100)) return 'Вариант длиннее 100 знаков';
    if (new Set(c.options.map((o) => o.trim().toLowerCase())).size !== c.options.length) return 'Варианты повторяются';
    if (c.explanation.length > 200) return 'Пояснение длиннее 200 знаков';
    return null;
  }
  if (!c.html.trim()) return 'Пустой текст поста';
  if (captionLength(c.html) > 1024) return 'Подпись длиннее 1024 знаков';
  const stack: string[] = [];
  for (const m of c.html.matchAll(/<(\/?)([a-z-]+)[^>]*>/gi)) {
    const tag = m[2].toLowerCase();
    if (!TAGS.has(tag)) return `Тег <${tag}> Telegram не принимает`;
    if (m[1]) {
      if (stack.pop() !== tag) return `Тег <${tag}> закрыт не по порядку`;
    } else stack.push(tag);
  }
  if (stack.length) return `Тег <${stack[stack.length - 1]}> не закрыт`;
  if (/<|&(?!(amp|lt|gt|quot);)/.test(c.html.replace(/<[^>]+>/g, ''))) return 'Знаки < и & нужно писать как &lt; и &amp;';
  return null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Метка канала в ссылках на бота (канал «Telegram» в «Источниках»): `t.me/<бот>?start=tg_channel`. */
export const CHANNEL_SOURCE = 'tg_channel';

/**
 * Параметры sendPoll / sendPhoto для канала. Без кнопок под публикацией (решение владельца 10.12: кнопка «🦫 Вчити з Бобеком» под
 * каждым постом выглядела как реклама); ссылку на бота владелец может дать в тексте своего поста.
 */
export function publishRequest(c: ChannelContent): { method: 'sendPoll' | 'sendPhoto'; params: Record<string, unknown> } {
  if (c.kind === 'test') {
    const poll = pollOf({ id: c.id, options: c.options });
    return {
      method: 'sendPoll',
      params: {
        chat_id: config.channelChat,
        question: c.question,
        options: poll.options.map((text) => ({ text })),
        type: 'quiz',
        correct_option_id: poll.correct,
        explanation: c.explanation,
        is_anonymous: true,
      },
    };
  }
  return {
    method: 'sendPhoto',
    params: { chat_id: config.channelChat, photo: botImageUrl(channelArtFile(c.image)), caption: c.html, parse_mode: 'HTML' },
  };
}

export type CardAction = 'a' | 'n' | 'r' | 's' | 'm' | 'b';
export const cardData = (action: CardAction | 'x', day: string, slot: ChannelSlot) => `ch:${action}:${day}:${slot}`;

/** Кнопки карточки предпросмотра: «Опублікувати о …», «Зараз», «Інший», «Пропустити», «Перенести». */
export function previewKeyboard(day: string, slot: ChannelSlot, time: string) {
  return {
    inline_keyboard: [
      [
        { text: `✅ Опублікувати о ${time}`, callback_data: cardData('a', day, slot) },
        { text: '⚡ Зараз', callback_data: cardData('n', day, slot) },
      ],
      [
        { text: '🔁 Інший', callback_data: cardData('r', day, slot) },
        { text: '⏭ Пропустити', callback_data: cardData('s', day, slot) },
      ],
      [{ text: '🕒 Перенести на інший час', callback_data: cardData('m', day, slot) }],
    ],
  };
}

/** Одобренный пост: строка статуса и смена времени. */
export const approvedKeyboard = (text: string, day: string, slot: ChannelSlot) => ({
  inline_keyboard: [[{ text, callback_data: cardData('x', day, slot) }], [{ text: '🕒 Змінити час', callback_data: cardData('m', day, slot) }]],
});

/** Не вышедший пост: опубликовать сейчас или перенести. */
export const missedKeyboard = (time: string, day: string, slot: ChannelSlot) => ({
  inline_keyboard: [
    [{ text: `⏳ Не вийшов о ${time}`, callback_data: cardData('x', day, slot) }],
    [
      { text: '⚡ Зараз', callback_data: cardData('n', day, slot) },
      { text: '🕒 Перенести', callback_data: cardData('m', day, slot) },
    ],
  ],
});

/** Выбор нового времени — по две кнопки в ряд; «← Назад» возвращает прежние кнопки карточки. */
export function moveKeyboard(day: string, slot: ChannelSlot, now: Date) {
  const buttons = moveOptions(now).map((o) => ({ text: o.label, callback_data: `ch:t:${day}:${slot}:${moveCode(o.at)}` }));
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return { inline_keyboard: [...rows, [{ text: '← Назад', callback_data: cardData('b', day, slot) }]] };
}

/** Карточка становится строкой статуса: одна кнопка без действия. */
export const statusKeyboard = (text: string, day: string, slot: ChannelSlot) => ({ inline_keyboard: [[{ text, callback_data: cardData('x', day, slot) }]] });

/** Предпросмотр владельцу «в том виде, в каком выйдет»: тест — текстом с отметкой верного; пост — фото с той же подписью. */
export function previewRequest(c: ChannelContent, chatId: number, day: string, slot: ChannelSlot, time: string, missed = false): { method: 'sendMessage' | 'sendPhoto'; params: Record<string, unknown> } {
  const keyboard = missed ? missedKeyboard(time, day, slot) : previewKeyboard(day, slot, time);
  if (c.kind === 'test') {
    const poll = pollOf({ id: c.id, options: c.options });
    const lines = [
      `<b>${esc(SLOT_LABELS[slot])} · ${time}</b>`,
      '',
      `<b>${esc(c.question)}</b>`,
      ...poll.options.map((o, i) => `${i === poll.correct ? '✅' : '▫️'} ${esc(o)}`),
      '',
      `💡 ${esc(c.explanation)}`,
    ];
    return { method: 'sendMessage', params: { chat_id: chatId, text: lines.join('\n'), parse_mode: 'HTML', reply_markup: keyboard } };
  }
  return { method: 'sendPhoto', params: { chat_id: chatId, photo: botImageUrl(channelArtFile(c.image)), caption: c.html, parse_mode: 'HTML', reply_markup: keyboard } };
}

export const rubricLabel = (c: ChannelContent) => (c.kind === 'post' && c.rubric ? RUBRIC_LABELS[c.rubric] : null);
