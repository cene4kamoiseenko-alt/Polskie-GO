import { walkMs, type Life, type Activity } from '../routine';
import { sprites, shadow, type Artwork } from './sprites';
import { paint, type Ctx } from './paint';

type Point = [number, number];
// Ground contacts in the room's local coordinates, shared by the four backdrops.
const stations: Record<Life['from'], Point> = {
  door: [244, 446],
  read: [212, 409],
  game: [331, 359],
  window: [266, 324],
  sport: [238, 414],
  meal: [331, 430],
  bricks: [245, 428],
  tea: [315, 413],
  tree: [185, 415],
  work: [366, 333],
  sleep: [149, 278],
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
  const y = mix(y0, y1, part) + sin(Math.PI * part) * Math.max(0, 397 - (y0 + y1) / 2);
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
  return { x, y, walk, stride, flip, rest, phase, scale: mix(0.91 + (y - 320) * 0.00255, 0.68, rest) };
}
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
  const { part, face, toy } = sprites(c, art);
  function castle(count: number, level: number) {
    if (count === courses.length) {
      const size = 58 + 7 * level;
      toy('castle', 0, 12 - size / 2, size, size);
    } else {
      courses.slice(0, count).forEach(([dx, dy], i) => toy(bricks[(i + level) % 4], dx, dy + 4, 24, 16));
    }
  }
  const { x, y, rest, scale, walk, stride, flip, phase } = pose(life, now);
  const task = phase === 1 ? life.scene : null;
  const t = (now - life.start) / 1000,
    breathe = sin(t * 3.1);
  const energy = unit(life.needs.energy / 80);
  const step = sin(stride) * walk * (0.68 + 0.32 * energy);
  const model = life.castles?.[life.home] ?? 0;
  if (model) {
    c.save();
    c.translate(282, 227);
    c.scale(0.51, 0.51);
    castle(courses.length, model);
    c.restore();
  }
  const back = (task === 'window' || task === 'work') && !react;
  const blink = (t + 0.67) % 3.8 < 0.115;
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
  const angle = react ? 0 : pc || task === 'meal' || task === 'tree' || task === 'tea' ? 1 : walk;
  const typing = task === 'work';
  const seated = task === 'read' || task === 'bricks' || task === 'game';
  const squash = (seated ? 12 : 0) + lean * 14 + lift * 6 + walk * 5 * (1 - energy);
  if (pc) monitor(c, t, task);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  shadow(c, -rest * 68, 0, 83 + rest * 48, 19);
  if (flip) c.scale(-1, 1);
  c.translate(0, -Math.abs(step) * 7 - rest * 10);
  c.rotate(-rest * 1.28 + step * 0.045);
  function tail() {
    c.save();
    c.translate(back ? 8 : -23, back ? -53 : -32);
    c.rotate((back ? -0.5 : 0.04) + sin(t * 2) * 0.09 + walk * 0.16);
    part('tail', -32, 0, 89, 52);
    c.restore();
  }
  if (!back && !sleep) tail();
  for (const s of [-1, 1]) {
    const px = s * (22 + step * 14);
    const py = -16 - Math.max(0, s * step) * 12;
    part('foot', px, py, seated ? 47 : 40, 35);
  }
  c.translate(lean * 10, squash + 2 * breathe);
  // The far arm of the typing pose passes behind the body.
  if (typing) {
    const wrist = (448 - x) / scale;
    const elevation = (245 - y) / scale - squash - 2 * breathe + sin(t * 14 + 3) * 3;
    sleeve(32, -74, wrist, elevation);
    part('paw', wrist, elevation, 29, 30);
  }
  c.save();
  if (flip) c.scale(-1, 1); // The PL lettering must stay readable.
  part(santa ? (back ? 'coatBack' : 'coat') : back ? 'hoodBack' : 'hoodie', 0, -61, 103, 95);
  c.restore();
  if (back) tail();
  c.save();
  c.translate(angle * 7 + lean * 5, -138 + sin(t * 3) * 1.5 + snack * 2);
  c.rotate(sin(t * 2) * 0.042 - snack * 0.11 + lean * 0.13 + rest * 0.24 + (react ? 0.09 : 0));
  const side = angle > 0.28;
  face(back ? 'back' : sleep || (blink && !side) ? 'closed' : side ? 'right' : 'front', santa);
  c.restore();

  const swing = Math.cos(Math.PI * smooth((((t + 0.3) % 3) - 0.25) / 0.85));
  const book = task === 'read',
    gaming = task === 'game';
  let left: Point = [-42 + step * 20, -49 + step * 6],
    right: Point = [44 - step * 20, -50 - step * 6];
  if (book) {
    left = [-40, -48];
    right = [40, -48];
  }
  if (gaming) {
    left = [-9, -53 + sin(t * 11) * 2];
    right = [49, -53 + sin(t * 9) * 3];
  }
  if (typing) {
    // Solve the wrists in desk coordinates, compensating for breathing and depth.
    const keys = (245 - y) / scale - squash - 2 * breathe;
    right = [(418 - x) / scale, keys + sin(t * 14) * 3];
  }
  if (task === 'sport') {
    left = [-76, -57 - lift * 69];
    right = [76, -57 - lift * 69];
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
  if (task === 'tree') right = [69, -65 - wave * 33];
  if (task === 'meal' || task === 'tea')
    right = task === 'tea' ? [66 - snack * 13, -52 - snack * 37] : [69 - snack * 17, -48 - snack * 29];
  if (sleep) {
    right = [12, -73];
    left = [-25, -71];
  }
  if (react && (!task || task === 'window')) right = [58 + sin(t * 11) * 8, -103];
  // The sleeve pivots at the shoulder and ends at the same joint as its prop.
  function sleeve(sx: number, sy: number, px: number, py: number) {
    const length = Math.hypot(px - sx, py - sy);
    c.save();
    c.translate(sx, sy);
    c.rotate(Math.atan2(sx - px, py - sy));
    part(santa ? 'cuff' : 'sleeve', 0, length / 2 - 3, 32, length + 19);
    c.restore();
  }
  if (!typing) sleeve(-35, -72, ...left);
  sleeve(35, -72, ...right);
  if (book) {
    part('book', 0, -51, 87, 67);
    // One thin sheet travels across the top of the spine.
    if (Math.abs(swing) < 0.99) {
      c.beginPath();
      c.moveTo(0, -69);
      c.quadraticCurveTo(swing * 20, -86, swing * 36, -82);
      c.lineTo(swing * 35, -72);
      c.lineTo(0, -65);
      c.fillStyle = '#fff3cb';
      c.fill();
    }
  }
  if (gaming) part('pad', 20, -51, 76, 48);
  if (task === 'sport') {
    for (const [px, py] of [left, right]) part('weight', px, py, 62, 36);
  }
  if (task === 'bricks') {
    c.save();
    c.translate(floorX, floorY);
    const level = Math.min(3, model + 1);
    castle(count + (building && progress >= 0.72 ? 1 : 0), level);
    c.restore();
    for (let i = 1; i <= Math.min(3, courses.length - count - 1); i++)
      toy(bricks[(i + count + level) % 4], -11 - lean * 10 - i * 23, floorY + 4, 24, 16);
    if (building && progress < 0.72) toy(bricks[(count + level) % 4], right[0], right[1] + 16, 24, 16);
  }
  if (task === 'tea') part('cup', right[0] - 14, right[1] - 11, 45, 54);
  if (task === 'meal') part('fork', right[0] - 9, right[1] - 13, 36, 45);
  if (task === 'tree') toy('bauble', right[0] + 7, right[1] + 11, 28, 40);
  if (!typing) part('paw', left[0], left[1], 29, 30);
  c.scale(-1, 1);
  part('paw', -right[0], right[1], 29, 30);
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
