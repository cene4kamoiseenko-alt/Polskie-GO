import { travelMs, type Life } from '../routine';
import { route, depth, mix, smooth, unit, type Point } from './path';
export { mix, smooth, unit, type Point } from './path';

export type Foot = { x: number; y: number; scale: number; lift: number; angle: number };
export function pose(life: Life, time: number) {
  const { scene, from } = life;
  const { point, dx, detour, steps, leave, arrive, duration } = route(from, scene, life.needs.energy, life.aroundSofa);
  const phase = from === scene ? 1 : unit((time - life.start) / travelMs(life));
  const ms = phase * duration;
  const u = duration === 0 ? 1 : unit((ms - leave) / (duration - leave - arrive));
  const beat = u * steps;
  const index = Math.min(steps - 1, Math.floor(beat));
  const fraction = beat - index;
  const stride = beat * Math.PI;
  const walk = smooth(Math.min(beat, steps - beat));
  const rest =
    from === 'sleep' && scene === 'sleep'
      ? 1
      : from === 'sleep'
        ? 1 - smooth(ms / leave)
        : scene === 'sleep'
          ? smooth((ms - duration + arrive) / arrive)
          : 0;
  const along = beat < 1 ? (beat * beat) / 2 : beat > steps - 1 ? steps - 1 - (steps - beat) ** 2 / 2 : beat - 0.5;
  // Heading follows the tangent. Stance width is fixed per footprint.
  const direction = (k: number) =>
    detour
      ? Math.max(-1, Math.min(1, (path(k + 0.8)[0] - path(k - 0.8)[0]) / 37))
      : Math.sign(dx) * Math.min(1, Math.abs(dx) / 48);
  const side = direction(along);
  const heading = side * smooth(ms / leave) * smooth((duration - ms) / arrive);
  const flip = scene === 'tree' && phase === 1;
  // Arc length is sampled at footfalls. A planted paw is expressed in
  // room coordinates, entirely independent of the moving torso and scale.
  function path(k: number): Point {
    const t = unit(k / (steps - 1));
    return point(t);
  }
  function contact(dir: number, k: number): Point {
    const [x, y] = path(k);
    const width = k <= 0 || k >= steps - 1 ? 22 : 22 - Math.abs(direction(k)) * 13;
    return [x + dir * width * depth(y), y];
  }
  const moving = index % 2 === 0 ? 1 : -1;
  function foot(dir: number): Foot {
    const [ax, ay] = contact(dir, dir === moving ? index - 1 : index);
    const [bx, by] = contact(dir, dir === moving ? index + 1 : index);
    const progress = smooth((fraction - 0.045) / 0.9);
    const x = mix(ax, bx, progress),
      y = mix(ay, by, progress);
    const lift =
      dir === moving ? Math.sin(Math.PI * progress) * Math.min(15, 5 + Math.hypot(bx - ax, by - ay) * 0.17) : 0;
    return { x, y, scale: depth(y), lift, angle: side * lift * (0.5 - progress) * 0.04 };
  }
  const left = foot(-1),
    right = foot(1);
  const [x, y] = path(along);
  const scale = mix(depth(y), 0.68, rest);
  return { x, y, walk, stride, flip, heading, rest, phase, scale, left, right, moving, steps };
}

export function handling(life: Life, time: number) {
  const available = Math.min(time - life.start - travelMs(life), life.end - time);
  const reach = smooth(available / 310),
    hold = smooth((available - 310) / 550);
  return { reach, hold, bend: reach - hold };
}
