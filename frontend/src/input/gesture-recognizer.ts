import type { GestureState, TouchRec } from './pointer-state';
import { createGestureState } from './pointer-state';

/**
 * gesture-recognizer — owns ALL touch disambiguation, matching Procreate's
 * gesture vocabulary:
 *
 *   one finger             paint (begins immediately; latency matters)
 *   touch-and-hold         eyedropper (cancels the tiny stroke)
 *   two-finger drag/pinch  pan / zoom / rotate (cancels an in-progress stroke)
 *   quick pinch-in flick   fit to screen
 *   two-finger tap         undo
 *   three-finger tap       redo
 *   three-finger swipe ↓   copy/cut/paste menu
 *   three-finger scrub ↔   clear layer
 *   four-finger tap        toggle UI
 *
 * Pure input logic: consumes touch pointer events, emits callbacks. No store
 * or engine imports — wiring happens in the pointer router / canvas.
 */

export interface TransformDelta {
  /** Current centroid, client coords. */
  centroidX: number;
  centroidY: number;
  /** Incremental since the previous event. */
  scale: number;
  rotate: number; // radians
  dx: number;
  dy: number;
}

export interface GestureCallbacks {
  // One-finger painting (client-coordinate events; caller converts).
  strokeBegin(e: PointerEvent): void;
  strokeMove(e: PointerEvent): void;
  strokeEnd(): void;
  strokeCancel(): void;
  // Two-finger navigation.
  transform(delta: TransformDelta): void;
  transformEnd(): void;
  quickPinchIn(): void;
  // Taps & co.
  twoFingerTap(): void;
  threeFingerTap(): void;
  fourFingerTap(): void;
  threeFingerSwipeDown(): void;
  /** Three-finger horizontal back-and-forth scrub = clear layer. */
  threeFingerScrub(): void;
  // Touch-and-hold eyedropper (client coords).
  /**
   * Optional veto, asked once when the first finger lands: return false and the
   * hold timer is never armed, so a stationary finger keeps its one-finger
   * gesture instead of being reclassified as an eyedropper hold. The Pan tool
   * uses it — a slow drag that pauses must keep panning, not pick a colour.
   */
  holdEnabled?(): boolean;
  holdBegin(p: { x: number; y: number }): void;
  holdMove(p: { x: number; y: number }): void;
  holdEnd(): void;
}

const HOLD_MS = 400;
const HOLD_SLOP = 8; // px
const TAP_MAX_MS = 350;
const TAP_SLOP = 14; // px
const SWIPE_DOWN_DIST = 60; // px
const SCRUB_STEP = 18; // px of horizontal centroid travel per direction sample
const SCRUB_FLIPS = 2; // direction reversals to count as a scrub
const QUICK_PINCH_MS = 320;
const QUICK_PINCH_SCALE = 0.6;
// Two fingers held stationary: step undo repeatedly (Procreate).
const UNDO_REPEAT_DELAY_MS = 600;
const UNDO_REPEAT_MS = 150;

export interface GestureRecognizer {
  down(e: PointerEvent): void;
  move(e: PointerEvent): void;
  up(e: PointerEvent): void;
  cancel(e: PointerEvent): void;
  /** A pen came down: abort any touch interaction (palm must never win). */
  penOverride(): void;
  dispose(): void;
}

export function createGestureRecognizer(cb: GestureCallbacks): GestureRecognizer {
  const s: GestureState = createGestureState();

  const clearHoldTimer = () => {
    if (s.holdTimer !== null) {
      clearTimeout(s.holdTimer);
      s.holdTimer = null;
    }
  };

  const clearUndoRepeat = () => {
    if (s.holdRepeatTimer !== null) {
      clearTimeout(s.holdRepeatTimer);
      s.holdRepeatTimer = null;
    }
    if (s.holdRepeatInterval !== null) {
      clearInterval(s.holdRepeatInterval);
      s.holdRepeatInterval = null;
    }
  };

  const reset = () => {
    clearHoldTimer();
    clearUndoRepeat();
    const fresh = createGestureState();
    s.touches.clear();
    Object.assign(s, fresh, { touches: s.touches });
  };

  const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);

  const enterTransform = () => {
    clearUndoRepeat();
    const [a, b] = [...s.touches.values()];
    s.mode = 'transform';
    s.transformPair = [a.id, b.id];
    s.pairPrev = { ax: a.x, ay: a.y, bx: b.x, by: b.y };
    s.transformStartT = performance.now();
    s.cumScale = 1;
  };

  const emitTransform = () => {
    if (!s.transformPair || !s.pairPrev) return;
    const a = s.touches.get(s.transformPair[0]);
    const b = s.touches.get(s.transformPair[1]);
    if (!a || !b) return;
    const prev = s.pairPrev;
    const prevDist = Math.max(1e-3, dist(prev.ax, prev.ay, prev.bx, prev.by));
    const curDist = Math.max(1e-3, dist(a.x, a.y, b.x, b.y));
    const scale = curDist / prevDist;
    let rotate =
      Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(prev.by - prev.ay, prev.bx - prev.ax);
    if (rotate > Math.PI) rotate -= 2 * Math.PI;
    if (rotate < -Math.PI) rotate += 2 * Math.PI;
    const centroidX = (a.x + b.x) / 2;
    const centroidY = (a.y + b.y) / 2;
    const dx = centroidX - (prev.ax + prev.bx) / 2;
    const dy = centroidY - (prev.ay + prev.by) / 2;
    s.cumScale *= scale;
    s.pairPrev = { ax: a.x, ay: a.y, bx: b.x, by: b.y };
    cb.transform({ centroidX, centroidY, scale, rotate, dx, dy });
  };

  const endTransform = () => {
    const duration = performance.now() - s.transformStartT;
    if (duration < QUICK_PINCH_MS && s.cumScale < QUICK_PINCH_SCALE) {
      cb.quickPinchIn();
    } else {
      cb.transformEnd();
    }
    s.transformPair = null;
    s.pairPrev = null;
  };

  return {
    down(e: PointerEvent): void {
      const rec: TouchRec = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startT: e.timeStamp,
      };
      s.touches.set(rec.id, rec);
      s.maxFingers = Math.max(s.maxFingers, s.touches.size);

      if (s.touches.size === 1) {
        // Paint immediately; a hold or a second finger reclassifies it.
        s.mode = 'single-stroke';
        cb.strokeBegin(e);
        if (cb.holdEnabled?.() === false) return; // hold vetoed (e.g. Pan tool)
        s.holdTimer = setTimeout(() => {
          s.holdTimer = null;
          if (s.mode !== 'single-stroke' || s.touches.size !== 1) return;
          const t = s.touches.get(rec.id);
          if (!t || dist(t.x, t.y, t.startX, t.startY) > HOLD_SLOP) return;
          s.mode = 'single-hold';
          cb.strokeCancel();
          cb.holdBegin({ x: t.x, y: t.y });
        }, HOLD_MS);
        return;
      }

      // A second/third/fourth finger landed.
      clearHoldTimer();
      if (s.mode === 'single-stroke') {
        cb.strokeCancel(); // the first touch was a gesture, not a stroke
      } else if (s.mode === 'single-hold') {
        cb.holdEnd();
      }
      if (s.mode !== 'transform') {
        s.mode = 'multi';
        clearUndoRepeat();
        if (s.touches.size === 2) {
          s.multiStartT = e.timeStamp;
          s.moved = false;
          s.swipeFired = false;
          // Two fingers held stationary → repeated undo.
          s.holdRepeatTimer = setTimeout(() => {
            s.holdRepeatTimer = null;
            if (s.mode !== 'multi' || s.moved || s.touches.size !== 2) return;
            s.moved = true; // the release must not fire another tap-undo
            cb.twoFingerTap();
            s.holdRepeatInterval = setInterval(() => {
              if (s.mode !== 'multi' || s.touches.size !== 2) {
                clearUndoRepeat();
                return;
              }
              cb.twoFingerTap();
            }, UNDO_REPEAT_MS);
          }, UNDO_REPEAT_DELAY_MS);
        }
      }
      // Extra fingers during a transform are tracked but don't disturb the pair.
    },

    move(e: PointerEvent): void {
      const rec = s.touches.get(e.pointerId);
      if (!rec) return;
      rec.x = e.clientX;
      rec.y = e.clientY;
      const movedDist = dist(rec.x, rec.y, rec.startX, rec.startY);

      switch (s.mode) {
        case 'single-stroke':
          if (movedDist > HOLD_SLOP) clearHoldTimer();
          cb.strokeMove(e);
          break;
        case 'single-hold':
          cb.holdMove({ x: rec.x, y: rec.y });
          break;
        case 'multi': {
          if (movedDist > TAP_SLOP) s.moved = true;
          if (s.touches.size === 2 && (s.moved || e.timeStamp - s.multiStartT > TAP_MAX_MS)) {
            enterTransform();
            break;
          }
          if (s.touches.size === 3 && !s.swipeFired) {
            const all = [...s.touches.values()];
            const allDown = all.every(
              (t) => t.y - t.startY > SWIPE_DOWN_DIST && Math.abs(t.x - t.startX) < SWIPE_DOWN_DIST,
            );
            if (allDown) {
              s.swipeFired = true;
              s.moved = true; // disqualify the tap
              cb.threeFingerSwipeDown();
            }
          }
          // Three-finger horizontal scrub (direction reversals) = clear layer.
          if (s.touches.size === 3 && !s.scrubFired) {
            const all = [...s.touches.values()];
            const cx = (all[0].x + all[1].x + all[2].x) / 3;
            if (s.scrubPrevX === null) {
              s.scrubPrevX = cx;
            } else {
              const dx = cx - s.scrubPrevX;
              if (Math.abs(dx) > SCRUB_STEP) {
                const dir = dx > 0 ? 1 : -1;
                if (s.scrubDir !== 0 && dir !== s.scrubDir) s.scrubFlips++;
                s.scrubDir = dir;
                s.scrubPrevX = cx;
                if (s.scrubFlips >= SCRUB_FLIPS) {
                  s.scrubFired = true;
                  s.moved = true; // disqualify the tap
                  cb.threeFingerScrub();
                }
              }
            }
          }
          break;
        }
        case 'transform':
          if (s.transformPair?.includes(e.pointerId)) emitTransform();
          break;
        case 'idle':
          break;
      }
    },

    up(e: PointerEvent): void {
      this.cancel(e);
    },

    cancel(e: PointerEvent): void {
      const rec = s.touches.get(e.pointerId);
      if (!rec) return;
      s.touches.delete(e.pointerId);

      switch (s.mode) {
        case 'single-stroke':
          clearHoldTimer();
          if (e.type === 'pointercancel') cb.strokeCancel();
          else cb.strokeEnd();
          reset();
          break;
        case 'single-hold':
          cb.holdEnd();
          if (s.touches.size === 0) reset();
          break;
        case 'multi':
          // Any cancelled finger voids the whole gesture's tap, not just the last one's.
          if (e.type === 'pointercancel') s.moved = true; // disqualify the tap
          if (s.touches.size < 2) clearUndoRepeat();
          if (s.touches.size === 0) {
            const quick = e.timeStamp - s.multiStartT <= TAP_MAX_MS + 120;
            if (!s.moved && !s.swipeFired && quick) {
              if (s.maxFingers === 2) cb.twoFingerTap();
              else if (s.maxFingers === 3) cb.threeFingerTap();
              else if (s.maxFingers >= 4) cb.fourFingerTap();
            }
            reset();
          }
          break;
        case 'transform':
          if (s.transformPair?.includes(e.pointerId)) {
            endTransform();
            // A leftover finger must not paint or count as a tap.
            s.mode = s.touches.size > 0 ? 'multi' : 'idle';
            s.moved = true;
          }
          if (s.touches.size === 0) reset();
          break;
        case 'idle':
          break;
      }
    },

    penOverride(): void {
      if (s.mode === 'idle') return;
      if (s.mode === 'single-stroke') cb.strokeCancel();
      else if (s.mode === 'single-hold') cb.holdEnd();
      else if (s.mode === 'transform') cb.transformEnd();
      // Forget the touches entirely — their later moves/ups are ignored.
      reset();
    },

    dispose(): void {
      reset();
    },
  };
}
