import type { AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import type { GradientStop, PathSpec } from '../engine/stroke/bezier-path';
import { withFillKind } from '../engine/vector/gradient';
import { resolveStops, reverseStops, type ColorStop, type GradientShape } from '../utils/gradient';
import { beginPathEdit, commitPathEdit, previewPathObject } from './document-store';
import { liveVectorSelection } from './vector-selection-store';
import { editableToFillStops, fillStopsToEditable } from '../utils/gradient-fill';
import { backgroundHex, currentHex } from './color-store';
import { commitAdjustmentParams, documentState, findLayerMeta, previewAdjustmentParams } from './document-store';
import { gradientState, setGradientShape, setGradientStops } from './gradient-store';
import { toggleGradientReverse, toolState } from './tool-store';

/**
 * The gradient "in play" (v0.188.0): what the Colour panel's Gradient section
 * and the toolbar's shape / Reverse controls edit.
 *
 * When the active layer is a Gradient fill layer, that layer — Photoshop's
 * rule: with a live gradient selected, the gradient controls edit it. Otherwise
 * the Gradient tool's own shape and stops (gradient-store), which the next drag
 * paints with.
 *
 * A fill layer's edits go through the adjustment-layer seam: previews while a
 * stop or midpoint is dragged, one undo step per gesture on commit.
 *
 * With Select Shape and one gradient-filled shape picked, that shape's
 * gradient (v0.224.1): linear or radial only, fixed colours (like a fill
 * layer), each gesture one undo step through the path-edit seam.
 */
export interface GradientTarget {
  /** The fill layer (or vector layer, for a shape) being edited, or null for the tool. */
  layerId: string | null;
  layerName: string;
  /** What the section's heading says. */
  title: string;
  /** The shapes this target can take (a vector shape: linear and radial). */
  shapes?: readonly GradientShape[];
  shape: GradientShape;
  stops: ColorStop[];
  reverse: boolean;
  setShape(shape: GradientShape): void;
  /** `commit` false = a live preview inside a gesture (no history). */
  setStops(stops: ColorStop[], commit?: boolean): void;
  toggleReverse(): void;
}

/** The active layer's id if it is a Gradient fill layer. */
export function activeGradientFillId(): string | null {
  const id = documentState.activeLayerId;
  const m = id ? findLayerMeta(id) : null;
  return m && m.adjustmentKind === 'gradient-fill' ? id : null;
}

// Params at the start of an in-progress fill-layer gesture (the undo "before").
let gestureBefore: { id: string; params: AdjustmentParams } | null = null;

function fillParams(id: string): AdjustmentParams {
  return JSON.parse(JSON.stringify(findLayerMeta(id)?.adjustmentParams ?? {})) as AdjustmentParams;
}

function writeFill(id: string, patch: Partial<AdjustmentParams>, commit: boolean): void {
  const cur = fillParams(id);
  if (!gestureBefore || gestureBefore.id !== id) gestureBefore = { id, params: cur };
  const next = { ...cur, ...patch };
  if (commit) {
    commitAdjustmentParams(id, gestureBefore.params, next);
    gestureBefore = null;
  } else {
    previewAdjustmentParams(id, next);
  }
}

/** The one gradient-filled shape picked with Select Shape, or null. Reactive. */
export function selectedShapeGradient(): { layerId: string; index: number; spec: PathSpec } | null {
  if (toolState.tool !== 'vselect') return null;
  const id = documentState.activeLayerId;
  const paths = id ? findLayerMeta(id)?.paths : undefined;
  if (!id || !paths) return null;
  const sel = liveVectorSelection(id, paths.length);
  if (sel.length !== 1 || !paths[sel[0]].fill?.gradient) return null;
  return { layerId: id, index: sel[0], spec: paths[sel[0]] };
}

// A shape-gradient gesture in progress (previews since beginPathEdit).
let shapeGesture: { layerId: string; index: number } | null = null;

/** Write a new spec for the picked shape: a preview, or the gesture's commit. */
function writeShape(layerId: string, index: number, next: PathSpec, commit: boolean): void {
  if (!shapeGesture || shapeGesture.layerId !== layerId || shapeGesture.index !== index) {
    beginPathEdit(layerId);
    shapeGesture = { layerId, index };
  }
  previewPathObject(layerId, index, next);
  if (commit) {
    commitPathEdit(layerId, index);
    shapeGesture = null;
  }
}

/** Our stops as the editor's (always fixed colours). */
function toEditable(stops: readonly GradientStop[]): ColorStop[] {
  return stops.map((s) => {
    const c: ColorStop = { pos: s.offset, source: 'fixed', color: [s.color[0], s.color[1], s.color[2]], opacity: s.opacity };
    if (s.mid !== undefined) c.mid = s.mid;
    return c;
  });
}

/** The editor's stops as ours: Fg / Bg pinned to today's swatches, sorted. */
function fromEditable(stops: readonly ColorStop[]): GradientStop[] {
  return resolveStops(stops, currentHex(), backgroundHex())
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map((s) => {
      const g: GradientStop = { offset: s.pos, color: [s.color[0], s.color[1], s.color[2]], opacity: s.opacity };
      if (s.mid !== undefined) g.mid = s.mid;
      return g;
    });
}

/** Reactive: read inside a component or effect. */
export function gradientTarget(): GradientTarget {
  const shape = selectedShapeGradient();
  if (shape) {
    const plain = (): PathSpec => JSON.parse(JSON.stringify(shape.spec)) as PathSpec;
    const g = shape.spec.fill!.gradient!;
    const withStops = (stops: GradientStop[]): PathSpec => {
      const s = plain();
      s.fill = { ...s.fill!, color: [...stops[0].color] as [number, number, number], gradient: { ...s.fill!.gradient!, stops } };
      return s;
    };
    return {
      layerId: shape.layerId,
      layerName: findLayerMeta(shape.layerId)?.name ?? 'Vector',
      title: 'Shape gradient',
      shapes: ['linear', 'radial'],
      shape: g.kind,
      stops: toEditable(g.stops),
      reverse: false,
      setShape: (kind) => {
        if (kind !== 'linear' && kind !== 'radial') return;
        const c = g.stops[0].color;
        writeShape(shape.layerId, shape.index, withFillKind(plain(), kind, c, c), true);
      },
      setStops: (stops, commit = true) => {
        const next = fromEditable(stops);
        if (next.length) writeShape(shape.layerId, shape.index, withStops(next), commit);
      },
      toggleReverse: () => writeShape(shape.layerId, shape.index, withStops(fromEditable(reverseStops(toEditable(g.stops)))), true),
    };
  }
  const id = activeGradientFillId();
  if (!id) {
    return {
      layerId: null,
      layerName: '',
      title: 'Gradient',
      shape: gradientState.shape,
      stops: gradientState.stops,
      reverse: toolState.gradientReverse,
      setShape: setGradientShape,
      setStops: (stops, commit = true) => setGradientStops(stops, commit),
      toggleReverse: () => toggleGradientReverse(),
    };
  }
  const m = findLayerMeta(id);
  const p = m?.adjustmentParams ?? {};
  return {
    layerId: id,
    layerName: m?.name ?? 'Gradient Fill',
    title: `Gradient fill · ${m?.name ?? 'Gradient Fill'}`,
    shape: p.gradShape ?? 'linear',
    stops: fillStopsToEditable(p.fillStops),
    reverse: !!p.gradReverse,
    setShape: (shape) => writeFill(id, { gradShape: shape }, true),
    setStops: (stops, commit = true) =>
      writeFill(id, { fillStops: editableToFillStops(stops, currentHex(), backgroundHex()) }, commit),
    toggleReverse: () => writeFill(id, { gradReverse: !p.gradReverse }, true),
  };
}
