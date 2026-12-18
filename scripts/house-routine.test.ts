// node --import tsx scripts/house-routine.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advance,
  activities,
  needsAt,
  validLife,
  travelMs,
  walkMs,
  type Life,
  type World,
} from '../apps/web/src/lib/routine';
import { route } from '../apps/web/src/lib/room/path';
import { pose, handling } from '../apps/web/src/lib/room/motion';
import { objects, objectAt } from '../apps/web/src/lib/room/objects';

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
  const end = time(20, 18);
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
      assert.ok(life.end > life.start + travelMs(life));
      const next = advance(life.end, world, 2, life);
      assert.notEqual(next.scene, life.scene);
      assert.equal(next.from, life.scene);
      life = next;
    }
    return tasks;
  }
  assert.deepEqual(observe(home), new Set(activities.filter((s) => !['water', 'lounge', 'plan'].includes(s))));
  assert.deepEqual(observe({ ...home, items: ['plant', 'sofa', 'map-wall'] }), new Set(activities));
  assert.ok(!observe({ ...home, home: 'housing-opole' }).has('work'));
  assert.ok(!observe({ ...home, goalDone: true }).has('work'));
  assert.ok(!observe({ ...home, winter: false }).has('tree'));
});
test('Walking paths start where the last activity ended and stay in the room', () => {
  for (const from of activities)
    for (const scene of activities) {
      const life: Life = { ...initial, scene, from, travel: route(from, scene, initial.needs.energy).duration };
      const origin = pose({ ...life, scene: from }, life.start + travelMs(life));
      const start = pose(life, life.start);
      assert.equal(origin.x, start.x);
      assert.equal(origin.y, start.y);
      for (let i = 0; i <= 24; i++) {
        const p = pose(life, life.start + (i * travelMs(life)) / 24);
        assert.ok(p.x > 80 && p.x < 420 && p.y > 220 && p.y < 480);
      }
      const last = pose(life, life.start + travelMs(life));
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

test('Pickup reaches the object before lifting it and puts it down before departure', () => {
  const arrive = initial.start + travelMs(initial);
  assert.deepEqual(handling(initial, arrive), { reach: 0, hold: 0, bend: 0 });
  assert.deepEqual(handling(initial, arrive + 310), { reach: 1, hold: 0, bend: 1 });
  assert.deepEqual(handling(initial, arrive + 900), { reach: 1, hold: 1, bend: 0 });
  for (let ms = 0; ms <= 900; ms += 10) {
    const pose = handling(initial, arrive + ms);
    assert.deepEqual(pose, handling(initial, initial.end - ms));
    assert.ok(pose.hold <= pose.reach && pose.bend >= 0);
  }
});

test('Bobek takes fewer steps when the destination is nearby', () => {
  const end = initial.start + travelMs(initial);
  const nearby = pose({ ...initial, from: 'tea', scene: 'meal' }, end);
  const across = pose({ ...initial, from: 'work', scene: 'sleep' }, end);
  assert.ok(nearby.stride < across.stride);
  assert.equal(nearby.walk, 0);
  assert.equal(across.walk, 0);
});

test('Object names follow visible props, including seasonal decorations and player occlusion', () => {
  const time = initial.start + travelMs(initial) + 1500;
  const sleep: Life = { ...initial, from: 'sleep', scene: 'sleep' };
  const work: Life = { ...initial, from: 'work', scene: 'work' };
  for (const obj of objects) {
    const match = [sleep, work].some(
      (life) =>
        objectAt(obj.x, obj.y, { ...life, items: 'needs' in obj ? [obj.needs] : [] }, time, true)?.pl === obj.pl,
    );
    assert.ok(match, obj.pl);
    for (const lang of ['ru', 'uk', 'en'] as const) assert.ok(obj[lang].length);
  }
  assert.equal(objectAt(55, 338, work, time, false)?.pl, 'łóżko');
  assert.equal(objectAt(100, 246, sleep, time, true), undefined);
  assert.equal(objectAt(266, 135, { ...work, scene: 'window' }, time, true), undefined);
  assert.equal(objectAt(420, 334, { ...work, scene: 'tea' }, time, true), undefined);
});

test('Every stride has a fixed ground contact on every route, in both directions', () => {
  for (const from of ['door', ...activities] as const)
    for (const scene of activities) {
      const travel = route(from, scene, initial.needs.energy).duration;
      const life = { ...initial, from, scene, travel };
      let prev = pose(life, life.start);
      for (let dt = 4; dt < travel; dt += 4) {
        const frame = pose(life, life.start + dt);
        assert.ok(frame.left.lift === 0 || frame.right.lift === 0);
        for (const paw of ['left', 'right'] as const) {
          const a = prev[paw],
            b = frame[paw];
          if (a.lift === 0 && b.lift === 0) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
        }
        prev = frame;
      }
    }
  assert.ok(route('tea', 'meal', 80).duration < route('window', 'meal', 80).duration);
  assert.ok(route('tree', 'work', 90).duration < route('tree', 'work', 25).duration);
  assert.equal(travelMs({ ...initial, travel: undefined }), walkMs);
  assert.equal(validLife({ ...initial, travel: 0 }), false);
});

test('Local time, meal memory, screen breaks and quiet hours survive multiple days', () => {
  let life = advance(time(6), home, 1988);
  for (const d of [0, 24, 48]) {
    const meals = [];
    while (life.start < time(22 + d)) {
      if (life.scene === 'meal') meals.push(life.motive);
      const h = new Date(life.start).getHours();
      if (life.scene === 'work') assert.ok(h >= 9 && h < 18);
      if (h >= 21) assert.ok(['read', 'window', 'tea'].includes(life.scene));
      life = advance(life.end, home, 1988, life);
    }
    assert.deepEqual(meals, ['breakfast', 'lunch', 'dinner']);
    assert.equal(life.motive, 'bedtime');
    assert.equal(life.start, time(22 + d));
    assert.equal(life.end, time(30 + d));
    life = advance(life.end, home, 1988, life);
    assert.equal(life.motive, 'wake');
  }
  assert.equal(advance(time(22), home, 0).scene, 'sleep');
  assert.equal(initial.scene, 'work');
  assert.equal(advance(initial.end, home, 0, initial).motive, 'stretch');
  const busy = { ...initial, finished: { sport: initial.start } };
  assert.equal(advance(initial.end, home, 0, busy).motive, 'break');
  const bored = { ...initial, scene: 'read' as const, needs: { energy: 65, joy: 25, fullness: 74 } };
  assert.equal(advance(bored.end, home, 0, bored).scene, 'game');
});

test('New furniture changes decisions and removing an item ends its activity', () => {
  const room = { ...home, home: 'housing-opole', items: ['plant', 'sofa', 'desk', 'map-wall'] };
  const first = advance(time(10), room, 18);
  assert.equal(first.scene, 'water');
  const plain = { ...room, items: [] };
  const removed = advance(first.start + 5000, plain, 18, first);
  assert.equal(removed.from, 'water');
  assert.notEqual(removed.scene, 'water');
  const desk = { ...room, items: ['desk'] };
  assert.equal(advance(time(10), desk, 18).scene, 'work');
  let life = first;
  const watered: number[] = [];
  const actions = new Set<string>();
  while (life.start < time(22)) {
    actions.add(life.scene);
    if (life.scene === 'water') watered.push(life.start);
    life = advance(life.end, room, 18, life);
  }
  assert.equal(watered.length, 2);
  assert.ok(watered[1] - watered[0] >= 8 * 3600000);
  assert.ok(actions.has('lounge') && actions.has('plan'));
  const sleeping = advance(time(22), room, 1);
  assert.ok(needsAt({ ...sleeping, items: ['bed-cozy'] }, time(23)).energy > needsAt(sleeping, time(23)).energy);
});

test('A sofa changes the route to bed, including the return journey', () => {
  const direct = route('tree', 'sleep', 80);
  const around = route('tree', 'sleep', 80, true);
  const back = route('sleep', 'tree', 80, true);
  assert.ok(around.duration > direct.duration);
  for (let i = 0; i <= 100; i++) {
    const [x, y] = around.point(i / 100),
      [bx, by] = back.point(1 - i / 100);
    assert.ok(Math.hypot(x - bx, y - by) < 1e-6);
    if (y > 305 && y < 370) assert.ok(x > 265);
  }
  const life = {
    ...initial,
    from: 'tree' as const,
    scene: 'sleep' as const,
    travel: around.duration,
    aroundSofa: true,
  };
  let prev = pose(life, life.start);
  for (let dt = 4; dt < around.duration; dt += 4) {
    const p = pose(life, life.start + dt);
    for (const paw of ['left', 'right'] as const) {
      const a = prev[paw],
        b = p[paw];
      if (a.lift === 0 && b.lift === 0) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
    }
    prev = p;
  }
});
