/**
 * guide-lines — the geometry behind user-placed guides, ruler ticks and the
 * measure readout. Pure: no store, no DOM, no canvas.
 *
 * A guide is **a point plus an angle**, not `{ axis: 'h' | 'v', pos }`. Free
 * angles cost nothing here — the overlay draws a line either way and snapping
 * takes a direction either way — and an axis-locked model could never be
 * widened later without a migration of every saved document.
 *
 * Everything is in **document space**, because that is the only space a guide
 * can honestly live in: the canvas rotates, so a guide pinned to a screen axis
 * would drift off the artwork the moment you turn the canvas.
 *
 * See `docs/rulers-guides-spec.md`.
 */

export interface GuideLine {
  id: string;
  /** A point the line passes through, in doc px. */
  x: number;
  y: number;
  /** Direction in radians. 0 = horizontal, π/2 = vertical. */
  angle: number;
  /** Locked guides are drawn but cannot be grabbed or moved. */
  locked?: boolean;
}

export type GuideUnits = 'px' | 'pt' | 'mm' | 'cm' | 'in';

/** Every unit, in the order the Units menu lists them (mm and pt: v0.252.0). */
export const GUIDE_UNITS: readonly GuideUnits[] = ['px', 'pt', 'mm', 'cm', 'in'];

/** Spoken name of a unit, for labels a screen reader reads ("W, in pixels"). */
export const UNIT_SPOKEN: Record<GuideUnits, string> = {
  px: 'pixels',
  pt: 'points',
  mm: 'millimetres',
  cm: 'centimetres',
  in: 'inches',
};

export interface Pt {
  x: number;
  y: number;
}

/** Grab radius for a guide, in **screen** px (divided by scale at the call site
 *  so the target stays the same size on screen at any zoom). */
export const GUIDE_HIT_PX = 7;

export function makeGuide(x: number, y: number, angle: number): GuideLine {
  return { id: crypto.randomUUID(), x, y, angle: normalizeGuideAngle(angle) };
}

/**
 * A guide after the canvas is reframed: `x' = x·sx + dx`, `y' = y·sy + dy`
 * (Canvas Size / Crop shift, Image Size scales). Under a non-uniform scale the
 * direction stretches too, so a diagonal guide stays on the same artwork.
 */
export function reframeGuide(g: GuideLine, sx: number, sy: number, dx: number, dy: number): GuideLine {
  const d = guideDirection(g.angle);
  const angle = sx === sy ? g.angle : normalizeGuideAngle(Math.atan2(d.y * sy, d.x * sx));
  return { ...g, x: g.x * sx + dx, y: g.y * sy + dy, angle };
}

/** Unit vector along the guide. */
export function guideDirection(angle: number): Pt {
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/**
 * Signed perpendicular distance from `p` to the guide's (infinite) line, doc px.
 * Sign is the side of the line, which callers can ignore — `Math.abs` is the
 * distance. Uses the 2D cross product, so it needs no division.
 */
export function guideSignedDistance(g: GuideLine, p: Pt): number {
  const d = guideDirection(g.angle);
  return d.x * (p.y - g.y) - d.y * (p.x - g.x);
}

/** Perpendicular foot of `p` on the guide. */
export function projectOntoGuide(g: GuideLine, p: Pt): Pt {
  const d = guideDirection(g.angle);
  const t = (p.x - g.x) * d.x + (p.y - g.y) * d.y;
  return { x: g.x + d.x * t, y: g.y + d.y * t };
}

/**
 * The guide nearest `p` within `tol` doc px, or null. Locked guides are skipped
 * — they are meant to be un-grabbable, and letting them win the hit-test would
 * make a nearby free guide unreachable.
 */
export function nearestGuide(lines: readonly GuideLine[], p: Pt, tol: number): GuideLine | null {
  let best: GuideLine | null = null;
  let bestD = tol;
  for (const g of lines) {
    if (g.locked) continue;
    const d = Math.abs(guideSignedDistance(g, p));
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

/**
 * Does the guide's infinite line cross the document rectangle at all?
 *
 * This is the delete test: dragging a guide clear of the canvas throws it away,
 * the way every app with rulers behaves. Evaluating the line's side function at
 * the four corners answers it without computing any intersection — if all four
 * corners are strictly on one side, the line misses the rect.
 */
export function guideIntersectsDoc(g: GuideLine, width: number, height: number): boolean {
  const corners: Pt[] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];
  let pos = false;
  let neg = false;
  for (const c of corners) {
    const s = guideSignedDistance(g, c);
    if (s > 0) pos = true;
    else if (s < 0) neg = true;
    else return true; // a corner exactly on the line counts as crossing
  }
  return pos && neg;
}

/**
 * Snap candidates for a stroke: one unit direction per guide.
 *
 * This is the *direction* half of guide snapping (the stroke runs parallel to
 * the guide); `snapPointToGuides` is the *position* half (the stroke's origin
 * is pulled onto the guide). `armSnap` in paint-canvas already does both for
 * the grid, so guides plug into the same two places.
 */
export function guideSnapCandidates(lines: readonly GuideLine[]): { dx: number; dy: number }[] {
  return lines.map((g) => {
    const d = guideDirection(g.angle);
    return { dx: d.x, dy: d.y };
  });
}

/** Pull `p` onto the nearest guide within `tol` doc px; unchanged if none. */
export function snapPointToGuides(lines: readonly GuideLine[], p: Pt, tol: number): Pt {
  let best: GuideLine | null = null;
  let bestD = tol;
  for (const g of lines) {
    const d = Math.abs(guideSignedDistance(g, p));
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return best ? projectOntoGuide(best, p) : p;
}

// ── Units ──────────────────────────────────────────────────────────────────

/** Document px per display unit. */
export function unitSize(units: GuideUnits, dpi: number): number {
  const d = dpi > 0 ? dpi : 300;
  if (units === 'cm') return d / 2.54;
  if (units === 'mm') return d / 25.4;
  if (units === 'in') return d;
  if (units === 'pt') return d / 72; // 1 pt = 1/72 in
  return 1;
}

/** Field units per one of `name` (a typed suffix: px, pt, mm, cm, in, "),
 *  for a field shown in `field` units; null for a name that is no unit. */
export function unitFactor(name: string, field: GuideUnits, dpi: number): number | null {
  const n = name === '"' || name === 'inch' || name === 'inches' ? 'in' : name;
  if (!(GUIDE_UNITS as readonly string[]).includes(n)) return null;
  return unitSize(n as GuideUnits, dpi) / unitSize(field, dpi);
}

/** Decimals a value in `units` is shown with. */
export function unitDecimals(units: GuideUnits): number {
  return units === 'px' ? 0 : units === 'mm' || units === 'pt' ? 1 : 2;
}

/** Format a doc-px length in the chosen units, with a sensible precision. */
export function formatLength(px: number, units: GuideUnits, dpi: number): string {
  const v = px / unitSize(units, dpi);
  if (units === 'px') return `${Math.round(v)} px`;
  return `${v.toFixed(unitDecimals(units))} ${units}`;
}

/**
 * Measurement between two doc points: length in the chosen units, and angle in
 * degrees. Angle is **counter-clockwise positive with 0° pointing right**, the
 * convention every art app reports, which means negating the raw atan2 — doc y
 * grows downward, so a drag up the screen is a negative dy.
 */
export function measureBetween(
  a: Pt,
  b: Pt,
  units: GuideUnits,
  dpi: number,
): { length: string; lengthPx: number; angleDeg: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthPx = Math.hypot(dx, dy);
  // -0 reads as "-0.0°" once rounded; normalise it away.
  const angleDeg = (-Math.atan2(dy, dx) * 180) / Math.PI || 0;
  return { length: formatLength(lengthPx, units, dpi), lengthPx, angleDeg };
}

// ── Ruler ticks ────────────────────────────────────────────────────────────

export interface RulerTick {
  /** Position along the document edge, in doc px. */
  pos: number;
  major: boolean;
  /** Present on majors only. */
  label?: string;
}

/** Target on-screen spacing between labelled ticks, CSS px. */
const MAJOR_TARGET_PX = 80;

/** Round `v` up to the next 1 / 2 / 5 × 10ⁿ — the tick steps rulers have always
 *  used, because they are the ones you can subdivide and read at a glance. */
export function niceStep(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const exp = Math.floor(Math.log10(v));
  const pow = Math.pow(10, exp);
  const m = v / pow;
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return nice * pow;
}

/**
 * Tick spacing for the current zoom, in **doc px**.
 *
 * The step is chosen in display units and converted back, so a cm ruler steps
 * in whole centimetres rather than in whatever px value happens to be near.
 */
export function tickSteps(
  scale: number,
  units: GuideUnits,
  dpi: number,
): { minor: number; major: number } {
  const u = unitSize(units, dpi);
  const s = scale > 0 ? scale : 1;
  const rawUnits = MAJOR_TARGET_PX / (s * u);
  const major = niceStep(rawUnits) * u;
  return { minor: major / 5, major };
}

/**
 * Ticks along one document edge of `length` doc px.
 *
 * Bounded on purpose: a document zoomed far *in* would otherwise generate tens
 * of thousands of ticks per frame — the step shrinks with zoom, so 4096 px at
 * 8× wants a tick every 0.4 doc px. (Zooming *out* is self-limiting: the step
 * grows, so the list shrinks on its own.)
 *
 * Two stages, in this order: drop the minors, because subdivisions are
 * invisible at that density, and only then coarsen the majors — losing the
 * labelled ticks would leave a ruler with no numbers on it, which is worse than
 * a coarse one. At most `maxTicks + 1` entries come back; the +1 is the closing
 * tick at the far edge, which is kept so the ruler always reaches the corner.
 */
export function rulerTicks(
  length: number,
  scale: number,
  units: GuideUnits,
  dpi: number,
  maxTicks = 2000,
): RulerTick[] {
  const u = unitSize(units, dpi);
  const cap = Math.max(1, maxTicks);
  let { minor, major } = tickSteps(scale, units, dpi);
  if (length / major > cap) {
    major = niceStep(length / cap);
    minor = major;
  }
  const step = length / minor > cap ? major : minor;
  const ticks: RulerTick[] = [];
  const n = Math.floor(length / step + 1e-6);
  for (let i = 0; i <= n; i++) {
    const pos = i * step;
    const m = pos % major;
    const isMajor = m < major * 1e-6 || major - m < major * 1e-6;
    const t: RulerTick = { pos, major: isMajor };
    if (isMajor) {
      const v = pos / u;
      t.label = units === 'px' ? String(Math.round(v)) : String(Math.round(v * 100) / 100);
    }
    ticks.push(t);
  }
  return ticks;
}

/**
 * Whether the rulers sit on the view's edges (true) or hug the document's
 * (false). Artist feedback round 23: zoomed in, the document's edges are off
 * screen and the v0.171.0 rulers went with them, so placing a guide took a
 * zoom-out → place → zoom-in round trip. Unrotated, a screen axis *is* a
 * document axis, so the bars pin to the view, as in Photoshop and Krita. Once
 * the canvas is turned that stops being true and the document-attached band,
 * which turns with the artwork, is the only ruler that measures anything.
 */
export function rulersPinned(rotation: number): boolean {
  const a = Math.atan2(Math.sin(rotation), Math.cos(rotation));
  return Math.abs(a) < 1e-4;
}

/**
 * Ticks over an arbitrary doc-px span `[from, to]` — the part of an axis a
 * pinned ruler currently shows, which may run past either document edge
 * (negative coordinates included, as in Photoshop). Ticks sit on multiples of
 * the step, so they stay put while the view pans under them. Same step choice
 * and same tick cap as `rulerTicks`.
 */
export function rulerTicksSpan(
  from: number,
  to: number,
  scale: number,
  units: GuideUnits,
  dpi: number,
  maxTicks = 2000,
): RulerTick[] {
  const length = to - from;
  if (!(length >= 0) || !Number.isFinite(length)) return [];
  const u = unitSize(units, dpi);
  const cap = Math.max(1, maxTicks);
  let { minor, major } = tickSteps(scale, units, dpi);
  if (length / major > cap) {
    major = niceStep(length / cap);
    minor = major;
  }
  const step = length / minor > cap ? major : minor;
  const ticks: RulerTick[] = [];
  const first = Math.ceil(from / step - 1e-6);
  const last = Math.floor(to / step + 1e-6);
  for (let i = first; i <= last; i++) {
    const pos = i * step;
    const m = ((pos % major) + major) % major;
    const isMajor = m < major * 1e-6 || major - m < major * 1e-6;
    const t: RulerTick = { pos, major: isMajor };
    if (isMajor) {
      const v = pos / u;
      const r = units === 'px' ? Math.round(v) : Math.round(v * 100) / 100;
      t.label = String(r === 0 ? 0 : r); // -0 → "0"
    }
    ticks.push(t);
  }
  return ticks;
}

/**
 * Which pinned ruler bar, if any, a view-local screen point is on. The corner
 * square belongs to neither (same rule as the document-attached band).
 */
export function pinnedRulerBandAt(
  p: Pt,
  view: { width: number; height: number },
  thickness: number,
): 'top' | 'left' | null {
  if (p.y >= 0 && p.y <= thickness && p.x > thickness && p.x <= view.width) return 'top';
  if (p.x >= 0 && p.x <= thickness && p.y > thickness && p.y <= view.height) return 'left';
  return null;
}

// ── Angles ─────────────────────────────────────────────────────────────────

/** Default increment for snapped guide rotation, degrees. */
export const ANGLE_SNAP_DEG = 15;

/**
 * Canonical angle for a guide: `[0, π)`.
 *
 * A guide is an **undirected** line, so θ and θ+π are the same guide. Without a
 * canonical form the same line has two representations, and everything that
 * compares angles — snapping, "is this already horizontal", a saved file
 * round-tripping — has to remember to handle both. Normalising once, at the
 * store's edge, means nothing downstream does.
 */
export function normalizeGuideAngle(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const PI = Math.PI;
  let a = rad % PI;
  if (a < 0) a += PI;
  // Guard the boundary: (π - 1e-12) % π can land a hair under π and read as a
  // near-vertical guide when the user meant horizontal.
  return a >= PI - 1e-9 ? 0 : a;
}

/** Snap an angle to the nearest multiple of `stepDeg` degrees. */
export function snapGuideAngle(rad: number, stepDeg: number = ANGLE_SNAP_DEG): number {
  const step = (Math.max(1e-6, stepDeg) * Math.PI) / 180;
  return normalizeGuideAngle(Math.round(rad / step) * step);
}

/** The guide angle of the line through `a` and `b`. */
export function angleThrough(a: Pt, b: Pt): number {
  return normalizeGuideAngle(Math.atan2(b.y - a.y, b.x - a.x));
}

/** Degrees, for display. Reported the way the measure readout does — counter-
 *  clockwise positive with 0° pointing right — so the two agree on screen. */
export function guideAngleDeg(rad: number): number {
  return (-(normalizeGuideAngle(rad) * 180) / Math.PI + 180) % 180 || 0;
}
