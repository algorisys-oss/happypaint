import type { AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import type { ColorStop, GradientShape } from '../utils/gradient';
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
 */
export interface GradientTarget {
  /** The fill layer being edited, or null for the tool. */
  layerId: string | null;
  layerName: string;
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

/** Reactive: read inside a component or effect. */
export function gradientTarget(): GradientTarget {
  const id = activeGradientFillId();
  if (!id) {
    return {
      layerId: null,
      layerName: '',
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
    shape: p.gradShape ?? 'linear',
    stops: fillStopsToEditable(p.fillStops),
    reverse: !!p.gradReverse,
    setShape: (shape) => writeFill(id, { gradShape: shape }, true),
    setStops: (stops, commit = true) =>
      writeFill(id, { fillStops: editableToFillStops(stops, currentHex(), backgroundHex()) }, commit),
    toggleReverse: () => writeFill(id, { gradReverse: !p.gradReverse }, true),
  };
}
