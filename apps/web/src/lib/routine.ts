export const activities = ['read', 'game', 'window', 'sport', 'meal', 'bricks', 'tea', 'tree', 'work', 'sleep'] as const;
export type Activity = (typeof activities)[number];
export type Needs = { energy: number; fullness: number; joy: number };
export type World = { home: string; goalDone: boolean; winter: boolean };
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
};
export const walkMs = 2400;
const clamp = (v: number) => Math.min(100, Math.max(0, v));
const changes: Record<Activity, [number, number, number]> = {
  read: [6, -7, 9],
  game: [-10, -9, 29],
  window: [12, -5, 6],
  sport: [-19, -15, 14],
  meal: [4, 60, 3],
  bricks: [-7, -9, 24],
  tea: [17, 12, 4],
  tree: [-6, -8, 18],
  work: [-14, -11, -16],
  sleep: [62, -7, 4],
};

export function needsAt(life: Life, time: number): Needs {
  const part = Math.max(0, Math.min(1, (time - life.start - walkMs) / Math.max(1, life.end - life.start - walkMs)));
  const [e, f, j] = changes[life.scene];
  return {
    energy: clamp(life.needs.energy + e * part),
    fullness: clamp(life.needs.fullness + f * part),
    joy: clamp(life.needs.joy + j * part),
  };
}
const night = (hour: number) => hour >= 22 || hour < 6;
function nextHour(time: number, hour: number) {
  const d = new Date(time);
  if (d.getHours() >= hour) d.setDate(d.getDate() + 1);
  return d.setHours(hour, 0, 0, 0);
}

// Make a decision when the previous task finishes. The saved random seed keeps
// the home card and the full room in sync without needing a background timer.
function decide(start: number, world: World, needs: Needs, seed: number, previous?: Life): Life {
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const last = previous?.scene;
  let castles = previous?.castles;
  // A finished model stays in the home where it was built, including after a move.
  if (previous?.scene === 'bricks' && previous.end <= start && previous.end - previous.start >= walkMs + 9000) {
    const level = castles?.[previous.home] ?? 0;
    castles = { ...castles, [previous.home]: Math.min(3, level + 1) };
  }
  const recent = previous ? [previous.scene, ...previous.recent].slice(0, 4) : [];
  const hour = new Date(start).getHours();
  const morning = hour < 10;
  const dinner = [7, 8, 12, 13, 18, 19].includes(hour);
  const study = !world.goalDone && hour >= 9 && hour < 18;
  const hungry = needs.fullness < 27 || (dinner && needs.fullness < 50);
  const tired = needs.energy < 24;
  const bored = needs.joy < 43;
  const seated = last === 'work' || last === 'game' || last === 'read';
  const weights: Record<Activity, number> = {
    read: study || hour >= 20 ? 5 : 2,
    game: bored ? 10 : world.goalDone || hour >= 17 ? 5 : 2,
    window: seated || last === 'sleep' ? 6 : 2,
    sport: needs.energy < 42 ? 0 : morning || seated ? 6 : 2,
    meal: needs.fullness < 60 && dinner ? 4 : 0,
    bricks: bored ? 9 : 3,
    tea: needs.energy < 60 || last === 'meal' ? 5 : 1,
    tree: world.winter ? (hour >= 17 ? 6 : 3) : 0,
    work: world.home !== 'housing-opole' && study ? 7 : 0,
    sleep: 0,
  };
  let scene: Activity;
  if (night(hour)) scene = 'sleep';
  else if (hungry) scene = 'meal';
  else if (tired) scene = 'sleep';
  else {
    for (const [i, task] of recent.entries()) weights[task] *= [0, 0.02, 0.15, 0.4][i];
    let ticket = random() * activities.reduce((sum, task) => sum + weights[task], 0);
    scene = activities.find((task) => (ticket -= weights[task]) < 0) ?? 'window';
  }
  const seconds = scene === 'sleep' ? 26 : scene === 'window' ? 8 : scene === 'tea' ? 10 : 13;
  let end = start + walkMs + (seconds + Math.floor(random() * 6)) * 1000;
  if (night(hour)) end = nextHour(start, 6);
  else if (end > nextHour(start, 22) - walkMs) end = nextHour(start, 22);
  return {
    start,
    end,
    scene,
    seed,
    needs,
    home: world.home,
    recent,
    castles,
    from: previous?.home === world.home ? previous.scene : 'door',
  };
}

export function validLife(value: unknown): value is Life {
  const v = value as Life | null;
  return (
    !!v &&
    activities.includes(v.scene) &&
    (v.from === 'door' || activities.includes(v.from)) &&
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
  // Bound catch-up after a long absence. Never replay hours of animation on resume.
  if (!previous || previous.start > now || now - previous.end > 1800_000) {
    const hour = new Date(now).getHours();
    const start = night(hour) ? now - walkMs : now;
    const fresh = decide(start, world, { energy: hour < 12 ? 84 : 62, fullness: 58, joy: 57 }, previous?.seed ?? seed, previous);
    return { ...fresh, from: 'door' };
  }
  let life = previous;
  while (life.end <= now) life = decide(life.end, world, needsAt(life, life.end), life.seed, life);
  if (
    life.home !== world.home ||
    (!world.winter && life.scene === 'tree') ||
    (life.scene === 'work' && world.goalDone) ||
    (night(new Date(now).getHours()) && life.scene !== 'sleep')
  ) {
    return decide(now, world, needsAt(life, now), life.seed, life);
  }
  return life;
}
