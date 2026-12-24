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
  /**
   * Optional size×size×3 straight (non-premultiplied) RGB, 0..255 — a *colour*
   * tip (Krita's "RGBA" brushes). When present the dab carries the tip's own
   * paint colours: a brush either paints them literally (`useTipColor`) or uses
   * their value + hue-break to enrich the picked colour. Absent = a plain alpha
   * mask (`data` only).
   */
  rgb?: Uint8Array;
  /**
   * Mean luminance of `rgb` over the covered pixels (0..1) — the tip's own
   * "middle grey". Tint mode divides by it so the tip's ridges modulate the
   * picked colour *around* it instead of dragging every colour toward the tip's
   * own value (a pale blue used to come out washed and dim — artist report).
   * Only meaningful with `rgb`.
   */
  lum?: number;
}

export type BrushTip =
  | { id: string; name: string; kind: 'auto'; shape: AutoShape }
  | { id: string; name: string; kind: 'image'; generate: () => TipMask; color?: boolean };

/** True if `tipId` is a colour (RGBA) tip — one whose dab carries its own paint
 *  colours (drives the "Use tip colour" baked/tint toggle in the brush editor). */
export function isColorTip(tipId: string): boolean {
  const t = BRUSH_TIPS.find((b) => b.id === tipId);
  return !!(t && t.kind === 'image' && t.color);
}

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

// A wedge: hard on one long side, soft on the other (v0.255.6, an idea from
// InkStudio's "Lost & Found Edge"). With rotation following the stroke
// (local X = travel), one pass lays a crisp edge with a shadow fading off it —
// the lost-and-found edge of portrait painting. Across the strip (local y,
// -1 top … +1 bottom) coverage is 1 up to a 1.5 px antialiased edge at
// y = -0.6 and fades by a smoothstep to 0 at y = +0.8, so most of the dab is
// the fade; the ends (|x| > 0.8) fade too, so dabs join into one band.
function wedgeTip(): TipMask {
  const s = TIP_SIZE;
  const data = new Uint8Array(s * s);
  const aa = 1.5 / s;
  for (let y = 0; y < s; y++) {
    const v = ((y + 0.5) / s) * 2 - 1;
    const hard = smoothstep(-0.6 - aa, -0.6 + aa, v);
    const soft = 1 - smoothstep(-0.55, 0.8, v);
    for (let x = 0; x < s; x++) {
      const u = Math.abs(((x + 0.5) / s) * 2 - 1);
      const ends = 1 - smoothstep(0.8, 0.98, u);
      data[y * s + x] = Math.round(hard * soft * ends * 255);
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

// ── Colour (RGBA) tips — a "loaded brush" daub carrying its own paint colours,
// Krita's RGBA thick-paint brushes. Alpha is the daub shape (flat-brush bristle
// ridges); rgb blends a few picked-up oil colours modulated by the ridge value,
// so the tip looks like paint straight off a palette knife. A brush paints these
// literally (baked) or extracts value + hue-break to enrich the chosen colour.
function paintDaub(seed: string, streakN: number, ridge: number, zoneCols: number[][]): TipMask {
  const s = TIP_SIZE;
  const rng = mulberry32(hashSeed(seed)); // deterministic so replays/thumbs match
  const data = new Uint8Array(s * s);
  const rgb = new Uint8Array(s * s * 3);
  let lumSum = 0;
  let lumN = 0;
  // Horizontal bristle streaks (a flat brush dragged sideways): each carries a
  // value so ridges read lighter/darker like impasto catching light.
  const streaks = Array.from({ length: streakN }, () => ({
    y: (rng() * 2 - 1) * 0.92,
    hw: 0.01 + rng() * 0.03,
    v: 0.55 + rng() * 0.45,
  }));
  // A few broad colour zones — the several paints a loaded brush picked up.
  const zones = Array.from({ length: 5 }, () => ({
    x: (rng() * 2 - 1) * 0.6,
    y: (rng() * 2 - 1) * 0.6,
    col: zoneCols[Math.floor(rng() * zoneCols.length)],
  }));
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;
      const d = Math.hypot(nx, ny);
      const idx = y * s + x;
      if (d >= 1) continue;
      const env = 1 - smoothstep(0.72, 1, d); // soft daub rim
      // Coverage + ridge value from the nearest/strongest streak.
      let cov = 0;
      let v = 0.7;
      for (const st of streaks) {
        const dy = Math.abs(ny - st.y);
        if (dy < st.hw) {
          const w = 1 - dy / st.hw;
          if (w > cov) {
            cov = w;
            v = st.v;
          }
        }
      }
      // Fill the gaps between streaks with a dimmer body so the daub stays a
      // cohesive mass (not stripes), then bristle ridges ride on top.
      cov = Math.min(1, 0.55 + 0.45 * cov) * env;
      data[idx] = Math.round(cov * 255);
      // Colour: inverse-distance blend of the zone paints.
      let r = 0;
      let g = 0;
      let b = 0;
      let wsum = 0;
      for (const z of zones) {
        const zd = Math.hypot(nx - z.x, ny - z.y) + 0.15;
        const w = 1 / (zd * zd);
        r += z.col[0] * w;
        g += z.col[1] * w;
        b += z.col[2] * w;
        wsum += w;
      }
      // Ridge value lightens AND darkens the picked-up colour. Centred on 1.0
      // (v = 0.75, the mid of the streak range) on purpose: the old curve was
      // 1.02..1.28, i.e. every ridge brightened and none ever fell into shadow,
      // so the daub read as a pale-edged smear. Real thick paint is legible
      // because the furrows between ridges sit in *shadow* — Rebelle's thick
      // brush is dark-shadowed where ours was light-edged (artist comparison).
      const shade = 1 + ridge * (v - 0.75) * 1.6;
      // The daub's rim is the lip of the paint: it turns away from the light, so
      // it darkens as the envelope falls off rather than just fading out.
      const rim = 1 - 0.28 * ridge * (1 - env);
      const sh = shade * rim;
      const cr = Math.min(1, Math.max(0, (r / wsum) * sh));
      const cg = Math.min(1, Math.max(0, (g / wsum) * sh));
      const cb = Math.min(1, Math.max(0, (b / wsum) * sh));
      rgb[idx * 3] = Math.round(cr * 255);
      rgb[idx * 3 + 1] = Math.round(cg * 255);
      rgb[idx * 3 + 2] = Math.round(cb * 255);
      // Coverage-weighted mean luminance = the tip's own middle value (see
      // TipMask.lum); tint mode modulates the picked colour around it.
      lumSum += (0.299 * cr + 0.587 * cg + 0.114 * cb) * cov;
      lumN += cov;
    }
  }
  return { size: s, data, rgb, lum: lumN > 0 ? lumSum / lumN : 0.5 };
}

// Warm oil palette (ochre / raw umber / olive / cream / sienna) — a versatile
// "loaded brush" that reads as paint in baked mode and gives a rich value +
// warm/cool break when tinting to the picked colour.
const oilDaubTip = (): TipMask =>
  paintDaub('oil-daub', 30, 0.7, [
    [0.74, 0.56, 0.30],
    [0.42, 0.30, 0.22],
    [0.56, 0.55, 0.36],
    [0.88, 0.82, 0.70],
    [0.66, 0.38, 0.26],
  ]);
// Chunkier, higher-contrast ridges for a palette-knife impasto slab.
const impastoDaubTip = (): TipMask =>
  paintDaub('impasto-daub', 16, 0.95, [
    [0.80, 0.62, 0.34],
    [0.36, 0.26, 0.20],
    [0.90, 0.86, 0.74],
    [0.58, 0.40, 0.30],
    [0.50, 0.52, 0.40],
  ]);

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
  { id: 'wedge', name: 'Hard/Soft Wedge', kind: 'image', generate: wedgeTip },
  { id: 'oil-daub', name: 'Oil Daub', kind: 'image', generate: oilDaubTip, color: true },
  { id: 'impasto-daub', name: 'Impasto Daub', kind: 'image', generate: impastoDaubTip, color: true },
];

/**
 * Custom image tips captured from the canvas ("Capture brush"). Registered at
 * runtime (synchronously, from the persisted custom-brush list at load and when
 * a new one is captured) so `getTip` — called mid-stroke — resolves them without
 * async. The bitmap is decoded lazily on first use and the stamp renderer caches
 * the resulting GL texture by id.
 */
const customTips = new Map<string, BrushTip>();
/** Each custom tip's bytes as registered (base64), for drawings that carry it (R5). */
const customTipBase64 = new Map<string, string>();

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
  customTipBase64.set(id, base64);
  customTips.set(id, {
    id,
    name: id,
    kind: 'image',
    generate: () => (cached ??= base64ToTipMask(base64)),
  });
}

/** True for a tip the app provides (not a captured or imported one). */
export function isBuiltinTip(id: string): boolean {
  return BRUSH_TIPS.some((t) => t.id === id);
}

/** A registered custom tip's bytes (base64), or null when it is not here. */
export function customTipData(id: string): string | null {
  return customTipBase64.get(id) ?? null;
}

/** Whether a tip by this id is registered — built in or custom. */
export function hasTip(id: string): boolean {
  return isBuiltinTip(id) || customTips.has(id);
}

export function getTip(id: string): BrushTip {
  return BRUSH_TIPS.find((t) => t.id === id) ?? customTips.get(id) ?? BRUSH_TIPS[0];
}
