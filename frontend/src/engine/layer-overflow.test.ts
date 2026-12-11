import { describe, expect, test } from 'bun:test';
import {
  boundsOfPoints,
  clampRenderRect,
  croppedToOverflow,
  fadeOverflow,
  mergeOverflows,
  overflowFromRegion,
  overflowToTiles,
  reframeOverflow,
  shiftLayerRegion,
  tilesToOverflowPixels,
  type LayerOverflow,
} from './layer-overflow';

/** Region `w×h` with alpha 255 at the listed (col,row) cells, colour = alpha. */
function region(w: number, h: number, cells: [number, number][]): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (const [c, r] of cells) px.fill(255, (r * w + c) * 4, (r * w + c) * 4 + 4);
  return px;
}

const alphaAt = (ov: LayerOverflow, x: number, y: number) => {
  const { rect, pixels } = ov;
  if (x < rect.x || y < rect.y || x >= rect.x + rect.width || y >= rect.y + rect.height) return 0;
  return pixels[((y - rect.y) * rect.width + (x - rect.x)) * 4 + 3];
};

describe('overflowFromRegion', () => {
  test('keeps only the off-canvas pixels, trimmed', () => {
    // A 4×2 region at x=-2 on a 10×10 canvas: cols 0,1 are off-canvas (x=-2,-1).
    const px = region(4, 2, [[0, 0], [1, 1], [2, 0], [3, 1]]);
    const ov = overflowFromRegion(px, { x: -2, y: 3, width: 4, height: 2 }, 10, 10)!;
    expect(ov.rect).toEqual({ x: -2, y: 3, width: 2, height: 2 });
    expect(alphaAt(ov, -2, 3)).toBe(255);
    expect(alphaAt(ov, -1, 4)).toBe(255);
    expect(alphaAt(ov, -1, 3)).toBe(0);
  });

  test('null when everything lands on the canvas', () => {
    const px = region(2, 2, [[0, 0], [1, 1]]);
    expect(overflowFromRegion(px, { x: 3, y: 3, width: 2, height: 2 }, 10, 10)).toBeNull();
  });

  test('a trimmed box that straddles the canvas zeroes its on-canvas part', () => {
    // Off-canvas pixels above (y=-1) at x=0 and x=2; the bbox spans x 0..2, y -1..1
    // and includes on-canvas cells, which must come out transparent.
    const px = region(3, 3, [[0, 0], [2, 0], [1, 2]]);
    const ov = overflowFromRegion(px, { x: 0, y: -1, width: 3, height: 3 }, 10, 10)!;
    expect(ov.rect).toEqual({ x: 0, y: -1, width: 3, height: 1 });
    expect(alphaAt(ov, 1, 1)).toBe(0);
  });

  test('does not mutate its input', () => {
    const px = region(2, 1, [[0, 0], [1, 0]]);
    overflowFromRegion(px, { x: -1, y: 0, width: 2, height: 1 }, 10, 10);
    expect(px[7]).toBe(255);
  });
});

describe('reframeOverflow', () => {
  const ov: LayerOverflow = {
    rect: { x: -4, y: 0, width: 4, height: 1 },
    pixels: region(4, 1, [[0, 0], [1, 0], [2, 0], [3, 0]]),
  };

  test('growing the canvas left by 2 reveals the two nearest columns', () => {
    const { inside, outside } = reframeOverflow(ov, 2, 0, 12, 10);
    expect(inside!.rect).toEqual({ x: 0, y: 0, width: 2, height: 1 });
    expect(outside!.rect).toEqual({ x: -2, y: 0, width: 2, height: 1 });
  });

  test('a big enough grow reveals it all', () => {
    const { inside, outside } = reframeOverflow(ov, 4, 0, 14, 10);
    expect(inside!.rect.width).toBe(4);
    expect(outside).toBeNull();
  });

  test('no overlap: just shifted', () => {
    const { inside, outside } = reframeOverflow(ov, 0, 5, 10, 10);
    expect(inside).toBeNull();
    expect(outside!.rect).toEqual({ x: -4, y: 5, width: 4, height: 1 });
    expect(outside!.pixels).toBe(ov.pixels);
  });
});

describe('croppedToOverflow', () => {
  test('a shrink keeps the cut-off canvas pixels as overflow', () => {
    // 4×1 canvas, crop to the middle 2 columns (dx = -1).
    const px = region(4, 1, [[0, 0], [3, 0]]);
    const ov = croppedToOverflow(px, 4, 1, -1, 0, 2, 1)!;
    expect(ov.rect).toEqual({ x: -1, y: 0, width: 4, height: 1 });
    expect(alphaAt(ov, -1, 0)).toBe(255);
    expect(alphaAt(ov, 2, 0)).toBe(255);
  });

  test('null when the old canvas fits', () => {
    expect(croppedToOverflow(region(2, 2, [[0, 0]]), 2, 2, 1, 1, 4, 4)).toBeNull();
  });
});

describe('mergeOverflows', () => {
  test('top is drawn over base (premultiplied source-over)', () => {
    const base: LayerOverflow = { rect: { x: -2, y: 0, width: 1, height: 1 }, pixels: new Uint8Array([100, 0, 0, 255]) };
    const top: LayerOverflow = { rect: { x: -2, y: 0, width: 2, height: 1 }, pixels: new Uint8Array([0, 0, 128, 128, 0, 0, 0, 0]) };
    const m = mergeOverflows(base, top)!;
    expect(m.rect).toEqual({ x: -2, y: 0, width: 2, height: 1 });
    // 128 + 255·(1 − 128/255) = 255; red 0 + 100·(127/255) ≈ 49.8
    expect(m.pixels[3]).toBe(255);
    expect(m.pixels[0]).toBe(49);
    expect(m.pixels[2]).toBe(128);
  });
  test('either side null passes the other through', () => {
    const a: LayerOverflow = { rect: { x: -1, y: 0, width: 1, height: 1 }, pixels: new Uint8Array(4) };
    expect(mergeOverflows(null, a)).toBe(a);
    expect(mergeOverflows(a, null)).toBe(a);
  });
});

describe('render-rect helpers', () => {
  test('boundsOfPoints rounds outwards', () => {
    expect(boundsOfPoints([{ x: -1.5, y: 2.2 }, { x: 3.1, y: 4 }])).toEqual({ x: -2, y: 2, width: 6, height: 2 });
  });
  test('clampRenderRect windows an oversized axis around the canvas', () => {
    const r = clampRenderRect({ x: -10000, y: 0, width: 30000, height: 100 }, 1000, 100, 8192);
    expect(r.width).toBe(8192);
    expect(r.x).toBe(500 - 4096);
    expect(r.height).toBe(100);
  });
});

describe('fadeOverflow', () => {
  const ov: LayerOverflow = { rect: { x: -1, y: 0, width: 1, height: 1 }, pixels: new Uint8Array([200, 100, 0, 200]) };
  test('scales every premultiplied channel', () => {
    expect([...fadeOverflow(ov, 0.5)!.pixels]).toEqual([100, 50, 0, 100]);
  });
  test('full opacity is the same object, zero is nothing', () => {
    expect(fadeOverflow(ov, 1)).toBe(ov);
    expect(fadeOverflow(ov, 0)).toBeNull();
  });
});

describe('shiftLayerRegion (an artboard carries its paint, v0.241.15)', () => {
  // A 10×10 canvas. Canvas pixels are passed for the canvas part of the
  // region only; the overflow holds what lies outside.
  const W = 10;
  const H = 10;
  const canvasAlpha = (r: { rect: { x: number; y: number; width: number; height: number }; pixels: Uint8Array | Float32Array } | null, x: number, y: number) => {
    if (!r) return 0;
    const { rect, pixels } = r;
    if (x < rect.x || y < rect.y || x >= rect.x + rect.width || y >= rect.y + rect.height) return 0;
    return pixels[((y - rect.y) * rect.width + (x - rect.x)) * 4 + 3];
  };

  test('paint moved past the edge goes into the overflow, not lost', () => {
    // Board 2×1 at (7,0) with paint at (8,0); move +4: lands at (12,0), off canvas.
    const src = { x: 7, y: 0, width: 2, height: 1 };
    const read = (r: { x: number; y: number; width: number; height: number }) => {
      const px = new Uint8Array(r.width * r.height * 4);
      if (8 >= r.x && 8 < r.x + r.width && r.y <= 0 && r.y + r.height > 0) px.fill(255, (8 - r.x) * 4, (8 - r.x) * 4 + 4);
      return px;
    };
    const out = shiftLayerRegion({ src, dx: 4, dy: 0, copy: false, W, H, read, overflow: null })!;
    expect(out).not.toBeNull();
    expect(canvasAlpha(out.canvas, 8, 0)).toBe(0);
    expect(alphaAt(out.overflow!, 12, 0)).toBe(255);
  });

  test('paint in the overflow comes back onto the canvas with its board', () => {
    // Board 2×1 at (-3,0) (off canvas); overflow paint at (-2,0); move +5 → (3,0).
    const overflow: LayerOverflow = { rect: { x: -2, y: 0, width: 1, height: 1 }, pixels: new Uint8Array([255, 255, 255, 255]) };
    const read = (r: { width: number; height: number }) => new Uint8Array(r.width * r.height * 4);
    const out = shiftLayerRegion({ src: { x: -3, y: 0, width: 2, height: 1 }, dx: 5, dy: 0, copy: false, W, H, read, overflow })!;
    expect(canvasAlpha(out.canvas, 3, 0)).toBe(255);
    expect(out.overflow).toBeNull();
  });

  test('overflow outside the board stays where it is', () => {
    const overflow: LayerOverflow = {
      rect: { x: -5, y: 0, width: 4, height: 1 },
      pixels: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255]),
    };
    // The board covers only x = -2 (the second painted pixel); x = -5 stays.
    const read = (r: { width: number; height: number }) => new Uint8Array(r.width * r.height * 4);
    const out = shiftLayerRegion({ src: { x: -2, y: 0, width: 1, height: 1 }, dx: 0, dy: -3, copy: false, W, H, read, overflow })!;
    expect(alphaAt(out.overflow!, -5, 0)).toBe(255);
    expect(alphaAt(out.overflow!, -2, 0)).toBe(0);
    expect(alphaAt(out.overflow!, -2, -3)).toBe(255);
  });

  test('a copy keeps the source', () => {
    const overflow: LayerOverflow = { rect: { x: -2, y: 0, width: 1, height: 1 }, pixels: new Uint8Array([255, 255, 255, 255]) };
    const read = (r: { width: number; height: number }) => new Uint8Array(r.width * r.height * 4);
    const out = shiftLayerRegion({ src: { x: -2, y: 0, width: 1, height: 1 }, dx: 0, dy: 20, copy: true, W, H, read, overflow })!;
    expect(alphaAt(out.overflow!, -2, 0)).toBe(255);
    expect(alphaAt(out.overflow!, -2, 20)).toBe(255);
  });

  test('null when nothing is painted on the board', () => {
    const read = (r: { width: number; height: number }) => new Uint8Array(r.width * r.height * 4);
    expect(shiftLayerRegion({ src: { x: 0, y: 0, width: 3, height: 3 }, dx: 2, dy: 0, copy: false, W, H, read, overflow: null })).toBeNull();
  });

  test('inside the canvas it is a plain move: source cleared, landed source-over', () => {
    // Half-alpha paint at (1,1) moves onto opaque paint at (3,1).
    const read = (r: { x: number; y: number; width: number; height: number }) => {
      const px = new Uint8Array(r.width * r.height * 4);
      const put = (x: number, y: number, v: number) => {
        if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) px.fill(v, ((y - r.y) * r.width + (x - r.x)) * 4, ((y - r.y) * r.width + (x - r.x)) * 4 + 4);
      };
      put(1, 1, 128);
      put(3, 1, 255);
      return px;
    };
    const out = shiftLayerRegion({ src: { x: 1, y: 1, width: 1, height: 1 }, dx: 2, dy: 0, copy: false, W, H, read, overflow: null })!;
    expect(canvasAlpha(out.canvas, 1, 1)).toBe(0);
    expect(canvasAlpha(out.canvas, 3, 1)).toBe(255);
    expect(out.overflow).toBeNull();
  });
});

/**
 * R7: an overflow is stored as the 256² tiles of the document grid it
 * touches, at signed indices, so saving never needs one canvas of the whole
 * off-canvas area.
 */
describe('overflow tiles (R7)', () => {
  // 600×300 at (-700, -40): columns span tiles -3..-1, rows tiles -1..1.
  const rect = { x: -700, y: -40, width: 600, height: 300 };
  const make = (float: boolean): LayerOverflow => {
    const n = rect.width * rect.height * 4;
    const pixels = float ? new Float32Array(n) : new Uint8Array(n);
    // A diagonal of distinct values, plus a block in one corner tile only.
    for (let i = 0; i < Math.min(rect.width, rect.height); i++) {
      const o = (i * rect.width + i) * 4;
      pixels.set(float ? [i / 300, 0.5, 0.25, 1] : [i & 255, 7, 9, 255], o);
    }
    return { rect, pixels };
  };

  for (const float of [false, true]) {
    test(`${float ? 'float' : '8-bit'}: split and joined back, every pixel is identical`, () => {
      const ov = make(float);
      const tiles = overflowToTiles(ov);
      expect(tiles.every((t) => t.pixels.length === 256 * 256 * 4 && (t.pixels instanceof Float32Array) === float)).toBe(true);
      const back = tilesToOverflowPixels(rect, tiles, float);
      expect(back instanceof Float32Array).toBe(float);
      expect(Buffer.from(back.buffer).equals(Buffer.from(ov.pixels.buffer))).toBe(true);
    });
  }

  test('tiles sit on the document grid at signed indices; empty ones are skipped', () => {
    const tiles = overflowToTiles(make(false));
    // The diagonal runs (x,y) = (-700+i, -40+i), i < 300: tiles (-3,-1), (-3,0), (-2,0), (-2,1).
    expect(tiles.map((t) => [t.x, t.y])).toEqual([[-3, -1], [-3, 0], [-2, 0], [-2, 1]]);
    // Pixel (-700, -40) is tile (-3,-1) at local (68, 216).
    const t0 = tiles[0].pixels;
    expect(t0[(216 * 256 + 68) * 4 + 3]).toBe(255);
  });

  test('a missing or malformed tile leaves its area transparent, the rest intact', () => {
    const ov = make(false);
    const tiles = overflowToTiles(ov);
    const bad = { ...tiles[1], pixels: new Uint8Array(16) };
    const back = tilesToOverflowPixels(rect, [tiles[0], bad, tiles[2], tiles[3]], false);
    const alpha = (x: number, y: number) => back[((y - rect.y) * rect.width + (x - rect.x)) * 4 + 3];
    expect(alpha(-700, -40)).toBe(255); // tile (-3,-1)
    expect(alpha(-700 + 50, -40 + 50)).toBe(0); // tile (-3,0): the bad one
    expect(alpha(-700 + 200, -40 + 200)).toBe(255); // tile (-2,0)
  });

  test('an all-transparent overflow yields no tiles', () => {
    expect(overflowToTiles({ rect, pixels: new Uint8Array(rect.width * rect.height * 4) })).toEqual([]);
  });
});
