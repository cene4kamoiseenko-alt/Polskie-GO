import type { Life } from '../routine';
export type Point = [number, number];
export const stations: Record<Life['from'], Point> = {
  door: [244, 446],
  read: [183, 381],
  game: [326, 370],
  window: [266, 324],
  sport: [250, 407],
  meal: [329, 427],
  bricks: [232, 418],
  tea: [328, 416],
  tree: [171, 417],
  work: [366, 333],
  sleep: [149, 278],
  water: [308, 359],
  lounge: [183, 359],
  plan: [258, 395],
};
export const unit = (v: number) => Math.min(1, Math.max(0, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (v: number) => unit(v) ** 2 * (3 - 2 * unit(v));
export const depth = (y: number) => 0.96 + (y - 320) * 0.00165;
export function route(from: Life['from'], scene: Life['scene'], energy: number, aroundSofa = false) {
  const [x0, y0] = stations[from],
    [x1, y1] = stations[scene];
  const dx = x1 - x0,
    dy = y1 - y0;
  const arc = Math.min(1, Math.abs(dx) / 180) * Math.max(0, 369 - (y0 + y1) / 2);
  const bed = from === 'sleep' || scene === 'sleep';
  const [otherX, otherY] = from === 'sleep' ? [x1, y1] : [x0, y0];
  const detour = aroundSofa && bed && from !== scene;
  // Pass the back of the sofa, then round the right arm on the way
  // to the rug. Sample the same path in reverse when going to bed.
  const corner: Point = [267, 283];
  const via: Point = otherY >= 380 || otherX < 250 ? [284, 378] : [otherX, otherY];
  const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.25);
  const a = distance(stations.sleep, corner),
    b = distance(corner, via),
    d = distance(via, [otherX, otherY]);
  const length = detour ? a + b + d : Math.hypot(dx, dy * 1.25) + arc * 0.68;
  function point(t: number): Point {
    if (t <= 0) return [x0, y0];
    if (t >= 1) return [x1, y1];
    if (!detour) return [mix(x0, x1, t), mix(y0, y1, t) + Math.sin(Math.PI * t) * arc];
    const walk = (scene === 'sleep' ? 1 - t : t) * length;
    // A quadratic transition between segment velocities rounds off
    // corners without moving the fixed footprints between frames.
    const ramp = (v: number) => (v <= -16 ? 0 : v >= 16 ? v : (v + 16) ** 2 / 64);
    const turn = ramp(walk - a),
      exit = d ? ramp(walk - a - b) : 0;
    const coord = (axis: 0 | 1, end: number) =>
      stations.sleep[axis] +
      ((corner[axis] - stations.sleep[axis]) * (walk - turn)) / a +
      ((via[axis] - corner[axis]) * (turn - exit)) / b +
      ((end - via[axis]) * exit) / (d || 1);
    return [coord(0, otherX), coord(1, otherY)];
  }
  // Each new footprint advances at most one short stride. The last step
  // brings the trailing paw alongside the first one.
  const steps = Math.max(2, Math.ceil(length / 32) + 1);
  const beat = 207 + (1 - unit(energy / 90)) * 62;
  const leave = from === 'sleep' ? 635 : 175,
    arrive = scene === 'sleep' ? 635 : 165;
  const duration = from === scene ? 0 : Math.round(leave + steps * beat + arrive);
  return { point, dx, detour, steps, leave, arrive, duration };
}
