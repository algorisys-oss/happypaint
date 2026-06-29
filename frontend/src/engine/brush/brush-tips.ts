/**
 * brush-tips — the brush "tip" (dab shape), Krita-style. Two kinds:
 *   - auto:  a procedural mask the stamp shader evaluates (circle/gauss/square),
 *            shaped further by the brush `hardness`.
 *   - image: a single-channel (R8) alpha mask texture sampled by the shader —
 *            the path that scanned/imported natural-media tips will use later.
 *
 * Image tips are generated lazily on first use (no binary assets to ship yet);
 * the renderer caches the GL texture by tip id.
 */

import { hashSeed, mulberry32 } from '../util/rng';

export type AutoShape = 'circle' | 'gauss' | 'square';

export interface TipMask {
  size: number;
  /** size×size single-channel coverage, 0..255. */
  data: Uint8Array;
}

export type BrushTip =
  | { id: string; name: string; kind: 'auto'; shape: AutoShape }
  | { id: string; name: string; kind: 'image'; generate: () => TipMask };

/** Shader enum for an auto tip's shape. */
export function autoShapeCode(shape: AutoShape): number {
  return shape === 'circle' ? 0 : shape === 'gauss' ? 1 : 2;
}

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const TIP_SIZE = 128;

function chalkTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('chalk')); // deterministic so replays match
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const d = Math.hypot(nx, ny);
      // A fairly solid soft disc so dense dabs merge into a cohesive mark
      // (Krita-style). The sandy character comes from the grain texture, not
      // heavy per-texel noise on the tip (that double-textured into beads).
      const disc = d >= 1 ? 0 : 1 - smoothstep(0.15, 1, d);
      const grain = 0.85 + 0.15 * rng(); // subtle tip break-up only
      data[y * s + x] = Math.round(Math.min(1, disc * grain) * 255);
    }
  }
  return { size: s, data };
}

function spatterTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('spatter')); // deterministic so replays match
  const data = new Uint8Array(s * s);
  const half = s / 2;
  const dots = 90;
  for (let i = 0; i < dots; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 0.85 * half; // bias toward centre
    const cx = half + Math.cos(ang) * rad;
    const cy = half + Math.sin(ang) * rad;
    const r = 2 + rng() * 5;
    const alpha = 0.6 + 0.4 * rng();
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(s - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(s - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dd = Math.hypot(x - cx, y - cy) / r;
        if (dd >= 1) continue;
        const a = (1 - dd) * alpha * 255;
        const idx = y * s + x;
        if (a > data[idx]) data[idx] = a;
      }
    }
  }
  return { size: s, data };
}

function bristleTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('bristle')); // deterministic so replays match
  const data = new Uint8Array(s * s);
  const strokes = Array.from({ length: 18 }, () => ({
    x: (rng() * 2 - 1) * 0.9,
    hw: 0.02 + rng() * 0.035,
    alpha: 0.5 + rng() * 0.5,
  }));
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const d = Math.hypot(nx, ny);
      if (d >= 1) continue;
      const disc = 1 - smoothstep(0.6, 1, d);
      let a = 0;
      for (const st of strokes) {
        const dx = Math.abs(nx - st.x);
        if (dx < st.hw) a = Math.max(a, (1 - dx / st.hw) * st.alpha);
      }
      data[y * s + x] = Math.round(Math.min(1, a * disc) * 255);
    }
  }
  return { size: s, data };
}

// A lumpy "cauliflower" puff: several overlapping soft lobes whose union defines
// an irregular silhouette, with a gentle global envelope so the bbox never hard-
// clips. Rotated per-dab (via dynamics) it reads as billowing cloud/smoke mass
// instead of a round smudge. Deterministic so replays match.
function cloudTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('cloud'));
  const half = s / 2;
  const lobes = Array.from({ length: 9 }, () => ({
    x: half + (rng() * 2 - 1) * 0.42 * half,
    y: half + (rng() * 2 - 1) * 0.42 * half,
    r: (0.3 + rng() * 0.22) * half,
    a: 0.7 + 0.3 * rng(),
  }));
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let v = 0;
      for (const l of lobes) {
        const d = Math.hypot(x + 0.5 - l.x, y + 0.5 - l.y) / l.r;
        if (d < 1) v = Math.max(v, (1 - smoothstep(0.2, 1, d)) * l.a);
      }
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const env = 1 - smoothstep(0.82, 1, Math.hypot(nx, ny)); // fade the rim
      data[y * s + x] = Math.round(Math.min(1, v) * env * 255);
    }
  }
  return { size: s, data };
}

// A star: a tight soft core plus faint 4-way diffraction spikes along the axes,
// so the bigger dabs in a starfield read as stars (not just dots). Tiny dabs
// scale down to a near-point.
function starTip(): TipMask {
  const s = TIP_SIZE;
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const d = Math.hypot(nx, ny);
      if (d >= 1) continue;
      const core = Math.exp(-(d * d) / 0.05); // tight bright core
      const spikeH = Math.exp(-(ny * ny) / 0.0009) * Math.max(0, 1 - Math.abs(nx));
      const spikeV = Math.exp(-(nx * nx) / 0.0009) * Math.max(0, 1 - Math.abs(ny));
      const v = Math.max(core, 0.6 * Math.max(spikeH, spikeV)) * (1 - smoothstep(0.9, 1, d));
      data[y * s + x] = Math.round(Math.min(1, v) * 255);
    }
  }
  return { size: s, data };
}

// A clump of small leaves: each leaf is a parabola-tapered pointed oval at a
// random position/orientation/size, unioned (max) into a cluster with a faint
// midrib vein and a global rim fade. Rotated per-dab (via dynamics) + colour
// jitter, one stamp paints a believable foliage clump for trees/bushes.
// Deterministic so replays match.
function leafTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('leaf'));
  const half = s / 2;
  const leaves = Array.from({ length: 16 }, () => {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 0.6 * half; // cluster placement, centre-biased
    return {
      cx: half + Math.cos(ang) * rad,
      cy: half + Math.sin(ang) * rad,
      th: rng() * Math.PI * 2, // leaf orientation
      L: (0.16 + rng() * 0.14) * s, // half-length (px)
      W: (0.05 + rng() * 0.035) * s, // half-width (px)
      a: 0.75 + 0.25 * rng(),
    };
  });
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let v = 0;
      for (const lf of leaves) {
        const dx = x + 0.5 - lf.cx;
        const dy = y + 0.5 - lf.cy;
        const co = Math.cos(lf.th);
        const si = Math.sin(lf.th);
        const u = (dx * co + dy * si) / lf.L; // along length, ±1 at the tips
        if (Math.abs(u) >= 1) continue;
        const w = -dx * si + dy * co; // across the leaf (px)
        const hw = lf.W * (1 - u * u); // parabolic taper → pointed both ends
        if (hw <= 0) continue;
        const e = Math.abs(w) / hw;
        if (e >= 1) continue;
        const vein = 1 - 0.25 * (1 - smoothstep(0, 0.12 * lf.W, Math.abs(w)));
        v = Math.max(v, (1 - smoothstep(0.7, 1, e)) * lf.a * vein);
      }
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const env = 1 - smoothstep(0.85, 1, Math.hypot(nx, ny));
      data[y * s + x] = Math.round(Math.min(1, v) * env * 255);
    }
  }
  return { size: s, data };
}

// A tuft of grass blades rising from the bottom of the tip: each blade is a
// curved, tapered stroke splatted point-by-point from a wide base to a fine
// point, leaning a little. The mask is asymmetric (blades point "up"), so the
// Grass preset keeps rotation off; side edges fade so dabs tile into continuous
// turf along a horizontal stroke. Deterministic so replays match.
function grassTip(): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed('grass'));
  const data = new Uint8Array(s * s);
  const baseY = s * 0.96; // blades grow up from near the bottom edge
  for (let i = 0; i < 18; i++) {
    const baseX = s * (0.12 + 0.76 * rng());
    const topY = s * (0.08 + 0.42 * rng()); // varied blade heights
    const curve = (rng() * 2 - 1) * 0.22 * s; // sideways lean
    const r0 = 1.6 + rng() * 1.1; // base half-width
    const a = 0.7 + 0.3 * rng();
    const N = 48;
    for (let k = 0; k <= N; k++) {
      const f = k / N; // 0 at base → 1 at tip
      const cy = baseY - f * (baseY - topY);
      const cx = baseX + curve * f * f; // curve grows toward the tip
      const r = Math.max(0.4, r0 * (1 - f)); // taper to a point
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(s - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r));
      const y1 = Math.min(s - 1, Math.ceil(cy + r));
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const dd = Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy) / r;
          if (dd >= 1) continue;
          const cov = (1 - dd) * a * 255;
          const idx = yy * s + xx;
          if (cov > data[idx]) data[idx] = cov;
        }
      }
    }
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = ((x + 0.5) / s) * 2 - 1;
      const env = 1 - smoothstep(0.8, 1, Math.abs(nx)); // fade L/R for tiling
      if (env < 1) data[y * s + x] = Math.round(data[y * s + x] * env);
    }
  }
  return { size: s, data };
}

export const BRUSH_TIPS: BrushTip[] = [
  { id: 'round', name: 'Round', kind: 'auto', shape: 'circle' },
  { id: 'soft', name: 'Soft', kind: 'auto', shape: 'gauss' },
  { id: 'square', name: 'Square', kind: 'auto', shape: 'square' },
  { id: 'chalk', name: 'Chalk', kind: 'image', generate: chalkTip },
  { id: 'spatter', name: 'Spatter', kind: 'image', generate: spatterTip },
  { id: 'bristle', name: 'Bristle', kind: 'image', generate: bristleTip },
  { id: 'cloud', name: 'Cloud', kind: 'image', generate: cloudTip },
  { id: 'star', name: 'Star', kind: 'image', generate: starTip },
  { id: 'leaf', name: 'Leaf', kind: 'image', generate: leafTip },
  { id: 'grass', name: 'Grass', kind: 'image', generate: grassTip },
];

/**
 * Custom image tips captured from the canvas ("Capture brush"). Registered at
 * runtime (synchronously, from the persisted custom-brush list at load and when
 * a new one is captured) so `getTip` — called mid-stroke — resolves them without
 * async. The bitmap is decoded lazily on first use and the stamp renderer caches
 * the resulting GL texture by id.
 */
const customTips = new Map<string, BrushTip>();

/** Base64 of a square coverage mask's raw bytes (≈22 KB for 128²). */
export function tipMaskToBase64(data: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    bin += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToTipMask(base64: string): TipMask {
  const bin = atob(base64);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  const size = Math.round(Math.sqrt(data.length));
  return { size, data };
}

/** Register a captured image tip by id (decoded lazily, then memoised). */
export function registerImageTip(id: string, base64: string): void {
  let cached: TipMask | null = null;
  customTips.set(id, {
    id,
    name: id,
    kind: 'image',
    generate: () => (cached ??= base64ToTipMask(base64)),
  });
}

export function getTip(id: string): BrushTip {
  return BRUSH_TIPS.find((t) => t.id === id) ?? customTips.get(id) ?? BRUSH_TIPS[0];
}
