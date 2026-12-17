import { useEffect, useState } from 'react';
import { houseRoom, type HouseState } from './house';
import { activities, schedule, type Activity } from './routine';
import { store } from './storage';
import { scenery } from './winter';

type Choice = { scene: Activity; until: number };
function readChoice(key: string): Choice | null {
  try {
    const saved = JSON.parse(store.get(key) ?? 'null') as Choice | null;
    return saved && activities.includes(saved.scene) && Number.isFinite(saved.until) && saved.until > Date.now() ? saved : null;
  } catch { return null; }
}

export function useRoutine(userId: string, slug: string, st?: HouseState) {
  const key = 'pg:activity:' + userId + ':' + slug;
  const [now, setNow] = useState(Date.now);
  const [selection, setSelection] = useState(() => ({ key, choice: readChoice(key) }));
  const desk = !!houseRoom(slug, 'work');
  const choice = selection.key === key ? selection.choice : readChoice(key);
  const manual = !!choice && choice.until > now && (choice.scene !== 'work' || desk);
  const winter = scenery() !== 'normal';
  const next = schedule(manual ? choice.until : now, !!st?.goalDone, desk, winter);
  const wake = manual ? choice.until : next.nextAt;
  const scene = manual ? choice.scene : next.current;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      // Also update the displayed local clock once per minute.
      timer = setTimeout(refresh, Math.max(100, Math.min(wake - time, 60000 - time % 60000) + 10));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [wake, key]);

  function choose(action: Activity | null) {
    const time = Date.now();
    const value = action ? { scene: action, until: time + 300_000 } : null;
    if (value) store.set(key, JSON.stringify(value));
    else store.remove(key);
    setNow(time);
    setSelection({ key, choice: value });
  }
  const changesOnResume = manual && scene !== next.current;
  return { scene, manual, choose, now, next: changesOnResume ? next.current : next.next, nextAt: changesOnResume ? wake : next.nextAt };
}
