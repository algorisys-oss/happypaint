/**
 * bevel-field — the maths that turns painted alpha into impasto relief.
 *
 * No WebGL here on purpose. The renderer half (`HeightRenderer`, `Compositor.shadedLayerTex`)
 * already works and is exercised by using the app; what is new is the derivation, and that is
 * where this effect is either right or wrong. A framebuffer readback is a poor way to find out.
 */

import { describe, it, expect } from 'bun:test';
import {
  distanceTransform,
  heightField,
  blurField,
  alphaMask,
  bevelFieldFromAlpha,
  DEFAULT_BEVEL,
} from './bevel-field';

/** A filled `iw` × `ih` rectangle centred in a `w` × `h` buffer. */
const boxMask = (w: number, h: number, iw: number, ih: number): Uint8Array => {
  const m = new Uint8Array(w * h);
  const x0 = Math.floor((w - iw) / 2);
  const y0 = Math.floor((h - ih) / 2);
  for (let y = y0; y < y0 + ih; y++) for (let x = x0; x < x0 + iw; x++) m[y * w + x] = 1;
  return m;
};
const at = (f: Float32Array, w: number, x: number, y: number) => f[y * w + x];

/** RGBA bytes with `mask` written into the alpha channel. */
const rgbaFrom = (mask: Uint8Array, alpha = 255): Uint8Array => {
  const px = new Uint8Array(mask.length * 4);
  for (let i = 0; i < mask.length; i++) px[i * 4 + 3] = mask[i] ? alpha : 0;
  return px;
};

describe('distanceTransform', () => {
  it('is zero outside the paint and grows toward the middle', () => {
    const w = 21, h = 21;
    const d = distanceTransform(boxMask(w, h, 11, 11), w, h);
    expect(at(d, w, 0, 0)).toBe(0);
    expect(at(d, w, 5, 10)).toBe(1);
    expect(at(d, w, 10, 10)).toBe(6);
  });

  it('treats the canvas edge as outside, so paint running off it still falls to zero', () => {
    // Every pixel painted. Without the border rule the whole field reads as "far from any
    // edge" and a full-canvas layer would emboss as one giant dome.
    const w = 15, h = 15;
    const d = distanceTransform(new Uint8Array(w * h).fill(1), w, h);
    expect(at(d, w, 0, 7)).toBe(1);
    expect(at(d, w, 7, 7)).toBeCloseTo(8, 5);
  });

  it('measures diagonals as roughly euclidean, not as a staircase', () => {
    const w = 41, h = 41;
    const d = distanceTransform(boxMask(w, h, 31, 31), w, h);
    expect(at(d, w, 20, 20)).toBeGreaterThan(15);
    expect(at(d, w, 20, 20)).toBeLessThan(17);
  });
});

describe('heightField', () => {
  const w = 31, h = 31;
  const dist = distanceTransform(boxMask(w, h, 21, 21), w, h);

  it('is flat at the rim and highest on the spine', () => {
    const f = heightField(dist, 1);
    expect(at(f, w, 0, 0)).toBe(0);
    expect(at(f, w, 15, 15)).toBeGreaterThan(at(f, w, 7, 15));
  });

  it('rises steeply at the edge — a dome, not a cone', () => {
    // Vertical tangent at the rim is what makes the edge read as rounding away. A linear
    // ramp would give equal steps all the way in, and emboss as a bevelled chamfer.
    const f = heightField(dist, 1);
    const rimStep = at(f, w, 6, 15) - at(f, w, 5, 15);
    const midStep = at(f, w, 15, 15) - at(f, w, 14, 15);
    expect(rimStep).toBeGreaterThan(midStep * 3);
  });

  it('scales with depth, and vanishes at zero', () => {
    const a = heightField(dist, 0.5);
    const b = heightField(dist, 1);
    expect(at(b, w, 15, 15)).toBeCloseTo(at(a, w, 15, 15) * 2, 4);
    expect(Math.max(...heightField(dist, 0))).toBe(0);
  });

  it('survives an empty layer without dividing by zero', () => {
    expect([...heightField(new Float32Array(9), 1)].every((v) => v === 0)).toBe(true);
  });
});

describe('blurField', () => {
  const w = 25, h = 25;
  const spike = () => {
    const s = new Float32Array(w * h);
    s[12 * w + 12] = 100;
    return s;
  };

  it('spreads a spike symmetrically and conserves it', () => {
    const out = blurField(spike(), w, h, 2, 3);
    expect(at(out, w, 12, 12)).toBeLessThan(100);
    expect(at(out, w, 10, 12)).toBeGreaterThan(0);
    expect(at(out, w, 11, 12)).toBeCloseTo(at(out, w, 13, 12), 4);
    const sum = (f: Float32Array) => [...f].reduce((a, b) => a + b, 0);
    expect(sum(out)).toBeCloseTo(sum(spike()), 0);
  });

  it('does not alias its own output between passes', () => {
    // The passes ping-pong through two buffers; sharing one silently squares the blur.
    const one = blurField(spike(), w, h, 2, 1);
    const three = blurField(spike(), w, h, 2, 3);
    expect(at(three, w, 12, 12)).toBeLessThan(at(one, w, 12, 12));
    expect(at(three, w, 12, 12)).toBeGreaterThan(0);
  });

  it('returns the input untouched at radius zero', () => {
    const src = new Float32Array([1, 2, 3, 4]);
    expect(blurField(src, 2, 2, 0)).toBe(src);
  });
});

describe('alphaMask', () => {
  it('reads 8-bit alpha and honours the threshold', () => {
    const px = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 7, 0, 0, 0, 8, 0, 0, 0, 255]);
    const { mask, any } = alphaMask(px, 4, 1, 8);
    expect([...mask]).toEqual([0, 0, 1, 1]);
    expect(any).toBe(true);
  });

  it('rescales a float colour buffer, which carries 0..1 rather than 0..255', () => {
    // isFloatColor(gl) decides which readPixels path the engine takes, so both arrive here.
    const px = new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 1]);
    const { mask } = alphaMask(px, 2, 1, 8);
    expect([...mask]).toEqual([0, 1]);
  });

  it('reports an empty layer rather than a mask of zeros', () => {
    expect(alphaMask(new Uint8Array(16), 4, 1, 8).any).toBe(false);
  });
});

describe('bevelFieldFromAlpha', () => {
  const w = 41, h = 41;
  const px = rgbaFrom(boxMask(w, h, 25, 25));

  it('derives relief that is highest in the middle of the paint and zero outside it', () => {
    const f = bevelFieldFromAlpha(px, w, h, DEFAULT_BEVEL)!;
    expect(f).not.toBeNull();
    expect(at(f, w, 20, 20)).toBeGreaterThan(0);
    expect(at(f, w, 1, 1)).toBeCloseTo(0, 3);
    expect(at(f, w, 20, 20)).toBeGreaterThan(at(f, w, 10, 20));
  });

  it('has no ridge along the medial axis — the artefact this effect is prone to', () => {
    // A square's distance transform creases along its diagonals. The relief pass
    // differentiates this field, so an unblurred crease shows up as a starburst. Walking the
    // diagonal, height must climb smoothly rather than spike where the crease would be.
    const f = bevelFieldFromAlpha(px, w, h, DEFAULT_BEVEL)!;
    let worstJump = 0;
    for (let k = 9; k < 20; k++) {
      const step = Math.abs(at(f, w, k + 1, k + 1) - at(f, w, k, k));
      worstJump = Math.max(worstJump, step);
    }
    const peak = at(f, w, 20, 20);
    expect(worstJump).toBeLessThan(peak * 0.25);
  });

  it('returns null for an empty layer, so an existing field is left alone', () => {
    expect(bevelFieldFromAlpha(new Uint8Array(w * h * 4), w, h, DEFAULT_BEVEL)).toBeNull();
  });

  it('returns null at zero depth rather than uploading a flat field', () => {
    expect(bevelFieldFromAlpha(px, w, h, { ...DEFAULT_BEVEL, depth: 0 })).toBeNull();
  });

  it('goes deeper with depth and flatter with softness', () => {
    const shallow = bevelFieldFromAlpha(px, w, h, { ...DEFAULT_BEVEL, depth: 0.3 })!;
    const deep = bevelFieldFromAlpha(px, w, h, { ...DEFAULT_BEVEL, depth: 1.2 })!;
    expect(at(deep, w, 20, 20)).toBeGreaterThan(at(shallow, w, 20, 20));

    const crisp = bevelFieldFromAlpha(px, w, h, { ...DEFAULT_BEVEL, softness: 0 })!;
    const soft = bevelFieldFromAlpha(px, w, h, { ...DEFAULT_BEVEL, softness: 1 })!;
    // Softness rounds the form off: the peak comes down, and — the part that matters, since
    // the relief pass differentiates this field — the steepest step anywhere gets gentler.
    // (It does NOT raise the rim. Blurring near the edge averages in the zeros outside it.)
    expect(at(soft, w, 20, 20)).toBeLessThan(at(crisp, w, 20, 20));
    const steepest = (f: Float32Array) => {
      let m = 0;
      for (let x = 1; x < w - 1; x++) m = Math.max(m, Math.abs(at(f, w, x + 1, 20) - at(f, w, x, 20)));
      return m;
    };
    expect(steepest(soft)).toBeLessThan(steepest(crisp));
  });
});
