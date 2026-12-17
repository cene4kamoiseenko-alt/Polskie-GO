import { useEffect, useState } from 'react';
import { advance, needsAt, validLife, walkMs, type Life, type World } from './routine';
import { store } from './storage';
import { scenery } from './winter';
import type { HouseState } from './house';

function load(key: string, world: World, now: number) {
  let saved: unknown;
  try {
    saved = JSON.parse(store.get(key) ?? 'null');
  } catch {
    /* Start afresh. */
  }
  const seed = Array.from(key + new Date(now).toDateString()).reduce((v, ch) => (Math.imul(v, 31) + ch.charCodeAt(0)) | 0, 1);
  return advance(now, world, seed, validLife(saved) ? saved : undefined);
}

export function useRoutine(userId: string, home: string, st?: HouseState) {
  const key = 'pg:life:v2:' + userId;
  const winter = scenery() !== 'normal';
  const goalDone = !!st?.goalDone;
  const world = { home, winter, goalDone };
  const [clock, setClock] = useState(Date.now);
  const [state, setState] = useState(() => ({ key, life: load(key, world, clock) }));
  const life = state.key === key ? state.life : load(key, world, clock);

  useEffect(() => {
    if (!userId || !home) return;
    let active: Life = state.key === key ? state.life : load(key, { home, winter, goalDone }, Date.now());
    let timer: ReturnType<typeof setTimeout>;
    let saved: Life | undefined;
    function tick() {
      clearTimeout(timer);
      if (document.hidden) return;
      const now = Date.now();
      active = advance(now, { home, winter, goalDone }, active.seed, active);
      if (active !== saved) {
        saved = active;
        setState({ key, life: active });
        store.set(key, JSON.stringify(active));
      }
      setClock(now);
      const arrival = active.start + walkMs;
      const next = arrival > now ? arrival : Math.min(active.end, now + 2000);
      timer = setTimeout(tick, Math.max(40, next - now + 5));
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [key, userId, home, winter, goalDone]);

  return {
    life,
    scene: life.scene,
    now: clock,
    moving: clock < life.start + walkMs && life.from !== life.scene,
    needs: needsAt(life, clock),
    winter,
  };
}
