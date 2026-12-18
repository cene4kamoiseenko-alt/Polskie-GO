import { paint, type Ctx } from './paint';
import { shadow, sprites, type Artwork } from './sprites';
import opole from '../../assets/room/opole.webp';
import lodz from '../../assets/room/lodz.webp';
import krakow from '../../assets/room/krakow.webp';
import warszawa from '../../assets/room/warszawa.webp';
import comfort from '../../assets/room/comfort.webp';
import expressions from '../../assets/room/expressions.webp';
import heads from '../../assets/room/heads.webp';
import toys from '../../assets/room/toys.webp';
import parts from '../../assets/room/parts.webp';

const rooms = {
  'housing-opole': { view: opole, window: [180, 43, 372, 210], lamp: [257, 222] },
  'housing-lodz': { view: lodz, window: [162, 39, 384, 218], lamp: [236, 221] },
  'housing-krakow': { view: krakow, window: [205, 53, 343, 218], lamp: [249, 229] },
  'housing-warszawa': { view: warszawa, window: [154, 53, 402, 231], lamp: [217, 234] },
};
export const roomFor = (slug: string) => rooms[slug as keyof typeof rooms] ?? rooms['housing-opole'];
export const width = 500,
  height = 480;

function load(src: string) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

export async function loadRoom(home: string, preview: boolean) {
  const [view, props, decor, faces, extras, emotions] = await Promise.all([
    load(roomFor(home).view),
    load(parts),
    load(comfort),
    preview ? undefined : load(heads),
    preview ? undefined : load(toys),
    preview ? undefined : load(expressions).catch(() => undefined),
  ]);
  return { view, parts: props, comfort: decor, heads: faces, toys: extras, expressions: emotions };
}

export function interior(c: Ctx, winter: boolean, dark: boolean, art: Artwork & { view: HTMLImageElement }) {
  const { part, item } = sprites(c, art);
  c.drawImage(art.view, 0, 0, width, height);
  // The furniture is painted once, while objects Bobek can pick up
  // are drawn by the actor layer at their resting or held positions.
  shadow(c, 136, 262, 31, 7);
  item('rabbit', 136, 236, 39, 55);
  if (winter) {
    shadow(c, 56, 410, 66, 14);
    part('tree', 54, 337, 128, 158);
    shadow(c, 43, 430, 50, 9);
    item('gifts', 40, 407, 58, 54);
  }
  shadow(c, 452, 443, 68, 15);
  item('table', 450, 390, 127, 111);
  shadow(c, 417, 456, 34, 8);
  item('lantern', 420, 423, 47, 66);
  shadow(c, 183, 390, 85, 16);
  item('cushion', 183, 367, 135, 59);
  shadow(c, 100, 455, 51, 10);
  item('basket', 100, 426, 75, 63);

  const { glow } = paint(c);
  if (dark) {
    c.fillStyle = '#100f395e';
    c.fillRect(0, 0, width, height);
    glow(465, 125, 99, '#ffb33849');
    glow(265, 238, 72, '#ffa83438');
  } else {
    // Diffuse daylight from the window and soft stripes on the rug.
    c.save();
    c.globalCompositeOperation = 'screen';
    glow(281, 99, 211, '#ffd3a34a');
    const light = c.createLinearGradient(0, 112, 0, 459);
    light.addColorStop(0, '#ffecb820');
    light.addColorStop(1, '#ffe39900');
    c.fillStyle = light;
    c.transform(1, 0, -0.55, 1, 65, 0);
    for (const x of [198, 258, 318]) c.fillRect(x, 112, 53, 352);
    c.restore();
  }
  glow(417, 425, 66, dark ? '#ff9b1375' : '#ffaf333b');
  if (winter) glow(50, 336, 107, '#ff951326');
}

export function lights(c: Ctx, t: number, winter: boolean, home: string) {
  const { glow, oval } = paint(c);
  const {
    lamp,
    window: [x, y, right, bottom],
  } = roomFor(home);
  glow(lamp[0], lamp[1], 25 + Math.sin(t * 3) * 4, '#ffbb4466');
  glow(417, 427, 29 + Math.sin(t * 4.5) * 3, '#ffdc6670');
  // Slower dust motes inside, independent of the outside snowfall.
  for (let i = 1; i <= 13; i++) {
    const a = 0.25 + 0.22 * Math.sin(t * 1.6 + i);
    c.globalAlpha = a;
    oval(116 + ((i * 99.3) % 271) + 12 * Math.sin(i + t * 0.5), 170 + ((t * 5 + i * 43) % 174), 1, 1, '#fff2ab');
  }
  c.globalAlpha = 1;
  if (!winter) return;
  for (const [a, b] of [
    [48, 278],
    [63, 317],
    [42, 356],
    [87, 365],
  ]) {
    glow(a, b, 11 + Math.sin(t * 3 + b) * 6, '#ffd559aa');
  }
  c.save();
  c.beginPath();
  c.roundRect(x, y, right - x, bottom - y, home === 'housing-krakow' ? [69, 69, 0, 0] : 0);
  c.clip();
  for (let i = 1; i < 53; i++) {
    const s = 0.6 + (i % 5) * 0.24;
    const px = x + ((i * 73.67) % (right - x)) + Math.sin(t + i) * 7;
    const py = y + ((i * 29.7 + t * 20 * s) % (bottom - y));
    oval(px, py, s, s, '#ffffffe0');
  }
  c.restore();
}
