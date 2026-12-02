import { createSignal } from 'solid-js';
import type { RefPoint } from '../components/canvas/transform-numeric';

/**
 * The Transform fields' reference point (Pro workspace phase 2): which point
 * of the box X / Y measure, and which stays put when W / H change. One
 * setting shared by the Transform & Align panel and Pro's options bar, as in
 * Illustrator. Remembered per viewer (localStorage), never per document.
 */

const KEY = 'happypaint:transform-ref';
const STEPS = [0, 0.5, 1] as const;

/** Parse a stored "fx,fy" pair; anything else is the default top-left. */
export function parseRefPoint(raw: string | null): RefPoint {
  const [a, b] = (raw ?? '').split(',').map(Number);
  const fx = STEPS.find((s) => s === a);
  const fy = STEPS.find((s) => s === b);
  return fx === undefined || fy === undefined ? { fx: 0, fy: 0 } : { fx, fy };
}

function load(): RefPoint {
  try {
    return parseRefPoint(localStorage.getItem(KEY));
  } catch {
    return { fx: 0, fy: 0 };
  }
}

const [ref, setRef] = createSignal<RefPoint>(load());

/** The reference point. Reactive. */
export const transformRef = ref;

export function setTransformRef(p: RefPoint): void {
  setRef({ fx: p.fx, fy: p.fy });
  try {
    localStorage.setItem(KEY, `${p.fx},${p.fy}`);
  } catch {
    /* non-fatal */
  }
}

/** The nine points, row by row, for the 3×3 picker. */
export const REF_GRID: readonly RefPoint[] = STEPS.flatMap((fy) => STEPS.map((fx) => ({ fx, fy })));

const NAMES = [['Top left', 'Top', 'Top right'], ['Left', 'Centre', 'Right'], ['Bottom left', 'Bottom', 'Bottom right']];
export function refPointName(p: RefPoint): string {
  return NAMES[p.fy * 2][p.fx * 2];
}
