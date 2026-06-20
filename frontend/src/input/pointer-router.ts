import type { GestureCallbacks, GestureRecognizer } from './gesture-recognizer';
import { createGestureRecognizer } from './gesture-recognizer';
import { createInputDebug } from './input-debug';
import { createPalmRejector } from './palm-rejection';

/**
 * pointer-router — the single entry point for ALL pointer input on the canvas.
 *
 *   pen    → paints directly; every pen event (hover included) arms palm
 *            rejection so resting-palm touches are swallowed.
 *   mouse  → left button paints (pressure synthesized downstream).
 *   touch  → fed to the gesture recognizer, which decides: paint, transform,
 *            tap, hold-eyedropper, …
 *
 * The router knows nothing about brushes, viewports, or stores — it routes
 * events to the sinks the canvas provides.
 */

export interface PaintSink {
  begin(e: PointerEvent): void;
  extend(e: PointerEvent): void;
  end(): void;
  cancel(): void;
  /**
   * A second contact appeared (true) or left (false) during an active pen/mouse
   * interaction — Procreate's "second finger" modifier. While a pen/mouse owns
   * input, extra touches are already swallowed (palm rejection / pen wins), so
   * forwarding them here as a constrain signal disturbs nothing. The sink
   * decides whether it means anything (e.g. constrain a marquee).
   */
  secondaryContact?(active: boolean): void;
}

export type GestureSink = Omit<
  GestureCallbacks,
  'strokeBegin' | 'strokeMove' | 'strokeEnd' | 'strokeCancel'
>;

export interface PointerRouter {
  dispose(): void;
}

export function createPointerRouter(
  canvas: HTMLCanvasElement,
  paint: PaintSink,
  gestures: GestureSink,
): PointerRouter {
  const debug = createInputDebug();
  const palm = createPalmRejector();
  const recognizer: GestureRecognizer = createGestureRecognizer({
    strokeBegin: (e) => paint.begin(e),
    strokeMove: (e) => paint.extend(e),
    strokeEnd: () => paint.end(),
    strokeCancel: () => paint.cancel(),
    ...gestures,
  });

  /** Pointer id currently painting via pen or mouse (touch paints via recognizer). */
  let directPointerId: number | null = null;
  /** A finger held as a "second finger" constrain modifier during a pen/mouse
   * interaction (the first such extra contact only). */
  let constrainTouchId: number | null = null;
  /** Debug: log the first few moves of each stroke (pressure visibility). */
  let moveLogBudget = 0;

  // ── Pen end-grace (bounce de-splitting) ──
  // Budget digitisers (and some drivers) emit a spurious pointerup mid-stroke
  // when tip pressure momentarily dips to ~0; the tip then re-engages and the
  // stroke visually continues. Without coalescing, that commits one undo entry
  // per fragment, so a single drawn line needs several undos — and, worse, the
  // flattened fragment leaves a GAP because the next fragment starts a fresh
  // sampler that can't interpolate across the seam. We DEFER a pen's end by a
  // grace window: if the same pen re-contacts close to where it lifted (in
  // space + time), it's a bounce → continue the stroke; otherwise the timer
  // commits the end as usual. Proximity is the real guard, so two *intentional*
  // strokes (hatching) that land apart never merge — which lets the time window
  // be generous. SLOW, light tracing (a Huion H64 fluttering around its tip
  // pressure threshold) is the worst case: dips last well over 80ms, so the
  // window must be long enough to ride them out or the line comes out dashed.
  const RECONNECT_MS = 200;
  const RECONNECT_DIST2 = 24 * 24; // CSS px², squared distance from the lift point
  let pendingEnd: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;

  const clearPendingEnd = () => {
    if (!pendingEnd) return;
    clearTimeout(pendingEnd.timer);
    pendingEnd = null;
  };
  /** Commit a deferred pen end for real (grace expired or a new stroke arrived). */
  const flushPendingEnd = () => {
    if (!pendingEnd) return;
    clearTimeout(pendingEnd.timer);
    pendingEnd = null;
    directPointerId = null;
    releaseConstrainTouch();
    paint.end();
  };
  /** Defer this pen pointer's end; the timer commits it if no re-contact lands. */
  const scheduleEnd = (e: PointerEvent) => {
    clearPendingEnd();
    const timer = setTimeout(() => {
      pendingEnd = null;
      directPointerId = null;
      releaseConstrainTouch();
      paint.end();
    }, RECONNECT_MS);
    pendingEnd = { id: e.pointerId, x: e.clientX, y: e.clientY, timer };
  };
  /** Is `e` a re-contact close enough to a pending lift to be the same stroke? */
  const reconnects = (e: PointerEvent): boolean =>
    pendingEnd !== null &&
    (e.clientX - pendingEnd.x) ** 2 + (e.clientY - pendingEnd.y) ** 2 <= RECONNECT_DIST2;

  /** Treat an extra touch as the constrain modifier if a pen/mouse owns input
   * and none is claimed yet. Returns true if this contact was consumed. */
  const claimConstrainTouch = (id: number): boolean => {
    if (directPointerId === null || constrainTouchId !== null) return false;
    constrainTouchId = id;
    paint.secondaryContact?.(true);
    return true;
  };
  /** Release the constrain finger (on its lift, or when the direct stroke ends). */
  const releaseConstrainTouch = () => {
    if (constrainTouchId === null) return;
    constrainTouchId = null;
    paint.secondaryContact?.(false);
  };

  /** Start a pen/mouse stroke; a stale previous stroke means its pointerup
   * was missed or arrived late (fast Apple Pencil lifts on iPadOS) — commit
   * it instead of swallowing the new stroke. */
  const beginDirect = (e: PointerEvent) => {
    // A pen still in its end-grace window: a nearby re-contact is a bounce →
    // continue the same stroke (one undo entry); a far one is a new stroke, so
    // commit the deferred end first.
    if (pendingEnd) {
      if (e.pointerType === 'pen' && reconnects(e)) {
        debug?.log(`  pen ${e.pointerId} re-contact → continue (bounce)`);
        clearPendingEnd();
        directPointerId = e.pointerId; // adopt id (a bounce may re-id the pen)
        paint.extend(e);
        return;
      }
      flushPendingEnd();
    }
    if (directPointerId !== null) {
      debug?.log(`  stale stroke ${directPointerId} → commit`);
      paint.end();
      directPointerId = null;
    }
    directPointerId = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already retired (ultra-fast tap) — paint the stroke anyway.
    }
    paint.begin(e);
    moveLogBudget = 3;
    debug?.log(`  begin stroke ${e.pointerId} p=${e.pressure.toFixed(2)}`);
  };

  // ── iOS Safari: Touch Events are the reliable Apple Pencil path ──
  // Safari's Pointer Events drop pointerdown/up on fast Pencil taps; the
  // Touch Events layer (touchType 'stylus' + force) does not. When iOS-style
  // touches are detected, they take over pen+finger input and pointer events
  // are ignored (except mouse).
  let touchMode = false;

  // Safari exposes pen tilt on Touch as altitude/azimuth (radians); map it to
  // the tiltX/tiltY degrees a PointerEvent would carry so downstream is uniform.
  const tiltFromTouch = (t: Touch): { tiltX: number; tiltY: number } => {
    const s = t as Touch & { altitudeAngle?: number; azimuthAngle?: number };
    if (s.altitudeAngle === undefined) return { tiltX: 0, tiltY: 0 };
    const mag = Math.max(0, Math.min(1, 1 - s.altitudeAngle / (Math.PI / 2)));
    const az = s.azimuthAngle ?? 0;
    return { tiltX: mag * Math.cos(az) * 90, tiltY: mag * Math.sin(az) * 90 };
  };

  const synthFromTouch = (
    t: Touch,
    e: TouchEvent,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    stylus: boolean,
  ): PointerEvent => {
    const tilt = stylus ? tiltFromTouch(t) : { tiltX: 0, tiltY: 0 };
    return {
      type,
      pointerId: t.identifier,
      pointerType: stylus ? 'pen' : 'touch',
      clientX: t.clientX,
      clientY: t.clientY,
      pressure: stylus ? Math.min(1, Math.max(0.02, t.force || 0.02)) : 0.5,
      tiltX: tilt.tiltX,
      tiltY: tilt.tiltY,
      buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
      button: type === 'pointerdown' ? 0 : -1,
      timeStamp: e.timeStamp,
      altKey: false,
      shiftKey: false,
      preventDefault() {},
    } as unknown as PointerEvent;
  };

  const touchTypeOf = (t: Touch): string | undefined =>
    (t as Touch & { touchType?: string }).touchType;

  const onTouchStart = (e: TouchEvent) => {
    const touches = Array.from(e.changedTouches);
    if (touchTypeOf(touches[0]) === undefined) return; // not iOS — pointer events handle it
    const firstFlip = !touchMode;
    touchMode = true;
    for (const t of touches) {
      const stylus = touchTypeOf(t) === 'stylus';
      debug?.log(`tstart ${stylus ? 'stylus' : 'touch'} ${t.identifier} f=${t.force.toFixed(2)}`);
      if (stylus) {
        palm.notePen(e.timeStamp, true);
        recognizer.penOverride();
        if (firstFlip && directPointerId !== null) {
          // This contact already began via the pointer path — adopt it.
          directPointerId = t.identifier;
          debug?.log(`  adopt stroke as ${t.identifier}`);
          continue;
        }
        beginDirect(synthFromTouch(t, e, 'pointerdown', true));
      } else {
        if (firstFlip) recognizer.penOverride(); // drop duplicated pointer-path state
        if (claimConstrainTouch(t.identifier)) {
          debug?.log(`  touch ${t.identifier} → constrain finger`);
          continue;
        }
        if (palm.shouldIgnoreTouch(e.timeStamp)) {
          debug?.log(`  touch ${t.identifier} → palm-ignored`);
          continue;
        }
        recognizer.down(synthFromTouch(t, e, 'pointerdown', false));
      }
    }
    e.preventDefault();
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!touchMode) return;
    for (const t of Array.from(e.changedTouches)) {
      const stylus = touchTypeOf(t) === 'stylus';
      if (stylus) {
        palm.notePen(e.timeStamp, false);
        if (t.identifier === directPointerId) {
          if (debug && moveLogBudget > 0) {
            moveLogBudget--;
            debug.log(`  tmv ${t.identifier} f=${t.force.toFixed(2)}`);
          }
          paint.extend(synthFromTouch(t, e, 'pointermove', true));
        } else if (directPointerId === null) {
          debug?.log(`tmv stylus ${t.identifier} no stroke → begin (healed)`);
          recognizer.penOverride();
          beginDirect(synthFromTouch(t, e, 'pointerdown', true));
        }
      } else if (t.identifier !== constrainTouchId) {
        recognizer.move(synthFromTouch(t, e, 'pointermove', false));
      }
    }
    e.preventDefault();
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (!touchMode) return;
    const cancel = e.type === 'touchcancel';
    for (const t of Array.from(e.changedTouches)) {
      const stylus = touchTypeOf(t) === 'stylus';
      debug?.log(`${cancel ? 'tcancel' : 'tend'} ${stylus ? 'stylus' : 'touch'} ${t.identifier}`);
      if (stylus) {
        palm.notePenUp(e.timeStamp);
        if (t.identifier === directPointerId) {
          directPointerId = null;
          releaseConstrainTouch(); // the interaction owning the modifier ended
          paint.end(); // pen ink is deliberate — commit even on cancel
        }
      } else if (t.identifier === constrainTouchId) {
        releaseConstrainTouch();
      } else {
        const synth = synthFromTouch(t, e, cancel ? 'pointercancel' : 'pointerup', false);
        if (cancel) recognizer.cancel(synth);
        else recognizer.up(synth);
      }
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (touchMode && e.pointerType !== 'mouse') return;
    debug?.log(`down ${e.pointerType} ${e.pointerId} btn=${e.button}/${e.buttons}`);
    if (e.pointerType === 'pen') {
      palm.notePen(e.timeStamp, true);
      // Pen always wins: a palm that slipped past rejection (landed during a
      // pause) may own a touch "stroke" that would block the pen's.
      recognizer.penOverride();
      if (e.button === 0 || (e.buttons & 1) !== 0) beginDirect(e);
    } else if (e.pointerType === 'mouse') {
      if (e.button === 0) beginDirect(e);
    } else {
      if (claimConstrainTouch(e.pointerId)) {
        debug?.log(`  touch ${e.pointerId} → constrain finger`);
        e.preventDefault();
        return;
      }
      if (palm.shouldIgnoreTouch(e.timeStamp)) {
        debug?.log(`  touch ${e.pointerId} → palm-ignored`);
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      recognizer.down(e);
    }
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (touchMode && e.pointerType !== 'mouse') return;
    if (e.pointerType === 'pen') {
      palm.notePen(e.timeStamp, false);
      if (pendingEnd && pendingEnd.id === e.pointerId) {
        // Pen in its end-grace window: a tip-down move re-engaging near the lift
        // point is a bounce → continue the stroke. A hover (or a move that has
        // wandered off) is left for the grace timer to commit.
        const tipDown = (e.buttons & 1) !== 0 || e.pressure > 0;
        if (tipDown && reconnects(e)) {
          debug?.log(`  pen ${e.pointerId} move re-engage → continue (bounce)`);
          clearPendingEnd(); // falls through to extend; directPointerId still set
        } else {
          return;
        }
      } else if (directPointerId === null && (e.buttons & 1) !== 0) {
        // Self-heal a MISSED pointerdown (iPadOS Safari drops it on fast taps):
        // a pen move with the tip actually engaged (buttons, not mere hover
        // pressure — which would spawn phantom strokes) and no open stroke
        // starts one. (No heal-END here — Safari can report buttons=0 on legit
        // mid-stroke moves, which would truncate strokes.)
        debug?.log(`move pen ${e.pointerId} tip-down, no stroke → begin (healed)`);
        recognizer.penOverride();
        beginDirect(e);
        return;
      }
    }
    if (e.pointerId === directPointerId) {
      if (debug && moveLogBudget > 0) {
        moveLogBudget--;
        debug.log(`  mv ${e.pointerId} p=${e.pressure.toFixed(2)} b=${e.buttons}`);
      }
      paint.extend(e);
    } else if (e.pointerId === constrainTouchId) {
      // The held constrain finger — tracked, but its motion drives nothing.
    } else if (e.pointerType === 'touch') {
      recognizer.move(e);
    }
  };

  const onPointerEnd = (e: PointerEvent) => {
    if (touchMode && e.pointerType !== 'mouse') return;
    debug?.log(`${e.type === 'pointercancel' ? 'cancel' : 'up'} ${e.pointerType} ${e.pointerId}`);
    if (e.pointerType === 'pen') palm.notePenUp(e.timeStamp);
    if (e.pointerId === directPointerId) {
      // Pen: defer the end briefly so a contact/pressure bounce (spurious up
      // followed by re-contact) continues the same stroke instead of splitting
      // it into a second undo entry. Pen ink is deliberate, so both up and
      // cancel commit — just after the grace window.
      if (e.pointerType === 'pen') {
        scheduleEnd(e);
        return;
      }
      directPointerId = null;
      releaseConstrainTouch(); // the interaction owning the modifier ended
      // Mouse cancel drops the stroke; mouse up commits.
      if (e.type === 'pointercancel') paint.cancel();
      else paint.end();
    } else if (e.pointerId === constrainTouchId) {
      releaseConstrainTouch();
    } else if (e.pointerType === 'touch') {
      if (e.type === 'pointercancel') recognizer.cancel(e);
      else recognizer.up(e);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd);
  canvas.addEventListener('touchcancel', onTouchEnd);

  return {
    dispose() {
      clearPendingEnd();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
      recognizer.dispose();
      debug?.dispose();
    },
  };
}
