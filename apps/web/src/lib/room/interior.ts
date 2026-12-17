import { paint, type Ctx } from './paint';
import { shadow, sprites, type Artwork } from './sprites';
import opole from '../../assets/room/opole.webp';
import lodz from '../../assets/room/lodz.webp';
import krakow from '../../assets/room/krakow.webp';
import warszawa from '../../assets/room/warszawa.webp';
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
  const [view, props, faces, extras] = await Promise.all([
    load(roomFor(home).view),
    load(parts),
    preview ? undefined : load(heads),
    preview ? undefined : load(toys),
  ]);
  return { view, parts: props, heads: faces, toys: extras };
}

export function interior(c: Ctx, winter: boolean, dark: boolean, art: Artwork & { view: HTMLImageElement }) {
  const { part } = sprites(c, art);
  c.drawImage(art.view, 0, 0, width, height);
  if (winter) {
    shadow(c, 56, 410, 66, 14);
    part('tree', 54, 337, 128, 158);
  }
  shadow(c, 450, 439, 66, 15);
  part('table', 450, 385, 116, 121);
  if (dark) {
    c.fillStyle = '#100f394d';
    c.fillRect(0, 0, width, height);
    const { glow } = paint(c);
    glow(465, 125, 99, '#ffb33849');
    glow(265, 238, 72, '#ffa83438');
  }
}

export function lights(c: Ctx, t: number, winter: boolean, home: string) {
  const { glow, oval } = paint(c);
  const {
    lamp,
    window: [x, y, right, bottom],
  } = roomFor(home);
  glow(lamp[0], lamp[1], 25 + Math.sin(t * 3) * 4, '#ffbb4466');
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
