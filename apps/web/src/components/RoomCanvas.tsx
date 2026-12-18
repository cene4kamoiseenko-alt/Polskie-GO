import { memo, useEffect, useRef } from 'react';
import { useReducedMotion } from '../lib/motion';
import { useWear } from '../lib/look';
import { bobek } from '../lib/room/bobek';
import { height, interior, lights, loadRoom, roomFor, width } from '../lib/room/interior';
import { walkMs, type Life } from '../lib/routine';

type Props = { home: string; winter: boolean; life?: Life; reaction?: number; dark?: boolean };

// Keep the architecture and the city in one cached layer. The active room
// repaints just the character and the lights, without a React update per frame.
export default memo(function RoomCanvas({ home, winter, life, reaction = 0, dark = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const santa = useWear().COSTUME === 'costume-mikolaj';
  const actor = useRef({ life, reaction, santa });
  actor.current = { life, reaction, santa };
  const paintFrame = useRef<() => void>(() => {});
  const preview = !life;
  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext('2d');
    if (!c) return;
    const bg = document.createElement('canvas');
    const layer = bg.getContext('2d');
    if (!layer) return;
    const ratio = preview ? 0.64 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = bg.width = Math.round(width * ratio);
    canvas.height = bg.height = Math.round(height * ratio);
    layer.scale(ratio, ratio);
    let art: Awaited<ReturnType<typeof loadRoom>> | undefined;
    let disposed = false;
    let frame = 0,
      last = -100,
      visible = true;
    function draw() {
      if (!art || !visible || document.hidden) return;
      c!.drawImage(bg, 0, 0);
      c!.save();
      c!.scale(ratio, ratio);
      c!.lineJoin = c!.lineCap = 'round';
      const { life, reaction, santa } = actor.current;
      const now = reduced && life ? life.start + walkMs + 900 : Date.now();
      lights(c!, reduced ? 0 : now / 1000, winter, home);
      if (life) bobek(c!, life, now, santa, reaction > 0 && (reduced || now - reaction < 1550), art);
      c!.restore();
    }
    function loop(ms: number) {
      const interval = 1000 / 30;
      if (ms - last >= interval) {
        draw();
        last = ms - ((ms - last) % interval);
      }
      frame = requestAnimationFrame(loop);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      if (!art || !visible || document.hidden) return;
      draw();
      if (!preview && !reduced) frame = requestAnimationFrame(loop);
    }
    paintFrame.current = draw;
    loadRoom(home, preview)
      .then((images) => {
        if (disposed) return;
        art = images;
        interior(layer!, winter, dark, images);
        refresh();
      })
      .catch(() => {
        // The room photograph remains visible if an atlas fails to decode.
      });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      paintFrame.current = () => {};
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [home, winter, dark, preview, reduced]);
  useEffect(() => paintFrame.current(), [life, reaction, santa]);
  return (
    <canvas
      ref={ref}
      className="room-canvas"
      style={{ backgroundImage: `url(${roomFor(home).view})` }}
      data-interior={home}
      aria-hidden
    />
  );
});
