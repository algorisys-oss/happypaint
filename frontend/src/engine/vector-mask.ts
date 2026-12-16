/**
 * vector-mask — Photoshop's vector mask on a layer (PSD parity 3e): bezier
 * paths, in document pixels, that hide everything outside them. Kept as
 * paths (resolution-independent, re-rasterized on change), shown by
 * multiplying with the layer mask in the compositor's mask pass.
 *
 * Path components combine in order, the way Photoshop's are drawn (and
 * psd-tools renders them): start empty; Combine adds, Subtract removes,
 * Intersect keeps the overlap, Exclude flips; a FIRST component that
 * Subtracts or Intersects starts from everything instead. (A file's "fill
 * starts with all pixels" record does not change that — checked against a
 * Photoshop-written file's own composite: Krita's vector_mask.psd.)
 *
 * No GL here: `rasterizeVectorMask` draws on any 2D canvas (OffscreenCanvas
 * in the app, @napi-rs/canvas in tests).
 */

import { geometryOf } from './vector/live-corners';
import type { PathSpec } from './stroke/bezier-path';

export type VectorOp = 'combine' | 'subtract' | 'intersect' | 'exclude';

/** One knot: [in-handle x, y, anchor x, y, out-handle x, y] (document px). */
export type VectorKnot = [number, number, number, number, number, number];

export interface VectorPath {
  open?: boolean;
  op: VectorOp;
  rule: 'even-odd' | 'non-zero';
  knots: VectorKnot[];
}

export interface VectorMaskSpec {
  paths: VectorPath[];
  /** Show outside the paths instead of inside. */
  invert?: boolean;
  /** Kept but not applied (Shift-click in Photoshop). */
  disabled?: boolean;
  /** Photoshop's "unlinked": doesn't follow the layer's moves. */
  unlinked?: boolean;
}

/** True when the spec hides something (has paths and is switched on). */
export const vectorMaskActive = (v: VectorMaskSpec | undefined | null): v is VectorMaskSpec =>
  !!v && !v.disabled && v.paths.length > 0;

/** Trace one path onto a 2D context's current path (anchor to anchor). */
export function tracePath(ctx: { moveTo(x: number, y: number): void; bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void; closePath(): void }, p: VectorPath, scale = 1): void {
  const k = p.knots;
  if (k.length === 0) return;
  ctx.moveTo(k[0][2] * scale, k[0][3] * scale);
  const n = p.open ? k.length - 1 : k.length;
  for (let i = 0; i < n; i++) {
    const a = k[i];
    const b = k[(i + 1) % k.length];
    ctx.bezierCurveTo(a[4] * scale, a[5] * scale, b[0] * scale, b[1] * scale, b[2] * scale, b[3] * scale);
  }
  ctx.closePath();
}

/** The SVG path data for a path (thumbnails). */
export function svgPathData(p: VectorPath): string {
  const k = p.knots;
  if (!k.length) return '';
  let d = `M${k[0][2]} ${k[0][3]}`;
  const n = p.open ? k.length - 1 : k.length;
  for (let i = 0; i < n; i++) {
    const a = k[i];
    const b = k[(i + 1) % k.length];
    d += `C${a[4]} ${a[5]} ${b[0]} ${b[1]} ${b[2]} ${b[3]}`;
  }
  return `${d}Z`;
}

type Ctx2D = {
  canvas: { width: number; height: number };
  globalCompositeOperation: string;
  fillStyle: string;
  beginPath(): void;
  fill(rule?: 'evenodd' | 'nonzero'): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(img: unknown, x: number, y: number): void;
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
} & Parameters<typeof tracePath>[0];

/**
 * Coverage (0..255, one byte per pixel) of `spec` over a `width × height`
 * raster at `scale` raster px per document px. `makeCanvas` supplies 2D
 * canvases of a given size.
 */
export function rasterizeVectorMask(
  spec: VectorMaskSpec,
  width: number,
  height: number,
  makeCanvas: (w: number, h: number) => { getContext(type: '2d'): unknown },
  scale = 1,
): Uint8Array {
  const acc = makeCanvas(width, height).getContext('2d') as Ctx2D;
  const one = makeCanvas(width, height).getContext('2d') as Ctx2D;
  acc.fillStyle = '#fff';
  one.fillStyle = '#fff';
  spec.paths.forEach((p, i) => {
    if (i === 0 && (p.op === 'subtract' || p.op === 'intersect')) acc.fillRect(0, 0, width, height);
    one.globalCompositeOperation = 'source-over';
    one.clearRect(0, 0, width, height);
    one.beginPath();
    tracePath(one, p, scale);
    one.fill(p.rule === 'even-odd' ? 'evenodd' : 'nonzero');
    acc.globalCompositeOperation =
      p.op === 'subtract' ? 'destination-out' : p.op === 'intersect' ? 'destination-in' : p.op === 'exclude' ? 'xor' : 'source-over';
    acc.drawImage(one.canvas, 0, 0);
  });
  const px = acc.getImageData(0, 0, width, height).data;
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = spec.invert ? 255 - px[i * 4 + 3] : px[i * 4 + 3];
  return out;
}

/** Map every point of a spec through an affine [a, b, c, d, e, f] (x' = a·x + c·y + e). */
export function transformVectorMask(spec: VectorMaskSpec, m: [number, number, number, number, number, number]): VectorMaskSpec {
  const [a, b, c, d, e, f] = m;
  return {
    ...spec,
    paths: spec.paths.map((p) => ({
      ...p,
      knots: p.knots.map((k) => {
        const out = [...k] as VectorKnot;
        for (let i = 0; i < 6; i += 2) {
          out[i] = a * k[i] + c * k[i + 1] + e;
          out[i + 1] = b * k[i] + d * k[i + 1] + f;
        }
        return out;
      }),
    })),
  };
}

/** A deep copy (carriers, undo snapshots). */
export const cloneVectorMask = (v: VectorMaskSpec): VectorMaskSpec => ({
  ...v,
  paths: v.paths.map((p) => ({ ...p, knots: p.knots.map((k) => [...k] as VectorKnot) })),
});

/**
 * The Pen's Create Vector Mask: every subpath of the path layer's specs as one
 * component, all Combine with even-odd fill (Photoshop's default for a path
 * drawn with the Pen: overlapping subpaths union, a self-crossing one leaves
 * its overlaps open). Handles are stored anchor-relative on a `PathSpec` and
 * absolute on a knot. An open subpath is closed with a straight line, as the
 * area operations do; one with fewer than two anchors encloses nothing and is
 * skipped. Null when nothing encloses an area.
 */
export function vectorMaskFromPathSpecs(specs: ReadonlyArray<PathSpec>): VectorMaskSpec | null {
  const paths: VectorPath[] = [];
  for (const spec of specs) {
    for (const sub of geometryOf(spec)) {
      if (sub.anchors.length < 2) continue;
      paths.push({
        op: 'combine',
        rule: 'even-odd',
        knots: sub.anchors.map((a) => [
          a.x + (a.inX ?? 0), a.y + (a.inY ?? 0),
          a.x, a.y,
          a.x + (a.outX ?? 0), a.y + (a.outY ?? 0),
        ]),
      });
    }
  }
  return paths.length ? { paths } : null;
}
