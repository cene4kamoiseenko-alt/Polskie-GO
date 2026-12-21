/**
 * Карточки бота: включены ли (app_state, ключ `engage`). По умолчанию выключены — владелец включает их в админке после просмотра
 * (docs/specs/2026-11-24-engagement-design.md, раздел 8).
 * `channel` — разовое приглашение в канал с уроками (2026-12-14, docs/CHANNEL_MISSION_RU.md): владелец попросил его сам, поэтому
 * включено по умолчанию и не зависит от остальных карточек; выключается в админке.
 * `lesson` — разговор прямо в чате вместо приветствия новичка (2026-12-21, docs/CHAT_LESSON_RU.md): тоже включён по умолчанию.
 */
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { appState } from '../../db/schema';

const KEY = 'engage';
export type EngageState = { enabled: boolean; channel: boolean; lesson: boolean };

export async function readEngageState(): Promise<EngageState> {
  const row = await db.select({ value: appState.value }).from(appState).where(eq(appState.key, KEY)).get();
  const v = row?.value as Partial<EngageState> | undefined;
  return { enabled: v?.enabled === true, channel: v?.channel !== false, lesson: v?.lesson !== false };
}

export async function writeEngageState(patch: Partial<EngageState>): Promise<EngageState> {
  const next = { ...(await readEngageState()), ...patch };
  await db.insert(appState).values({ key: KEY, value: next }).onConflictDoUpdate({ target: appState.key, set: { value: next, updatedAt: new Date() } });
  return next;
}
