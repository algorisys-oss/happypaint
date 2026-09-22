import { describe, expect, test } from 'bun:test';
import { applyDelta, encodeDelta } from './pixel-delta';

/**
 * A pixel delta keeps only the pixels an edit changed (before + after values),
 * so an undo step no longer pays for the untouched part of every tile it
 * touched. Undo/redo patch those pixels into the layer's *current* pixels,
 * which — history being linear — are exactly the other side of the edit.
 *
 * Run with `bun run test` (from `frontend/`).
 */

/** n RGBA pixels, every channel = `v`. */
function px(n: number, v: number): Uint8Array {
  return new Uint8Array(n * 4).fill(v);
}

function setPx(buf: Uint8Array | Float32Array, i: number, v: number): void {
  buf.fill(v, i * 4, i * 4 + 4);
}

describe('pixel delta', () => {
  test('undo restores before and redo restores after, exactly', () => {
    const before = px(100, 10);
    const after = before.slice();
    for (let i = 20; i < 30; i++) setPx(after, i, 200);
    after[70 * 4 + 3] = 7; // one channel of a lone pixel

    const d = encodeDelta(before, after);
    const live = after.slice();
    applyDelta(live, d, 'before');
    expect(live).toEqual(before);
    applyDelta(live, d, 'after');
    expect(live).toEqual(after);
  });

  test('stores only the changed pixels, not the whole buffer', () => {
    const before = px(256 * 256, 0);
    const after = before.slice();
    // A 20-px-wide band down the tile: ~8% of it changed.
    for (let y = 0; y < 256; y++) for (let x = 100; x < 120; x++) setPx(after, y * 256 + x, 255);
    const d = encodeDelta(before, after);
    const full = before.byteLength + after.byteLength;
    expect(d.bytes).toBeLessThan(full * 0.15);
  });

  test('an unchanged buffer costs (almost) nothing and patches nothing', () => {
    const before = px(64, 5);
    const d = encodeDelta(before, before.slice());
    expect(d.bytes).toBeLessThan(64);
    const live = px(64, 9);
    applyDelta(live, d, 'before');
    expect(live).toEqual(px(64, 9));
  });

  test('a fully changed buffer never costs more than two full copies', () => {
    const before = px(1000, 1);
    const after = px(1000, 2);
    const d = encodeDelta(before, after);
    expect(d.bytes).toBeLessThanOrEqual(before.byteLength + after.byteLength + 64);
    const live = after.slice();
    applyDelta(live, d, 'before');
    expect(live).toEqual(before);
  });

  test('scattered single-pixel changes stay bounded (worst case for runs)', () => {
    const n = 4096;
    const before = px(n, 0);
    const after = before.slice();
    for (let i = 0; i < n; i += 2) setPx(after, i, 1); // every other pixel
    const d = encodeDelta(before, after);
    expect(d.bytes).toBeLessThanOrEqual(before.byteLength + after.byteLength + 64);
    const live = after.slice();
    applyDelta(live, d, 'before');
    expect(live).toEqual(before);
    applyDelta(live, d, 'after');
    expect(live).toEqual(after);
  });

  test('float buffers (RGBA16F/32F documents) round-trip', () => {
    const before = new Float32Array(50 * 4).fill(0.25);
    const after = before.slice();
    for (let i = 5; i < 12; i++) setPx(after, i, 0.75);
    setPx(after, 49, 1); // change at the very end
    const d = encodeDelta(before, after);
    const live = after.slice();
    applyDelta(live, d, 'before');
    expect(live).toEqual(before);
    applyDelta(live, d, 'after');
    expect(live).toEqual(after);
  });
});
