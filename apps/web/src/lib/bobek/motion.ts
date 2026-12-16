import { joints, type Joints } from './joints';

type Context = CanvasRenderingContext2D;
const SIZE = 512;
const radians = Math.PI / 180;
const tau = 2 * Math.PI;

export function rigFor(asset: string) {
  if (asset === 'variants/hoodie_wave') return joints.hoodie;
  const key = asset === 'beaver/wave' ? 'wave' : asset.startsWith('costumes/') ? asset.slice(9) : '';
  return Object.hasOwn(joints, key) ? joints[key as keyof typeof joints] : null;
}

// Cut the actual equipped illustration once, at native delivery resolution.
// Keep an overlap behind both joints so rotation cannot open a transparent seam.
function cut(image: HTMLImageElement, mask: Path2D) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(image.naturalWidth, SIZE);
  const c = canvas.getContext('2d')!;
  c.scale(canvas.width / SIZE, canvas.height / SIZE);
  c.fill(mask);
  c.globalCompositeOperation = 'source-in';
  c.drawImage(image, 0, 0, SIZE, SIZE);
  return canvas;
}

function pieces(image: HTMLImageElement, rig: Joints) {
  const head = new Path2D(rig.head);
  const arm = new Path2D(rig.forearm);
  const body = new Path2D();
  body.rect(0, 0, SIZE, SIZE);
  const overlap = new Path2D();
  overlap.ellipse(...rig.neck, 85, 30, 0, 0, tau);
  const [x, y] = rig.elbow;
  overlap.moveTo(x + 33, y);
  overlap.arc(x, y, 33, 0, tau);
  overlap.moveTo(x + 25, y);
  overlap.ellipse(x - 25, y, 50, 35, .45, 0, tau);
  const trunk = cut(image, body);
  const ctx = trunk.getContext('2d')!;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill(head);
  ctx.fill(arm);
  // Clear the shared edge, where two anti-aliased cuts otherwise leave
  // a narrow line of fur between the moving cheek and the hand.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 44, y - 90, 66, 65);
  ctx.clip();
  ctx.lineWidth = 3;
  ctx.stroke(head);
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.clip(overlap);
  // Stop the rear overlap at the cuff. Otherwise the resting hand can
  // peek out behind the lifted hand as a second thumb.
  const cuff = new Path2D();
  cuff.moveTo(0, 0);
  cuff.lineTo(x - 40, 0);
  cuff.lineTo(x - 40, y - 28);
  cuff.lineTo(x + 54, y + 11);
  cuff.lineTo(SIZE, SIZE);
  cuff.lineTo(0, SIZE);
  cuff.closePath();
  ctx.clip(cuff);
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  ctx.restore();
  // Winged suits have no empty space behind the wrist. Extend the feather
  // or crystal texture into the occluded area on the rear plane.
  if (rig === joints.eagle || rig === joints.amber) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.clip(arm);
    ctx.drawImage(image, 0, 32, SIZE, SIZE);
    ctx.restore();
  }
  const forearm = cut(image, arm);
  const a = forearm.getContext('2d')!;
  a.globalCompositeOperation = 'destination-out';
  a.fill(head);
  a.lineWidth = 2;
  a.stroke(head);
  // Keep the inner sleeve fold on the shoulder side of the joint.
  a.clearRect(0, y - 45, x - 24, 55);
  return { trunk, head: cut(image, head), arm: forearm };
}

function rotate(c: Context, [x, y]: [number, number], angle: number) {
  c.translate(x, y);
  c.rotate(angle * radians);
  c.translate(-x, -y);
}

// Smooth start and stop. No pose change at the loop boundary.
function pulse(t: number, start: number, duration: number) {
  const u = (t - start) / duration;
  return u <= 0 || u >= 1 ? 0 : .5 - .5 * Math.cos(tau * u);
}

function blink(c: Context, rig: Joints, amount: number) {
  if (!amount) return;
  for (const [x, y, w, h] of rig.eyes) {
    c.save();
    c.translate(x, y);
    c.rotate(-.11);
    c.beginPath();
    c.ellipse(0, 0, w / 2, h / 2, 0, 0, tau);
    c.clip();
    const lid = c.createLinearGradient(0, -h / 2, 0, h / 2);
    lid.addColorStop(0, '#dd813f');
    lid.addColorStop(.7, '#ffb060');
    lid.addColorStop(1, '#f89b50');
    c.fillStyle = lid;
    const edge = (amount - .5) * h * .99;
    c.fillRect(-w / 2, -h / 2, w, h * amount);
    c.lineCap = 'round';
    c.lineWidth = w * .09;
    c.strokeStyle = '#53230e';
    c.beginPath();
    const line = edge - h * amount * .46;
    c.moveTo(-w * .36, line);
    c.quadraticCurveTo(0, line + h * .27, w * .36, line);
    c.stroke();
    c.restore();
  }
}

/** Input time in seconds. The same renderer runs on the shop stage and home. */
export function createPose(c: Context, image: HTMLImageElement, rig: Joints) {
  const { trunk, head, arm } = pieces(image, rig);
  return (time: number, greeting = -1) => {
    const t = time % 7.6;
    const breathe = Math.sin(tau * time / 3.8);
    // Ease between the idle and tap tracks even when tapped mid-wave.
    const blend = greeting < 0 || greeting >= 1.65 ? 0
      : Math.sin(Math.min(1, greeting / .2, (1.65 - greeting) / .2) * Math.PI / 2) ** 2;
    const idle = t - .32;
    const wave = (1 - blend) * pulse(idle, 0, 1.65) + blend * pulse(greeting, 0, 1.65);
    const sweep = (beat: number) => pulse(beat, 0, 1.65) * Math.sin(tau * (beat - .05) / .55);
    const hand = (3 + 5 * breathe + 3 * wave +
      16 * ((1 - blend) * sweep(idle) + blend * sweep(greeting))) * (rig.reach ?? 1);
    const tilt = (2 * Math.sin(tau * time / 7.6) - 5 * wave +
      2.7 * pulse(t, 3.3, 1.6)) * (rig.turn ?? 1);
    const nod = 4 * pulse(t, 4.65, .56) + 2.5 * pulse(t, 5.18, .4) + 3 * ((1 - blend) * pulse(idle, .05, .34) + blend * pulse(greeting, .05, .34));
    const closed = Math.min(1, 1.9 * (pulse(t, 2.13, .21) + pulse(t, 4.75, .21) + pulse(t, 5.08, .17)));
    const hop = (greeting - .16) / .43;
    const lift = hop > 0 && hop < 1 ? 4 * hop * (1 - hop) : 0;
    const crouch = pulse(greeting, 0, .16) + pulse(greeting, .59, .25);
    c.setTransform(c.canvas.width / SIZE, 0, 0, c.canvas.height / SIZE, 0, 0);
    c.clearRect(0, 0, SIZE, SIZE);
    c.save();
    // Ground contact stays fixed. The extra height of a jump is handled by
    // the parent, so even the tip of a tall crown stays inside this canvas.
    c.translate(264, 494);
    c.scale(1 + .021 * crouch, 1 + .006 * breathe - .039 * crouch + .009 * lift);
    c.translate(-264, -494);
    c.drawImage(trunk, 0, 0, SIZE, SIZE);
    c.save();
    rotate(c, rig.elbow, hand);
    c.drawImage(arm, 0, 0, SIZE, SIZE);
    c.restore();
    c.translate(0, nod);
    rotate(c, rig.neck, tilt);
    c.drawImage(head, 0, 0, SIZE, SIZE);
    blink(c, rig, closed);
    c.restore();
    return lift;
  };
}

/** Keep the original img visible until its first complete frame is ready. */
export function mountBobek(canvas: HTMLCanvasElement, img: HTMLImageElement, rig: Joints) {
  const ctx = canvas.getContext('2d');
  let frame = 0;
  let previous = 0;
  let elapsed = 0;
  let greeted = -10;
  let rate = 1;
  let render: ReturnType<typeof createPose> | undefined;
  function paint() {
    if (!render) return;
    const height = render(elapsed, elapsed - greeted);
    canvas.style.transform = height ? `translateY(${-height * 8}%)` : '';
  }
  function tick(now: number) {
    // Limit idle canvas work on high-refresh screens. A tap runs at display rate.
    const delta = now - previous;
    if (!previous || elapsed - greeted < 1.65 || delta >= 1000 / 30 - 1) {
      if (previous) elapsed += Math.min(64, delta) * rate / 1000;
      previous = now;
      paint();
    }
    frame = requestAnimationFrame(tick);
  }
  function start() {
    if (!ctx || !img.naturalWidth || render) return;
    render = createPose(ctx, img, rig);
    paint();
    img.style.visibility = 'hidden';
    canvas.dataset.ready = 'true';
    if (rate) frame = requestAnimationFrame(tick);
  }
  img.addEventListener('load', start);
  if (img.complete) start();
  return {
    wave() {
      if (rate && elapsed - greeted > 1.65) greeted = elapsed;
    },
    speed(value: number) {
      cancelAnimationFrame(frame);
      previous = 0;
      rate = value;
      if (rate && render) frame = requestAnimationFrame(tick);
    },
    dispose() {
      cancelAnimationFrame(frame);
      img.removeEventListener('load', start);
      img.style.visibility = '';
      canvas.style.transform = '';
      delete canvas.dataset.ready;
      ctx?.clearRect(0, 0, SIZE, SIZE);
    },
  };
}
