import type { AdjustmentParams } from './adjustment-renderer';

/**
 * lightning — a branching bolt generator (docs/procedural-fx-spec.md, P3).
 * Midpoint-displacement between two endpoints, with recursive branches that
 * fork off and decay. Rendered to a 2D canvas (free antialiased polylines +
 * `shadowBlur` glow), which the engine uploads into a fresh layer. Seeded so
 * re-roll is reproducible and replay is exact.
 */

/** Deterministic PRNG (mulberry32) — same discipline as the brush engine. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Pt {
  x: number;
  y: number;
}

/** Midpoint-displaced path between a and b; `jag` scales the offset. */
function boltPath(a: Pt, b: Pt, jag: number, iters: number, rnd: () => number): Pt[] {
  let pts: Pt[] = [a, b];
  for (let it = 0; it < iters; it++) {
    const next: Pt[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const len = Math.hypot(dx, dy);
      // Perpendicular displacement, shrinking each iteration (fractal).
      const off = (rnd() - 0.5) * len * jag * 0.5;
      const nx = -dy / (len || 1);
      const ny = dx / (len || 1);
      next.push({ x: mx + nx * off, y: my + ny * off });
      next.push(q);
    }
    pts = next;
  }
  return pts;
}

/** Draw a polyline. */
function strokePath(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

const hex = (c: [number, number, number]) =>
  '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');

/**
 * Render a lightning bolt for `params` onto a fresh document-sized canvas.
 * Main bolt runs (startX, 0) → (endX, height); branches fork from random
 * points along it. Two passes: a wide coloured glow, then a bright white core.
 */
export function renderLightning(width: number, height: number, params: AdjustmentParams): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const rnd = mulberry32(Math.round((params.genSeed ?? 1) * 2654435761));
  const jag = params.lgtJag ?? 0.5;
  const branchiness = params.lgtBranch ?? 0.5;
  const glow = params.lgtGlow ?? 0.5;
  const coreW = Math.max(1, params.lgtWidth ?? 3);
  const color = params.genColorB ?? [0.7, 0.85, 1];
  const iters = 7; // midpoint-displacement depth → ~128 segments

  const start: Pt = { x: (params.lgtStartX ?? 0.5) * width, y: 0 };
  const end: Pt = { x: (params.lgtEndX ?? 0.5) * width, y: height };
  const main = boltPath(start, end, jag, iters, rnd);

  // Collect branches: fork from random interior points, shorter + decaying.
  const branches: Pt[][] = [];
  const nBranch = Math.round(branchiness * 8);
  for (let i = 0; i < nBranch; i++) {
    const at = main[1 + Math.floor(rnd() * (main.length - 2))];
    const dir = rnd() * Math.PI * 2;
    const len = height * (0.12 + rnd() * 0.22);
    const tip: Pt = { x: at.x + Math.cos(dir) * len, y: at.y + Math.abs(Math.sin(dir)) * len };
    branches.push(boltPath(at, tip, jag * 1.2, 5, rnd));
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1 — coloured glow halo (wide, blurred, semi-transparent).
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = hex(color);
  ctx.shadowColor = hex(color);
  ctx.shadowBlur = coreW * (4 + glow * 20);
  ctx.lineWidth = coreW * (1.5 + glow * 2);
  strokePath(ctx, main);
  ctx.lineWidth = coreW * (1 + glow);
  for (const b of branches) strokePath(ctx, b);
  ctx.restore();

  // Pass 2 — bright near-white core (crisp, slight glow).
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.shadowColor = hex(color);
  ctx.shadowBlur = coreW * (1 + glow * 3);
  ctx.lineWidth = coreW;
  strokePath(ctx, main);
  ctx.lineWidth = Math.max(1, coreW * 0.6);
  ctx.globalAlpha = 0.85;
  for (const b of branches) strokePath(ctx, b);
  ctx.restore();

  return canvas;
}
