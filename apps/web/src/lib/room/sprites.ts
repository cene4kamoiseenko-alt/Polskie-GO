import type { Ctx } from './paint';

export type Artwork = { parts: HTMLImageElement; toys?: HTMLImageElement; heads?: HTMLImageElement };
// Source rectangles use the unscaled artist's sheets. The shipped WebPs
// are smaller, and all joints are positioned in logical room coordinates.
type Rect = [number, number, number, number];
const parts = {
  hoodie: [15, 36, 296, 280],
  hoodBack: [326, 38, 290, 279],
  coat: [625, 42, 309, 283],
  coatBack: [938, 40, 306, 284],
  sleeve: [65, 340, 187, 290],
  cuff: [359, 340, 211, 290],
  paw: [665, 378, 200, 215],
  foot: [953, 375, 262, 220],
  tail: [6, 658, 315, 225],
  book: [332, 655, 275, 242],
  pad: [630, 668, 295, 211],
  weight: [942, 680, 305, 186],
  tree: [16, 888, 292, 357],
  cup: [344, 910, 250, 304],
  fork: [625, 930, 256, 312],
  table: [920, 901, 322, 342],
} satisfies Record<string, Rect>;
const toys = {
  red: [24, 95, 373, 236],
  yellow: [440, 95, 372, 235],
  green: [858, 95, 375, 236],
  blue: [26, 510, 371, 237],
  castle: [424, 409, 410, 404],
  bauble: [898, 399, 290, 430],
  quilt: [380, 905, 471, 293],
} satisfies Record<string, Rect>;
const faces = {
  front: [
    [20, 25, 413, 375],
    [0, 438, 441, 410],
  ],
  right: [
    [470, 25, 405, 375],
    [450, 438, 440, 410],
  ],
  back: [
    [898, 25, 412, 375],
    [902, 438, 421, 410],
  ],
  closed: [
    [1346, 25, 425, 375],
    [1326, 438, 448, 410],
  ],
} satisfies Record<string, [Rect, Rect]>;
export function sprites(c: Ctx, art: Artwork) {
  function draw(image: HTMLImageElement, size: number, rect: Rect, x: number, y: number, w: number, h: number) {
    const k = image.naturalWidth / size;
    c.drawImage(image, rect[0] * k, rect[1] * k, rect[2] * k, rect[3] * k, x - w / 2, y - h / 2, w, h);
  }
  function part(id: keyof typeof parts, x: number, y: number, w: number, h: number) {
    draw(art.parts, 1254, parts[id], x, y, w, h);
  }
  function face(id: keyof typeof faces, santa: boolean) {
    if (!art.heads) return;
    if (santa) draw(art.heads, 1774, faces[id][1], -10, -11, 155, 141);
    else draw(art.heads, 1774, faces[id][0], 0, 0, 134, 121);
  }
  function toy(id: keyof typeof toys, x: number, y: number, w: number, h: number) {
    if (art.toys) draw(art.toys, 1254, toys[id], x, y, w, h);
  }
  return { part, face, toy };
}

export function shadow(c: Ctx, x: number, y: number, w: number, h: number) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, '#220f0bd9');
  g.addColorStop(0.55, '#28120770');
  g.addColorStop(1, '#28120700');
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
