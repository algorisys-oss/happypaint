/**
 * scrollbars — geometry for the canvas scrollbars (artist feedback round 23
 * item 3, v0.192.0). Pure.
 *
 * Everything is in SCREEN px along one axis, which is what makes the bars work
 * at any canvas rotation: the document's extent is the axis-aligned box of its
 * four corners on screen, and a thumb drag pans the view in screen space
 * (`panBy`), which is how the viewport offset is defined anyway.
 *
 * - Range: the document's extent plus a margin either side (so any edge can be
 *   brought well into the view), and always the view itself, so panning far
 *   out never pushes the thumb off its track.
 * - Thumb: the view's share of the range; where the view sits in the range.
 * - A bar shows whenever that range is longer than the view — including below
 *   fit, where the margin is still room to scroll. So above ~20% of the view
 *   a bar never comes and goes with the pan (round 47: below fit the bars
 *   hid, then flickered back when an edge crossed the view, and unmounted
 *   mid-drag). Only a speck of a document, centred, has nothing to scroll.
 */

import { documentToScreen, type Size, type ViewportState } from './coords';

/** Margin around the document, as a fraction of the view length. */
export const SCROLL_MARGIN = 0.4;
/** Smallest thumb, px: still grabbable at extreme zoom. */
export const THUMB_MIN = 24;

/** The document's on-screen axis-aligned extent (any rotation). */
export function docScreenExtent(vp: ViewportState, view: Size, doc: Size): { x0: number; x1: number; y0: number; y1: number } {
  const corners = [
    documentToScreen({ x: 0, y: 0 }, vp, view, doc),
    documentToScreen({ x: doc.width, y: 0 }, vp, view, doc),
    documentToScreen({ x: 0, y: doc.height }, vp, view, doc),
    documentToScreen({ x: doc.width, y: doc.height }, vp, view, doc),
  ];
  return {
    x0: Math.min(...corners.map((c) => c.x)),
    x1: Math.max(...corners.map((c) => c.x)),
    y0: Math.min(...corners.map((c) => c.y)),
    y1: Math.max(...corners.map((c) => c.y)),
  };
}

export interface AxisBar {
  visible: boolean;
  /** Scroll range length, screen px (≥ the view). */
  range: number;
  /** The view's length, screen px. */
  view: number;
  /** Track length, px. */
  track: number;
  thumbStart: number;
  thumbSize: number;
}

/**
 * One axis. `view` is the view's length; [a, b] is the document's screen
 * extent on that axis (the view spans [0, view]); `track` is the bar's length.
 */
export function axisBar(view: number, a: number, b: number, track: number): AxisBar {
  const m = SCROLL_MARGIN * view;
  const lo = Math.min(a - m, 0);
  const hi = Math.max(b + m, view);
  const range = Math.max(view, hi - lo);
  const thumbSize = Math.min(track, Math.max(THUMB_MIN, (view / range) * track));
  const scrollable = range - view;
  const travel = track - thumbSize;
  const thumbStart = scrollable > 0 ? (-lo / scrollable) * travel : 0;
  return { visible: scrollable > 0, range, view, track, thumbStart: Math.max(0, Math.min(travel, thumbStart)), thumbSize };
}

/**
 * The pan (screen px, to add to the viewport offset) for dragging the thumb
 * `dThumb` px. Uses travel vs scrollable length, so the thumb's full travel is
 * the full range even when the thumb is held at its minimum size. Moving the
 * thumb forward scrolls the content back.
 */
export function thumbDragToPan(bar: AxisBar, dThumb: number): number {
  const scrollable = bar.range - bar.view;
  const travel = bar.track - bar.thumbSize;
  if (scrollable <= 0 || travel <= 0) return 0;
  return -(dThumb * scrollable) / travel;
}

/** A click on the track: most of a view toward the click (dir +1 = after the thumb). */
export function pageStep(view: number, dir: 1 | -1): number {
  return -dir * Math.round(view * 0.9);
}
