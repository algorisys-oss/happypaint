/**
 * The pigment-mixing model a drawing uses, stamped on each new drawing as
 * `pigmentModel` (kept in its own module so the gallery and dialogs can import
 * it without the GL engine).
 *
 *  - 1 (absent) — the original 9-band, three-curve Kubelka-Munk basis. Every
 *    drawing made before v0.257.0 keeps it, so its next strokes mix the way its
 *    earlier ones did ("an update never changes how an existing drawing looks").
 *  - 2 — spectral mixing after spectral.js (`pigment-spectral.ts`), v0.257.0.
 *  - 3 — spectral with hiding power for whitish paint (v0.271.3): white and
 *    pale tints weigh more in a mix, so light paint covers dark paint about
 *    as well as in model 1; coloured mixes stay exactly as in model 2.
 *
 * Canvas ▸ Pigment mixing switches a drawing between them.
 */
export const CURRENT_PIGMENT_MODEL = 3;

export type PigmentModel = 1 | 2 | 3;

/** A stored value → a model; anything unknown or missing is model 1. */
export function pigmentModelOf(v: unknown): PigmentModel {
  return v === 2 || v === 3 ? v : 1;
}

/** The value to store: 2 and 3 as they are; model 1 stays absent. */
export function storedPigmentModel(v: unknown): 2 | 3 | undefined {
  return v === 2 || v === 3 ? v : undefined;
}

/** Hiding-power strength of whitish paint per model (0 = none). */
export function pigmentWhiteStrength(model: number | undefined): number {
  return model === 3 ? WHITE_HIDING : 0;
}

/** Model 3's weight boost: a paint's mix weight × (1 + WHITE_HIDING × w²), w = its white part. */
export const WHITE_HIDING = 4;
