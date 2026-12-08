import { describe, expect, test } from 'bun:test';
import { axisBar, docScreenExtent, pageStep, SCROLL_MARGIN, THUMB_MIN, thumbDragToPan } from './scrollbars';

/**
 * Canvas scrollbars (artist feedback round 23 item 3, v0.192.0). Screen-space
 * geometry: the range is where the document sits on screen plus a margin
 * (always including the view), the thumb is the view's share of it, and a
 * thumb drag pans the view so the content follows exactly.
 *
 * Run with `bun run test` (from `frontend/`).
 */

const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('docScreenExtent', () => {
  test('unrotated: the document rect on screen', () => {
    const e = docScreenExtent({ scale: 2, rotation: 0, offsetX: 0, offsetY: 0 }, { width: 1000, height: 800 }, { width: 400, height: 300 });
    expect(e).toEqual({ x0: 100, x1: 900, y0: 100, y1: 700 });
  });
  test('rotated: the axis-aligned box of the turned document', () => {
    const e = docScreenExtent({ scale: 1, rotation: Math.PI / 2, offsetX: 0, offsetY: 0 }, { width: 1000, height: 1000 }, { width: 400, height: 200 });
    near(e.x0, 400);
    near(e.x1, 600);
    near(e.y0, 300);
    near(e.y1, 700);
  });
});

describe('axisBar', () => {
  // Round 47 (Sumedh): below fit the bars vanished, then flickered back when
  // a pan pushed an edge off-screen — and unmounted mid-drag once the thumb
  // pulled the canvas back in. A bar now shows whenever the range (document
  // plus its margin) is longer than the view, wherever the document sits.
  test('zoomed out below fit: the margin is still room to scroll, so the bar shows', () => {
    const b = axisBar(1000, 150, 850, 1000); // 70% of the view, centred
    expect(b.visible).toBe(true);
    near(b.range, 700 + 2 * SCROLL_MARGIN * 1000);
  });

  test('zoomed out below fit: small pans never hide the bar', () => {
    for (let dx = -200; dx <= 200; dx += 7) {
      expect(axisBar(1000, 150 + dx, 850 + dx, 1000).visible).toBe(true);
    }
  });

  test('a speck of a document, centred: nothing to scroll, no bar', () => {
    expect(axisBar(1000, 450, 550, 1000).visible).toBe(false);
  });

  test('a document twice the view, centred: half-size thumb (ignoring margins), centred', () => {
    // view 1000, doc from −500 to 1500 → margin 400 each side → range −900..1900 (2800)
    const b = axisBar(1000, -500, 1500, 1000);
    expect(b.visible).toBe(true);
    near(b.range, 1000 + 2000 + 2 * SCROLL_MARGIN * 1000 - 1000);
    near(b.thumbSize, (1000 / b.range) * 1000);
    // centred: equal room on both sides of the thumb
    near(b.thumbStart, (1000 - b.thumbSize) / 2);
  });

  test('scrolled to the far left edge (doc starts at the margin): thumb at the track start', () => {
    const m = SCROLL_MARGIN * 1000;
    const b = axisBar(1000, m, m + 3000, 1000);
    near(b.thumbStart, 0);
  });

  test('the range always includes the view, so a far pan never pushes the thumb off the track', () => {
    const b = axisBar(1000, 5000, 9000, 1000); // document far to the right of the view
    expect(b.thumbStart).toBeGreaterThanOrEqual(0);
    expect(b.thumbStart + b.thumbSize).toBeLessThanOrEqual(1000 + 1e-9);
    near(b.thumbStart, 0); // the view is at the range's start
  });

  test(`the thumb never gets smaller than ${THUMB_MIN}px on a huge zoom`, () => {
    const b = axisBar(1000, -1e6, 1e6, 600);
    near(b.thumbSize, THUMB_MIN);
    expect(b.thumbStart + b.thumbSize).toBeLessThanOrEqual(600 + 1e-9);
  });
});

describe('thumbDragToPan', () => {
  test('dragging the thumb across its whole travel scrolls the whole scrollable range', () => {
    const b = axisBar(1000, -500, 1500, 1000);
    const travel = 1000 - b.thumbSize;
    const scrollable = b.range - 1000;
    // Thumb right by its full travel → content moves left by the scrollable range.
    near(thumbDragToPan(b, travel), -scrollable);
  });

  test('exact even with a clamped (minimum-size) thumb', () => {
    const b = axisBar(1000, -1e6, 1e6, 600);
    near(thumbDragToPan(b, 600 - THUMB_MIN), -(b.range - 1000));
  });

  test('no travel (nothing to scroll): no pan', () => {
    const b = axisBar(1000, 450, 550, 1000);
    expect(thumbDragToPan(b, 50)).toBe(0);
  });
});

describe('pageStep', () => {
  test('a track click moves most of a view toward the click', () => {
    expect(pageStep(1000, 1)).toBe(-900); // click after the thumb → content moves left
    expect(pageStep(1000, -1)).toBe(900);
  });
});
