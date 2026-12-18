import { walkMs, type Life, type Activity } from '../routine';
import { sprites, shadow, type Artwork } from './sprites';
import { paint, type Ctx } from './paint';

import { pose, mix, unit, smooth, handling, type Point } from './motion';
export { pose } from './motion';
const sin = Math.sin;
function monitor(c: Ctx, t: number, scene: Activity) {
  const { box, oval, path, glow } = paint(c);
  c.save();
  // Map the mini game to the physical monitor on the desk.
  c.translate(406, 178);
  c.scale(0.78, 0.69);
  c.translate(-379, -144);
  glow(427, 179, 93, '#54e6ff55');
  box(379, 144, 103, 64, 3, '#193052');
  if (scene === 'game') {
    box(379, 144, 103, 31, 2, '#44b8ff');
    oval(455, 160, 8, 8, '#ffeb8a');
    path([379, 172, 399, 157, 411, 168, 432, 151, 459, 171, 482, 161, 482, 192, 379, 192], '#23825f');
    path([420, 173, 441, 173, 482, 205, 379, 205], '#43506b');
    for (let i = 0; i < 3; i++) box(428, 173 + ((i * 10 + t * 25) % 27), 3, 5, 1, '#fff6b8');
    const x = 421 + sin(t * 2.7) * 21;
    box(x, 187, 17, 14, 3, '#ed384b');
    box(x + 3, 189, 11, 5, 1, '#c7ebff');
    for (const dx of [0, 12]) box(x + dx, 197, 5, 3, 1, '#ffdc59');
  } else {
    for (let i = 0; i < 6; i++)
      box(387 + (i % 2) * 8, 151 + i * 9, 8 + ((i * 23 + t * 17) % 65), 4, 2, ['#ffb853', '#b5c5fc', '#60e1ce'][i % 3]);
  }
  c.restore();
}
const bricks = ['yellow', 'red', 'green', 'blue'] as const;
// Local coordinates are relative to the base of the model on the rug or sill.
const courses: Point[] = [
  [-22, 0],
  [0, 0],
  [22, 0],
  [-11, -12],
  [11, -12],
  [-22, -24],
  [22, -24],
  [0, -24],
];
export function bobek(c: Ctx, life: Life, now: number, santa: boolean, react: boolean, art: Artwork) {
  const { part, face, toy, item } = sprites(c, art);
  const { x, y, rest, scale, walk, stride, flip, phase } = pose(life, now);
  const { reach, hold, bend } = handling(life, now);
  const task = phase === 1 ? life.scene : null;
  const t = (now - life.start) / 1000;
  const elapsed = Math.max(0, t - walkMs / 1000);
  const breathe = sin(now * 0.0031);
  const energy = unit(life.needs.energy / 80);
  const step = sin(stride) * walk * (0.68 + 0.32 * energy);
  const reading = task === 'read',
    gaming = task === 'game',
    typing = task === 'work';
  const snack = task === 'meal' || task === 'tea';
  const working = typing || gaming;
  const sleep = rest > 0.6;
  const back = (task === 'window' || typing) && !react && reach > 0.55;
  const blink = (t + 0.67) % 3.8 < 0.115;
  const model = life.castles?.[life.home] ?? 0;
  const cycle = Math.max(0, (elapsed - 0.6) / 1.05);
  const progress = cycle % 1;
  const count = Math.min(courses.length, Math.floor(cycle));
  const building = task === 'bricks' && count < courses.length;
  const celebrate = task === 'bricks' && cycle >= courses.length && cycle < courses.length + 1.6;
  const lean = building ? 0.39 * (1 + Math.cos(progress * Math.PI * 2)) * reach : 0;
  const lift = task === 'sport' ? 0.5 - 0.5 * Math.cos(elapsed * 3.4) : 0;
  const sip = snack ? smooth((sin(elapsed * 2.35 - 2.7) + 0.15) * 1.5) * hold : 0;
  const sit = reading || gaming || task === 'bricks' ? reach : 0;
  const squat = (reading || gaming || task === 'sport' ? bend * 24 : 0) + lean * 14 + lift * 6;
  const nod = reading ? Math.sin(t * 1.7) * 0.07 : 0;
  const gait = walk * (0.65 + energy * 0.35);
  const turn = working || snack || task === 'tree' ? reach : walk;
  const angle = react ? 0 : turn;
  const rhythm = gaming ? sin(t * 2.7) : 0;
  const bodyX = lean * 9 + rhythm * 3 + step * 2 + (snack ? bend * 9 : 0);
  const bodyY = sit * 9 + squat + 2 * breathe + walk * (4 - 5 * energy) - Math.abs(step) * 5;
  // Convert table, floor and keyboard contacts into shoulder coordinates.
  const local = (px: number, py: number): Point => [(px - x) / scale - bodyX, (py - y) / scale - bodyY];

  if (model) {
    const size = (58 + 7 * model) * 0.51;
    toy('castle', 282, 233 - size / 2, size, size);
  }
  if (!reading) {
    shadow(c, 178, 415, 46, 9);
    item('closedBook', 178, 399, 67, 39);
  }
  if (!gaming) {
    shadow(c, 351, 398, 41, 9);
    part('pad', 351, 384, 63, 33);
  }
  if (task !== 'tea') part('cup', 420, 334, 39, 48);
  if (working) {
    c.save();
    c.globalAlpha = reach;
    monitor(c, t, task);
    c.restore();
  }

  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  shadow(c, -rest * 68, 0, 83 + rest * 48, 19);
  if (flip) c.scale(-1, 1);
  c.translate(0, -rest * 10);
  c.rotate(-rest * 1.28);
  function tail() {
    c.save();
    c.translate(back ? 8 : -23, back ? -53 : -32);
    c.rotate((back ? -0.5 : 0.04) + sin(t * 2) * 0.09 + walk * 0.16 + step * 0.16);
    part('tail', -32, 0, 89, 52);
    c.restore();
  }
  if (!back && !sleep) tail();
  // Only the swinging foot lifts. The support foot stays on the rug.
  c.save();
  c.globalAlpha = 1 - sit;
  for (const foot of [-1, 1]) {
    const px = foot * mix(22, 9, gait) + foot * Math.cos(stride) * 17 * gait;
    const py = -16 - Math.max(0, foot * step) * 16;
    part('foot', px, py, 40, 35);
  }
  c.restore();
  c.save();
  c.translate(bodyX, bodyY);
  function sleeve(sx: number, sy: number, px: number, py: number) {
    const length = Math.hypot(px - sx, py - sy);
    c.save();
    c.translate(sx, sy);
    c.rotate(Math.atan2(sx - px, py - sy));
    part(santa ? 'cuff' : 'sleeve', 0, length / 2 - 3, 32, length + 19);
    c.restore();
  }
  // The farther sleeve passes behind the body at the desk.
  if (typing) {
    const [tx, ty] = local(448, 245 + sin(t * 14 + 3) * 3);
    const wrist: Point = [mix(-39, tx, reach), mix(-52, ty, reach)];
    sleeve(mix(-35, 32, reach), -74, ...wrist);
    part('paw', ...wrist, 29, 30);
  }
  c.save();
  if (flip) c.scale(-1, 1);
  c.rotate(step * 0.045);
  part(santa ? (back ? 'coatBack' : 'coat') : back ? 'hoodBack' : 'hoodie', 0, -61, 103, 95);
  c.restore();
  if (back) tail();
  c.save();
  c.translate(angle * 7 + lean * 5, -138 + sin(t * 3) * 1.5 + sip * 2 - (react ? 3 : 0));
  c.rotate(
    sin(t * 2) * 0.042 - sip * 0.11 + lean * 0.13 + rest * 0.24 + (react ? 0.1 : 0) + nod + rhythm * 0.08 + step * 0.05,
  );
  const focus = (reading && elapsed % 5.8 < 4.9) || building || (bend > 0.55 && !snack);
  if (sleep) face('closed', santa);
  else if (react || celebrate) face('laugh', santa);
  else if (back) face('back', santa);
  else if (sip > 0.78) face('sip', santa);
  else if (walk > 0.69 || (gaming && rhythm > 0.6)) face('profile', santa);
  else if (angle > 0.29) face('right', santa);
  else if (blink) face('closed', santa);
  else face(focus ? 'down' : 'front', santa);
  c.restore();
  if (sit > 0) {
    c.save();
    c.globalAlpha = sit;
    for (const dir of [-1, 1]) {
      c.save();
      c.translate(dir * (24 + sit * 10) - bodyX, -12 - bodyY + sit * 8);
      c.rotate(dir * (0.36 + Math.sin(t * 3 + dir) * 0.05));
      item('sole', 0, 0, 38, 44);
      c.restore();
    }
    c.restore();
  }

  let left: Point = [-42 + step * 21, -49 + step * 7],
    right: Point = [44 - step * 21, -50 - step * 7];
  function grip(hand: Point, px: number, py: number): Point {
    return [mix(hand[0], px, reach), mix(hand[1], py, reach)];
  }
  // Hands close on the book or controller before lifting it from the rug.
  const [baseX, baseY] = gaming ? local(351, 384) : local(178, 399);
  const heldX = mix(baseX, gaming ? 18 : 0, hold);
  const heldY = mix(baseY, gaming ? -51 : -53, hold) - 12 * sin(Math.PI * hold);
  const tilt = gaming ? rhythm * 0.16 * hold : 0;
  const span = gaming ? 29 : mix(29, 40, hold);
  if (reading || gaming) {
    left = grip(left, heldX - span, heldY + 4 - span * tilt);
    right = grip(right, heldX + span, heldY + 4 + span * tilt);
  }
  if (typing) right = grip(right, ...local(418, 245 + sin(t * 14) * 3));
  if (task === 'sport') {
    const height = mix(-bodyY - 11, -57 - lift * 69, hold);
    left = grip(left, -76, height);
    right = grip(right, 76, height);
  }
  const floorX = 63 - bodyX,
    floorY = 9 - bodyY;
  if (building) {
    const [dx, dy] = courses[count];
    const stacking = progress < 0.72 ? smooth(progress / 0.72) : 1 - smooth((progress - 0.72) / 0.28);
    right = grip(
      right,
      mix(-12 - bodyX, floorX + dx, stacking),
      floorY - 13 + dy * stacking - 26 * sin(Math.PI * stacking),
    );
    left = grip(left, -42, -53 + Math.cos(t * 3) * 6);
  } else if (celebrate) {
    left = [-65, -97 + sin(t * 8) * 11];
    right = [65, -97 + sin(t * 8) * 11];
  }
  if (task === 'tree') {
    const hang = 0.5 - 0.5 * Math.cos((elapsed * Math.PI) / 1.9);
    right = grip(right, 48 + hang * 30, -45 - hang * 57);
  }
  const [tableX, tableY] = task === 'tea' ? local(420, 334) : local(427, 358);
  const snackX = mix(tableX, task === 'tea' ? 53 - sip * 9 : 60 - sip * 14, hold);
  const snackY = mix(tableY, task === 'tea' ? -65 - sip * 35 : -60 - sip * 33, hold) - 12 * sin(Math.PI * hold);
  if (snack) right = grip(right, snackX + 13, snackY + 10);
  if (sleep) {
    right = [12, -73];
    left = [-25, -71];
  }
  const wave = react && !sleep && !typing && !reading && !gaming && task !== 'sport' && !celebrate;
  if (wave) left = [-69 + sin(t * 11) * 9, -106 + sin(t * 5) * 5];
  if (!typing) sleeve(-35, -72, ...left);
  sleeve(35, -72, ...right);

  if (reading) {
    if (hold < 0.28) item('closedBook', heldX, heldY, 67 / scale, 39 / scale);
    else {
      const open = smooth((hold - 0.28) / 0.72);
      part('book', heldX, heldY, 60 + 27 * open, 35 + 32 * open);
      const turn = smooth(((elapsed % 3.3) - 1.9) / 0.8);
      if (turn > 0 && turn < 1 && hold === 1) {
        const swing = Math.cos(turn * Math.PI);
        c.beginPath();
        c.moveTo(0, -71);
        c.quadraticCurveTo(swing * 20, -88, swing * 36, -84);
        c.lineTo(swing * 35, -74);
        c.lineTo(0, -67);
        c.fillStyle = '#fff3cb';
        c.fill();
      }
    }
  }
  if (gaming) {
    c.save();
    c.translate(heldX, heldY);
    c.rotate(tilt);
    part('pad', 0, 0, mix(63 / scale, 76, hold), mix(33 / scale, 48, hold));
    c.restore();
  }
  if (task === 'sport') {
    c.save();
    c.globalAlpha = reach;
    for (const [px, py] of [left, right]) part('weight', px, py, 62, 36);
    c.restore();
  }
  if (task === 'bricks') {
    c.save();
    c.globalAlpha = reach;
    const level = Math.min(3, model + 1);
    if (count === courses.length || (count === courses.length - 1 && progress >= 0.72)) {
      const size = 58 + 7 * level;
      toy('castle', floorX, floorY + 12 - size / 2, size, size);
    } else {
      const placed = count + (progress >= 0.72 ? 1 : 0);
      courses
        .slice(0, placed)
        .forEach(([dx, dy], i) => toy(bricks[(i + level) % 4], floorX + dx, floorY + dy + 4, 24, 16));
      for (let i = 1; i <= Math.min(3, courses.length - count - 1); i++)
        toy(bricks[(i + count + level) % 4], -11 - bodyX - i * 23, floorY + 4, 24, 16);
      if (progress < 0.72) toy(bricks[(count + level) % 4], right[0], right[1] + 16, 24, 16);
    }
    c.restore();
  }
  if (task === 'tea') {
    c.save();
    c.translate(snackX, snackY);
    c.rotate(-sip * 0.25);
    part('cup', 0, 0, mix(39 / scale, 45, hold), mix(48 / scale, 54, hold));
    c.restore();
  }
  if (task === 'meal') {
    c.save();
    c.globalAlpha = reach;
    part('fork', snackX, snackY, 36, 45);
    c.restore();
  }
  if (task === 'tree') {
    c.save();
    c.globalAlpha = reach;
    toy('bauble', right[0] + 7, right[1] + 11, 28, 40);
    c.restore();
  }
  if (wave) item('wave', ...left, 34, 35);
  else if (!typing) part('paw', ...left, 29, 30);
  c.scale(-1, 1);
  part('paw', -right[0], right[1], 29, 30);
  c.restore();
  c.restore();
  if (rest > 0.7) {
    c.save();
    c.globalAlpha = smooth((rest - 0.7) / 0.3);
    shadow(c, 120, 294, 58, 12);
    toy('quilt', 120, 264 - breathe, 100, 72 + breathe * 2);
    c.restore();
  }
  if (sleep) {
    for (let i = 0; i < 3; i++) {
      const n = (t * 0.42 + i / 3) % 1;
      c.save();
      c.globalAlpha = sin(Math.PI * n);
      c.fillStyle = '#fff9da';
      c.font = 'bold ' + (12 + n * 12) + 'px sans-serif';
      c.fillText('z', 91 + n * 25, 179 - 40 * n);
      c.restore();
    }
  }
}
