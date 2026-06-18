/**
 * palm-rejection — ignore touch input while a pen is active or was recently
 * near the screen. On iPad the palm rests on the glass while drawing with the
 * Pencil; those palm contacts arrive as 'touch' pointers and must not paint
 * or trigger gestures.
 */

/** How long after the last pen event touches stay ignored. */
const PEN_RECENT_MS = 500;

export interface PalmRejector {
  /** Call on every pen pointer event (down/move/up — hover counts too). */
  notePen(timeStamp: number, isDown: boolean): void;
  notePenUp(timeStamp: number): void;
  shouldIgnoreTouch(timeStamp: number): boolean;
}

export function createPalmRejector(): PalmRejector {
  let lastPenAt = -Infinity;
  let penIsDown = false;

  return {
    notePen(timeStamp, isDown) {
      lastPenAt = timeStamp;
      if (isDown) penIsDown = true;
    },
    notePenUp(timeStamp) {
      lastPenAt = timeStamp;
      penIsDown = false;
    },
    shouldIgnoreTouch(timeStamp) {
      return penIsDown || timeStamp - lastPenAt < PEN_RECENT_MS;
    },
  };
}
