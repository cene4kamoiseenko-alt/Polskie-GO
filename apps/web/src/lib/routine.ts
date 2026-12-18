import { route } from './room/path';
export const activities = [
  'read',
  'game',
  'window',
  'sport',
  'meal',
  'bricks',
  'tea',
  'tree',
  'work',
  'sleep',
  'water',
  'lounge',
  'plan',
] as const;
export type Activity = (typeof activities)[number];
export type Needs = { energy: number; fullness: number; joy: number };
export type World = { items?: readonly string[]; home: string; goalDone: boolean; winter: boolean };
export type Motive =
  | 'water'
  | 'lounge'
  | 'plan'
  | 'bedtime'
  | 'wake'
  | 'hungry'
  | 'breakfast'
  | 'lunch'
  | 'dinner'
  | 'tired'
  | 'stretch'
  | 'focus'
  | 'break'
  | 'fun'
  | 'build'
  | 'decorate'
  | 'quiet'
  | 'sip'
  | 'freshAir'
  | 'story'
  | 'nap'
  | 'reward';
export type Life = {
  from: Activity | 'door';
  scene: Activity;
  start: number;
  end: number;
  needs: Needs;
  seed: number;
  recent: Activity[];
  castles?: Record<string, number>;
  home: string;
  // Optional for saved rooms created before daily habits were introduced.
  travel?: number;
  aroundSofa?: boolean;
  motive?: Motive;
  items?: readonly string[];
  finished?: Partial<Record<Activity, number>>;
};
// The old saved format used the same transit time for every destination.
export const walkMs = 2400;
export const travelMs = (life: Life) => life.travel ?? walkMs;
const minute = 60_000,
  hourMs = 60 * minute;
const clamp = (v: number) => Math.min(100, Math.max(0, v));
const night = (hour: number) => hour >= 22 || hour < 6;
function nextHour(time: number, hour: number) {
  const d = new Date(time);
  if (d.getHours() >= hour) d.setDate(d.getDate() + 1);
  return d.setHours(hour, 0, 0, 0);
}

// Hunger and fatigue follow elapsed time, not the number of animation loops.
// A snack, a nap and a completed game give additional one-off benefits.
const rates: Record<Activity, [number, number, number]> = {
  read: [-3, -10, 2],
  game: [-12, -12, 24],
  window: [3, -10, 5],
  sport: [-40, -19, 18],
  meal: [0, 0, 9],
  bricks: [-7, -11, 15],
  tea: [5, -9, 5],
  tree: [-9, -11, 12],
  work: [-15, -12, -25],
  sleep: [11, -2, 4],
  water: [-4, -10, 12],
  lounge: [18, -9, 10],
  plan: [-4, -10, 9],
};
export function needsAt(life: Life, time: number): Needs {
  const { scene, needs } = life;
  const duration = Math.max(1, life.end - life.start - travelMs(life));
  const elapsed = Math.max(0, Math.min(duration, time - life.start - travelMs(life)));
  const progress = elapsed / duration;
  const hours = elapsed / hourMs;
  const [e, f, j] = rates[scene];
  const comfort = scene === 'sleep' && life.items?.includes('bed-cozy') ? 1.25 : 1;
  const nap = scene === 'sleep' && !night(new Date(life.start).getHours());
  return {
    energy: clamp(
      needs.energy +
        e * hours * comfort +
        progress * (nap ? 34 * comfort : scene === 'meal' ? 3 : scene === 'sport' ? -1 : 0),
    ),
    fullness: clamp(needs.fullness + f * hours + (scene === 'meal' ? progress * (96 - needs.fullness) : 0)),
    joy: clamp(needs.joy + j * hours + progress * (scene === 'game' ? 1.5 : scene === 'work' ? -0.5 : 0)),
  };
}

type Decision = { scene: Activity; motive: Motive };
function choose(
  start: number,
  world: World,
  needs: Needs,
  recent: Activity[],
  finished: Life['finished'],
  variation: number,
): Decision {
  const date = new Date(start);
  const h = date.getHours();
  const last = recent[0];
  const since = (scene: Activity) => (start - (finished?.[scene] ?? -Infinity)) / minute;
  const decision = (scene: Activity, motive: Motive) => ({ scene, motive });
  if (night(h)) return decision('sleep', 'bedtime');
  if (needs.fullness < 27) return decision('meal', 'hungry');
  if (needs.energy < 30 && h < 21 && last !== 'sleep') return decision('sleep', 'tired');
  const meal = h >= 7 && h < 9 ? 'breakfast' : h >= 12 && h < 14 ? 'lunch' : h >= 18 && h < 20 ? 'dinner' : undefined;
  if (meal && since('meal') >= 180 && needs.fullness < 79) return decision('meal', meal);
  if (last === 'meal') return decision('tea', 'sip');
  if (last === 'sleep' || (!last && h === 6)) return decision('window', 'wake');
  const has = (slug: string) => world.items?.includes(slug);
  if (has('plant') && h >= 6 && h < 20 && since('water') > 8 * 60 && last !== 'water')
    return decision('water', 'water');
  if (last === 'sport') return decision('tea', 'sip');
  if (h === 14 && since('sleep') > 180 && needs.energy < 74) return decision('sleep', 'nap');
  const morning = h < 10;
  const study = h >= 9 && h < 18 && !world.goalDone;
  const evening = h >= 20;
  const quiet = h >= 21;
  const screen = last === 'work' || last === 'game';
  const fit = needs.energy > 44 && needs.fullness > 34 && !evening;
  if (has('sofa') && last !== 'lounge' && since('lounge') > 16 && (needs.energy < 46 || (screen && !fit)))
    return decision('lounge', 'lounge');
  if (screen && fit && since('sport') > 22) return decision('sport', 'stretch');
  if (screen && since('window') > 2) return decision('window', 'break');
  if (morning && fit && since('sport') > 42) return decision('sport', 'stretch');
  if (quiet && last !== 'read' && since('read') > 1) return decision('read', 'quiet');
  if (needs.joy < 37 && !quiet && h >= 9 && last !== 'game' && since('game') > 4) return decision('game', 'fun');

  // Rank allowed activities by current purpose, time since completion and
  // context. A small deterministic preference breaks close scores only.
  const options: [Activity, Motive, number, number][] = [
    ['window', 'freshAir', last === 'read' ? 7 : 4, 1.5],
    ['read', quiet ? 'quiet' : study ? 'focus' : 'story', (quiet ? 13 : study ? 9 : 6) + (has('bookshelf') ? 2 : 0), 2],
  ];
  if (has('sofa') && since('lounge') > 9) options.push(['lounge', 'lounge', evening ? 12 : 5, 12]);
  if (has('map-wall') && !quiet && since('plan') > 28) options.push(['plan', 'plan', h >= 16 ? 14 : 7, 28]);
  if (since('tea') > 8) options.push(['tea', 'sip', evening || needs.energy < 40 ? 9 : 5, 4]);
  if (!quiet) {
    if (since('bricks') > 6) options.push(['bricks', 'build', h >= 14 ? 11 : 7, 3]);
    if (world.winter && since('tree') > 28) options.push(['tree', 'decorate', h >= 17 ? 8 : 3, 10]);
    if (!evening && h >= 9 && since('game') > 5)
      options.push(['game', world.goalDone ? 'reward' : 'fun', world.goalDone || h >= 17 ? 9 : 4, 5]);
    if (study && (world.home !== 'housing-opole' || has('desk')) && since('work') > 1.5)
      options.push(['work', 'focus', h < 12 ? 14 : 11, 2]);
    if (fit && since('sport') > 18) options.push(['sport', 'stretch', morning ? 9 : 4, 20]);
  }
  let best = -Infinity,
    choice: Decision = decision('window', 'freshAir');
  for (const [scene, motive, priority, interval] of options) {
    if (last === scene) continue;
    const index = recent.indexOf(scene);
    const familiarity = index < 0 ? 0 : 4 - index;
    const novelty = Math.min(1, since(scene) / interval);
    const preference = ((variation >>> (activities.indexOf(scene) * 3)) & 7) * 0.26;
    const score = priority * (0.1 + 0.9 * novelty) - familiarity + preference;
    if (score > best) {
      best = score;
      choice = decision(scene, motive);
    }
  }
  return choice;
}

// Ranges include short breaks and longer uninterrupted sessions.
const durations: Record<Activity, [number, number]> = {
  read: [46, 139],
  game: [34, 83],
  window: [14, 30],
  sport: [21, 42],
  meal: [32, 66],
  bricks: [18, 26],
  tea: [16, 34],
  tree: [15, 22],
  work: [65, 167],
  sleep: [480, 900],
  water: [10, 13],
  lounge: [28, 62],
  plan: [21, 47],
};

function decide(start: number, world: World, needs: Needs, seed: number, previous?: Life): Life {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  let castles = previous?.castles;
  let finished = previous?.finished;
  if (previous && previous.end <= start) {
    finished = { ...finished, [previous.scene]: previous.end };
    if (previous.scene === 'bricks' && previous.end - previous.start >= travelMs(previous) + 9000) {
      castles = { ...castles, [previous.home]: Math.min(3, (castles?.[previous.home] ?? 0) + 1) };
    }
  }
  const recent = previous ? [previous.scene, ...previous.recent].slice(0, 4) : [];
  const { scene, motive } = choose(start, world, needs, recent, finished, seed);
  const hour = new Date(start).getHours();
  const [min, max] = durations[scene];
  const seconds = (min + (seed % (max - min + 1))) * (hour >= 20 && scene !== 'bricks' && scene !== 'tree' ? 3 : 1);
  const from = previous?.home === world.home ? previous.scene : 'door';
  const path = route(from, scene, needs.energy, world.items?.includes('sofa'));
  const travel = path.duration;
  let end = start + travel + seconds * 1000;
  // Respect local clock boundaries even during a long activity.
  for (const boundary of [7, 9, 12, 14, 18, 20, 21]) {
    const due = nextHour(start, boundary);
    if (start + travel + 5000 < due && end > due) end = due;
  }
  if (night(hour)) end = nextHour(start, 6);
  else if (end > nextHour(start, 22) - 5000) end = nextHour(start, 22);
  return {
    start,
    end,
    scene,
    seed,
    needs,
    items: world.items,
    aroundSofa: path.detour,
    home: world.home,
    recent,
    castles,
    finished,
    motive,
    from,
    travel,
  };
}
export function validLife(value: unknown): value is Life {
  const v = value as Life | null;
  return (
    !!v &&
    activities.includes(v.scene) &&
    typeof v.home === 'string' &&
    (v.items === undefined || (Array.isArray(v.items) && v.items.every((x) => typeof x === 'string'))) &&
    (v.finished === undefined ||
      (v.finished !== null && typeof v.finished === 'object' && Object.values(v.finished).every(Number.isFinite))) &&
    (v.from === 'door' || activities.includes(v.from)) &&
    (v.travel === undefined ||
      (Number.isFinite(v.travel) && (v.travel > 0 || (v.travel === 0 && v.from === v.scene)) && v.travel < 10000)) &&
    Number.isFinite(v.start) &&
    Number.isFinite(v.end) &&
    v.end > v.start &&
    Number.isFinite(v.seed) &&
    Array.isArray(v.recent) &&
    v.recent.every((task) => activities.includes(task)) &&
    (v.castles === undefined ||
      (v.castles !== null &&
        typeof v.castles === 'object' &&
        Object.values(v.castles).every((n) => Number.isInteger(n) && n >= 1 && n <= 3))) &&
    [v.needs?.energy, v.needs?.fullness, v.needs?.joy].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
  );
}

export function advance(now: number, world: World, seed: number, previous?: Life): Life {
  let life = previous;
  // One overnight rest is enough to reconstruct a long absence. For shorter
  // absences run the same decisions as an open room, including meal times.
  if (!life || life.start > now || now - life.end > 24 * hourMs) {
    const hour = new Date(now).getHours();
    const asleep = night(hour);
    const start = now;
    const needs: Needs = {
      energy: asleep ? Math.min(98, 22 + ((hour + 2) % 24) * 10) : Math.max(31, 96 - (hour - 6) * 4),
      fullness: asleep ? 64 : hour < 9 ? 43 : hour < 12 ? 70 : hour < 14 ? 40 : hour < 18 ? 66 : hour < 20 ? 42 : 77,
      joy: 62,
    };
    const fresh = decide(start, world, needs, life?.seed ?? seed);
    fresh.castles = life?.castles;
    if (asleep || fresh.end - now < travelMs(fresh) + 1000) return { ...fresh, from: fresh.scene, travel: 0 };
    return fresh;
  }
  // Never simulate past activities in a newly purchased apartment. Keep
  // its progress separate when a saved account returns at another address.
  const moving = life.home !== world.home;
  // The contents of the room can change when returning from the shop.
  // Never simulate yesterday's activities with today's purchase.
  const beforeMove = { ...world, home: life.home, items: life.items };
  const savedCastles = life.castles;
  while (life.end <= now)
    life = decide(life.end, life.end === now && !moving ? world : beforeMove, needsAt(life, life.end), life.seed, life);
  if (moving) life = { ...life, castles: savedCastles };
  const itemsChanged = (life.items ?? []).join(',') !== (world.items ?? []).join(',');
  const absent = (slug: string) => !world.items?.includes(slug);
  const unavailable =
    (life.scene === 'water' && absent('plant')) ||
    (life.scene === 'lounge' && absent('sofa')) ||
    (life.scene === 'plan' && absent('map-wall')) ||
    (life.scene === 'work' && world.home === 'housing-opole' && absent('desk'));
  const finishedWalk = now >= life.start + travelMs(life);
  if (
    moving ||
    (unavailable && finishedWalk) ||
    (!world.winter && life.scene === 'tree') ||
    (life.scene === 'work' && world.goalDone && finishedWalk) ||
    (night(new Date(now).getHours()) && life.scene !== 'sleep')
  ) {
    return decide(now, world, needsAt(life, now), life.seed, life);
  }
  return itemsChanged ? { ...life, items: world.items } : life;
}
