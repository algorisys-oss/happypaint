/**
 * How Add (Linear Dodge) sums in a 16/32-bit drawing, stamped on each new
 * drawing as `addModel` (its own module so dialogs can import it without the
 * GL engine). 8-bit drawings always sum the stored values, so it means nothing
 * there; it is still stamped, for a drawing that later becomes float.
 *
 *  - 1 (absent) — sums linear light. Mid grey plus mid grey stays well short of
 *    white, so glows are duller than in an 8-bit drawing. Every drawing made
 *    before v0.272.5 keeps it ("an update never changes how an existing
 *    drawing looks").
 *  - 2 — sums the stored values, as 8-bit drawings and Photoshop's 8- and
 *    16-bit modes do, and stops at white (a backdrop already brighter than
 *    white keeps its value).
 *
 * Document properties ▸ Add blending switches a drawing between them.
 */
export type AddModel = 1 | 2;
export const CURRENT_ADD_MODEL: AddModel = 2;

/** A stored value → a model; anything unknown or missing is model 1. */
export const addModelOf = (v: unknown): AddModel => (v === 2 ? 2 : 1);

/** The value to store: 2 as it is; model 1 stays absent. */
export const storedAddModel = (v: unknown): 2 | undefined => (v === 2 ? 2 : undefined);
