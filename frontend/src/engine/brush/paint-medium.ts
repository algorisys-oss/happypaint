/**
 * Oil-paint medium — Pigment and Oil as properties of the *paint*, not just of
 * the blender (v0.157.0, artist feedback round 4).
 *
 * The two wet sliders read like a palette, and now behave like one everywhere,
 * including with the Blender off:
 *
 *   Pigment → how much colour is suspended in the vehicle. It drives the mark's
 *             OPACITY and its IMPASTO body: thinned with medium you get a
 *             transparent glaze that leaves no ridge; loaded up you get opaque
 *             body colour that stands off the canvas.
 *   Oil     → how much vehicle there is. It drives how much of the impasto a
 *             BLENDER knocks down as it passes (see `brush-store.setBlend` /
 *             `wet.blend`): an oily brush is fluid and levels the ridges it
 *             crosses, a lean one drags the paint without flattening it.
 *
 * Until now both only reached the wet mixer, so a *dry*-stamping oil brush
 * (Thick Paint, RGBA Oil) ignored them entirely — the artist's report.
 *
 * Pure functions on purpose: these curves are what an artist actually feels, so
 * they get one home and unit tests rather than being inlined at the call sites.
 */

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Pigment → the stroke's opacity multiplier.
 *
 * Linear, so the slider reads as "how much paint is in the medium" — the
 * artist's own test sheet ran Pigment 40 → 100 and expected an even ramp (the
 * blender's `mix = 1 − Pigment` curve was the one that hid all colour below
 * 40%). Applied as a STROKE opacity cap, not per dab, so a low-Pigment pass is
 * a real glaze: it doesn't build past its own limit inside one stroke, but
 * repeated glazes stack the way thin oil does.
 *
 * The 5% floor keeps Pigment 0 as near-clear medium rather than a dead brush
 * that silently paints nothing.
 */
export function pigmentOpacity(pigment: number): number {
  return 0.05 + 0.95 * clamp01(pigment);
}

/**
 * Pigment → the impasto depth actually laid down. A straight product: at the
 * default Pigment 100% every existing brush's `impasto.depth` is unchanged, so
 * nothing shipped moves; thinned paint builds proportionally less relief.
 */
export function pigmentBody(depth: number, pigment: number): number {
  return Math.max(0, depth) * clamp01(pigment);
}
