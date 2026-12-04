import { createStore } from 'solid-js/store';
import type { Point, Size, ViewportState } from '../utils/coords';

/**
 * Viewport store — scale / rotation / offset of the canvas view.
 * See utils/coords.ts for the transform definition. Screen points passed to
 * the *At actions are CSS px relative to the canvas element's top-left.
 */

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 64;

const initial: ViewportState = { scale: 1, rotation: 0, offsetX: 0, offsetY: 0, flipX: false, flipY: false };

const [state, setState] = createStore<ViewportState>({ ...initial });

export const viewportState = state;

export function resetViewport(): void {
  setState({ ...initial });
}

/** Restore a saved view verbatim (workspace restore), clamped to sane scale. */
export function restoreViewport(v: ViewportState): void {
  setState({
    scale: clamp(v.scale, MIN_SCALE, MAX_SCALE),
    rotation: Number.isFinite(v.rotation) ? v.rotation : 0,
    offsetX: Number.isFinite(v.offsetX) ? v.offsetX : 0,
    offsetY: Number.isFinite(v.offsetY) ? v.offsetY : 0,
    flipX: v.flipX === true,
    flipY: v.flipY === true,
  });
}

/**
 * Mirror canvas (v0.240.5, Procreate's Flip Canvas): mirror what is on screen
 * about the view centre, left↔right (`'x'`) or top↔bottom (`'y'`). View only.
 * Toggling the document-space flip alone would mirror about the document's
 * own (rotated) axis; negating the rotation and that axis's offset as well
 * makes it the screen mirror, since diag(−1,1)·R(θ) = R(−θ)·diag(−1,1)
 * (and likewise for y). Toggling twice restores the view exactly.
 */
export function toggleFlip(axis: 'x' | 'y'): void {
  if (axis === 'x') setState({ flipX: !state.flipX, rotation: -state.rotation || 0, offsetX: -state.offsetX || 0 });
  else setState({ flipY: !state.flipY, rotation: -state.rotation || 0, offsetY: -state.offsetY || 0 });
}

/** Undo any mirror, keeping what is centred where it is. */
export function clearFlip(): void {
  if (state.flipX) toggleFlip('x');
  if (state.flipY) toggleFlip('y');
}

export function panBy(dx: number, dy: number): void {
  setState({ offsetX: state.offsetX + dx, offsetY: state.offsetY + dy });
}

/** Zoom by `factor`, keeping the document point under `screenPoint` fixed. */
export function zoomAt(screenPoint: Point, factor: number, view: Size): void {
  const newScale = clamp(state.scale * factor, MIN_SCALE, MAX_SCALE);
  const f = newScale / state.scale;
  if (f === 1) return;
  // q = screenPoint relative to view center; the fixed point keeps its screen
  // position when offset' = q − f·(q − offset).
  const qx = screenPoint.x - view.width / 2;
  const qy = screenPoint.y - view.height / 2;
  setState({
    scale: newScale,
    offsetX: qx - f * (qx - state.offsetX),
    offsetY: qy - f * (qy - state.offsetY),
  });
}

/**
 * Snap an intended rotation delta so the resulting absolute rotation latches
 * onto the nearest cardinal angle (0 / 90 / 180 / 270°) when it lands within
 * `SNAP_RAD` of one. Gives a detent that makes aligning the canvas exactly
 * horizontal/vertical easy during a pinch-rotate; rotating past the threshold
 * releases the snap. Returns the (possibly adjusted) delta to apply.
 */
const SNAP_RAD = (5 * Math.PI) / 180; // ~5° detent around each cardinal
const QUARTER = Math.PI / 2;

export function snapRotationDelta(deltaRadians: number): number {
  const target = state.rotation + deltaRadians;
  const nearest = Math.round(target / QUARTER) * QUARTER;
  if (Math.abs(target - nearest) <= SNAP_RAD) return nearest - state.rotation;
  return deltaRadians;
}

/**
 * Snap an *absolute* rotation to the nearest cardinal when within the detent.
 * Unlike {@link snapRotationDelta}, the caller tracks the true (unsnapped)
 * accumulated angle, so the detent latches near a cardinal without permanently
 * pinning an incremental pinch-rotate at 0° (each tiny per-event delta measured
 * against the already-snapped state can never climb out of the well otherwise).
 */
export function snapAbsoluteRotation(radians: number): number {
  const nearest = Math.round(radians / QUARTER) * QUARTER;
  return Math.abs(radians - nearest) <= SNAP_RAD ? nearest : radians;
}

/** Rotate by `deltaRadians` around the document point under `screenPoint`. */
export function rotateAt(screenPoint: Point, deltaRadians: number, view: Size): void {
  const qx = screenPoint.x - view.width / 2 - state.offsetX;
  const qy = screenPoint.y - view.height / 2 - state.offsetY;
  const cos = Math.cos(deltaRadians);
  const sin = Math.sin(deltaRadians);
  setState({
    rotation: state.rotation + deltaRadians,
    offsetX: screenPoint.x - view.width / 2 - (cos * qx - sin * qy),
    offsetY: screenPoint.y - view.height / 2 - (sin * qx + cos * qy),
  });
}

/** Rotate to an absolute angle (radians) about the view centre. */
export function setRotation(radians: number, view: Size): void {
  rotateAt({ x: view.width / 2, y: view.height / 2 }, radians - state.rotation, view);
}

/** Step the rotation by 15° about the view centre, snapping to the 15° grid
 * (Krita's Ctrl+[ / Ctrl+] "rotate canvas left/right"). */
const ROTATE_STEP = Math.PI / 12; // 15°
export function rotateStep(dir: 1 | -1, view: Size): void {
  const cur = state.rotation / ROTATE_STEP;
  const onGrid = Math.abs(cur - Math.round(cur)) < 1e-4;
  const target = onGrid ? Math.round(cur) + dir : dir > 0 ? Math.ceil(cur) : Math.floor(cur);
  setRotation(target * ROTATE_STEP, view);
}

/** Reset canvas rotation to 0 about the view centre, keeping zoom/pan framing
 * (Krita's "5" = reset canvas rotation). */
export function resetRotation(view: Size): void {
  setRotation(0, view);
}

/**
 * Center the document and scale it to fit the view with a small margin.
 *
 * `reserve` is screen px to keep clear on every side, for chrome drawn *outside*
 * the document — the ruler bars. The 8% margin alone is a fraction of the
 * fitted dimension, so on a short view it comes to fewer pixels than a ruler is
 * thick and the bars land off-canvas, which is fatal: dragging a guide out of a
 * bar is the whole gesture. Passed in rather than read from the guides store so
 * this module stays a leaf.
 */
export function fitToView(view: Size, doc: Size, reserve = 0): void {
  const margin = 0.92;
  const w = Math.max(1, view.width - reserve * 2);
  const h = Math.max(1, view.height - reserve * 2);
  const scale = clamp(
    Math.min(w / doc.width, h / doc.height) * margin,
    MIN_SCALE,
    MAX_SCALE,
  );
  setState({ scale, rotation: 0, offsetX: 0, offsetY: 0 });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
