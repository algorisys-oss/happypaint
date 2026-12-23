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
  /**
   * The pen lifted but its end is being DEFERRED — a possible tip-pressure
   * bounce during slow tracing (see the end-grace logic below). The stroke is
   * provisionally paused: it may resume on a nearby re-contact, or commit when
   * the grace window expires. The sink uses this to pause "draw-and-hold"
   * detection (QuickShape) so a momentary tip dip isn't mistaken for an
   * intentional hold and snapped to a shape. No-op for sinks that don't care.
   */
  strokeDeferred?(): void;
}

export type GestureSink = Omit<
  GestureCallbacks,
  'strokeBegin' | 'strokeMove' | 'strokeEnd' | 'strokeCancel'
>;

export interface PointerRouter {
  dispose(): void;
}

export interface PointerRouterOptions {
  /**
   * Rejoin a pen stroke across a brief tip dip (the end-grace logic below)?
   * Read at each pen lift. Off, and when absent: a lift ends the stroke at
   * once. The router stays store-free, so the canvas passes the setting in.
   */
  dipRecovery?: () => boolean;
}

export function createPointerRouter(
  canvas: HTMLCanvasElement,
  paint: PaintSink,
  gestures: GestureSink,
  options: PointerRouterOptions = {},
): PointerRouter {
  const debug = createInputDebug();
  const palm = createPalmRejector();
  // Milliseconds since the previous logged event — exposes dip durations during
  // a budget pen's tip chatter (the up→down gap), which is what we tune the
  // reconnect window against. Cheap; only computed when ?debug is on.
  let lastLogTs = 0;
  const dt = (e: { timeStamp: number }): string => {
    const d = lastLogTs ? Math.round(e.timeStamp - lastLogTs) : 0;
    lastLogTs = e.timeStamp;
    return `+${d}ms`;
  };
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

  // ── Pen end-grace (bounce de-splitting) ── OPT-IN, off by default ──
  // Settings ▸ Brush ▸ "Rejoin broken pen strokes" (`options.dipRecovery`).
  // No rule here can tell a tip dip from a deliberate short, slow hop to the
  // next mark — both are a lift, a slow hover nearby, a re-contact — so with
  // this on, close hatching and zoomed-in detail work fuse into one stroke
  // (field report 2026-11-19). It is therefore for pens that need it only;
  // off, a pen lift ends the stroke at once (see `onPointerEnd`), as in Krita.
  //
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
  // pressure threshold) is the worst case: dips can last well past any fixed
  // window, so a single 200ms timer still left slow strokes dashed.
  //
  // The fix: BUFFER-AND-REPLAY the dip's real path. A H64 trace proved the pen
  // keeps emitting pointermoves *during* the dip (buttons=0 / pressure 0) that
  // carry its true positions as it traces on — the driver just flags them as
  // "hover". The old code threw them away and, on re-contact, drew a straight
  // line from lift→re-contact (the spurious "connector"). Instead we now buffer
  // those hover positions while the end is deferred and, when the tip
  // re-engages, REPLAY them into the same stroke — so the ink follows the pen's
  // actual curve, no chord and no gap. If the pen never re-engages (a genuine
  // lift), the buffer is DISCARDED on commit, so no phantom trail is left.
  //
  // The proximity anchor SLIDES to follow each buffered hover (not pinned to the
  // lift): a slow chatter-trace drifts on from where the dip began, and we keep
  // following it. But sliding alone would follow a LIFTED pen anywhere, so the
  // dip is bounded in distance from the lift and in speed (DIP_MAX_TRAVEL2 /
  // DIP_MAX_SPEED): a hop to the next stroke commits the lift instead of being
  // replayed as ink. The hard cap (RECONNECT_MAX_MS)
  // still commits a pen left resting; `strokeDeferred` pauses QuickShape's hold
  // timer meanwhile so a dip isn't mistaken for an intentional draw-and-hold.
  // Continue a stroke across a lift ONLY when real positions were captured in
  // between (buffered hover) — we never draw a blind straight bridge, so a fresh
  // stroke can't be fused to the last one by a phantom connector. The chatter
  // keeps itself alive through its continuous hover stream (re-arming the timer
  // every ~16ms), so the timeout can be short: a genuine lift stops the hover and
  // commits within RECONNECT_MS, before the next stroke starts.
  const RECONNECT_MS = 110; // commit this long after the hover stream stops (a real lift)
  // A pointerdown this soon and this close after a move healed its press is
  // that press arriving late, not a new stroke (see beginDirect).
  const HEALED_DOWN_MS = 250;
  const HEALED_DOWN_DIST2 = 32 * 32; // CSS px²
  /** The press a tip-down move just healed into a stroke, until its pointerdown. */
  let healed: { id: number; t: number; x: number; y: number } | null = null;
  const RECONNECT_MAX_MS = 500; // absolute cap from the lift — still rides the H64's ~400ms dips
  const RECONNECT_DIST2 = 24 * 24; // CSS px², squared distance from the (sliding) anchor
  const MAX_DIP_POINTS = 256; // defensive cap on a single dip's buffered path
  // A dip is the tip fluttering during SLOW tracing: the pen stays close to the
  // lift and moves slowly. A hop to the next stroke is fast, or goes further.
  // The sliding anchor alone can't tell them apart — hover events arrive every
  // few px, so it follows a lifted pen anywhere — and v0.204.9 → v0.204.18
  // replayed such hops as ink, joining each new stroke to the last one with a
  // stroke along the hover path (field video 2026-11-06). Either limit below
  // marks the lift as genuine and commits it at once.
  const DIP_MAX_TRAVEL2 = 40 * 40; // CSS px², squared distance from the LIFT point (not the anchor)
  const DIP_MAX_SPEED = 0.35; // CSS px/ms (350 px/s) over the last DIP_SPEED_WINDOW_MS
  const DIP_SPEED_WINDOW_MS = 40;
  let pendingEnd: {
    id: number;
    x: number;
    y: number;
    /** Where the pen lifted — fixed, unlike the sliding anchor (x, y). */
    liftX: number;
    liftY: number;
    startedAt: number;
    /** Real hover positions captured during the dip, replayed on re-contact. */
    buffered: PointerEvent[];
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  /** Flatten the deferred pen end into the engine and drop ownership. The dip's
   * buffered path is DISCARDED here — a commit means no re-contact came, i.e. a
   * genuine lift, so replaying it would smear phantom ink past the stroke. */
  const commitEnd = () => {
    pendingEnd = null;
    directPointerId = null;
    releaseConstrainTouch();
    paint.end();
  };
  const clearPendingEnd = () => {
    if (!pendingEnd) return;
    clearTimeout(pendingEnd.timer);
    pendingEnd = null;
  };
  /** Commit a deferred pen end for real (grace expired or a new stroke arrived). */
  const flushPendingEnd = () => {
    if (!pendingEnd) return;
    clearTimeout(pendingEnd.timer);
    commitEnd();
  };
  /** A re-contact confirmed the dip: replay its buffered path into the stroke so
   * the ink follows the pen's real curve, then drop the pending end (the caller
   * extends with the re-contact point next). */
  const resumeFromDip = () => {
    if (!pendingEnd) return;
    const path = pendingEnd.buffered;
    clearPendingEnd();
    for (const b of path) paint.extend(b);
  };
  /** Defer this pen pointer's end; the timer commits it if no re-contact lands. */
  const scheduleEnd = (e: PointerEvent) => {
    clearPendingEnd();
    const timer = setTimeout(commitEnd, RECONNECT_MS);
    pendingEnd = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      liftX: e.clientX,
      liftY: e.clientY,
      startedAt: e.timeStamp,
      buffered: [],
      timer,
    };
    paint.strokeDeferred?.(); // pause draw-and-hold detection while the tip is up
  };
  /** Does this hover look like the pen leaving for a new stroke rather than a
   * tip dip? Too far from the lift, or moving fast over the last few events. */
  const leftTheDip = (e: PointerEvent): boolean => {
    if (!pendingEnd) return false;
    const { liftX, liftY, startedAt, buffered } = pendingEnd;
    if ((e.clientX - liftX) ** 2 + (e.clientY - liftY) ** 2 > DIP_MAX_TRAVEL2) return true;
    // Speed against the newest point at least a window old (else the lift):
    // one event-to-event step is too noisy, and a dt under the window would
    // inflate it, so divide by at least the window.
    let ref = { x: liftX, y: liftY, t: startedAt };
    for (let i = buffered.length - 1; i >= 0; i--) {
      const b = buffered[i];
      if (e.timeStamp - b.timeStamp >= DIP_SPEED_WINDOW_MS) {
        ref = { x: b.clientX, y: b.clientY, t: b.timeStamp };
        break;
      }
    }
    const dist = Math.hypot(e.clientX - ref.x, e.clientY - ref.y);
    return dist / Math.max(e.timeStamp - ref.t, DIP_SPEED_WINDOW_MS) > DIP_MAX_SPEED;
  };
  /**
   * A nearby hover during the grace window: the pen is still tracing on, below
   * its tip-activation threshold. Capture its position (to replay on resume),
   * slide the anchor to follow it, and re-arm the short timer. Past the hard cap,
   * or once the hover has left the dip (see `leftTheDip`), commit now.
   */
  const extendGrace = (e: PointerEvent) => {
    if (!pendingEnd) return;
    if (e.timeStamp - pendingEnd.startedAt >= RECONNECT_MAX_MS || leftTheDip(e)) {
      debug?.log(`  pen ${e.pointerId} hover left the dip → commit lift`);
      flushPendingEnd();
      return;
    }
    if (pendingEnd.buffered.length < MAX_DIP_POINTS) pendingEnd.buffered.push(e);
    pendingEnd.x = e.clientX;
    pendingEnd.y = e.clientY;
    clearTimeout(pendingEnd.timer);
    pendingEnd.timer = setTimeout(commitEnd, RECONNECT_MS);
  };
  /** Is `e` near where the pen last was (the lift, or the latest buffered hover)?
   * Enough for a HOVER to join the dip path — it is what seeds the buffer. */
  const nearAnchor = (e: PointerEvent): boolean =>
    pendingEnd !== null &&
    (e.clientX - pendingEnd.x) ** 2 + (e.clientY - pendingEnd.y) ** 2 <= RECONNECT_DIST2;
  /** Is `e` a re-contact that continues the deferred stroke? Requires BOTH a
   * captured dip path to replay (so we never bridge blind — no phantom connector
   * to a genuinely new stroke) AND proximity to where the pen last hovered. */
  const reconnects = (e: PointerEvent): boolean =>
    nearAnchor(e) && pendingEnd!.buffered.length > 0;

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
        resumeFromDip(); // replay the dip's real path, then extend to here
        directPointerId = e.pointerId; // adopt id (a bounce may re-id the pen)
        paint.extend(e);
        return;
      }
      flushPendingEnd();
    }
    // The pointerdown of a press already healed from its first move: Chromium
    // sends a pen press as a tip-down move, then the pointerdown ~30 ms later.
    // Same contact, same stroke — ending it as stale split every pen stroke
    // into two undo entries (a Gradient's first one a full-canvas fill).
    const h = healed;
    healed = null;
    if (
      h && directPointerId === e.pointerId && h.id === e.pointerId &&
      e.timeStamp - h.t <= HEALED_DOWN_MS &&
      (e.clientX - h.x) ** 2 + (e.clientY - h.y) ** 2 <= HEALED_DOWN_DIST2
    ) {
      debug?.log(`  pen ${e.pointerId} late pointerdown of a healed press → continue`);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Pointer already retired — the stroke goes on without capture.
      }
      paint.extend(e);
      return;
    }
    if (directPointerId !== null) {
      debug?.log(`  stale stroke ${directPointerId} → commit`);
      paint.end();
      directPointerId = null;
    }
    stylusStroke = false; // a touch-path caller marks its own stroke after this
    directPointerId = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already retired (ultra-fast tap) — paint the stroke anyway.
    }
    paint.begin(e);
    moveLogBudget = 3;
    debug?.log(`  begin stroke ${e.pointerId} p=${e.pressure.toFixed(2)} ${dt(e)}`);
  };

  // ── iOS Safari: Touch Events are the reliable Apple Pencil path ──
  // Safari's Pointer Events drop pointerdown/up on fast Pencil taps; the
  // Touch Events layer (touchType 'stylus' + force) does not. When iOS-style
  // touches are detected, they take over pen+finger input and pointer events
  // are ignored (except mouse).
  let touchMode = false;

  // Safari exposes pen tilt on Touch as altitude/azimuth (radians); map it to
  // the tiltX/tiltY degrees a PointerEvent would carry so downstream is uniform.
  // Barrel rotation (Apple Pencil Pro) rides on `Touch.rotationAngle` (radians,
  // not PointerEvent.twist on iOS), so surface it as twist degrees here too.
  const tiltFromTouch = (t: Touch): { tiltX: number; tiltY: number; twist: number } => {
    const s = t as Touch & { altitudeAngle?: number; azimuthAngle?: number; rotationAngle?: number };
    const twist = ((((s.rotationAngle ?? 0) * 180) / Math.PI) % 360 + 360) % 360;
    if (s.altitudeAngle === undefined) return { tiltX: 0, tiltY: 0, twist };
    const mag = Math.max(0, Math.min(1, 1 - s.altitudeAngle / (Math.PI / 2)));
    const az = s.azimuthAngle ?? 0;
    return { tiltX: mag * Math.cos(az) * 90, tiltY: mag * Math.sin(az) * 90, twist };
  };

  const synthFromTouch = (
    t: Touch,
    e: TouchEvent,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    stylus: boolean,
  ): PointerEvent => {
    const tilt = stylus ? tiltFromTouch(t) : { tiltX: 0, tiltY: 0, twist: 0 };
    return {
      type,
      pointerId: t.identifier,
      pointerType: stylus ? 'pen' : 'touch',
      clientX: t.clientX,
      clientY: t.clientY,
      pressure: stylus ? Math.min(1, Math.max(0.02, t.force || 0.02)) : 0.5,
      tiltX: tilt.tiltX,
      tiltY: tilt.tiltY,
      twist: tilt.twist,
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

  // ── iOS: the Pencil's in-between samples come from its Pointer Events ──
  // A touchmove carries one sample per screen frame: 60 a second on a 60 Hz
  // iPad (9th gen, Air, mini), a quarter of the ~240 the Pencil reports, so a
  // fast curve became visible straight segments (artist round 49). The pen's
  // own pointermoves carry every sample via getCoalescedEvents (iPadOS 18.2+).
  // Touch Events still own the press and the lift — the reason this path
  // exists — while a stylus stroke is open its pen pointermoves feed it, and a
  // touchmove only paints when no pointer samples came since the last one
  // (WebKit sends a frame's pointer events before its touch events), so a
  // browser that stops sending them falls back to what it did before.
  /** The open stroke was begun by a stylus touch. */
  let stylusStroke = false;
  /** Pen pointer samples reached the stroke since the last stylus touchmove. */
  let pointerFed = false;
  /** Newest pointer sample time fed into this stroke (pointer clock only). */
  let lastPointerT = -Infinity;
  /** The latest stylus touch: tilt and barrel rotation (`Touch.rotationAngle`
   * is iOS's only twist source) and force, the pressure fallback. */
  let penTouch = { tiltX: 0, tiltY: 0, twist: 0, force: 0.5 };
  const notePenTouch = (t: Touch) => {
    penTouch = { ...tiltFromTouch(t), force: Math.min(1, Math.max(0.02, t.force || 0.02)) };
  };
  const beginStylusStroke = () => {
    stylusStroke = true;
    pointerFed = false;
    lastPointerT = -Infinity;
  };
  const penSampleOf = (s: PointerEvent): PointerEvent => ({
    type: 'pointermove',
    pointerId: directPointerId ?? s.pointerId,
    pointerType: 'pen',
    clientX: s.clientX,
    clientY: s.clientY,
    pressure: s.pressure > 0 && Number.isFinite(s.pressure) ? Math.min(1, s.pressure) : penTouch.force,
    tiltX: penTouch.tiltX,
    tiltY: penTouch.tiltY,
    twist: penTouch.twist,
    buttons: 1,
    button: -1,
    timeStamp: s.timeStamp,
    altKey: false,
    shiftKey: false,
    preventDefault() {},
  }) as unknown as PointerEvent;
  /** A pen pointermove in touch mode: feed its new samples to the open
   * stylus stroke. Anything else (hover, no stroke, a finger stroke) is
   * ignored, as all pen pointer events were before. */
  const feedPenPointer = (e: PointerEvent) => {
    if (!stylusStroke || directPointerId === null) return;
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const fresh = (list.length > 0 ? list : [e]).filter((s) => s.timeStamp > lastPointerT);
    if (fresh.length === 0) return;
    lastPointerT = fresh[fresh.length - 1].timeStamp;
    pointerFed = true;
    const samples = fresh.map(penSampleOf);
    const last = samples[samples.length - 1];
    if (debug && moveLogBudget > 0) {
      moveLogBudget--;
      debug.log(`  pmv n=${samples.length} p=${e.pressure.toFixed(2)} force=${penTouch.force.toFixed(2)}`);
    }
    paint.extend(Object.assign(last, { getCoalescedEvents: () => samples }));
  };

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
        notePenTouch(t);
        if (firstFlip && directPointerId !== null) {
          // This contact already began via the pointer path — adopt it.
          directPointerId = t.identifier;
          beginStylusStroke();
          debug?.log(`  adopt stroke as ${t.identifier}`);
          continue;
        }
        beginDirect(synthFromTouch(t, e, 'pointerdown', true));
        beginStylusStroke();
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
        notePenTouch(t);
        if (t.identifier === directPointerId) {
          if (debug && moveLogBudget > 0) {
            moveLogBudget--;
            debug.log(`  tmv ${t.identifier} f=${t.force.toFixed(2)}${pointerFed ? ' (pointer-fed)' : ''}`);
          }
          // This frame's samples already came through the pen's pointermoves.
          if (pointerFed) pointerFed = false;
          else paint.extend(synthFromTouch(t, e, 'pointermove', true));
        } else if (directPointerId === null) {
          debug?.log(`tmv stylus ${t.identifier} no stroke → begin (healed)`);
          recognizer.penOverride();
          beginDirect(synthFromTouch(t, e, 'pointerdown', true));
          beginStylusStroke();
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
          stylusStroke = false;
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
    debug?.log(`down ${e.pointerType} ${e.pointerId} btn=${e.button}/${e.buttons} ${dt(e)}`);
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
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Pointer already retired (ultra-fast tap) — same guard `beginDirect`
        // has carried for pen/mouse. Unguarded, the throw propagated BEFORE
        // `recognizer.down` ran, so the recognizer never saw the finger land
        // and then got an `up` for a finger it had no record of. Capture is an
        // optimisation here; the gesture still works without it.
      }
      recognizer.down(e);
    }
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (touchMode && e.pointerType !== 'mouse') {
      if (e.pointerType === 'pen') feedPenPointer(e);
      return;
    }
    if (e.pointerType === 'pen') {
      palm.notePen(e.timeStamp, false);
      if (pendingEnd && pendingEnd.id === e.pointerId) {
        // Pen in its end-grace window: a tip-down move re-engaging near the lift
        // point is a bounce → continue the stroke. A *hover* near the lift point
        // means the pen is still lingering on/just above the surface (a tip dip
        // during slow tracing) → re-arm the grace window so the dip can't split
        // the stroke. A move that has wandered off is left for the timer.
        const tipDown = (e.buttons & 1) !== 0 || e.pressure > 0;
        if (tipDown && reconnects(e)) {
          debug?.log(`  pen ${e.pointerId} move re-engage → continue (bounce)`);
          resumeFromDip(); // replay the dip's real path; falls through to extend
        } else {
          // Nearby hover → buffer + keep waiting. Proximity only: `reconnects`
          // also needs a non-empty buffer, which only this call can fill.
          if (!tipDown && nearAnchor(e)) extendGrace(e);
          return;
        }
      } else if (directPointerId === null && (e.buttons & 1) !== 0 && !pressedElsewhere.has(e.pointerId)) {
        // Self-heal a MISSED pointerdown (iPadOS Safari drops it on fast taps):
        // a pen move with the tip actually engaged (buttons, not mere hover
        // pressure — which would spawn phantom strokes) and no open stroke
        // starts one. (No heal-END here — Safari can report buttons=0 on legit
        // mid-stroke moves, which would truncate strokes.) Not for a pen whose
        // pointerdown we SAW land on the UI — see `pressedElsewhere`.
        debug?.log(`move pen ${e.pointerId} tip-down, no stroke → begin (healed)`);
        recognizer.penOverride();
        beginDirect(e);
        healed = { id: e.pointerId, t: e.timeStamp, x: e.clientX, y: e.clientY };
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
    debug?.log(`${e.type === 'pointercancel' ? 'cancel' : 'up'} ${e.pointerType} ${e.pointerId} ${dt(e)}`);
    if (e.pointerType === 'pen') palm.notePenUp(e.timeStamp);
    if (e.pointerId === directPointerId) {
      // Pen: defer the end briefly so a contact/pressure bounce (spurious up
      // followed by re-contact) continues the same stroke instead of splitting
      // it into a second undo entry. Pen ink is deliberate, so both up and
      // cancel commit — just after the grace window. Only with dip recovery
      // on; otherwise the lift is final here and now.
      if (e.pointerType === 'pen' && options.dipRecovery?.()) {
        scheduleEnd(e);
        return;
      }
      directPointerId = null;
      releaseConstrainTouch(); // the interaction owning the modifier ended
      // Mouse cancel drops the stroke; mouse up commits; pen commits on both.
      if (e.type === 'pointercancel' && e.pointerType !== 'pen') paint.cancel();
      else paint.end();
    } else if (e.pointerId === constrainTouchId) {
      releaseConstrainTouch();
    } else if (e.pointerType === 'touch') {
      if (e.type === 'pointercancel') recognizer.cancel(e);
      else recognizer.up(e);
    }
  };

  // Press-and-hold (the touch-and-hold eyedropper, QuickShape, etc.) otherwise
  // trips the system context-menu gesture on Windows/Edge touch and Android,
  // which then swallows the follow-up pointermove/up — freezing the loupe. Kill
  // the canvas context menu so the hold stays ours. (Right-click on desktop has
  // no menu here anyway.)
  const onContextMenu = (e: Event) => e.preventDefault();

  // Involuntary pointer-capture loss (a DOM mutation, an OS interruption, or
  // another element grabbing the pointer) means no more move/up events reach us
  // for this pointer — the stroke would hang with `directPointerId` stuck and
  // the next tap would be mis-read as a stale-stroke commit. Commit what we have.
  // Skipped for the normal implicit release that fires *after* pointerup: a
  // mouse/touch up already cleared `directPointerId`, and a pen up has a deferred
  // end whose grace timer owns the commit.
  const onLostPointerCapture = (e: PointerEvent) => {
    if (e.pointerId !== directPointerId) return;
    if (pendingEnd && pendingEnd.id === e.pointerId) return;
    debug?.log(`  lost capture ${e.pointerId} → commit hung stroke`);
    directPointerId = null;
    releaseConstrainTouch();
    paint.end();
  };

  // Window blur / tab hide mid-interaction (app switch, OS notification, alt-tab,
  // a stylus shortcut popping a system panel): the matching pointerup/touchend
  // often never arrives, so commit an in-progress stroke instead of hanging, and
  // clear any active touch gesture. Pen ink is deliberate — commit, don't drop.
  const onWindowBlur = () => {
    pressedElsewhere.clear(); // their pointerups may never come back to us
    stylusStroke = false;
    if (pendingEnd) flushPendingEnd();
    else if (directPointerId !== null) {
      directPointerId = null;
      releaseConstrainTouch();
      paint.end();
    }
    recognizer.penOverride(); // cancel any active touch stroke/hold/transform
  };
  // On tablets/phones an app-switch often fires `visibilitychange` (hidden)
  // rather than `blur` — treat a hide the same way so strokes never hang there.
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onWindowBlur();
  };

  // Pointers whose pointerdown landed on something other than the canvas, held
  // until they lift. A UI drag can end up over the canvas with the tip still
  // down: tearing a panel out of the dock unmounts the tab the press began on,
  // the browser drops its implicit pen capture, and the rest of the drag's
  // moves hit-test to the canvas — where the missed-pointerdown heal above
  // would paint a stroke along the drag. A dropped pointerdown (the case the
  // heal is for) never reaches this listener, so it still heals.
  const pressedElsewhere = new Set<number>();
  const onAnyDown = (e: PointerEvent) => {
    if (e.target === canvas) pressedElsewhere.delete(e.pointerId);
    else pressedElsewhere.add(e.pointerId);
  };
  const onAnyEnd = (e: PointerEvent) => pressedElsewhere.delete(e.pointerId);

  window.addEventListener('pointerdown', onAnyDown, true);
  window.addEventListener('pointerup', onAnyEnd, true);
  window.addEventListener('pointercancel', onAnyEnd, true);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('lostpointercapture', onLostPointerCapture);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd);
  canvas.addEventListener('touchcancel', onTouchEnd);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    dispose() {
      clearPendingEnd();
      window.removeEventListener('pointerdown', onAnyDown, true);
      window.removeEventListener('pointerup', onAnyEnd, true);
      window.removeEventListener('pointercancel', onAnyEnd, true);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      recognizer.dispose();
      debug?.dispose();
    },
  };
}
