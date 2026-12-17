import { memo } from 'react';
import { useReducedMotion } from '../lib/motion';

/** Three tiled layers move on the compositor. No JS loop, pointer events or layout reads. */
export const Snow = memo(function Snow() {
  const reduced = useReducedMotion();
  return reduced ? null : <span aria-hidden className="snowfall"><i /><i /><i /></span>;
});
