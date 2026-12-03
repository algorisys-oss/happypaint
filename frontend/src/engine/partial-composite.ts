/**
 * partial-composite — re-compositing only what a stroke changed.
 *
 * The compositor builds the whole document into a document-sized "stage" and
 * then presents it through the viewport. While a stroke is in progress that
 * meant every frame redrew the full document: on a 3840×2160 16-bit float
 * drawing, a copy of the cached layers below plus two full passes for the
 * painted layer, ~0.4 GB of GPU traffic per frame however small the dab or
 * the visible area (artist round 42, 2026-11-30: lag that came and went while
 * painting). Krita and Photoshop only ever recomposite the dirty area.
 *
 * During a stroke the only thing that changes is the stroke texture, inside
 * the stroke's bounds. So the stage outside those bounds is still exactly the
 * previous frame's picture, and a scissor test can confine every pass —
 * draws, clears and framebuffer blits alike — to the bounds.
 *
 * That is only exact when every pass is pixel-local: the output at a pixel
 * reads its inputs at that pixel only. Blurs, distortions, layer styles and
 * smart filters read neighbours (and some run several passes through scratch
 * textures that would hold stale pixels outside the scissor), so a document
 * with any of them visible keeps the full composite.
 */
import { activeEffects, hasActiveStyles, type LayerStyles } from './styles/layer-styles';
import { activeFilters, isGroup, type LayerNode } from './layer';
import type { AdjustmentKind, AdjustmentParams } from './adjustments/adjustment-renderer';
import type { Rect } from './history/history';

/** Adjustment kinds whose output at a pixel depends only on the input there. */
const LOCAL_ADJUSTMENTS: ReadonlySet<AdjustmentKind> = new Set<AdjustmentKind>([
  'brightness-contrast', 'hue-saturation', 'black-white', 'invert', 'threshold', 'posterize',
  'levels', 'curves', 'color-balance', 'gradient-map', 'color-to-alpha', 'replace-color',
  'selective-color', 'exposure', 'vibrance', 'photo-filter', 'channel-mixer',
  'cmyk-selective-color', 'color-lookup', 'solid-fill', 'gradient-fill',
]);

/**
 * Can a frame of a stroke on `strokeLayerId` be composited inside a scissor
 * without changing a single pixel? True when no visible node reads
 * neighbouring pixels.
 */
export function treeIsPixelLocal(nodes: LayerNode[], strokeLayerId: string, maskTarget: boolean): boolean {
  for (const n of nodes) {
    if (!n.visible) continue;
    if (hasActiveStyles(n.styles)) return false;
    if (isGroup(n)) {
      if (!treeIsPixelLocal(n.children, strokeLayerId, maskTarget)) return false;
      continue;
    }
    if (n.adjustmentKind && !LOCAL_ADJUSTMENTS.has(n.adjustmentKind)) return false;
    if (activeFilters(n).length > 0) return false;
    // The mask being painted is blurred for display every frame.
    if (maskTarget && n.id === strokeLayerId && (n.maskFeather ?? 0) > 0) return false;
  }
  return true;
}

/**
 * How far (doc px) the pixels a frame recomputes can read from (v0.215.9):
 * 0 for a pixel-local stack, Infinity when unbounded. Summed down the stack,
 * since a blur over a blur reads the first one's output. Only per-frame work
 * counts: smart filters and feathered masks are cached whole (built with the
 * scissor off) and then sampled pixel for pixel, so they add nothing. A
 * partial frame composites a box grown by this much into a work target and
 * keeps only the inner box (Compositor.render).
 */
export function treeReach(nodes: LayerNode[], strokeLayerId: string, maskTarget: boolean): number {
  let reach = 0;
  for (const n of nodes) {
    if (!n.visible) continue;
    if (isGroup(n)) {
      if (hasActiveStyles(n.styles)) return Infinity; // built from the group's own per-frame composite
      reach += treeReach(n.children, strokeLayerId, maskTarget);
      continue;
    }
    if (hasActiveStyles(n.styles)) reach += stylesReach(n.styles);
    if (n.adjustmentKind && !LOCAL_ADJUSTMENTS.has(n.adjustmentKind)) reach += adjustmentReach(n.adjustmentKind, n.adjustmentParams);
    if (maskTarget && n.id === strokeLayerId && (n.maskFeather ?? 0) > 0) return Infinity;
    if (reach === Infinity) return Infinity;
  }
  return reach;
}

/** Reach of a spatial adjustment kind (its shader footprint, both passes). */
function adjustmentReach(kind: AdjustmentKind, params: AdjustmentParams | undefined): number {
  const p = params ?? {};
  switch (kind) {
    case 'gaussian-blur':
      return 2 * Math.max(1, p.radius ?? 0) + 4; // horizontal then vertical, ±radius each
    case 'motion-blur':
      return Math.max(1, p.distance ?? 0) + 4;
    case 'sharpen':
      return 10; // a fixed radius-2 blur, two passes
    default:
      return Infinity;
  }
}

/** Reach of a paint layer's styles: its largest effect's extent. */
function stylesReach(styles: LayerStyles | undefined): number {
  let r = 0;
  for (const e of activeEffects(styles)) {
    const x = e as { distance?: number; size?: number };
    r = Math.max(r, (x.distance ?? 0) + (x.size ?? 0));
  }
  return r + 4;
}

/**
 * The scissor box for a doc-space damage rect: padded by `pad` doc px (so
 * bilinear sampling at the edge reads fresh pixels), scaled to the render
 * resolution (`ss` = supersample) and clamped to it. Null when empty.
 */
export function scissorRect(damage: Rect, ss: number, size: { width: number; height: number }, pad: number): Rect | null {
  const x0 = Math.max(0, Math.floor((damage.x - pad) * ss));
  const y0 = Math.max(0, Math.floor((damage.y - pad) * ss));
  const x1 = Math.min(size.width, Math.ceil((damage.x + damage.width + pad) * ss));
  const y1 = Math.min(size.height, Math.ceil((damage.y + damage.height + pad) * ss));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Does any visible layer shade with the view rotation (metallic glint)? */
export function treeUsesViewRotation(nodes: LayerNode[]): boolean {
  for (const n of nodes) {
    if (!n.visible) continue;
    if (isGroup(n) ? treeUsesViewRotation(n.children) : (n.metallic ?? 0) > 0) return true;
  }
  return false;
}

/**
 * The stage's pixel size at render factor `ss`: above 1 a supersample (crisp
 * text zoomed in), below 1 a level of detail (zoomed out, v0.215.3). Rounded
 * up, so a factor below 1 never drops a column or row of the document.
 */
export function stageSize(doc: { width: number; height: number }, ss: number): { width: number; height: number } {
  if (ss === 1) return { width: doc.width, height: doc.height };
  return { width: Math.max(1, Math.ceil(doc.width * ss)), height: Math.max(1, Math.ceil(doc.height * ss)) };
}

/**
 * Level of detail for a zoomed-out view: the smallest of 1, ½ and ¼ that still
 * gives the stage at least one pixel per device pixel on screen (`scale` =
 * zoom, `dpr` = device pixels per CSS px). The present then minifies the stage
 * by at most 2×, so nothing the screen can show is lost, while compositing
 * touches 4× (½) or 16× (¼) fewer pixels.
 */
export function lodFactor(scale: number, dpr: number): number {
  const device = scale * dpr;
  let f = 1;
  while (f > 0.25 && f / 2 >= device) f /= 2;
  return f;
}

/**
 * May this tree composite at a lower resolution and look the same, short of
 * resampling? Pixel-local (no radius in document pixels to rescale) and no
 * pattern tied to stage pixels: metallic flakes and Dissolve's noise are.
 */
export function treeAllowsLod(nodes: LayerNode[]): boolean {
  if (!treeIsPixelLocal(nodes, '', false) || treeUsesViewRotation(nodes)) return false;
  const dissolve = (ns: LayerNode[]): boolean =>
    ns.some((n) => n.visible && (n.blendMode === 'dissolve' || (isGroup(n) && dissolve(n.children))));
  return !dissolve(nodes);
}

/** What the engine knows about a frame, for the compositor's stage plan. */
export interface StageFrame {
  /** Doc-space area on screen; null when unknown (composite it all). */
  visible: Rect | null;
  /** Nothing has changed since the last stage composite except, at most, the
   *  live brush stroke's pixels inside `damage`. */
  unchanged: boolean;
  /** Area the live brush stroke has touched this stroke, or null. */
  damage: Rect | null;
}

/** How render() brings the stage up to date for one frame. */
export type StagePlan =
  | { kind: 'reuse' }
  | { kind: 'full' }
  /** Composite inside `box` (render px). `valid` (doc px) is where the stage
   *  is current afterwards; null keeps the area it already had. */
  | { kind: 'box'; box: Rect; valid: Rect | null; work?: Rect };

/**
 * Plan a frame's stage composite (v0.215.2). The stage only has to be current
 * where the screen shows it, so a change re-composites the visible area, a
 * pan or zoom inside the area already composited costs nothing, and a stroke
 * re-composites its own damage. `same`: nothing but the stroke's pixels
 * changed since the stage was composited. `valid`: where it is current.
 * `visible`: the doc-space area on screen (null = unknown, take it all).
 * `local`: every visible pass is pixel-local (treeIsPixelLocal).
 */
export function planStage(p: {
  enabled: boolean;
  same: boolean;
  valid: Rect | null;
  visible: Rect | null;
  damage: Rect | null;
  /** treeReach: 0 = pixel-local, Infinity = unbounded. */
  reach: number;
  doc: { width: number; height: number };
  ss: number;
  pad: number;
}): StagePlan {
  const why = (w: string) => { partialComposite.lastPlan = w; };
  if (!p.enabled) { why('full: off'); return { kind: 'full' }; }
  const render = { width: p.doc.width * p.ss, height: p.doc.height * p.ss };
  const need = p.visible ? scissorRect(p.visible, 1, p.doc, p.pad) : { x: 0, y: 0, ...p.doc };
  if (!need) { why('nothing on screen'); return { kind: p.same ? 'reuse' : 'full' }; }
  const covered = p.same && p.valid && contains(p.valid, need);
  if (covered && !p.damage) { why('reuse'); return { kind: 'reuse' }; }
  // Neighbour-reading passes: bounded only at the document's own resolution.
  if (p.reach === Infinity || (p.reach > 0 && p.ss !== 1)) {
    partialComposite.lastPlan = p.reach === Infinity ? 'full: unbounded reach' : 'full: reach at ss≠1';
    return { kind: 'full' };
  }
  const grow = (box: Rect): Rect | undefined => (p.reach > 0 ? scissorRect(box, 1, render, p.reach) ?? undefined : undefined);
  const plan = (box: Rect, valid: Rect | null): StagePlan => {
    const work = grow(box);
    // A work box over most of the canvas saves little: composite it all.
    if (work && work.width * work.height > 0.6 * render.width * render.height) {
      partialComposite.lastPlan = 'full: work box too large';
      return { kind: 'full' };
    }
    partialComposite.lastPlan = work ? 'box+work' : 'box';
    return work ? { kind: 'box', box, valid, work } : { kind: 'box', box, valid };
  };
  if (covered) {
    // A neighbour-reading pass spreads the stroke's change outward by its
    // reach: the stage changes over the damage grown by it (and computing that
    // needs inputs grown by it again: the work box).
    const box = scissorRect(p.damage!, p.ss, render, p.pad + p.reach);
    return box ? plan(box, null) : { kind: 'reuse' };
  }
  if (need.width >= p.doc.width && need.height >= p.doc.height) { why(`full: whole document visible (same=${p.same})`); return { kind: 'full' }; }
  return plan(scissorRect(need, p.ss, render, 0)!, need);
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * Off switch and counters, for the browser regression test (which compares a
 * partial frame against a full one) and for diagnosing a report in the field
 * (`(await import('/src/engine/partial-composite.ts')).partialComposite`).
 */
export const partialComposite = {
  enabled: true,
  /** Zoomed in: composite only the visible rect at screen resolution, for
   *  trees that qualify (Compositor.regionEligible; v0.229.0). 'force' also
   *  without a sharp object layer (tests compare the two stages with it). */
  regionStage: true as boolean | 'force',
  /** Composite at a lower resolution when zoomed out (lodFactor). Separate
   *  from `enabled`, so a full composite can be compared at the same factor. */
  lod: true,
  /** The stage's render factor last frame: >1 supersample, <1 level of detail. */
  factor: 1,
  /** Stage composites confined to a box (stroke damage or the visible area). */
  partial: 0,
  /** Frames that presented the stage without compositing at all. */
  reused: 0,
  /** Stage composites of the whole document. */
  full: 0,
  /** Why the last planned frame was what it was (diagnostics). */
  lastPlan: '',
  /** Why the last frame did not count as unchanged (diagnostics). */
  lastSame: '',
};
