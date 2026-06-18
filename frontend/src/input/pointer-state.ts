/**
 * pointer-state — consolidated mutable state shared across the touch gesture
 * recognizer's handlers (yappy pattern: one state object, not variables
 * scattered across closures).
 */

export type GestureMode =
  | 'idle' // no touches
  | 'single-stroke' // one finger painting
  | 'single-hold' // touch-and-hold eyedropper
  | 'multi' // 2+ fingers down, tap still possible
  | 'transform'; // two-finger pan/zoom/rotate in progress

export interface TouchRec {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  startT: number;
}

export interface GestureState {
  touches: Map<number, TouchRec>;
  mode: GestureMode;
  /** Highest concurrent touch count of the current interaction (for N-finger taps). */
  maxFingers: number;
  /** When the second finger landed (tap window start). */
  multiStartT: number;
  /** Any finger moved beyond the tap slop — disqualifies taps. */
  moved: boolean;
  /** Pending touch-and-hold timer id (eyedropper). */
  holdTimer: ReturnType<typeof setTimeout> | null;
  /** Two-finger stationary hold → repeated undo (Procreate). */
  holdRepeatTimer: ReturnType<typeof setTimeout> | null;
  holdRepeatInterval: ReturnType<typeof setInterval> | null;
  /** The two pointer ids driving the transform. */
  transformPair: [number, number] | null;
  /** Previous positions of the pair, for incremental deltas. */
  pairPrev: { ax: number; ay: number; bx: number; by: number } | null;
  transformStartT: number;
  /** Cumulative scale across the transform (quick-pinch detection). */
  cumScale: number;
  swipeFired: boolean;
  /** Three-finger horizontal scrub (clear layer) detection. */
  scrubPrevX: number | null;
  scrubDir: -1 | 0 | 1;
  scrubFlips: number;
  scrubFired: boolean;
}

export function createGestureState(): GestureState {
  return {
    touches: new Map(),
    mode: 'idle',
    maxFingers: 0,
    multiStartT: 0,
    moved: false,
    holdTimer: null,
    holdRepeatTimer: null,
    holdRepeatInterval: null,
    transformPair: null,
    pairPrev: null,
    transformStartT: 0,
    cumScale: 1,
    swipeFired: false,
    scrubPrevX: null,
    scrubDir: 0,
    scrubFlips: 0,
    scrubFired: false,
  };
}
