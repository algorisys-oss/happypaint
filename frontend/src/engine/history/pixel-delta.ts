/**
 * pixel-delta — store an edit as only the pixels it changed.
 *
 * A history snapshot used to keep the full before AND after pixels of every
 * tile (or region) an edit touched: 512 KB per 256² tile on an 8-bit document,
 * 2 MB on a float one, however little of the tile the edit actually changed.
 * A stroke through a painting touches dozens of tiles, so the byte budget ran
 * out after a few dozen steps whatever the step setting said.
 *
 * A delta keeps runs of changed pixels (start + length, in pixels) plus their
 * before and after values. Applying it patches those pixels into a buffer that
 * holds the layer's *current* pixels — which, history being linear, are
 * exactly the other side of the edit — so the result equals the full snapshot.
 */

type Px = Uint8Array | Float32Array;

export interface PixelDelta {
  /** First pixel of each run (pixel index into the rect-relative buffer). */
  starts: Uint32Array;
  /** Pixel count of each run. */
  lengths: Uint32Array;
  /** The runs' pixels, concatenated, RGBA — before and after the edit. */
  before: Px;
  after: Px;
  /** Retained bytes, for the history budget. */
  bytes: number;
}

/** A run header costs 8 bytes; bridging a gap costs its pixels twice (before +
 *  after). Bridge a gap when that is no dearer than starting a new run. */
function maxBridge(bytesPerPixel: number): number {
  return Math.floor(8 / (2 * bytesPerPixel));
}

function pixelDiffers(a: Px, b: Px, p: number): boolean {
  const i = p * 4;
  return a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3];
}

/** Encode the difference between two same-sized RGBA buffers. */
export function encodeDelta(before: Px, after: Px): PixelDelta {
  const n = before.length / 4;
  const bridge = maxBridge(before.BYTES_PER_ELEMENT * 4);
  const starts: number[] = [];
  const lengths: number[] = [];
  let changed = 0;
  let p = 0;
  while (p < n) {
    if (!pixelDiffers(before, after, p)) {
      p++;
      continue;
    }
    const start = p;
    let end = p + 1; // exclusive end of the last changed pixel
    p++;
    while (p < n) {
      if (pixelDiffers(before, after, p)) {
        end = ++p;
      } else if (p - end < bridge) {
        p++;
      } else {
        break;
      }
    }
    starts.push(start);
    lengths.push(end - start);
    changed += end - start;
    p = end;
  }
  const make = (n4: number): Px =>
    before instanceof Float32Array ? new Float32Array(n4) : new Uint8Array(n4);
  const b = make(changed * 4);
  const a = make(changed * 4);
  let o = 0;
  for (let r = 0; r < starts.length; r++) {
    const s = starts[r] * 4;
    const e = s + lengths[r] * 4;
    b.set(before.subarray(s, e), o);
    a.set(after.subarray(s, e), o);
    o += e - s;
  }
  const delta = {
    starts: Uint32Array.from(starts),
    lengths: Uint32Array.from(lengths),
    before: b,
    after: a,
    bytes: 0,
  };
  delta.bytes = delta.starts.byteLength + delta.lengths.byteLength + b.byteLength + a.byteLength;
  return delta;
}

/** A delta that covers every pixel: a full before/after snapshot, for layers
 *  whose pixels can change outside history (text/path re-rendering), where
 *  patching the current pixels would not give the exact snapshot back. */
export function wholeDelta(before: Px, after: Px): PixelDelta {
  const n = before.length / 4;
  return {
    starts: Uint32Array.of(0),
    lengths: Uint32Array.of(n),
    before,
    after,
    bytes: 8 + before.byteLength + after.byteLength,
  };
}

/** True when the delta rewrites every pixel of an `n`-pixel buffer. */
export function coversAll(delta: PixelDelta, n: number): boolean {
  return delta.starts.length === 1 && delta.starts[0] === 0 && delta.lengths[0] === n;
}

/** Write one side of the delta into `target` (the current pixels), in place. */
export function applyDelta(target: Px, delta: PixelDelta, side: 'before' | 'after'): void {
  const src = delta[side];
  let o = 0;
  for (let r = 0; r < delta.starts.length; r++) {
    const len = delta.lengths[r] * 4;
    target.set(src.subarray(o, o + len), delta.starts[r] * 4);
    o += len;
  }
}
