/**
 * Слово в любом чате (inline-режим): поиск по словарю, карточки (аудио из библиотеки или текст), кнопка в бота с меткой слова,
 * приветствие по метке, источник «inline», счётчики, подсказка в /help только после первого запроса. Bot API подменён.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { audioNorm, polishCyrillic } from '@polski-go/shared';
import { db } from '../src/db';
import { appState, audioAssets, botInlineStats, userSources } from '../src/db/schema';
import { VOCAB } from '../src/content/vocab';
import { audioId } from '../src/services/audio-catalog';
import { libraryFingerprint } from '../src/services/audio-library';
import { warsawDay } from '../src/bot/daily/state';
import { fold, inlineCode, inlineSummary, resetInlineCache, searchVocab, wordByCode, wordFromStart } from '../src/bot/inline';
import { disposeEnv, getEnv, request } from './helpers';
import { fakeTelegram, type TgCall } from './tg-fake';

const BASE = 'https://polski.example/app/?v=1';
const ORIGIN = 'https://polski.example';
const VOICE = 'voice-inline-test';

beforeAll(async () => {
  const { env } = await getEnv();
  env.WEB_APP_URL = BASE;
  env.TELEGRAM_BOT_USERNAME = 'Polski_Go_Bot';
});
afterAll(disposeEnv);
afterEach(() => vi.unstubAllGlobals());

let upd = 50_000;
const hook = (body: unknown) => request('POST', '/telegram/webhook', body, { 'x-telegram-bot-api-secret-token': 'hook-secret' });
const inline = (id: number, query: string, language_code = 'uk') => ({ update_id: ++upd, inline_query: { id: `q${upd}`, from: { id, first_name: 'Оля', language_code }, query, chat_type: 'private' } });
async function ask(id: number, query: string, lang = 'uk') {
  const calls = fakeTelegram();
  const res = await hook(inline(id, query, lang));
  expect(res.status).toBe(200);
  const call = calls.find((c) => c.method === 'answerInlineQuery')!;
  return { call, results: call.params.results as Record<string, any>[] };
}
const dziekuje = VOCAB.find((w) => w.pl === 'dziękuję')!;
const code = inlineCode(dziekuje);

describe('поиск по словарю', () => {
  it('польский с буквами и без, украинский, русский, английский — первым находится dziękuję', () => {
    for (const [q, lang] of [['dziękuję', 'uk'], ['dziekuje', 'uk'], ['Дякую', 'uk'], ['спасибо', 'ru'], ['thank you', 'en']] as const) {
      expect(searchVocab(q, lang)[0]?.pl, q).toBe('dziękuję');
    }
  });
  it('без запроса — самые нужные фразы; бессмыслица — ничего', () => {
    expect(searchVocab('', 'uk').map((w) => w.pl).slice(0, 3)).toEqual(['dziękuję', 'cześć', 'dzień dobry']);
    expect(searchVocab('qqzzxx', 'uk')).toEqual([]);
  });
  it('fold: регистр, польские знаки, ё, ґ, апостроф и знаки препинания', () => {
    expect(fold('  Źdźbło, Łódź! ')).toBe('zdzblo lodz');
    expect(fold('Ёлка ґанок м’ята')).toBe('елка ганок мята');
  });
  it('код слова короткий, уникальный и читается обратно', () => {
    const codes = VOCAB.map(inlineCode);
    expect(new Set(codes).size).toBe(VOCAB.length);
    for (const c of codes) expect(c).toMatch(/^[0-9a-z]{1,8}$/);
    expect(wordByCode(code)).toBe(dziekuje);
    expect(wordFromStart(`w_${code}`)).toBe(dziekuje);
    expect(wordFromStart('w_zzzzzzz')).toBeNull();
    expect(wordFromStart('ref_abc')).toBeNull();
  });
});

describe('ответ на запрос @бот слово', () => {
  it('до первого запроса /help молчит о inline-режиме, после — подсказывает «@Polski_Go_Bot і слово»', async () => {
    await db.delete(appState).where(eq(appState.key, 'bot_inline'));
    resetInlineCache();
    let calls = fakeTelegram();
    await hook({ update_id: ++upd, message: { message_id: upd, chat: { id: 7101, type: 'private' }, from: { id: 7101, first_name: 'A', language_code: 'uk' }, text: '/help' } });
    expect(String(calls[0].params.caption)).not.toContain('@Polski_Go_Bot');
    await ask(7101, 'дякую');
    calls = fakeTelegram();
    await hook({ update_id: ++upd, message: { message_id: upd, chat: { id: 7101, type: 'private' }, from: { id: 7101, first_name: 'A', language_code: 'uk' }, text: '/help' } });
    expect(String(calls[0].params.caption)).toContain('напиши @Polski_Go_Bot і слово');
  });

  it('без готового звука — текстовые карточки: слово, прочтение, перевод, пример; кнопка ведёт в бота с меткой слова', async () => {
    const { env } = await getEnv();
    env.ELEVENLABS_VOICE_ID = '';
    const { call, results } = await ask(7102, 'дякую');
    expect(call.params.is_personal).toBe(true);
    expect(call.params.button).toBeUndefined();
    const first = results[0];
    expect(first).toMatchObject({ type: 'article', id: `w:${code}`, title: 'dziękuję — дякую', thumbnail_url: `${ORIGIN}/icons/icon-192.png` });
    const text = first.input_message_content.message_text as string;
    expect(text).toContain(`🇵🇱 <b>dziękuję</b> [${polishCyrillic('dziękuję', 'uk')}] — дякую`);
    expect(first.input_message_content.parse_mode).toBe('HTML');
    expect(first.reply_markup.inline_keyboard[0][0]).toEqual({ text: '🦫 Вчи польську з Бобеком', url: `https://t.me/Polski_Go_Bot?start=w_${code}` });
    // За лучшим словом — его примеры (до двух), с той же кнопкой.
    const examples = results.filter((r) => String(r.id).startsWith(`e:${code}:`));
    expect(examples.length).toBe(Math.min(2, dziekuje.examples?.length ?? 0));
    expect(results.length).toBeLessThanOrEqual(10);
  });

  it('звук готов в библиотеке — аудио по ссылке /api/audio/<отпечаток>/<id>.mp3 с подписью и кнопкой', async () => {
    const { env } = await getEnv();
    env.ELEVENLABS_VOICE_ID = VOICE;
    const unit = audioId(audioNorm('dziękuję'));
    await db
      .insert(audioAssets)
      .values({ key: `${unit}:${VOICE}`, unitId: unit, text: 'dziękuję', voiceId: VOICE, modelId: 'm', settings: '{}', version: 'v1', objectKey: 'k', status: 'ready' })
      .onConflictDoNothing();
    const { results } = await ask(7103, 'dziekuje');
    const first = results[0];
    expect(first).toMatchObject({
      type: 'audio', id: `w:${code}`, title: 'dziękuję — дякую', parse_mode: 'HTML',
      audio_url: `${ORIGIN}/api/audio/${libraryFingerprint(VOICE)}/${unit}.mp3`,
    });
    expect(first.performer).toContain(polishCyrillic('dziękuję', 'uk'));
    expect(first.caption).toContain('<b>dziękuję</b>');
    // Для остальных звука нет — они текстовые.
    expect(results.slice(1).every((r) => r.type === 'article' || r.type === 'audio')).toBe(true);
    env.ELEVENLABS_VOICE_ID = '';
  });

  it('русский интерфейс — русский перевод, русская кнопка и прочтение', async () => {
    const { results } = await ask(7104, 'спасибо', 'ru');
    expect(results[0].title).toBe('dziękuję — спасибо');
    expect(results[0].input_message_content.message_text).toContain(`[${polishCyrillic('dziękuję', 'ru')}]`);
    expect(results[0].reply_markup.inline_keyboard[0][0].text).toBe('🦫 Учи польский с Бобеком');
  });

  it('ничего не нашлось — пустой список и кнопка «Не знайшов — спитай Бобека» в бота', async () => {
    const { call, results } = await ask(7105, 'qqzzxx');
    expect(results).toEqual([]);
    expect(call.params.button).toEqual({ text: 'Не знайшов «qqzzxx» — спитай Бобека', start_parameter: 'inline' });
  });

  it('пустой запрос — нужные фразы и кнопка в бота; в счётчик не идёт', async () => {
    const day = warsawDay(new Date());
    const before = (await db.select().from(botInlineStats).where(and(eq(botInlineStats.day, day), eq(botInlineStats.kind, 'query'))))[0]?.n ?? 0;
    const { call, results } = await ask(7106, '');
    expect(results[0].title).toBe('dziękuję — дякую');
    expect(call.params.button.start_parameter).toBe('inline');
    const after = (await db.select().from(botInlineStats).where(and(eq(botInlineStats.day, day), eq(botInlineStats.kind, 'query'))))[0]?.n ?? 0;
    expect(after).toBe(before);
  });
});

describe('отправленная карточка и переход по ней', () => {
  it('chosen_inline_result считает слово один раз (повтор update_id не считается)', async () => {
    fakeTelegram();
    const u = { update_id: ++upd, chosen_inline_result: { result_id: `e:${code}:0`, from: { id: 7107 }, query: 'дякую' } };
    await hook(u);
    await hook(u);
    await hook({ update_id: ++upd, chosen_inline_result: { result_id: 'w:nonexistent', from: { id: 7107 }, query: 'x' } });
    const rows = await db.select().from(botInlineStats).where(and(eq(botInlineStats.kind, 'pick'), eq(botInlineStats.word, code)));
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(1);
    const sum = await inlineSummary(new Date());
    expect(sum.picks).toBe(1);
    expect(sum.top).toEqual([{ pl: 'dziękuję', n: 1 }]);
    expect(sum.queries).toBeGreaterThan(0);
    expect(sum.enabled).toBe(true);
  });

  it('/start w_<код> новичку: приветствие называет слово; источник — inline (канал Telegram), в приложение — startapp=inline', async () => {
    const calls = fakeTelegram();
    const id = 7108;
    await hook({ update_id: ++upd, message: { message_id: upd, chat: { id, type: 'private' }, from: { id, first_name: 'Оля', language_code: 'uk' }, text: `/start w_${code}` } });
    const card = calls.find((c: TgCall) => c.method === 'sendPhoto')!;
    expect(String(card.params.caption)).toContain(`📩 Тобі надіслали слово <b>dziękuję</b> — дякую. Тут таких понад ${Math.floor(VOCAB.length / 100) * 100}, більшість — з озвучкою.`);
    const urls = (card.params.reply_markup.inline_keyboard as { web_app?: { url: string } }[][]).flat().flatMap((b) => b.web_app?.url ?? []);
    expect(urls.some((u) => u.includes('startapp=inline'))).toBe(true);
    const src = await db.select().from(userSources).where(eq(userSources.telegramId, id));
    expect(src[0]?.param).toBe('inline');
  });
});
