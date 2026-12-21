import { eyelids } from '../bobek/blink';
import { drawFurniture } from './furniture';
import { travelMs, type Life, type Activity } from '../routine';
import { frontEyes, sprites, shadow, type Artwork } from './sprites';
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
  const body = pose(life, now);
  const { x, y, rest, scale, walk, stride, flip, phase, heading } = body;
  const { reach, hold, bend } = handling(life, now);
  const task = phase === 1 ? life.scene : null;
  const t = (now - life.start) / 1000;
  const elapsed = Math.max(0, t - travelMs(life) / 1000);
  const clock = now / 1000;
  const breathe = mix(sin(clock * 2.55), sin(clock * 1.85), rest);
  const sway = sin(clock * 1.6) * 0.45 + sin(clock * 0.83) * 0.55;
  const energy = unit(life.needs.energy / 80);
  const step = sin(stride) * walk * (0.68 + 0.32 * energy);
  const reading = task === 'read',
    gaming = task === 'game',
    typing = task === 'work';
  const watering = task === 'water',
    lounging = task === 'lounge',
    planning = task === 'plan';
  // Tip the mug twice. The stream starts at the rotated rim and ends
  // inside the pot, independent of breathing or idle shifts.
  const waterTime = elapsed % 4.5;
  const pour =
    watering && elapsed < 9 ? hold * smooth((waterTime - 1.25) / 0.82) * (1 - smooth((waterTime - 3.1) / 0.9)) : 0;
  const stretchTime = elapsed % 11;
  const stretch = lounging ? hold * smooth((stretchTime - 1.3) / 1.2) * (1 - smooth((stretchTime - 4.1) / 1.1)) : 0;
  const traceTime = elapsed % 6;
  const trace = planning ? hold * smooth((traceTime - 1.4) / 1.2) * (1 - smooth((traceTime - 4.65) / 1.1)) : 0;
  const snack = task === 'meal' || task === 'tea';
  const working = typing || gaming;
  const sleep = rest > 0.6;
  const back = (task === 'window' || typing) && !react && reach > 0.55;
  const blinkTime = (clock + (life.seed % 8)) % 4.65;
  const blink = smooth(blinkTime / 0.074) * (1 - smooth((blinkTime - 0.11) / 0.099));
  const model = life.castles?.[life.home] ?? 0;
  const buildWindow = Math.min(15, Math.max(8.4, (life.end - life.start - travelMs(life)) / 1000 - 3.5));
  const cycle = Math.max(0, ((elapsed - 0.6) * 8) / buildWindow);
  const progress = cycle % 1;
  const count = Math.min(courses.length, Math.floor(cycle));
  const building = task === 'bricks' && count < courses.length;
  const celebrate = task === 'bricks' && cycle >= courses.length && cycle < courses.length + 1.6;
  const lean = building ? 0.39 * (1 + Math.cos(progress * Math.PI * 2)) * reach : 0;
  const rep = (elapsed % 10.4) / 2.1;
  const lift = task === 'sport' && rep < 4 ? sin(Math.PI * rep) ** 2 * hold : 0;
  const beat = (elapsed + 0.5) % (task === 'tea' ? 5.8 : 4.2);
  const sip = snack && !react ? smooth((beat - 1.6) / 0.82) * (1 - smooth((beat - 3.04) / 0.8)) * hold : 0;
  const sit =
    reading || gaming || lounging || planning || task === 'bricks'
      ? smooth(Math.min(elapsed, (life.end - now) / 1000) / 0.58)
      : 0;
  const profile = Math.abs(heading) * walk;
  const turnSide = heading * walk;
  const squat = (reading || gaming ? bend * 17 : task === 'sport' ? bend * 12 : 0) + lean * 14 + lift * 4;
  const page = smooth(((elapsed % 5.7) - 4.55) / 0.84);
  const leaf = reading ? Math.sin(page * Math.PI) * hold : 0;
  const nod = reading ? Math.sin(t * 1.7) * 0.047 - leaf * 0.07 : 0;
  const glance = reading && elapsed % 8.3 > 6.9;
  // Follow a point outside, pause, then trace it back. At the desk,
  // alternate bursts of typing with a short reach for the mouse.
  const scan = elapsed % 9;
  const lookOut = task === 'window' ? (smooth((scan - 0.7) / 1.8) - smooth((scan - 4) / 1.4)) * 0.21 - 0.07 : 0;
  const away = elapsed % 8.75;
  const mouse = typing ? smooth((away - 5.3) / 0.67) * (1 - smooth((away - 7.9) / 0.69)) : 0;
  const keys = (1 - mouse) * (elapsed % 2.85 < 2.1 ? 1 : 0);
  const studyTilt = mouse * 0.08;
  const turn = working || watering || snack || task === 'tree' || task === 'window' ? reach : walk;
  const angle = react ? 0 : turn;
  const rhythm = gaming ? sin(t * 2.7) * 0.8 + 0.2 * sin(t * 4.9) : 0;
  const bodyX = pour * 8 - stretch * 4 + lean * 12 + rhythm * 4 - step * 3 + (snack ? bend * 10 : 0) + heading * 3;
  const bodyY = -stretch * 9 + sit * 15 + squat + 1.6 * breathe + walk * (3 - 2 * energy) - step * step * 4;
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
  if (task !== 'tea' && !watering) part('cup', 420, 334, 39, 48);
  if (working) {
    c.save();
    c.globalAlpha = reach;
    monitor(c, t, task);
    c.restore();
  }

  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  shadow(c, -rest * 68, 1, 79 + rest * 49 + sit * 12, 18);
  if (sit) {
    c.save();
    c.globalAlpha = sit;
    shadow(c, 0, 9, 65, 18);
    for (const dir of [-1, 1]) shadow(c, dir * 32, 15, 30, 7);
    c.restore();
  }
  // Foot shadows stay on the ground even while the swing leg is airborne.
  if (!rest && sit < 1)
    for (const f of [body.left, body.right]) {
      c.save();
      c.globalAlpha = (1 - sit) * (0.82 - f.lift * 0.038);
      shadow(c, (f.x - x) / scale, (f.y - y) / scale, 26, 6);
      c.restore();
    }
  if (flip) c.scale(-1, 1);
  c.translate(0, -rest * 10);
  c.rotate(-rest * 1.28);
  function tail() {
    // Sweep behind the hips during turns rather than mirroring an exposed tail.
    const facing = flip ? 2 * smooth(reach) - 1 : 1 - 2 * smooth(-heading);
    c.save();
    c.translate(back ? 5 : -20 * facing, back ? -45 : -29 + step * 1.6);
    if (facing < 0) c.scale(-1, 1);
    c.rotate((back ? -0.43 : 0.03) + sway * 0.13 + walk * 0.08 + step * 0.085);
    part('tail', -31 * Math.abs(facing), 0, 44 + 40 * Math.abs(facing), 46);
    c.restore();
  }
  if (!back && !sleep) tail();
  // Convert the feet back into torso space only after solving both contacts.
  // Sort by depth instead of drawing the same leg in front on every step.
  const feet = [body.left, body.right].sort((a, b) => a.y - b.y);
  if (sit < 0.65)
    for (const foot of feet) {
      c.save();
      c.globalAlpha = 1 - smooth((sit - 0.28) / 0.37);
      const scaleRatio = mix(foot.scale / scale, 1, rest);
      const px = (foot.x - x) * mix(1 / scale, 1 / foot.scale, rest);
      c.translate(px * (1 + sit * 0.55), (foot.y - y - foot.lift) / scale + sit * 10);
      c.rotate(foot.angle);
      c.scale(scaleRatio, scaleRatio);
      part('foot', 0, -16, 40, 35);
      c.restore();
    }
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
  // During a turn one shoulder moves behind the coat. Keep that paw
  // on the far side of the silhouette until the shoulders face front.
  const swing = Math.cos(stride) * walk;
  const far = profile > 0.48 ? Math.sign(turnSide) : 0;
  const arm = (dir: number): Point => [
    dir * (43 + swing * 13) * (1 - 0.56 * profile) +
      turnSide * (dir === Math.sign(turnSide) ? 22 : 5) -
      dir * profile * swing * 14,
    -49 - dir * step * 7 - profile * 3,
  ];
  let left = arm(-1),
    right = arm(1);
  if (far) {
    const hand = far > 0 ? right : left;
    sleeve(far * 25, -73, ...hand);
    part('paw', ...hand, 29, 30);
  }
  // The farther sleeve passes behind the body at the desk.
  if (typing) {
    const [tx, ty] = local(
      mix(454, 482, mouse) + sin(elapsed * 3.2) * 4,
      237 + sin(t * 14 + 3) * 2 * keys - 6 * sin(Math.PI * mouse),
    );
    const wrist: Point = [mix(-39, tx, reach), mix(-52, ty, reach)];
    sleeve(mix(-35, 32, reach), -74, ...wrist);
    part('paw', ...wrist, 29, 30);
  }
  c.save();
  if (flip) c.scale(-1, 1);
  c.translate(turnSide * 5, 0);
  c.scale(1 - profile * 0.19, 1);
  c.rotate(step * 0.045);
  part(santa ? (back ? 'coatBack' : 'coat') : back ? 'hoodBack' : 'hoodie', 0, -61, 103, 95);
  c.restore();
  if (back && typing) tail();
  c.save();
  const gaze = (heading < 0 ? -1 : 1) * angle;
  c.translate(gaze * 7 + lean * 6 + lookOut * 26, -138 + breathe + lean * 5 + sip * 2 - (react ? 3 : 0));
  if ((flip && angle <= 0.26) || (heading < 0 && angle > 0.26)) c.scale(-1, 1);
  c.rotate(
    sway * 0.045 +
      stretch * 0.16 +
      pour * 0.14 -
      trace * 0.1 +
      lookOut +
      studyTilt -
      sip * 0.11 +
      lean * 0.13 +
      rest * 0.24 +
      (react ? 0.1 : 0) +
      nod +
      rhythm * 0.08 +
      step * 0.05,
  );
  const focus = planning || (reading && !glance) || building || (bend > 0.55 && !snack);
  if (sleep) face('closed', santa);
  else if (react || celebrate) face('laugh', santa);
  else if (back) face('back', santa);
  else if (sip > 0.78) face('sip', santa);
  else if ((walk > 0.7 && Math.abs(heading) > 0.58) || (gaming && elapsed % 7.5 > 5.9)) face('profile', santa);
  else if (angle > 0.29 && (task || Math.abs(heading) > 0.24)) face('right', santa);
  else if (focus) face('down', santa);
  else {
    face('front', santa);
    // Local positions in the two front-facing head sprites. Keep the same
    // nose, ears and brows throughout the blink and the stretch.
    eyelids(c, santa ? frontEyes.santa : frontEyes.regular, Math.max(blink, stretch));
  }
  c.restore();
  if (sit > 0.28) {
    c.save();
    for (const dir of [-1, 1]) {
      c.save();
      c.globalAlpha = smooth((sit - 0.28) / 0.37);
      c.translate(dir * (24 + sit * 7) - bodyX, -12 - bodyY + sit * 9);
      c.rotate(dir * (0.35 + sin(clock * 2 + dir) * 0.025 + stretch * 0.21));
      item('sole', 0, 0, 38, 44);
      c.restore();
    }
    c.restore();
  }

  function grip(hand: Point, px: number, py: number): Point {
    return [mix(hand[0], px, reach), mix(hand[1], py, reach)];
  }
  // Hands close on the book or controller before lifting it from the rug.
  const [baseX, baseY] = gaming ? local(351, 384) : local(178, 399);
  const heldX = mix(baseX, gaming ? 18 : 0, hold);
  const heldY = mix(baseY, gaming ? -51 : -53, hold) - 12 * sin(Math.PI * hold);
  const tilt = gaming ? rhythm * 0.19 * hold : 0;
  const span = gaming ? 29 : mix(29, 40, hold);
  if (reading || gaming) {
    const dx = Math.cos(tilt) * span,
      dy = sin(tilt) * span;
    left = grip(left, heldX - dx, heldY + 4 - dy);
    right = grip(right, heldX + dx - 14 * leaf, heldY + 4 + dy - 23 * leaf);
  }
  if (typing) right = grip(right, ...local(425 + sin(elapsed * 4.4) * 4 * keys, 238 + sin(t * 14) * 2 * keys));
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
  // The paw releases each bauble at a fixed branch, then travels back empty.
  const branches: Point[] = [
    [88, 365],
    [76, 329],
    [67, 305],
  ];
  const ornamentPhase = unit(elapsed / 12) * 3;
  const branch = Math.floor(ornamentPhase);
  const action = ornamentPhase - branch;
  const releasing = action >= 0.58;
  if (task === 'tree' && branch < branches.length) {
    const [where, level] = branches[branch];
    const hang = smooth((action - 0.08) / 0.5) * (1 - smooth((action - 0.58) / 0.4));
    right = grip(
      right,
      mix(41, (x - where) / scale - bodyX - 6, hang),
      mix(-43, (level - y) / scale - bodyY - 9, hang),
    );
  }
  const [tableX, tableY] = task === 'tea' ? local(420, 334) : local(427, 358);
  const snackX = mix(tableX, task === 'tea' ? 53 - sip * 12 : 60 - sip * 16, hold);
  const snackY = mix(tableY, task === 'tea' ? -65 - sip * 35 : -60 - sip * 33, hold) - 12 * sin(Math.PI * hold);
  if (snack) right = grip(right, snackX + 13, snackY + 10);
  const [cupX, cupY] = local(mix(420, 386, hold), mix(334, 268, hold) - 12 * sin(Math.PI * hold));
  const tiltCup = pour * 0.97;
  if (watering) {
    right = grip(right, cupX - 14 * Math.cos(tiltCup), cupY - 14 * Math.sin(tiltCup) + 5);
    left = grip(left, -32, -53 + pour * 13);
  }
  if (lounging) {
    left = grip(left, -58 - stretch * 8, -37 - stretch * 79);
    right = grip(right, 58 + stretch * 6, -37 - stretch * 79);
  }
  const mapY = -40 - 12 * hold;
  const routeT = smooth((traceTime - 2.6) / 1.7);
  const markerX = mix(-13, 15, routeT);
  const markerY = mix(-13, 11, routeT) - 6 * sin(routeT * Math.PI);
  if (planning) {
    left = grip(left, -40, mapY + 5);
    right = grip(right, mix(41, markerX + 9, trace), mapY + mix(5, markerY + 6, trace));
  }
  if (rest) {
    right = [mix(right[0], 12, rest), mix(right[1], -73, rest)];
    left = [mix(left[0], -25, rest), mix(left[1], -71, rest)];
  }
  if (back && !typing) {
    left = [-45, -58 + lookOut * 25];
    right = [45, -58 - lookOut * 25];
  }
  const wave =
    react && !planning && !walk && !sleep && !typing && !reading && !gaming && task !== 'sport' && !celebrate;
  if (wave) left = [-69 + sin(t * 11) * 9, -106 + sin(t * 5) * 5];
  if (!typing && far !== -1) sleeve(-35 + profile * 21, -72, ...left);
  if (far !== 1) sleeve(35 - profile * 21, -72, ...right);

  if (watering) {
    c.save();
    c.translate(cupX, cupY);
    c.rotate(tiltCup);
    c.scale(-1, 1);
    part('cup', 0, 0, 39 / scale, 48 / scale);
    c.restore();
    if (pour > 0.6) {
      const rimX = cupX + 10 * Math.cos(tiltCup) + 16 * Math.sin(tiltCup);
      const rimY = cupY + 10 * Math.sin(tiltCup) - 16 * Math.cos(tiltCup);
      const [soilX, soilY] = local(409, 296);
      c.save();
      c.globalAlpha = smooth((pour - 0.6) / 0.33);
      c.lineWidth = 2.7;
      c.strokeStyle = '#a5eaff';
      c.beginPath();
      c.moveTo(rimX, rimY);
      c.quadraticCurveTo(soilX + 5, rimY + 5, soilX, soilY);
      c.stroke();
      for (let i = 0; i < 5; i++) {
        const drop = (t * 2.7 + i * 0.2) % 1;
        paint(c).oval(soilX + (i - 2) * 6 * drop, soilY - 8 * sin(drop * Math.PI), 1.6, 2, '#daf9ff');
      }
      c.restore();
    }
  }
  if (planning) {
    c.save();
    c.globalAlpha = reach;
    drawFurniture(c, art, 'map-wall', 0, mapY, 85, 42 + hold * 19);
    if (trace > 0) {
      c.globalAlpha = trace;
      const { oval } = paint(c);
      for (let j = 0; j <= routeT * 10; j++) {
        const f = j / 10;
        oval(mix(-13, 15, f), mapY + mix(-13, 11, f) - 6 * sin(f * Math.PI), 1.25, 1.25, '#782525');
      }
      oval(-13, mapY - 13, 3, 3, '#da3834');
      oval(markerX, mapY + markerY, 3, 3, '#da3834');
    }
    c.restore();
  }
  if (reading) {
    if (hold < 0.28) item('closedBook', heldX, heldY, 67 / scale, 39 / scale);
    else {
      const open = smooth((hold - 0.28) / 0.72);
      part('book', heldX, heldY, 60 + 27 * open, 35 + 32 * open);
      const turn = page;
      if (turn > 0 && turn < 1 && hold === 1) {
        const swing = Math.cos(turn * Math.PI);
        c.beginPath();
        c.moveTo(0, -71);
        c.quadraticCurveTo(swing * 20, -88, swing * 36, -84);
        c.lineTo(swing * 35, -40);
        c.lineTo(0, -30);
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
    c.globalAlpha = smooth(elapsed / 0.15) * smooth((life.end - now) / 150);
    for (const [px, py] of [
      [-76, left[1]],
      [76, right[1]],
    ]) {
      part('weight', px, hold > 0 ? py : -bodyY - 11, 62, 36);
    }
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
    for (let i = 0; i < 2; i++) {
      const v = (clock * 0.65 + i * 0.5) % 1;
      c.globalAlpha = 0.46 * sin(v * Math.PI) * (1 - sip);
      c.strokeStyle = '#fffbec';
      c.lineWidth = 2;
      c.beginPath();
      const plume = -11 + 10 * i;
      c.moveTo(plume, -20 - 16 * v);
      c.bezierCurveTo(plume + 9, -25 - 16 * v, plume - 7, -27 - 16 * v, plume + 4 * sin(clock * 3 + i), -35 - 16 * v);
      c.stroke();
    }
    c.globalAlpha = 1;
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
    if (branch < branches.length && !releasing) toy('bauble', right[0] + 6, right[1] + 9, 19, 27);
    for (let i = 0; i < Math.min(3, branch + (releasing ? 1 : 0)); i++) {
      const [where, level] = branches[i];
      toy('bauble', (x - where) / scale - bodyX, (level - y) / scale - bodyY, 19, 27);
    }
    c.restore();
  }
  if (wave && far !== -1) item('wave', ...left, 34, 35);
  else if (!typing && far !== -1) part('paw', ...left, 29, 30);
  if (back && !typing) tail();
  c.scale(-1, 1);
  if (far !== 1) part('paw', -right[0], right[1], 29, 30);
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
