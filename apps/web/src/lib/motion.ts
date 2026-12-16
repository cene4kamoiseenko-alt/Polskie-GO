/**
 * framer-motion застосунку: легкі компоненти `m` під LazyMotion (App.tsx). Можливості анімацій
 * (анімації, жести, layout/layoutId) — окремий чанк motion-features, що вантажиться одразу після старту,
 * тож код проєкцій і жестів не входить у головний чанк. Імпортуйте motion лише звідси.
 */
import { useContext, useSyncExternalStore } from 'react';
import { MotionConfigContext } from 'framer-motion';

export { m as motion, AnimatePresence, LayoutGroup, LazyMotion, MotionConfig, animate, useAnimationControls, useDragControls, useInView, useMotionValue, useTransform } from 'framer-motion';

// The system preference can change while a Telegram WebView stays mounted.
const systemMotion = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
const readMotion = () => systemMotion?.matches ?? false;
function subscribeMotion(listener: () => void) {
  systemMotion?.addEventListener?.('change', listener);
  return () => systemMotion?.removeEventListener?.('change', listener);
}

/**
 * Менше руху: налаштування профілю «Менше анімацій» (MotionConfig reducedMotion="always", App.tsx) або системне
 * prefers-reduced-motion. Хук framer-motion бачить лише системне — і тоді імперативні animate() та безкінечні цикли
 * ігнорують вибір користувача. useReducedMotionConfig не підходить: поза MotionConfig (заставка) він завжди false.
 */
export function useReducedMotion(): boolean {
  const system = useSyncExternalStore(subscribeMotion, readMotion, readMotion);
  return useContext(MotionConfigContext).reducedMotion === 'always' || !!system;
}

export const loadMotionFeatures = () => import('./motion-features').then((r) => r.default);
