import type { SymmetryTransform } from './brush-engine';
import type { Size } from '../../utils/coords';
import type { SymmetryMode } from '../../state/guides-store';

/**
 * Build the list of symmetry transforms (including the identity) a stroke is
 * replicated through, for the given mode and document. The centre is given as
 * fractions of the document so it's size-agnostic.
 *
 *   vertical   → reflect across the vertical axis (x mirrored)
 *   horizontal → reflect across the horizontal axis (y mirrored)
 *   both       → 4-way quadrant (vertical + horizontal + 180°)
 *   radial     → N rotations about the centre (mandala)
 */
/** Apply a symmetry transform to a document-space point. */
export function applyTransform(tf: SymmetryTransform, x: number, y: number): { x: number; y: number } {
  const dx = x - tf.cx;
  const dy = y - tf.cy;
  return { x: tf.cx + tf.m00 * dx + tf.m01 * dy, y: tf.cy + tf.m10 * dx + tf.m11 * dy };
}

export function buildSymmetryTransforms(
  mode: SymmetryMode,
  doc: Size,
  cxFrac: number,
  cyFrac: number,
  radialCount: number,
  angle = 0,
): SymmetryTransform[] {
  const cx = cxFrac * doc.width;
  const cy = cyFrac * doc.height;
  const I: SymmetryTransform = { m00: 1, m01: 0, m10: 0, m11: 1, cx, cy };
  // Reflection across a line through the centre at angle φ from the x-axis.
  const refl = (phi: number): SymmetryTransform => {
    const c = Math.cos(2 * phi);
    const s = Math.sin(2 * phi);
    return { m00: c, m01: s, m10: s, m11: -c, cx, cy };
  };
  // Pure rotation about the centre.
  const rot = (a: number): SymmetryTransform => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { m00: c, m01: -s, m10: s, m11: c, cx, cy };
  };

  switch (mode) {
    case 'vertical': // mirror across the vertical axis (tilted by `angle`)
      return [I, refl(Math.PI / 2 + angle)];
    case 'horizontal':
      return [I, refl(angle)];
    case 'both':
      return [I, refl(angle), refl(Math.PI / 2 + angle), rot(Math.PI)];
    case 'radial': {
      const n = Math.max(2, Math.round(radialCount));
      const out: SymmetryTransform[] = [];
      for (let i = 0; i < n; i++) out.push(rot(angle + (i / n) * Math.PI * 2));
      return out;
    }
    default:
      return [I];
  }
}
