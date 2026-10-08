/**
 * The live-watercolour physics new drawings get, stored per document as
 * `wetModel` (kept in its own module so the gallery can import it without the
 * GL engine):
 *  - 1 (or absent) — the original: water spreads furthest into DRY paper.
 *  - 2 — paper absorbs (v0.199.0): water stays where it lands on dry paper,
 *    flows on wet paper, and runs downhill on a tilted canvas.
 * Existing drawings keep the physics they were painted with.
 */
export const CURRENT_WET_MODEL = 2;
