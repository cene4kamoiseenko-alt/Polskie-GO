/**
 * Запас канала: тесты (викторины) и познавательные посты. Партии — отдельными файлами, как банк вопросов бота.
 */
import type { ChannelItem, ChannelPost, ChannelTest } from './types';
import { CHANNEL_TESTS_1 } from './tests-1';
import { CHANNEL_TESTS_2 } from './tests-2';
import { CHANNEL_TESTS_3 } from './tests-3';
import { CHANNEL_TESTS_4 } from './tests-4';
import { CHANNEL_TESTS_5 } from './tests-5';
import { CHANNEL_TESTS_6 } from './tests-6';
import { CHANNEL_TESTS_7 } from './tests-7';
import { CHANNEL_TESTS_8 } from './tests-8';
import { CHANNEL_TESTS_9 } from './tests-9';
import { CHANNEL_POSTS_1 } from './posts-1';
import { CHANNEL_POSTS_2 } from './posts-2';
import { CHANNEL_POSTS_3 } from './posts-3';
import { CHANNEL_POSTS_4 } from './posts-4';
import { CHANNEL_POSTS_5 } from './posts-5';
import { CHANNEL_POSTS_6 } from './posts-6';
import { CHANNEL_POSTS_7 } from './posts-7';

export * from './types';
export * from './art';

export const CHANNEL_TESTS: ChannelTest[] = [
  ...CHANNEL_TESTS_1, ...CHANNEL_TESTS_2, ...CHANNEL_TESTS_3, ...CHANNEL_TESTS_4,
  ...CHANNEL_TESTS_5, ...CHANNEL_TESTS_6, ...CHANNEL_TESTS_7, ...CHANNEL_TESTS_8, ...CHANNEL_TESTS_9,
];
export const CHANNEL_POSTS: ChannelPost[] = [...CHANNEL_POSTS_1, ...CHANNEL_POSTS_2, ...CHANNEL_POSTS_3, ...CHANNEL_POSTS_4, ...CHANNEL_POSTS_5, ...CHANNEL_POSTS_6, ...CHANNEL_POSTS_7];
export const CHANNEL_ITEMS: ChannelItem[] = [...CHANNEL_TESTS, ...CHANNEL_POSTS];
export const CHANNEL_ITEM_BY_ID = new Map<string, ChannelItem>(CHANNEL_ITEMS.map((x) => [x.id, x]));

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Варианты для Telegram: в запасе верный — первый, в канале — на месте, которое задаёт id (одно и то же при каждой
 * публикации и в предпросмотре). Верный не стоит всегда первым или последним.
 */
export function pollOf(test: Pick<ChannelTest, 'id' | 'options'>): { options: string[]; correct: number } {
  const order = test.options.map((o, i) => ({ o, i, h: hash(`${test.id}|${i}`) })).sort((a, b) => a.h - b.h);
  return { options: order.map((x) => x.o), correct: order.findIndex((x) => x.i === 0) };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' };

/** Длина подписи так, как её считает Telegram: без тегов, с раскрытыми &amp; &lt; &gt; &quot;. */
export function captionLength(html: string): number {
  return html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot);/g, (_, e: string) => ENTITIES[e]).length;
}
