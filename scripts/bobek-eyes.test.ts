// node --import tsx scripts/bobek-eyes.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { frontEyes, sprites, type Artwork } from '../apps/web/src/lib/room/sprites';
import { joints, type Joints } from '../apps/web/src/lib/bobek/joints';

// Compare against the delivered artwork, not just the coordinates in the rig.
// A replaced illustration can move the eyes while the lid animation still
// passes a test that only checks its own clipping rectangle.
for (const [name, rig] of Object.entries(joints)) {
  const asset = name === 'hoodie' ? 'variants/hoodie_wave' : name === 'wave' ? 'beaver/wave' : 'costumes/' + name;
  test(`Blink masks follow the irises of ${name}`, async () => {
    const data = await sharp(`apps/web/src/assets/${asset}.webp`).resize(512, 512).ensureAlpha().raw().toBuffer();
    checkEyes(rig.eyes, data, 512);
  });
}

// Sample the atlas through the same crop and scale as the room renderer.
for (const santa of [false, true]) {
  test(`Room blink stays on the ${santa ? 'Santa' : 'regular'} face`, async () => {
    const { data, info } = await sharp('apps/web/src/assets/room/heads.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const eyes = santa ? frontEyes.santa : frontEyes.regular;
    let checked = false;
    const context = {
      drawImage(_: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
        const project = ([x, y, w, h]: Joints['eyes'][0]): Joints['eyes'][0] =>
          [sx + (x - dx) * sw / dw, sy + (y - dy) * sh / dh, w * sw / dw, h * sh / dh];
        checkEyes([project(eyes[0]), project(eyes[1])], data, info.width);
        checked = true;
      },
    };
    sprites(context as CanvasRenderingContext2D, { heads: { naturalWidth: info.width } } as Artwork).face('front', santa);
    assert.ok(checked);
  });
}

function checkEyes(eyes: Joints['eyes'], data: Buffer, width: number) {
  for (const [x, y, w, h] of eyes) {
    // The dark rim lies just inside the mask. The skin immediately outside
    // should stay clear, allowing for the rim of the student glasses.
    function darkSamples(radius: number) {
      let count = 0;
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const px = Math.floor(x + w * radius * Math.cos(angle));
        const py = Math.floor(y + h * radius * Math.sin(angle));
        const offset = (py * width + px) * 4;
        if (data[offset] < 120 && data[offset + 3] > 180) count++;
      }
      return count;
    }
    assert.ok(darkSamples(0.43) >= 24, `Mask misses the eye at ${x},${y}`);
    assert.ok(darkSamples(0.54) <= 8, `Dark pixels outside the lid at ${x},${y}`);
  }
}
