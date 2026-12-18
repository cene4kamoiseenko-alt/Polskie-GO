import { type Life } from '../routine';
import { pose } from './motion';

// Coordinates match the 500 × 480 scene, independent of screen density.
// Small foreground objects take priority over the furniture behind them.
export const objects = [
  { x: 409, y: 290, rx: 28, ry: 27, pl: 'roślina', ru: 'растение', uk: 'рослина', en: 'plant', needs: 'plant' },
  { x: 378, y: 201, rx: 22, ry: 34, pl: 'lampa', ru: 'лампа', uk: 'лампа', en: 'lamp', needs: 'lamp' },
  { x: 444, y: 97, rx: 48, ry: 42, pl: 'mapa', ru: 'карта', uk: 'мапа', en: 'map', needs: 'map-wall' },
  { x: 107, y: 157, rx: 53, ry: 49, pl: 'plakat', ru: 'плакат', uk: 'плакат', en: 'poster', needs: 'poster-poland' },
  { x: 78, y: 58, rx: 81, ry: 50, pl: 'regał', ru: 'стеллаж', uk: 'стелаж', en: 'bookcase', needs: 'bookshelf' },
  { x: 136, y: 237, rx: 25, ry: 30, pl: 'królik', ru: 'кролик', uk: 'кролик', en: 'rabbit' },
  { x: 42, y: 409, rx: 40, ry: 30, pl: 'prezenty', ru: 'подарки', uk: 'подарунки', en: 'presents', winter: true },
  { x: 55, y: 338, rx: 62, ry: 78, pl: 'choinka', ru: 'ёлка', uk: 'ялинка', en: 'Christmas tree', winter: true },
  { x: 100, y: 426, rx: 40, ry: 36, pl: 'klocki', ru: 'кубики', uk: 'кубики', en: 'building blocks' },
  { x: 420, y: 423, rx: 26, ry: 36, pl: 'latarenka', ru: 'фонарик', uk: 'ліхтарик', en: 'lantern' },
  { x: 420, y: 334, rx: 27, ry: 26, pl: 'kubek', ru: 'кружка', uk: 'кухоль', en: 'mug', held: 'tea' },
  { x: 453, y: 369, rx: 40, ry: 22, pl: 'pierogi', ru: 'вареники', uk: 'вареники', en: 'dumplings' },
  { x: 178, y: 399, rx: 38, ry: 23, pl: 'książka', ru: 'книга', uk: 'книжка', en: 'book', held: 'read' },
  {
    x: 351,
    y: 384,
    rx: 34,
    ry: 25,
    pl: 'pad do gier',
    ru: 'геймпад',
    uk: 'геймпад',
    en: 'game controller',
    held: 'game',
  },
  { x: 183, y: 338, rx: 86, ry: 59, pl: 'kanapa', ru: 'диван', uk: 'диван', en: 'sofa', needs: 'sofa' },
  { x: 183, y: 367, rx: 68, ry: 30, pl: 'poduszka', ru: 'подушка', uk: 'подушка', en: 'cushion' },
  { x: 447, y: 200, rx: 56, ry: 40, pl: 'komputer', ru: 'компьютер', uk: 'комп’ютер', en: 'computer' },
  { x: 444, y: 252, rx: 67, ry: 20, pl: 'biurko', ru: 'письменный стол', uk: 'письмовий стіл', en: 'desk' },
  { x: 113, y: 288, rx: 112, ry: 70, pl: 'łóżko', ru: 'кровать', uk: 'ліжко', en: 'bed' },
  { x: 274, y: 135, rx: 96, ry: 98, pl: 'okno', ru: 'окно', uk: 'вікно', en: 'window' },
  { x: 251, y: 413, rx: 154, ry: 64, pl: 'dywan', ru: 'ковёр', uk: 'килим', en: 'rug' },
] as const;
export type RoomObject = (typeof objects)[number];

export function visibleObject(obj: RoomObject, winter: boolean, items: readonly string[] = []) {
  if ('winter' in obj && !winter) return false;
  if ('needs' in obj && !items.includes(obj.needs)) return false;
  if (obj.pl === 'poduszka' && items.includes('sofa')) return false;
  return true;
}

export function objectAt(x: number, y: number, life: Life, time: number, winter: boolean) {
  const p = pose(life, time);
  // A tap on Bobek, even in front of an object, always triggers his phrase.
  if (p.rest > 0.5 && x < 175 && y > 182 && y < 304) return;
  if (Math.abs(x - p.x) < 64 * p.scale && y > p.y - 217 * p.scale && y < p.y + 17 * p.scale) return;
  return objects.find((obj) => {
    if (!visibleObject(obj, winter, life.items)) return false;
    if ('held' in obj && (obj.held === life.scene || (obj.held === 'tea' && life.scene === 'water')) && p.phase === 1)
      return false;
    return ((x - obj.x) / obj.rx) ** 2 + ((y - obj.y) / obj.ry) ** 2 <= 1;
  });
}
