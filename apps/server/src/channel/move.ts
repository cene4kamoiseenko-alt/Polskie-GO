/**
 * Перенос поста канала на другое время (просьба владельца 26.12: не успел одобрить — тест пропадал совсем).
 * Перенести можно пост, который ждёт решения или одобрен, и не вышедший (missed). Выбрать новое время — значит одобрить:
 * пост выйдет в этот момент, даже если это другой день; его место в плане и посты других дней не меняются.
 */
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import { channelPosts } from '../db/schema';
import { addDays, warsawDay } from '../bot/daily/state';
import { TAKEN, type ChannelRow } from './plan';
import { slotAt } from './state';

/** Перенести можно не дальше чем на две недели вперёд — столько же, на сколько составлен план. */
export const MOVE_MAX_MS = 14 * 86_400_000;
/** Новое время должно быть хотя бы через минуту: публикует минутный cron. */
export const MOVE_MIN_MS = 60_000;

/** Пост этой строки не стоит в плане на другой день и ещё не вышел: не вышедший возвращается в запас, и его могли поставить снова. */
export const itemFree: SQL = sql`NOT EXISTS (SELECT 1 FROM channel_posts AS other WHERE other.item_id = ${channelPosts.itemId} AND (other.day <> ${channelPosts.day} OR other.slot <> ${channelPosts.slot}) AND other.status IN (${sql.join(TAKEN.map((s) => sql`${s}`), sql`, `)}))`;

export type MoveResult = 'moved' | 'bad_time' | 'taken' | 'closed';

/** Перенести пост. 'taken' — этот же пост уже стоит в плане на другой день; 'closed' — он вышел, пропущен или уже уходит в канал. */
export async function moveRow(row: Pick<ChannelRow, 'day' | 'slot' | 'itemId'>, at: Date, now = new Date()): Promise<MoveResult> {
  const t = at.getTime();
  if (!Number.isFinite(t) || t < now.getTime() + MOVE_MIN_MS || t > now.getTime() + MOVE_MAX_MS) return 'bad_time';
  const same = and(eq(channelPosts.day, row.day), eq(channelPosts.slot, row.slot), eq(channelPosts.itemId, row.itemId), inArray(channelPosts.status, ['planned', 'approved', 'missed']));
  const won = await db.update(channelPosts).set({ status: 'approved', publishAt: at, remindedAt: null, error: null }).where(and(same, itemFree)).returning({ day: channelPosts.day });
  if (won.length) return 'moved';
  return (await db.select({ day: channelPosts.day }).from(channelPosts).where(same).get()) ? 'taken' : 'closed';
}

const hhmm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
/** Время «ЧЧ:ММ» по Варшаве. */
export const clock = hhmm;
const ddmm = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}`;

/** «20:00», «завтра о 11:30», «29.12 о 11:30» — по Варшаве, считая от `now`. */
export function whenLabel(at: Date, now: Date): string {
  const day = warsawDay(at);
  const today = warsawDay(now);
  if (day === today) return hhmm(at);
  return `${day === addDays(today, 1) ? 'завтра' : ddmm(day)} о ${hhmm(at)}`;
}

/** Время для кнопок: сегодня — ближайшие четыре, завтра — между обычными постами канала. */
const TODAY_TIMES = ['09:00', '11:30', '14:30', '16:00', '17:30', '18:30', '20:00', '21:00', '22:00'];
const TOMORROW_TIMES = ['11:30', '16:00', '21:00'];
/** Кнопка с временем, до которого меньше 10 минут, не показывается. */
const SOON_MS = 10 * 60_000;

/** Кнопки выбора: через час (с 8:00 до 22:30), сегодня, завтра. Момент хранится в самой кнопке — меню не стареет. */
export function moveOptions(now: Date): { at: Date; label: string }[] {
  const today = warsawDay(now);
  const tomorrow = addDays(today, 1);
  const hour = new Date(Math.ceil((now.getTime() + 3600_000) / 300_000) * 300_000);
  const out: { at: Date; label: string }[] = [];
  if (warsawDay(hour) === today && hhmm(hour) >= '08:00' && hhmm(hour) <= '22:30') out.push({ at: hour, label: `Через годину · ${hhmm(hour)}` });
  const later = TODAY_TIMES.map((t) => slotAt(today, t)).filter((at) => at.getTime() >= now.getTime() + SOON_MS && at.getTime() !== hour.getTime()).slice(0, 4);
  for (const at of later) out.push({ at, label: `Сьогодні ${hhmm(at)}` });
  for (const t of TOMORROW_TIMES) out.push({ at: slotAt(tomorrow, t), label: `Завтра ${t}` });
  return out;
}

/** Момент в данных кнопки: «202612262000» (день и время по Варшаве). */
export const moveCode = (at: Date): string => `${warsawDay(at)}${hhmm(at)}`.replace(/[-:]/g, '');
export const parseMoveCode = (code: string): Date => slotAt(`${code.slice(0, 4)}-${code.slice(4, 6)}-${code.slice(6, 8)}`, `${code.slice(8, 10)}:${code.slice(10, 12)}`);
