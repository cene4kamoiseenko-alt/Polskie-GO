import type { Ctx } from './paint';
import type { Artwork } from './sprites';
import { shadow } from './sprites';

export const furniture = {
  'bed-cozy': [21, 44, 395, 340],
  desk: [424, 86, 400, 286],
  bookshelf: [849, 31, 392, 352],
  sofa: [5, 487, 438, 304],
  lamp: [489, 409, 277, 396],
  plant: [877, 424, 332, 377],
  'rug-red': [5, 880, 431, 312],
  'poster-poland': [468, 814, 317, 428],
  'map-wall': [827, 860, 416, 350],
} satisfies Record<string, [number, number, number, number]>;
export type Furniture = keyof typeof furniture;
export const isFurniture = (key: string): key is Furniture => Object.hasOwn(furniture, key);
export function drawFurniture(c: Ctx, art: Artwork, id: Furniture, x: number, y: number, w: number, h: number) {
  const image = art.furniture;
  if (!image) return;
  const [sx, sy, sw, sh] = furniture[id];
  const r = image.naturalWidth / 1254;
  c.drawImage(image, sx * r, sy * r, sw * r, sh * r, x - w / 2, y - h / 2, w, h);
}

export function furnish(c: Ctx, art: Artwork, items: readonly string[]) {
  const place = (id: Furniture, x: number, y: number, w: number, h: number) => {
    if (items.includes(id)) drawFurniture(c, art, id, x, y, w, h);
  };
  place('bookshelf', 78, 58, 162, 100);
  place('poster-poland', 107, 157, 107, 98);
  place('map-wall', 444, 97, 96, 81);
  if (items.includes('rug-red')) {
    // Draw horizontal strips along the floor's perspective lines.
    const img = art.furniture;
    if (img) {
      const r = img.naturalWidth / 1254;
      const [sx, sy, sw, sh] = furniture['rug-red'];
      for (let i = 0; i < 70; i++) {
        const w = 256 + 1.85 * i;
        c.drawImage(img, sx * r, (sy + (sh * i) / 70) * r, sw * r, (sh * r) / 70, 250 - w / 2, 326 + i * 2, w, 2.4);
      }
    }
  }
  if (items.includes('bed-cozy')) {
    shadow(c, 84, 319, 105, 14);
    place('bed-cozy', 82, 259, 201, 128);
  }
  if (items.includes('desk')) {
    // Preserve the computer and keyboard on the original work surface.
    c.save();
    c.beginPath();
    c.rect(375, 249, 125, 83);
    c.clip();
    place('desk', 440, 277, 136, 104);
    c.restore();
  }
  place('lamp', 378, 209, 46, 71);
  if (items.includes('plant')) {
    shadow(c, 409, 328, 32, 8);
    place('plant', 409, 295, 58, 67);
  }
}
