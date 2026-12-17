/** A local day, independent of server rewards. Always resume the same
 * time slot when returning from a lesson or waking a suspended WebView. */
export const activities = ['read', 'game', 'window', 'sport', 'meal', 'bricks', 'tea', 'tree', 'work', 'sleep'] as const;
export type Activity = typeof activities[number];
export const stepMs = 45_000;
const night: Activity[] = ['sleep'];
const breakfast: Activity[] = ['window', 'sport', 'meal', 'tea', 'read'];
const study: Activity[] = ['work', 'read', 'window', 'sport', 'bricks', 'work', 'tea'];
const lunch: Activity[] = ['meal', 'tea', 'window', 'read', 'game'];
const leisure: Activity[] = ['game', 'bricks', 'sport', 'window', 'read', 'tea'];
const evening: Activity[] = ['meal', 'bricks', 'tree', 'game', 'window', 'tea', 'read'];
const rest: Activity[] = ['tea', 'read', 'window', 'sleep'];

export function routineAt(time: number, goalDone: boolean, desk: boolean, winter: boolean): Activity {
  const d = new Date(time);
  const h = d.getHours();
  const plan = h < 6 || h >= 22 ? night : h < 9 ? breakfast : h >= 21 ? rest :
    h >= 18 ? evening : h >= 12 && h < 14 ? lunch : goalDone ? leisure : study;
  const slot = Math.floor(((h * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 / stepMs);
  const task = plan[slot % plan.length];
  if (task === 'work' && !desk) return slot % plan.length === 0 ? 'game' : 'window';
  return task === 'tree' && !winter ? 'sport' : task;
}

export function schedule(now: number, goalDone: boolean, desk: boolean, winter: boolean) {
  const current = routineAt(now, goalDone, desk, winter);
  const next = new Date(now);
  let activity: Activity;
  do {
    const hour = next.getHours();
    if (hour >= 22 || hour < 6) {
      if (hour >= 22) next.setDate(next.getDate() + 1);
      next.setHours(6, 0, 0, 0);
    } else {
      next.setTime(next.getTime() - next.getTime() % stepMs + stepMs);
    }
    activity = routineAt(next.getTime(), goalDone, desk, winter);
  } while (activity === current);
  return { current, nextAt: next.getTime(), next: activity };
}
