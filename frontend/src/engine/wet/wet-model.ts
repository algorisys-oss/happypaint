/**
 * The live-watercolour physics generation, stamped on each new drawing as
 * `wetModel` (kept in its own module so the gallery can import it without the
 * GL engine). 2 = paper absorbs (v0.199.0): water stays where it lands on dry
 * paper, flows on wet paper, and runs downhill on a tilted canvas.
 *
 * Every drawing paints with the current physics — there were no drawings to
 * preserve when this changed (2026-10-09). The stamp is a hook for the day a
 * physics change has to leave existing paintings alone.
 */
export const CURRENT_WET_MODEL = 2;
