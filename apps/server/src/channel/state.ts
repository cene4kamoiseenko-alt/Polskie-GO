/**
 * Настройки автопостинга канала (app_state «channel») и код привязки владельца (app_state «channel_link»).
 * По умолчанию автопостинг выключен; без привязанного Telegram владельца предпросмотр не уходит и ничего не публикуется.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { appState, CHANNEL_SLOTS } from '../db/schema';
import { zonedTime } from '../bot/daily/state';

export type ChannelSlot = (typeof CHANNEL_SLOTS)[number];
export { CHANNEL_SLOTS };

/** План дописывается на 14 дней вперёд. */
export const CHANNEL_PLAN_DAYS = 14;
/** Напоминание о неодобренном посте — за час до его времени. */
export const REMIND_BEFORE_MS = 3600_000;
/** Опоздавший тик (cron пропустил минуту) ещё публикует одобренный пост в течение часа после его времени. */
export const PUBLISH_GRACE_MS = 3600_000;
/** Код привязки Telegram владельца живёт 10 минут. */
export const LINK_TTL_MS = 10 * 60_000;

export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type ChannelSettings = {
  enabled: boolean;
  /** Предпросмотр владельцу в личку бота. */
  preview: string;
  times: Record<ChannelSlot, string>;
  ownerTelegramId: number | null;
  ownerName: string | null;
  /** Последняя ошибка Telegram при публикации (например, 403 — бот не администратор канала). */
  botError: string | null;
  botErrorAt: number | null;
};

export const DEFAULT_CHANNEL: ChannelSettings = {
  enabled: false,
  preview: '08:30',
  times: { test1: '10:00', post: '13:00', test2: '19:00' },
  ownerTelegramId: null,
  ownerName: null,
  botError: null,
  botErrorAt: null,
};

const KEY = 'channel';
const LINK_KEY = 'channel_link';

async function readKey<T>(key: string): Promise<T | null> {
  const row = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, key)).get();
  return (row?.value as T | undefined) ?? null;
}

async function writeKey(key: string, value: Record<string, unknown>) {
  await db.insert(appState).values({ key, value }).onConflictDoUpdate({ target: appState.key, set: { value, updatedAt: new Date() } });
}

const time = (v: unknown, fallback: string) => (typeof v === 'string' && TIME_RE.test(v) ? v : fallback);

export async function readChannelSettings(): Promise<ChannelSettings> {
  const v = await readKey<Partial<ChannelSettings>>(KEY);
  const times = (v?.times ?? {}) as Partial<Record<ChannelSlot, string>>;
  return {
    enabled: v?.enabled === true,
    preview: time(v?.preview, DEFAULT_CHANNEL.preview),
    times: { test1: time(times.test1, DEFAULT_CHANNEL.times.test1), post: time(times.post, DEFAULT_CHANNEL.times.post), test2: time(times.test2, DEFAULT_CHANNEL.times.test2) },
    ownerTelegramId: typeof v?.ownerTelegramId === 'number' ? v.ownerTelegramId : null,
    ownerName: typeof v?.ownerName === 'string' ? v.ownerName : null,
    botError: typeof v?.botError === 'string' ? v.botError : null,
    botErrorAt: typeof v?.botErrorAt === 'number' ? v.botErrorAt : null,
  };
}

export async function writeChannelSettings(patch: Partial<ChannelSettings>): Promise<ChannelSettings> {
  const cur = await readChannelSettings();
  const next: ChannelSettings = { ...cur, ...patch, times: { ...cur.times, ...(patch.times ?? {}) } };
  await writeKey(KEY, next);
  return next;
}

/** Время по порядку: предпросмотр раньше первого слота, слоты — test1 < post < test2. */
export function validTimes(preview: string, times: Record<ChannelSlot, string>): boolean {
  if (![preview, ...CHANNEL_SLOTS.map((s) => times[s])].every((t) => TIME_RE.test(t))) return false;
  return preview < times.test1 && times.test1 < times.post && times.post < times.test2;
}

/** Момент слота (или предпросмотра) в этот день по Варшаве — с учётом летнего и зимнего времени. */
export const slotAt = (day: string, hhmm: string): Date => zonedTime(day, hhmm);

/** Когда выйдет пост: перенесённый — в выбранный момент, остальные — во время своего слота. */
export const rowAt = (row: { day: string; slot: ChannelSlot; publishAt: Date | null }, s: Pick<ChannelSettings, 'times'>): Date => row.publishAt ?? slotAt(row.day, s.times[row.slot]);

/** Новый одноразовый код привязки: 6 цифр на 10 минут. Прежний код перестаёт действовать. */
export async function createLinkCode(now = new Date()): Promise<{ code: string; expiresAt: number }> {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  const code = String(n).padStart(6, '0');
  const expiresAt = now.getTime() + LINK_TTL_MS;
  await writeKey(LINK_KEY, { code, expiresAt });
  return { code, expiresAt };
}

/**
 * Попыток на один код (аудит 2026-12, docs/SECURITY_AUDIT_2026-12.md): код — 6 цифр, а его владелец решает, что уходит в канал.
 * Без предела код перебирали бы сообщениями «/kanal …» все 10 минут его жизни; после 5 неверных попыток он сгорает.
 */
export const LINK_MAX_ATTEMPTS = 5;

/** Код верный и не просрочен — владелец привязан, код больше не действует. */
export async function consumeLinkCode(code: string, telegramId: number, name: string | null, now = new Date()): Promise<boolean> {
  // Каждая попытка — один условный UPDATE: счётчик растёт, а код отдаётся на сверку, только пока он не просрочен и попыток было
  // меньше предела. D1 выполняет UPDATE по одному, поэтому одновременные сообщения предел не обходят.
  const attempts = sql`coalesce(json_extract(${appState.value}, '$.attempts'), 0)`;
  const [row] = await db
    .update(appState)
    .set({ value: sql`json_set(${appState.value}, '$.attempts', ${attempts} + 1)` as unknown as Record<string, unknown>, updatedAt: now })
    .where(
      and(
        eq(appState.key, LINK_KEY),
        sql`json_extract(${appState.value}, '$.code') IS NOT NULL`,
        sql`json_extract(${appState.value}, '$.expiresAt') > ${now.getTime()}`,
        sql`${attempts} < ${LINK_MAX_ATTEMPTS}`,
      ),
    )
    .returning({ code: sql<string>`json_extract(${appState.value}, '$.code')` });
  if (!row || row.code !== code.trim()) return false;
  await writeKey(LINK_KEY, {});
  await writeChannelSettings({ ownerTelegramId: telegramId, ownerName: name });
  return true;
}
