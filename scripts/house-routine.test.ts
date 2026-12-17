// node --import tsx --test scripts/house-routine.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { activities, routineAt, schedule, stepMs } from '../apps/web/src/lib/routine';

const time = (hour: number, minute = 0, second = 0) => new Date(2026, 11, 12, hour, minute, second).getTime();

test('Bobek sleeps until 06:00, even across a day change', () => {
  for (const hour of [22, 23, 0, 5]) {
    const plan = schedule(time(hour, 59, 59), false, false, true);
    assert.equal(plan.current, 'sleep');
    assert.equal(plan.nextAt, time(hour >= 22 ? 30 : 6));
    assert.equal(plan.next, 'window');
  }
  assert.equal(schedule(time(21, 59, 59), true, true, true).nextAt, time(30));
});

test('Daily goal, desk and winter scenery influence the available activities', () => {
  function day(goal: boolean, desk: boolean, winter: boolean) {
    const seen = new Set<string>();
    for (let t = time(0); t < time(24); t += stepMs) seen.add(routineAt(t, goal, desk, winter));
    return seen;
  }
  assert.deepEqual(day(false, true, true), new Set(activities));
  assert.ok(!day(false, false, true).has('work'));
  assert.ok(!day(true, true, true).has('work'));
  assert.ok(!day(true, true, false).has('tree'));
  assert.notEqual(routineAt(time(9), true, true, true), routineAt(time(9), false, true, true));
});

test('Next activity matches the clock after suspension, with no duplicate steps', () => {
  for (const desk of [true, false]) {
    for (let t = time(0); t < time(24); t += 31_000) {
      const plan = schedule(t, false, desk, true);
      assert.ok(plan.nextAt > t);
      assert.notEqual(plan.current, plan.next);
      assert.equal(plan.current, routineAt(plan.nextAt - 1, false, desk, true));
      assert.equal(plan.next, routineAt(plan.nextAt, false, desk, true));
    }
  }
});
