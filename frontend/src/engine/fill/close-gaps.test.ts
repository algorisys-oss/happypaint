import { describe, expect, it } from 'bun:test';
import { closeGapsRegion } from './close-gaps';

const W = 200;
const H = 200;

/** Match mask: 1 everywhere except a ring of line pixels (radius R, thickness T),
 *  with an opening of `gap` px at the right-hand side (x > cx). */
function ring(R: number, T: number, gap: number, cx = 100, cy = 100): Uint8Array {
  const m = new Uint8Array(W * H).fill(1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < R - T / 2 || d > R + T / 2) continue;
      if (gap > 0 && x > cx && Math.abs(y - cy) < gap / 2) continue; // the opening
      m[y * W + x] = 0;
    }
  }
  return m;
}

/** Plain 4-connected flood over the match mask, as the Fill tool does today. */
function plain(match: Uint8Array, sx: number, sy: number): Uint8Array {
  const out = new Uint8Array(W * H);
  const st = [sy * W + sx];
  while (st.length) {
    const m = st.pop()!;
    if (out[m] || !match[m]) continue;
    out[m] = 1;
    const x = m % W;
    if (x > 0) st.push(m - 1);
    if (x < W - 1) st.push(m + 1);
    if (m >= W) st.push(m - W);
    if (m < W * (H - 1)) st.push(m + W);
  }
  return out;
}

const count = (a: Uint8Array) => a.reduce((s, v) => s + v, 0);
/** Filled pixels further than `r` from the centre (outside the ring). */
const outside = (a: Uint8Array, r: number) => {
  let n = 0;
  for (let m = 0; m < a.length; m++) if (a[m] && Math.hypot((m % W) - 100, Math.floor(m / W) - 100) > r) n++;
  return n;
};

describe('closeGapsRegion', () => {
  it('fills a closed shape exactly as a plain fill does, right up to the line', () => {
    const match = ring(50, 3, 0);
    const want = plain(match, 100, 100);
    const got = closeGapsRegion(match, W, H, 100, 100, 8)!;
    expect(got).not.toBeNull();
    let diff = 0;
    for (let m = 0; m < got.length; m++) if (got[m] !== want[m]) diff++;
    expect(diff).toBe(0);
  });

  it('does not leak through an opening smaller than the gap', () => {
    const match = ring(50, 3, 5);
    expect(outside(plain(match, 100, 100), 52)).toBeGreaterThan(10000); // a plain fill leaks
    const got = closeGapsRegion(match, W, H, 100, 100, 8)!;
    expect(outside(got, 52)).toBe(0);
    // …and still fills the inside, up to the line.
    expect(count(got)).toBeGreaterThan(count(plain(ring(50, 3, 0), 100, 100)) - 40);
  });

  it('stops in the opening instead of bulging out of it', () => {
    const match = ring(50, 3, 8);
    const got = closeGapsRegion(match, W, H, 100, 100, 10)!;
    expect(outside(got, 52)).toBe(0);
  });

  it('still leaks through an opening wider than the gap', () => {
    const match = ring(50, 3, 14);
    const got = closeGapsRegion(match, W, H, 100, 100, 6)!;
    expect(outside(got, 52)).toBeGreaterThan(10000);
  });

  it('does not cross a one-pixel diagonal line while growing back', () => {
    // A 1-px 8-connected diagonal splits the canvas: fill above it only.
    const match = new Uint8Array(W * H).fill(1);
    for (let i = 0; i < W; i++) match[i * W + i] = 0;
    const got = closeGapsRegion(match, W, H, 150, 20, 8)!;
    let below = 0;
    for (let m = 0; m < got.length; m++) if (got[m] && Math.floor(m / W) > m % W) below++;
    expect(below).toBe(0);
    // Only the sharp tip at the canvas corner, narrower than the gap, stays empty.
    expect(count(plain(match, 150, 20)) - count(got)).toBeLessThanOrEqual(4);
  });

  it('works when the tap lands right next to the line', () => {
    const match = ring(50, 3, 5);
    const got = closeGapsRegion(match, W, H, 100, 100 - 46, 8)!; // 2-3 px inside the line
    expect(got).not.toBeNull();
    expect(got[100 * W + 100]).toBe(1);
    expect(outside(got, 52)).toBe(0);
  });

  it('returns null in an area narrower than the gap, so the caller fills plainly', () => {
    // A 4-px channel between two long lines.
    const match = new Uint8Array(W * H).fill(1);
    for (let x = 0; x < W; x++) {
      match[90 * W + x] = 0;
      match[95 * W + x] = 0;
    }
    expect(closeGapsRegion(match, W, H, 100, 92, 10)).toBeNull();
  });

  it('a gap of 0 is a plain fill', () => {
    const match = ring(50, 3, 5);
    const got = closeGapsRegion(match, W, H, 100, 100, 0)!;
    const want = plain(match, 100, 100);
    expect(count(got)).toBe(count(want));
  });

  it('rejects a seed off the canvas or on a line', () => {
    const match = ring(50, 3, 0);
    expect(closeGapsRegion(match, W, H, -1, 5, 8)).toBeNull();
    expect(closeGapsRegion(match, W, H, 150, 100, 8)).toBeNull(); // on the line
  });
});
