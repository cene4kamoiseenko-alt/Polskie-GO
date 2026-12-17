import { walkMs, type Life, type Activity } from '../routine';
import { paint, type Ctx } from './paint';

type Point = [number, number];
// Ground contacts in the room's local coordinates, before mirroring an apartment.
const stations: Record<Life['from'], Point> = {
  door: [244, 446],
  read: [189, 354],
  game: [324, 324],
  window: [245, 277],
  sport: [238, 414],
  meal: [342, 433],
  bricks: [237, 402],
  tea: [330, 424],
  tree: [147, 418],
  work: [334, 302],
  sleep: [156, 279],
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => unit(v) ** 2 * (3 - 2 * unit(v));
const sin = Math.sin;
export function pose(life: Life, time: number) {
  const { scene, from } = life;
  const [x0, y0] = stations[from],
    [x1, y1] = stations[scene];
  const phase = from === scene ? 1 : unit((time - life.start) / walkMs);
  // Step out from the furniture before crossing the rug. Ease in and out,
  // but keep a regular cadence through the stride.
  const part = smooth((phase - 0.09) / 0.81);
  const x = mix(x0, x1, part);
  const y = mix(y0, y1, part) + sin(Math.PI * part) * Math.max(0, 346 - (y0 + y1) / 2);
  const walk = sin(Math.PI * part);
  const rest =
    from === 'sleep' && scene === 'sleep'
      ? 1
      : from === 'sleep'
        ? 1 - smooth(phase * 5)
        : scene === 'sleep'
          ? smooth((phase - 0.75) * 4)
          : 0;
  const stride = phase * Math.PI * 10;
  const flip = rest > 0 ? false : phase < 0.09 ? from === 'tree' : phase < 0.89 ? x1 < x0 : scene === 'tree';
  return { x, y, walk, stride, flip, rest, phase, scale: mix(0.85 + (y - 275) * 0.00225, 0.75, rest) };
}
function head(c: Ctx, t: number, look: number, sleep: boolean, back: boolean, santa: boolean, react: boolean, down: number) {
  const { oval, stroke, path, box, radial, vertical } = paint(c);
  const edge = '#6c301b',
    pink = '#f88766',
    dark = '#331721';
  for (const s of [-1, 1]) {
    oval(s * 44, -35, 16, 16, radial(s * 44, -42, 21, '#ffd181', '#c46528', '#97401d'), edge, 2);
    if (!back) oval(s * 44, -34, 10, 10, pink, edge, 2);
  }
  oval(0, 0, 58, 50, radial(4, -27, 80, '#ffd27a', '#e29542', '#9b441f'), edge, 2.4);
  if (!santa) {
    path([-19, -43, -21, -55, -6, -49, -8, -60, 10, -49, 14, -56, 22, -42], '#efa14c');
    stroke([-20, -47, -21, -55, -6, -49, -8, -60, 10, -49, 14, -56, 20, -45], edge, 2.4);
  } else {
    const tip = -67 + 3 * sin(t * 3);
    oval(-44, -54, 20, 17, '#b6172f', '#791628', 2);
    path(
      [-52, -42, -41, -67, -26, -79, -9, -82, 16, -75, 34, -58, 42, -42],
      vertical(-80, 44, '#ff664d', '#be1030'),
      '#881528',
      2,
    );
    oval(-49, tip + 25, 14, 14, '#fff5d6', '#ae6741', 1.8);
    box(-48, -53, 93, 20, 10, vertical(-53, 20, '#fffefa', '#f1dcbe'), '#ac5b2c', 1.6);
    stroke([7, -68, 7, -57, 2, -62, 12, -62], '#ffdfa2', 2);
  }
  if (back) return;
  c.save();
  c.translate(look * 13, 1 + down * 4);
  const blink = sleep ? 0 : smooth(Math.abs(((t + 1.1) % 3.73) - 1.9) / 0.105);
  for (const s of [-1, 1]) {
    const x = s * 24;
    oval(s * 35, 12, 10, 6, '#ff796abf');
    c.beginPath();
    c.moveTo(x - 6, -21);
    c.quadraticCurveTo(x, -27, x + 6, -21);
    c.lineWidth = 3.3;
    c.strokeStyle = edge;
    c.stroke();
    if (blink < 0.22 || react) {
      c.beginPath();
      c.moveTo(x - 9, -3);
      c.quadraticCurveTo(x, sleep ? 5 : -14, x + 9, -3);
      c.strokeStyle = dark;
      c.lineWidth = 4;
      c.stroke();
    } else {
      const px = x + look * 2,
        py = -2 + down * 3;
      oval(px, py, 11.3, 12.7 * blink, vertical(-13, 24, '#1c1120', '#2a1420', '#7e341c'), dark, 1.8);
      oval(px - 3.1, py - 5 * blink, 4.4, 4.4 * blink, 'white');
      oval(px + 4, py + 4 * blink, 1.9, 1.9 * blink, '#ffdd9c');
    }
  }
  oval(0, 22, 25, 19, vertical(4, 38, '#fff8df', '#ffd18a'), '#b96830', 1.3);
  if (sleep) oval(0, 26, 4, 4 + sin(t * 3), '#54201b');
  else {
    oval(0, 26, 12, 10, dark);
    oval(0, 32, 7, 3, '#f77d74');
    box(-8, 19, 16, 10, 3, '#fff', '#7e3829', 1);
    stroke([0, 21, 0, 28], '#c4b1a3', 1.3);
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(0, 16);
      c.quadraticCurveTo(8 * s, 26, 16 * s, 18);
      c.strokeStyle = dark;
      c.lineWidth = 2.2;
      c.stroke();
    }
  }
  oval(0, 11, 11, 7, vertical(4, 14, '#64372e', '#26151a'), dark, 1.5);
  oval(-3, 9, 4, 1.7, '#fff9');
  c.restore();
}

function tail(c: Ctx, t: number, walk: number, back: boolean) {
  const { oval, stroke, vertical } = paint(c);
  c.save();
  c.translate(back ? 0 : -26, -38);
  c.rotate((back ? 1.18 : 0.25) + sin(t * 2) * 0.08 + walk * 0.23);
  oval(-27, 0, 45, 21, vertical(-19, 39, '#bc6b39', '#833614', '#602715'), '#56241a', 2.5);
  c.clip();
  for (let i = -105; i < 22; i += 15) for (const d of [-1, 1]) stroke([i, -25, i + d * 37, 25], '#451b1b66', 2.6);
  c.restore();
}

function monitor(c: Ctx, t: number, scene: Activity) {
  const { box, oval, path, glow } = paint(c);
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
}
function brick(c: Ctx, x: number, y: number, color: string) {
  const { box } = paint(c);
  for (const dx of [-8, 3]) box(x + dx, y - 3, 6, 5, 1, color, '#662634', 1);
  box(x - 12, y, 24, 12, 2, color, '#672832', 1.7);
  box(x - 11, y + 1, 22, 3, 1, '#fff6');
}
const bricks = ['#ffbe27', '#e13a49', '#15ba88', '#4d91fd'];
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
function castle(c: Ctx, count: number, level: number) {
  const { stroke, path, box } = paint(c);
  courses.slice(0, count).forEach(([x, y], i) => brick(c, x, y, bricks[(i + level) % 4]));
  if (count < courses.length) return;
  box(-6, -1, 12, 13, 4, '#792e23');
  for (const x of [-22, 22]) {
    if (level > 1) brick(c, x, -36, '#ffb833');
    const y = level > 1 ? -39 : -27;
    path([x - 14, y, x, y - 18, x + 14, y], level > 2 ? '#167dbb' : '#db2a4b', '#682635', 1.5);
  }
  stroke([0, -27, 0, -57], '#693024', 2);
  path([0, -57, 19, -51, 0, -45], '#fd3447');
}
function dumbbell(c: Ctx, x: number, y: number) {
  const { box, vertical } = paint(c);
  box(x - 22, y - 4, 44, 8, 3, '#deeffc', '#142846', 2);
  for (const a of [-23, 12]) box(x + a, y - 14, 11, 28, 4, vertical(y - 14, 28, '#6a93db', '#345590', '#182d54'), '#20213f', 2);
}

export function bobek(c: Ctx, life: Life, now: number, santa: boolean, react: boolean, mirrored: boolean) {
  const { box, oval, path, vertical, radial, stroke } = paint(c);
  const { x, y, rest, scale, walk, stride, flip, phase } = pose(life, now);
  const task = phase === 1 ? life.scene : null;
  const t = (now - life.start) / 1000,
    breathe = sin(t * 3.1);
  const energy = unit(life.needs.energy / 80);
  const step = sin(stride) * walk * (0.68 + 0.32 * energy);
  const model = life.castles?.[life.home] ?? 0;
  if (model) {
    c.save();
    c.translate(202, 196);
    c.scale(0.62, 0.62);
    castle(c, courses.length, model);
    c.restore();
  }
  const back = task === 'window' && !react;
  const pc = task === 'work' || task === 'game';
  const sleep = rest > 0.6;
  const cycle = Math.max(0, (now - life.start - walkMs) / 1100);
  const progress = cycle % 1;
  const count = Math.min(courses.length, Math.floor(cycle));
  const building = task === 'bricks' && count < courses.length;
  const lean = building ? 0.35 * (1 + Math.cos(progress * Math.PI * 2)) : 0;
  const wave = task === 'tree' ? 0.5 + 0.5 * sin(t * 3) : 0;
  const lift = task === 'sport' ? 0.5 + 0.5 * sin(t * 4) : 0;
  const snack = task === 'meal' || task === 'tea' ? smooth((sin(t * 2.3) + 0.25) * 1.25) : 0;
  const angle = react ? 0 : pc || task === 'meal' || task === 'tree' || task === 'tea' ? 1 : walk * 0.9;
  const typing = task === 'work';
  const seated = task === 'read' || task === 'bricks' || task === 'game';
  const squash = (seated ? 12 : 0) + lean * 14 + lift * 6 + walk * 5 * (1 - energy);
  const edge = '#733119',
    shirt = santa ? '#bb152e' : '#d42137',
    outline = '#83142a';
  if (pc) monitor(c, t, task);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  if (!sleep) oval(0, 2, 63, 12, '#4214294d');
  if (flip) c.scale(-1, 1);
  c.translate(0, -Math.abs(step) * 9 - rest * 12);
  c.rotate(-rest * 1.17 + step * 0.055);
  if (!back && !sleep) tail(c, t, walk, false);
  // Separate feet, hips, breathing torso and articulated shoulders.
  for (const s of [-1, 1]) {
    const px = s * (24 + step * 13),
      py = -11 - Math.max(0, s * step) * 14;
    oval(px, py - 9, 15, 20, '#a24821', edge, 2);
    oval(px + 3, py, 21, seated ? 15 : 11, vertical(py - 11, 23, '#e99b46', '#983719'), edge, 2.5);
    for (let i = 0; i < 2; i++) stroke([px + 7 + i * 5, py + 4, px + 6 + i * 5, py + 9], edge, 1.5);
  }
  c.translate(lean * 10, squash + 2 * breathe);
  oval(0, -60, 46, 48, radial(10, -74, 64, '#ff6852', shirt, '#89122a'), outline, 3);
  box(-38, -31, 76, 15, 7, santa ? '#fff5d7' : shirt, outline, 2);
  oval(0, -93, 46, 18, santa ? '#fff1c8' : '#a1112a', outline, 2);
  if (!back) {
    if (santa) {
      box(-44, -49, 88, 11, 5, '#422338');
      box(-10 + angle * 10, -53, 21, 18, 4, '#ffc549');
      box(-5 + angle * 10, -49, 11, 10, 1, '#563726');
    } else {
      c.save();
      c.translate(angle * 14, -48);
      if (mirrored !== flip) c.scale(-1, 1);
      c.fillStyle = 'white';
      c.font = '900 23px sans-serif';
      c.textAlign = 'center';
      c.fillText('PL', 0, 0);
      c.restore();
    }
  } else tail(c, t, 0, true);
  c.save();
  c.translate(angle * 7 + lean * 5, -136 + sin(t * 3) * 1.5 + snack * 2);
  c.rotate(sin(t * 2) * 0.04 + snack * -0.11 + lean * 0.12 + rest * 0.23 + (react ? 0.09 : 0));
  head(c, t, angle, sleep, back, santa, react, task === 'read' || task === 'bricks' ? 1 : pc ? 0.4 : 0);
  c.restore();

  const swing = Math.cos(Math.PI * smooth((((t + 0.3) % 3) - 0.25) / 0.85));
  const book = task === 'read',
    gaming = task === 'game';
  let left: Point = [-42 + step * 20, -49 + step * 6],
    right: Point = [44 - step * 20, -50 - step * 6];
  if (book) {
    left = [-38, -54];
    right = [40, -53];
  }
  if (gaming) {
    left = [-5, -55 + sin(t * 11) * 2];
    right = [45, -55 + sin(t * 9) * 3];
  }
  if (typing) {
    // Solve the wrists in desk coordinates, compensating for breathing and depth.
    const keys = (226 - y) / scale - squash - 2 * breathe;
    left = [(373 - x) / scale, keys + sin(t * 14) * 3];
    right = [(407 - x) / scale, keys + sin(t * 14 + 3) * 3];
  }
  if (task === 'sport') {
    left = [-65, -57 - lift * 73];
    right = [65, -57 - lift * 73];
  }
  // Keep the blocks planted on the rug while the torso leans and breathes.
  const floorX = 53 - lean * 10,
    floorY = -8 - squash - 2 * breathe;
  if (building) {
    const [dx, dy] = courses[count];
    const stacking = progress < 0.72 ? smooth(progress / 0.72) : 1 - smooth((progress - 0.72) / 0.28);
    right = [mix(-12 - lean * 10, floorX + dx, stacking), floorY - 13 + dy * stacking - 26 * sin(Math.PI * stacking)];
    left = [-42, -53 + Math.cos(t * 3) * 6];
  } else if (task === 'bricks') {
    left = [-58, -88 + sin(t * 8) * 11];
    right = [58, -88 + sin(t * 8) * 11];
  }
  if (task === 'tree') right = [63, -77 - wave * 34];
  if (task === 'meal' || task === 'tea') right = [56 - snack * 36, -56 - snack * 39];
  if (sleep) {
    right = [12, -73];
    left = [-25, -71];
  }
  if (react && (!task || task === 'window')) right = [58 + sin(t * 11) * 8, -103];
  for (const [side, [px, py]] of [
    [-1, left],
    [1, right],
  ] as const) {
    const arm = typing
      ? [side * 32, -67, (side * 39 + px) / 2, -52, px, py]
      : [side * 34, -77, (side * 50 + px) / 2, (py - 75) / 2 + 7, px, py];
    stroke(arm, outline, 25);
    stroke(arm, shirt, 20);
    if (santa) stroke([px + (arm[2] - px) * 0.34, py + (arm[3] - py) * 0.34, px, py], '#fff4d8', 22);
  }
  if (book) {
    path([-39, -81, 1, -70, 41, -81, 42, -41, 1, -31, -39, -41], '#155292', '#19304a', 2);
    stroke([-36, -81, 1, -71, 38, -81], '#ffeec7', 5);
    path([1, -71, 1 + 36 * swing, -86, 1 + 36 * swing, -51, 1, -39], '#fff6d8');
    stroke([1, -70, 1, -32], '#213960', 3);
  }
  if (gaming) {
    box(-12, -66, 66, 23, 10, '#212238', '#d0eafa', 2);
    box(11, -60, 21, 4, 2, '#4febff');
    for (let i = 0; i < 2; i++) oval(36 + i * 6, -54, 2.5, 2.5, i ? '#ff6485' : '#ffd756');
  }
  if (task === 'sport') {
    dumbbell(c, ...left);
    dumbbell(c, ...right);
  }
  if (task === 'bricks') {
    c.save();
    c.translate(floorX, floorY);
    const level = Math.min(3, model + 1);
    castle(c, count + (building && progress >= 0.72 ? 1 : 0), level);
    c.restore();
    for (let i = 1; i <= Math.min(3, courses.length - count - 1); i++)
      brick(c, -11 - lean * 10 - i * 23, floorY, bricks[(i + count + level) % 4]);
    if (building && progress < 0.72) brick(c, right[0], right[1] + 13, bricks[(count + level) % 4]);
  }
  if (task === 'tea') {
    oval(right[0] + 7, right[1] - 8, 12, 10, '#f4c578', edge, 3);
    box(right[0] - 18, right[1] - 18, 27, 26, 7, '#13a7aa', '#124963', 2);
    oval(right[0] - 5, right[1] - 18, 13, 4, '#75361a', '#fff3bd', 2);
    for (let i = 0; i < 3; i++) oval(right[0] - 8 + sin(t * 4 + i) * 4, right[1] - 22 - ((t * 15 + i * 8) % 24), 3, 5, '#fff9');
  }
  if (task === 'meal') {
    stroke([right[0], right[1], right[0] - 12, right[1] - 19], '#ffe4b2', 4);
    oval(right[0] - 14, right[1] - 17, 12, 7, '#ffc054', edge, 1.5, 0.4);
  }
  if (task === 'tree')
    oval(right[0] + 11, right[1] - 9, 13, 13, radial(right[0] + 7, right[1] - 11, 17, 'white', '#ff5636', '#bc162e'), edge, 2);
  for (const [px, py] of [left, right]) {
    oval(px, py, 12, 12, radial(px - 3, py - 4, 17, '#ffbd65', '#bc5724'), edge, 2);
    for (const i of [-3, 2]) stroke([px + i, py + 6, px + i, py + 10], edge, 1);
  }
  c.restore();
  if (sleep) {
    const lift = 2 * sin(t * 3.1);
    box(93, 232 + lift, 70, 54 - lift, 10, vertical(232, 54, '#439897', '#155374'), '#502630', 2);
    box(92, 233 + lift, 13, 52 - lift, 5, '#fff1c8');
    for (let i = 112; i < 161; i += 16) box(i, 235 + lift, 4, 48 - lift, 2, '#ffffff27');
    for (let i = 0; i < 3; i++) {
      const n = (t * 0.42 + i / 3) % 1;
      c.save();
      c.globalAlpha = sin(Math.PI * n);
      c.fillStyle = '#fff9da';
      c.font = 'bold ' + (12 + n * 12) + 'px sans-serif';
      if (mirrored) c.scale(-1, 1);
      c.fillText('z', (mirrored ? -1 : 1) * (91 + n * 25), 179 - 40 * n);
      c.restore();
    }
  }
}
