type Fill = string | CanvasGradient;
export type Ctx = CanvasRenderingContext2D;
export function paint(c: Ctx) {
  function gradient(g: CanvasGradient, colors: string[]) {
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  const vertical = (y: number, h: number, ...colors: string[]) => gradient(c.createLinearGradient(0, y, 0, y + h), colors);
  const radial = (x: number, y: number, r: number, ...colors: string[]) =>
    gradient(c.createRadialGradient(x, y, 0, x, y, r), colors);
  function fill(color: Fill, edge?: Fill, w = 1) {
    c.fillStyle = color;
    c.fill();
    if (edge) {
      c.strokeStyle = edge;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function box(x: number, y: number, w: number, h: number, r: number, color: Fill, edge?: Fill, width?: number) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    fill(color, edge, width);
  }
  function oval(x: number, y: number, w: number, h: number, color: Fill, edge?: Fill, width?: number, angle = 0) {
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    fill(color, edge, width);
  }
  function path(points: number[], color: Fill, edge?: Fill, width?: number) {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
    fill(color, edge, width);
  }
  function stroke(points: number[], color: Fill, w: number) {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  }
  function glow(x: number, y: number, r: number, color: string) {
    oval(x, y, r, r, radial(x, y, r, color, '#ffb30000'));
  }
  return { box, oval, path, stroke, vertical, radial, glow };
}
