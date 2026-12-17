import { paint, type Ctx } from './paint';
import opole from '../../assets/cities/opole@640.webp';
import lodz from '../../assets/cities/lodz@640.webp';
import krakow from '../../assets/cities/krakow@640.webp';
import warszawa from '../../assets/cities/warszawa@640.webp';

const rooms = {
  'housing-opole': {
    view: opole,
    wall: '#ffc578',
    base: '#964629',
    trim: '#703421',
    fabric: '#257982',
    carpet: '#bc4545',
    wood: '#dd8b43',
    mirror: false,
  },
  'housing-lodz': {
    view: lodz,
    wall: '#c45c45',
    base: '#303649',
    trim: '#291f31',
    fabric: '#267991',
    carpet: '#185573',
    wood: '#d78043',
    mirror: true,
  },
  'housing-krakow': {
    view: krakow,
    wall: '#4d9b84',
    base: '#144956',
    trim: '#693722',
    fabric: '#a72e46',
    carpet: '#ba3945',
    wood: '#d68547',
    mirror: false,
  },
  'housing-warszawa': {
    view: warszawa,
    wall: '#525d89',
    base: '#242341',
    trim: '#2e2034',
    fabric: '#534ea1',
    carpet: '#494483',
    wood: '#dfab68',
    mirror: true,
  },
};
export const roomFor = (slug: string) => rooms[slug as keyof typeof rooms] ?? rooms['housing-opole'];
export const width = 500,
  height = 480;
export function facing(c: Ctx, flipped: boolean) {
  if (flipped) {
    c.translate(width, 0);
    c.scale(-1, 1);
  }
}
const bulbs = Array.from({ length: 22 }, (_, i) => [i * 24, 11 + 25 * Math.abs(Math.sin((i * Math.PI) / 7))]);
const ornaments = [
  [47, 279],
  [32, 303],
  [61, 310],
  [50, 326],
  [23, 342],
  [73, 350],
  [44, 364],
  [12, 374],
  [81, 383],
];
export function interior(c: Ctx, slug: string, winter: boolean, dark: boolean, city?: HTMLImageElement) {
  const { box, oval, stroke, path, vertical, radial, glow } = paint(c);
  const { wall, base, trim, fabric, wood, carpet, mirror } = roomFor(slug);
  const studio = slug === 'housing-lodz',
    royal = slug === 'housing-krakow',
    pent = slug === 'housing-warszawa';
  const gold = '#ffcd75',
    glass = '#92cce1',
    shadow = '#48152d55';
  c.save();
  facing(c, mirror);
  c.lineCap = c.lineJoin = 'round';
  box(0, 0, 500, 295, 0, vertical(0, 270, base, wall, wall, base));
  if (studio) {
    for (let i = 0; i < 12; i++)
      for (let j = -1; j < 11; j++) box(j * 53 + (i % 2) * 26, i * 20, 51, 18, 3, (i + j) % 3 ? '#ffc38b32' : '#6921242a');
  } else {
    for (let x = 0; x < 510; x += pent ? 60 : 24) {
      box(x, 0, 2, 218, 0, '#2b153221');
      if (royal) for (let y = 22; y < 185; y += 32) path([x + 12, y, x + 16, y + 7, x + 12, y + 14, x + 8, y + 7], '#ffe9b738');
    }
  }
  box(0, 197, 500, 75, 0, vertical(197, 75, base, trim));
  for (let i = 0; i < 500; i += 37) box(i + 2, 203, 31, 61, 3, base, '#ffc39756', 2);
  box(0, 194, 500, 9, 2, vertical(194, 9, gold, wood, trim));
  box(0, 263, 500, 12, 2, vertical(263, 12, wood, trim));
  // Boards converge below the window. Individual joints make distance legible.
  box(0, 275, 500, 206, 0, vertical(275, 203, trim, wood, '#bd6638', trim));
  let y = 275;
  for (let k = 0; k < 8; k++) {
    const h = 14 + k * 4;
    stroke([0, y, 500, y], shadow, 1.8);
    stroke([0, y + 1.6, 500, y + 1.6], '#ffd89662', 1);
    for (let i = -3; i < 4; i++) {
      const x = 250 + (i + (k % 2) / 2) * (90 + k * 12);
      stroke([x, y, x + (x - 250) * 0.09, y + h], shadow, 1.5);
      stroke([x + 13, y + h * 0.35, x + 52, y + h * 0.35], '#ffdd9e36', 1.8);
    }
    y += h;
  }
  glow(245, 278, 215, '#ffecacb5');
  for (const [w, h, color] of [
    [211, 90, '#3f1b2666'],
    [209, 86, trim],
    [207, 84, carpet],
    [195, 76, gold],
    [192, 73, carpet],
    [175, 65, '#ffffff38'],
    [173, 63, carpet],
  ] as const)
    oval(258, 381, w, h, color);
  for (let i = 0; i < 48; i++) {
    const a = (i / 24) * Math.PI,
      x = 258 + 183 * Math.cos(a),
      b = 381 + 68 * Math.sin(a);
    path([x - 4, b, x, b - 2.8, x + 4, b, x, b + 2.8], '#ffe5a99c');
  }
  // View and mouldings. A different skyline, window and finish in each home.
  const x = pent ? 90 : studio ? 128 : 151,
    w = pent ? 340 : 500 - 2 * x,
    radius = royal ? 84 : pent ? 5 : 18;
  box(x - 11, 34, w + 22, 184, Math.min(radius + 7, 89), shadow);
  box(x - 8, 31, w + 16, 179, radius + 4, trim, wood, 4);
  box(x, 39, w, 162, radius, glass, gold, 2);
  c.save();
  c.clip();
  if (city?.naturalWidth) {
    c.save();
    facing(c, mirror);
    const scale = Math.max(w / city.naturalWidth, 162 / city.naturalHeight);
    c.drawImage(
      city,
      250 - (city.naturalWidth * scale) / 2,
      120 - (city.naturalHeight * scale) / 2,
      city.naturalWidth * scale,
      city.naturalHeight * scale,
    );
    c.restore();
  }
  box(x, 39, w, 162, 0, dark ? '#142252a6' : '#ffe6b522');
  path([x + 18, 39, x + 50, 39, x + 7, 201, x - 30, 201], '#fff4');
  path([x + 62, 39, x + 68, 39, x + 24, 201, x + 16, 201], '#ffffff35');
  if (winter) for (let i = 0; i < 50; i++) oval(x + ((i * 61) % w), 41 + ((i * 47) % 155), (i % 3) + 0.6, 1.6, '#fffe');
  for (let i = 1; i < (pent ? 4 : 2); i++) box(x + (w / (pent ? 4 : 2)) * i - 3, 33, 7, 175, 0, trim);
  box(x, 94, w, 6, 0, trim);
  c.restore();
  box(x - 17, 201, w + 34, 14, 5, vertical(201, 14, '#fff2c2', wood, trim));
  if (!studio)
    for (const edge of [x, x + w]) {
      const sign = edge === x ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const p = edge + sign * (18 - k * 13);
        path(
          [p - 9, 24, p + 13, 24, p + 10 - sign * 26, 145, p + 16, 212, p - 15, 212, p - 9 - sign * 26, 145],
          vertical(24, 190, fabric, base, fabric),
          trim,
          1,
        );
      }
      box(edge - 17 - sign * 20, 135, 38, 10, 5, gold);
    }
  // Sleep nook with wall library or kitchen shelves.
  for (let j = 0; j < (pent ? 1 : 2); j++) {
    const top = 103 + j * 53;
    box(-8, top, 140, 11, 3, trim);
    box(-5, top, 137, 5, 3, wood);
    if (studio && j === 1) {
      for (let p = 10; p < 120; p += 35) {
        box(p, top - 28, 27, 28, 5, '#fff0c8', trim, 2);
        box(p, top - 31, 27, 7, 3, wood);
        box(p + 5, top - 19, 17, 9, 2, fabric);
      }
    } else {
      for (let i = 0; i < 9; i++) {
        const h = 21 + ((i * 13 + j * 7) % 21),
          left = 6 + i * 12;
        box(left, top - h, 11, h, 2, ['#6d2840', '#f9b851', '#397b73', '#284969', '#e76445'][(i + j * 2) % 5], trim);
        box(left + 1, top - h + 5, 9, 2, 0, gold);
      }
    }
  }
  // Lamp and its pool of light.
  const lamp = pent ? 50 : 77;
  stroke([lamp, 0, lamp, 47], trim, 3);
  glow(lamp, 64, 78, '#ffd56eac');
  oval(lamp, 62, 11, 9, '#fffadb');
  path([lamp - 27, 60, lamp - 10, 32, lamp + 10, 32, lamp + 27, 60], vertical(30, 32, trim, royal ? gold : base), gold, 2);
  oval(lamp, 60, 27, 4, '#ffe294');
  oval(78, 313, 107, 18, shadow);
  box(-12, 187, 45, 115, 16, vertical(190, 122, wood, trim), trim, 4);
  box(-10, 239, 178, 72, 13, vertical(240, 62, wood, trim), trim, 3);
  box(-10, 231, 173, 51, 17, vertical(230, 52, '#fffbd9', '#deb580'), trim, 2);
  oval(42, 231, 46, 19, '#fff5cd', '#d8a678', 3, -0.08);
  box(75, 239, 89, 50, 12, fabric, trim, 2);
  for (let i = 88; i < 165; i += 20) box(i, 242, 5, 42, 2, '#fff2c334');
  box(77, 240, 86, 9, 4, '#fff1c6');
  // Desk, screen and keyboard, all on the same side as the character's hands.
  oval(436, 312, 100, 16, shadow);
  for (const leg of [364, 476]) box(leg, 238, 17, 73, 4, vertical(237, 70, trim, wood, trim), trim, 2);
  box(420, 247, 81, 58, 4, base, trim, 2);
  for (let i = 0; i < 2; i++) {
    box(425, 252 + i * 25, 70, 21, 3, wood);
    box(450, 258 + i * 25, 18, 5, 2, gold);
  }
  box(349, 230, 167, 20, 6, vertical(230, 22, gold, wood, trim), trim, 2);
  box(423, 199, 13, 33, 4, '#322634');
  box(402, 223, 56, 7, 4, '#473648');
  box(373, 137, 115, 80, 7, '#282334', wood, 3);
  box(379, 144, 103, 64, 4, vertical(144, 64, '#473778', '#fd905c'));
  oval(447, 171, 13, 13, '#ffdc84');
  path([379, 194, 409, 163, 443, 190, 466, 178, 482, 192, 482, 208, 379, 208], '#463762');
  path([379, 200, 423, 182, 457, 197, 482, 193, 482, 208, 379, 208], '#242642');
  box(366, 225, 61, 9, 3, '#493950', '#efb98e');
  for (let i = 0; i < 9; i++) box(369 + 6 * i, 225, 4, 4, 1, '#ecd3b1');
  if (pent)
    for (let i = 0; i < 3; i++) {
      stroke([389 + i * 41, 0, 389 + i * 41, 66 + i * 13], trim, 2);
      oval(389 + i * 41, 66 + i * 13, 15, 16, gold);
      glow(389 + i * 41, 66 + i * 13, 34, '#fff8c6');
    }
  else {
    box(380, 46, 101, 68, 6, trim, gold, 2);
    box(386, 52, 89, 56, 2, '#fff0c8');
    if (studio) {
      box(389, 55, 83, 27, 1, '#fff9e8');
      box(389, 82, 83, 23, 1, '#dc3643');
    } else {
      oval(431, 80, 22, 22, royal ? '#ab2a33' : '#267878');
      path([415, 74, 424, 79, 431, 63, 438, 79, 447, 74, 442, 91, 420, 91], gold);
      for (const x of [415, 431, 447]) oval(x, x === 431 ? 63 : 74, 2, 2, gold);
    }
  }
  // Tree or plant to the left of the play area.
  c.save();
  c.translate(-12, 33);
  c.scale(1, 0.92);
  oval(48, 413, 63, 14, shadow);
  box(19, 363, 56, 48, 9, vertical(363, 48, wood, trim), trim, 2);
  if (winter) {
    for (let i = 0; i < 4; i++) {
      const a = 382 - i * 34,
        r = 66 - i * 11;
      path(
        [
          47,
          a - 73,
          47 - r,
          a - 4,
          47 - r * 0.5,
          a - 10,
          47 - r * 0.33,
          a + 1,
          47,
          a - 6,
          47 + r * 0.4,
          a,
          47 + r * 0.55,
          a - 10,
          47 + r,
          a - 4,
        ],
        vertical(a - 70, 75, '#68bd88', '#187265', '#103e44'),
        '#163f37',
        2,
      );
    }
    const star: number[] = [];
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2,
        r = i % 2 ? 8 : 18;
      star.push(47 + r * Math.cos(a), 223 + r * Math.sin(a));
    }
    glow(47, 223, 47, '#ffcd56');
    path(star, '#ffe67d', '#ffae3c', 2);
    ornaments.forEach(([a, b], i) => {
      oval(a, b, 8, 8, radial(a - 3, b - 4, 12, '#fff9d6', i % 2 ? '#ffba3c' : '#ef4440', '#922b22'));
    });
    for (const [a, b, k] of [
      [6, 388, 37],
      [59, 399, 35],
      [39, 410, 27],
    ]) {
      box(a, b, k, k * 0.8, 4, a === 59 ? '#148775' : '#cf3342', trim, 2);
      box(a + k * 0.38, b, 7, k * 0.8, 1, gold);
      box(a, b + 6, k, 5, 1, gold);
    }
  } else {
    for (let i = -3; i < 4; i++) {
      const a = 47 + 15 * i,
        b = 259 + Math.abs(i) * 26;
      stroke([47, 382, a, b], '#396245', 5);
      oval(a, b, 17, 37, i % 2 ? '#338266' : '#60a86d', '#25544f', 2, -i * 0.38);
    }
  }
  c.restore();
  if (winter) stroke(bulbs.flat(), trim, 3);
  // Café table.
  oval(450, 429, 77, 13, shadow);
  box(436, 368, 23, 60, 7, vertical(363, 64, wood, trim), trim, 2);
  oval(448, 424, 42, 9, wood, trim, 3);
  oval(449, 368, 69, 21, trim);
  oval(449, 361, 70, 21, vertical(338, 47, '#ffda88', wood), trim, 2);
  oval(439, 360, 37, 12, '#faeaca', base, 2);
  for (let i = 0; i < 3; i++) oval(421 + i * 17, 357 + (i % 2) * 4, 11, 6, '#f6b454', '#b3602a', 2, -0.18);
  box(473, 331, 21, 26, 6, fabric, trim, 2);
  oval(484, 332, 10, 4, '#673325', '#ffeac5', 2);
  if (dark) box(0, 0, 500, 480, 0, '#14134469');
  glow(lamp, 80, 140, dark ? '#ffa53177' : '#fdae3a45');
  if (!dark) glow(243, 172, 174, '#ffdc8540');
  c.restore();
}

export function lights(c: Ctx, t: number, winter: boolean) {
  const { oval, glow } = paint(c);
  if (!winter) return;
  bulbs.forEach(([x, y], i) => {
    const a = 4 + Math.sin(t * 2 + i);
    glow(x, y, a * 4, '#ffbf4699');
    oval(x, y, 3, a, i % 4 ? '#fff5b4' : '#ff8680');
  });
  ornaments.forEach(([x, y], i) => glow(x - 12, y * 0.92 + 33, 13 + Math.sin(t * 2 + i) * 6, '#ffd9569c'));
  for (let i = 0; i < 24; i++) {
    const x = 186 + ((i * 73) % 122) + 5 * Math.sin(i + t),
      y = 49 + ((i * 67 + t * (12 + (i % 7))) % 144);
    oval(x, y, 1.6, 1.6, '#ffffffc0');
  }
}
