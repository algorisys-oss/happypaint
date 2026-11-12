/**
 * alt-key — the physical Alt state behind the Alt-eyedropper.
 *
 * A pointer event's `altKey` is not enough on its own. On Windows, pressing
 * and releasing Alt by itself puts the browser into menu mode, which can eat
 * the keyup; the browser then keeps reporting `altKey: true` on later pen and
 * mouse events until another key press resyncs it (field video 2026-11-12:
 * every stroke kept sampling colour until the artist zoomed with − / +).
 * So an Alt-press counts only when the keyboard told us Alt is down too, and
 * a lone Alt keyup is kept from starting menu mode.
 */
export interface AltKey {
  readonly held: boolean;
  keyDown(e: Pick<KeyboardEvent, 'key' | 'altKey'>): void;
  /** True when this keyup was a lone Alt release the caller should
   *  `preventDefault`, so the browser does not enter menu mode. */
  keyUp(e: Pick<KeyboardEvent, 'key' | 'altKey'>): boolean;
  reset(): void;
}

export function createAltKey(): AltKey {
  let held = false;
  let combined = false; // another key went down while Alt was held
  return {
    get held() {
      return held;
    },
    keyDown(e) {
      if (e.key === 'Alt') {
        if (!held) combined = false;
        held = true;
      } else {
        // Every key event carries the true modifier state: resync from it.
        held = e.altKey;
        if (held) combined = true;
      }
    },
    keyUp(e) {
      if (e.key === 'Alt') {
        const lone = !combined;
        held = false;
        combined = false;
        return lone;
      }
      held = e.altKey;
      return false;
    },
    reset() {
      held = false;
      combined = false;
    },
  };
}

/** Is this press an Alt-press? Both the event and the keyboard must agree. */
export const isAltPress = (e: Pick<PointerEvent, 'altKey'>, alt: Pick<AltKey, 'held'>): boolean =>
  e.altKey && alt.held;

/**
 * Does this move show that a mouse/pen drag's release was lost? Nothing is
 * pressed: no button, and for a pen no tip pressure either (a hover). Touch
 * never hovers, so it never says so.
 */
export const releaseWasLost = (e: Pick<PointerEvent, 'pointerType' | 'buttons' | 'pressure'>): boolean =>
  e.pointerType !== 'touch' && e.buttons === 0 && (e.pointerType !== 'pen' || e.pressure === 0);
