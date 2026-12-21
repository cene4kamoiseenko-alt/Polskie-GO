/** Все сценки разговора в чате по порядку: от «с нуля» до B1. */
import { SCENES_A1 } from './scenes/a1';
import { SCENES_A2 } from './scenes/a2';
import { SCENES_B1 } from './scenes/b1';
import { LESSON_LEVELS, type LessonLevel, type LessonMove, type LessonScene } from './types';

export const LESSON_SCENES: LessonScene[] = [...SCENES_A1, ...SCENES_A2, ...SCENES_B1];
export const SCENE_BY_ID = new Map(LESSON_SCENES.map((s) => [s.id, s]));
export const LESSON_MOVES: LessonMove[] = LESSON_SCENES.flatMap((s) => s.moves);

/**
 * Следующая сценка: сначала непройденные своего уровня, потом уровня выше, потом любые непройденные. `perfect` — прошлый разговор без
 * ошибок: сразу уровень выше. Всё пройдено — null (дальше только приложение).
 */
export function nextScene(level: LessonLevel, done: ReadonlySet<string>, perfect = false): LessonScene | null {
  const at = LESSON_LEVELS.indexOf(level);
  const up = LESSON_LEVELS.slice(at + 1);
  const order = perfect && up.length ? [...up, level, ...LESSON_LEVELS.slice(0, at)] : [level, ...up, ...LESSON_LEVELS.slice(0, at)];
  for (const lv of order) {
    const free = LESSON_SCENES.find((s) => s.level === lv && !done.has(s.id));
    if (free) return free;
  }
  return null;
}
