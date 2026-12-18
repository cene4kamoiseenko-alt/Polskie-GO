import { memo, useEffect, useRef } from 'react';
import { useReducedMotion } from '../lib/motion';
import { useWear } from '../lib/look';
import { bobek } from '../lib/room/bobek';
import { height, interior, lights, loadRoom, roomFor, width } from '../lib/room/interior';
import { travelMs, type Life } from '../lib/routine';

type Props = {
  items?: readonly string[];
  home: string;
  winter: boolean;
  life?: Life;
  reaction?: number;
  dark?: boolean;
};

// Keep the architecture and the city in one cached layer. The active room
// repaints just the character and the lights, without a React update per frame.
export default memo(function RoomCanvas({
  home,
  winter,
  life,
  items = life?.items,
  reaction = 0,
  dark = false,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const santa = useWear().COSTUME === 'costume-mikolaj';
  const actor = useRef({ life, reaction, santa });
  actor.current = { life, reaction, santa };
  const paintFrame = useRef<() => void>(() => {});
  const preview = !life;
  const inventory = items?.join(',') ?? '';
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
    layer.imageSmoothingQuality = 'high';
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
      const now = reduced && life ? life.start + travelMs(life) + 900 : Date.now();
      lights(c!, reduced ? 0 : now / 1000, winter, home);
      if (life) bobek(c!, life, now, santa, reaction > 0 && (reduced || now - reaction < 1550), art);
      c!.restore();
    }
    function loop(ms: number) {
      const life = actor.current.life;
      const asleep = life?.scene === 'sleep' && Date.now() >= life.start + travelMs(life);
      const interval = 1000 / (asleep ? 24 : 60);
      if (ms - last >= interval - 0.6) {
        draw();
        last = ms - (Math.max(0, ms - last - interval) % interval);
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
    const decor = inventory.split(',').filter(Boolean);
    loadRoom(home, preview, dark, decor)
      .then((images) => {
        if (disposed) return;
        art = images;
        interior(layer!, winter, dark, images, decor);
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
  }, [home, winter, dark, preview, reduced, inventory]);
  useEffect(() => paintFrame.current(), [life, reaction, santa]);
  return (
    <canvas
      ref={ref}
      className="room-canvas"
      style={{ backgroundImage: `url(${roomFor(home)[dark ? 'view' : 'day']})` }}
      data-interior={home}
      data-items={inventory}
      aria-hidden
    />
  );
});
