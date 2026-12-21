import type { Joints } from './joints';

// Coordinates in the current head transform. Only the iris is masked. In
// particular, the lash line never travels from the eyebrow down the face.
export function eyelids(c: CanvasRenderingContext2D, eyes: Joints['eyes'], closed: number) {
  if (closed <= 0) return;
  for (const [x, y, w, h] of eyes) {
    c.save();
    c.translate(x, y);
    c.rotate(-0.09);
    c.beginPath();
    c.ellipse(0, 0, w * 0.51, h * 0.51, 0, 0, Math.PI * 2);
    c.clip();
    const lid = c.createLinearGradient(0, -h / 2, 0, h / 2);
    lid.addColorStop(0, '#d9803d');
    lid.addColorStop(0.61, '#ef9d4f');
    lid.addColorStop(1, '#f3a558');
    c.fillStyle = lid;
    // The upper and lower eyelids meet slightly below the middle of
    // the eye. Both curves converge on a single, stationary crease.
    const radius = w * 0.54;
    const gap = h * 0.67 * (1 - closed);
    const y0 = -h * 0.038;
    const sag = h * 0.34;
    for (const side of [-1, 1]) {
      const edge = y0 + gap * side;
      c.beginPath();
      c.moveTo(-radius, side * h);
      c.lineTo(-radius, edge);
      c.quadraticCurveTo(0, edge + sag, radius, edge);
      c.lineTo(radius, side * h);
      c.fill();
    }
    if (closed > 0.75) {
      c.globalAlpha *= (closed - 0.75) * 4;
      c.lineCap = 'round';
      c.lineWidth = h * 0.094;
      c.strokeStyle = '#48200f';
      c.beginPath();
      c.moveTo(-w * 0.42, 0);
      c.quadraticCurveTo(0, h * 0.26, w * 0.42, 0);
      c.stroke();
    }
    c.restore();
  }
}
