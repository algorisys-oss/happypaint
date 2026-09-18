/**
 * tip-form — the tip's static Roundness and Angle (Photoshop's Brush Tip Shape
 * angle/roundness, Procreate's Shape rotation/roundness). Squashes any tip —
 * Round into an ellipse, Square into a flat chisel, an image tip into a
 * flattened stamp — before pen tilt / stroke direction add their own shaping.
 *
 * The stamp shader draws an AREA-PRESERVING ellipse: for (radius, aspect) its
 * semi-axes are radius/√aspect and radius·√aspect. That suits pen tilt (a
 * leaning pencil smears the same lead wider), but a Roundness slider must keep
 * the long side at the brush Size and only thin the other one, so
 * {@link applyTipRoundness} pre-shrinks the radius by √roundness.
 */

/** Thinnest nib the slider allows (5%). Below this the minor axis is mostly AA. */
export const MIN_TIP_ROUNDNESS = 0.05;

/** The brush's static roundness (1 = round), clamped; junk reads as round. */
export function tipRoundnessOf(b: { tipRoundness?: number }): number {
  const r = b.tipRoundness;
  if (typeof r !== 'number' || !Number.isFinite(r)) return 1;
  return Math.min(1, Math.max(MIN_TIP_ROUNDNESS, r));
}

/**
 * The brush's static tip angle as an engine rotation (radians, y-down doc
 * space); junk reads as 0. Stored as degrees COUNTER-clockwise on screen, the
 * Photoshop/Krita convention (45° = a "/" nib) — same as the ABR bake in
 * tip-mask.ts — hence the sign flip.
 */
export function tipAngleRadOf(b: { tipAngleDeg?: number }): number {
  const d = b.tipAngleDeg;
  if (typeof d !== 'number' || !Number.isFinite(d) || d === 0) return 0;
  return (-d * Math.PI) / 180;
}

/**
 * Fold a static roundness into a dab's (radius, aspect). The long side stays
 * where the dynamic shape put it (radius/√aspect — the brush size, or longer
 * under pen tilt); the short side shrinks by `roundness`. Roundness 1 returns
 * the inputs untouched, so a round brush paints exactly as before.
 */
export function applyTipRoundness(
  radius: number,
  aspect: number,
  roundness: number,
): { radius: number; aspect: number } {
  if (roundness >= 1) return { radius, aspect };
  return { radius: radius * Math.sqrt(roundness), aspect: aspect * roundness };
}

/**
 * Half-width of an ellipse along a direction `phi` radians off its long axis,
 * as a fraction of the long semi-axis: r(φ)/a = k / √((k·cosφ)² + sin²φ) with
 * k = minor/major. Spacing a flat nib by this (Krita's anisotropic spacing)
 * keeps the same dab overlap whichever way the stroke travels: a hairline
 * drawn along the thin side stays solid, and a broad stroke isn't over-dense.
 */
export function ellipseChordFactor(aspect: number, phi: number): number {
  const c = Math.cos(phi) * aspect;
  const s = Math.sin(phi);
  return aspect / Math.sqrt(c * c + s * s);
}
