// node --import tsx scripts/house-routine.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { advance, activities, needsAt, validLife, walkMs, type Life, type World } from '../apps/web/src/lib/routine';
import { pose } from '../apps/web/src/lib/room/bobek';

const time = (h: number, m = 0, s = 0) => new Date(2026, 11, 12, h, m, s).getTime();
const home: World = { home: 'housing-lodz', winter: true, goalDone: false };
const initial = advance(time(10), home, 42578);

test('After dark Bobek sleeps through midnight and wakes at 06:00', () => {
  for (const h of [22, 23, 0, 5]) {
    const life = advance(time(h, 59, 59), home, 1);
    assert.equal(life.scene, 'sleep');
    assert.equal(life.end, time(h >= 22 ? 30 : 6));
    assert.notEqual(advance(life.end, home, 1, life).scene, 'sleep');
  }
  const last = advance(time(21, 59, 59), home, 1);
  assert.equal(advance(time(22), home, 1, last).scene, 'sleep');
});
test('Food and rest take precedence over entertainment', () => {
  const hungry = { ...initial, scene: 'sport' as const, needs: { energy: 70, fullness: 23, joy: 10 } };
  const meal = advance(hungry.end, home, 1, hungry);
  assert.equal(meal.scene, 'meal');
  assert.ok(needsAt(meal, meal.end).fullness > 55);
  const tired = { ...initial, scene: 'sport' as const, needs: { energy: 30, fullness: 80, joy: 10 } };
  const nap = advance(tired.end, home, 1, tired);
  assert.equal(nap.scene, 'sleep');
  assert.ok(needsAt(nap, nap.end).energy > 60);
});
test('Returning from a lesson gives the same state as staying in the room', () => {
  let live = initial;
  const end = time(10, 18);
  while (live.end <= end) live = advance(live.end, home, 0, live);
  assert.deepEqual(live, advance(end, home, 0, JSON.parse(JSON.stringify(initial))));
  assert.ok(validLife(live));
  assert.ok(!validLife({ ...live, scene: 'unexpected' }));
  assert.ok(!validLife({ ...live, end: live.start }));
});
test('Moving carries needs over to the new apartment and resets the walking path', () => {
  const mid = initial.start + 5000;
  const moved = advance(mid, { ...home, home: 'housing-krakow' }, 1, initial);
  assert.deepEqual(moved.needs, needsAt(initial, mid));
  assert.equal(moved.from, 'door');
  assert.equal(moved.home, 'housing-krakow');
});
test('A range of activities, no consecutive repeats, no unavailable facilities', () => {
  function observe(world: World) {
    const tasks = new Set<string>();
    let life = advance(time(9), world, 2);
    while (life.start < time(18)) {
      tasks.add(life.scene);
      assert.ok(life.end > life.start + walkMs);
      const next = advance(life.end, world, 2, life);
      assert.notEqual(next.scene, life.scene);
      assert.equal(next.from, life.scene);
      life = next;
    }
    return tasks;
  }
  assert.deepEqual(observe(home), new Set(activities));
  assert.ok(!observe({ ...home, home: 'housing-opole' }).has('work'));
  assert.ok(!observe({ ...home, goalDone: true }).has('work'));
  assert.ok(!observe({ ...home, winter: false }).has('tree'));
});
test('Walking paths start where the last activity ended and stay in the room', () => {
  for (const from of activities)
    for (const scene of activities) {
      const life: Life = { ...initial, scene, from };
      const origin = pose({ ...life, scene: from }, life.start + walkMs);
      const start = pose(life, life.start);
      assert.equal(origin.x, start.x);
      assert.equal(origin.y, start.y);
      for (let i = 0; i <= 24; i++) {
        const p = pose(life, life.start + i * 100);
        assert.ok(p.x > 80 && p.x < 420 && p.y > 220 && p.y < 480);
      }
      const last = pose(life, life.start + walkMs);
      assert.equal(last.phase, 1);
      if (from !== scene) assert.ok(last.x !== origin.x || last.y !== origin.y);
    }
});

test('A complete castle stays at the address where it was built', () => {
  const build: Life = { ...initial, scene: 'bricks', end: initial.start + 18000 };
  const moved = { ...home, home: 'housing-krakow' };
  const interrupted = advance(build.start + 3000, moved, 2, build);
  assert.equal(interrupted.castles, undefined);
  const completed = advance(build.end, home, 2, build);
  assert.equal(completed.castles?.[home.home], 1);
  const fresh = advance(time(17), moved, 2, completed);
  assert.equal(fresh.castles?.[home.home], 1);
  assert.equal(fresh.castles?.[moved.home], undefined);
  assert.ok(validLife(fresh));
  assert.ok(!validLife({ ...fresh, castles: null }));
});
