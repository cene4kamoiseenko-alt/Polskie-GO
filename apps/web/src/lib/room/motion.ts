import { walkMs, type Life } from '../routine';
export type Point = [number, number];
// Ground contacts in the room's local coordinates, shared by the four backdrops.
const stations: Record<Life['from'], Point> = {
  door: [244, 446],
  read: [183, 381],
  game: [326, 370],
  window: [266, 324],
  sport: [238, 414],
  meal: [331, 430],
  bricks: [232, 428],
  tea: [334, 416],
  tree: [176, 416],
  work: [366, 333],
  sleep: [149, 278],
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const unit = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => unit(v) ** 2 * (3 - 2 * unit(v));
const sin = Math.sin;
export function pose(life: Life, time: number) {
  const { scene, from } = life;
  const [x0, y0] = stations[from],
    [x1, y1] = stations[scene];
  const phase = from === scene ? 1 : unit((time - life.start) / walkMs);
  // Short trips follow the edge of the rug. Going from the desk to the
  // bed takes a wider arc around the furniture, with more footfalls.
  const length = Math.hypot(x1 - x0, (y1 - y0) * 1.3);
  const arc = Math.max(0, 395 - (y0 + y1) / 2) * Math.min(1, length / 190);
  const steps = Math.max(2, Math.round((length + arc * 0.9) / 34));
  const travel = Math.min(0.82, 0.35 + steps * 0.065);
  const part = smooth((phase - (1 - travel) / 2) / travel);
  const x = mix(x0, x1, part);
  const y = mix(y0, y1, part) + sin(Math.PI * part) * arc;
  const walk = smooth(Math.min(part, 1 - part) * 5);
  const rest =
    from === 'sleep' && scene === 'sleep'
      ? 1
      : from === 'sleep'
        ? 1 - smooth(phase * 5)
        : scene === 'sleep'
          ? smooth((phase - 0.8) * 5)
          : 0;
  const stride = part * Math.PI * steps;
  const flip = rest === 0 && (part === 0 ? from === 'tree' : part === 1 ? scene === 'tree' : x1 < x0);
  const scale = mix(0.91 + (y - 320) * 0.00255, 0.68, rest);
  return { x, y, walk, stride, flip, rest, phase, scale };
}

// Reverse the reach on departure. The same hand and object paths are used
// in both directions, including after reloading in the middle of a pickup.
export function handling(life: Life, time: number) {
  const available = Math.min(time - life.start - walkMs, life.end - time);
  const reach = smooth(available / 310);
  const hold = smooth((available - 310) / 550);
  return { reach, hold, bend: reach - hold };
}
