/**
 * The pigment-mixing model a drawing uses, stamped on each new drawing as
 * `pigmentModel` (kept in its own module so the gallery and dialogs can import
 * it without the GL engine).
 *
 *  - 1 (absent) — the original 9-band, three-curve Kubelka-Munk basis. Every
 *    drawing made before v0.257.0 keeps it, so its next strokes mix the way its
 *    earlier ones did ("an update never changes how an existing drawing looks").
 *  - 2 — spectral mixing after spectral.js (`pigment-spectral.ts`), v0.257.0.
 *
 * Canvas ▸ Pigment mixing switches a drawing between them.
 */
export const CURRENT_PIGMENT_MODEL = 2;

export type PigmentModel = 1 | 2;

/** A stored value → a model; anything unknown or missing is model 1. */
export function pigmentModelOf(v: unknown): PigmentModel {
  return v === 2 ? 2 : 1;
}
