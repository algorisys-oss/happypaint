/**
 * vector-mask-map — Photoshop's vector mask (the `vmsk` / `vsms` block, via
 * ag-psd's codec) ⇄ our `VectorMaskSpec` (engine/vector-mask.ts). Points are
 * document pixels on both sides; ag-psd converts Photoshop's fixed-point
 * fractions of the canvas.
 */
import type { LayerVectorMask } from 'ag-psd';
import type { VectorKnot, VectorMaskSpec, VectorOp } from '../../engine/vector-mask';

export function vectorMaskFromPsd(v: LayerVectorMask): VectorMaskSpec {
  const spec: VectorMaskSpec = {
    paths: v.paths
      .filter((p) => p.knots.length > 0)
      .map((p) => ({
        ...(p.open ? { open: true } : {}),
        op: (p.operation ?? 'combine') as VectorOp,
        rule: p.fillRule,
        knots: p.knots.map((k) => [...k.points.slice(0, 6)] as VectorKnot),
      })),
  };
  if (v.invert) spec.invert = true;
  if (v.disable) spec.disabled = true;
  if (v.notLink) spec.unlinked = true;
  return spec;
}

export function vectorMaskToPsd(spec: VectorMaskSpec): LayerVectorMask {
  return {
    invert: !!spec.invert,
    notLink: !!spec.unlinked,
    disable: !!spec.disabled,
    // Our rule (and Photoshop's own composite): start empty unless the first
    // component subtracts or intersects.
    fillStartsWithAllPixels: spec.paths[0]?.op === 'subtract' || spec.paths[0]?.op === 'intersect',
    paths: spec.paths.map((p) => ({
      open: !!p.open,
      operation: p.op,
      fillRule: p.rule,
      knots: p.knots.map((k) => ({ linked: true, points: [...k] })),
    })),
  };
}

/** Same mask, to well under Photoshop's fixed-point precision (1/2²⁴ of the canvas). */
export function sameVectorMask(a: VectorMaskSpec | undefined | null, b: VectorMaskSpec | undefined | null): boolean {
  if (!a || !b) return !a && !b;
  if (!!a.invert !== !!b.invert || !!a.disabled !== !!b.disabled || !!a.unlinked !== !!b.unlinked) return false;
  if (a.paths.length !== b.paths.length) return false;
  return a.paths.every((p, i) => {
    const q = b.paths[i];
    if (p.op !== q.op || p.rule !== q.rule || !!p.open !== !!q.open || p.knots.length !== q.knots.length) return false;
    return p.knots.every((k, j) => k.every((v, n) => Math.abs(v - q.knots[j][n]) < 1e-4));
  });
}
