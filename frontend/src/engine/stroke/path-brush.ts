/**
 * path-brush — which brush a path's stroke draws with (R5, v0.241.26).
 *
 * A brush-stroked path used to keep only its brush's id, and was redrawn by
 * looking that id up among the built-in presets each time its layer changed.
 * A library or imported brush was not found there (the path redrew with the
 * first preset), changes made to a brush before drawing were lost, and a
 * built-in preset changed by an update changed every path drawn with it. So a
 * path now keeps a copy of the brush it was drawn with (`stroke.brush`), and
 * that copy is what it redraws with. `brushId` stays, as a label.
 *
 * Paths saved before carry no copy; on opening they are frozen to the brush
 * they were actually drawn with — what the old lookup gave (the engine
 * passes `getPreset`, first preset included), so the drawing keeps its look
 * (CLAUDE.md: an update never changes how an existing drawing looks). A
 * resolver returning null leaves that path as it was.
 *
 * The custom tips and grains such a copy names are stored with the drawing
 * (`customAssetIds`, storage `brushAssets`), so it redraws the same anywhere.
 */
import type { BrushSettings } from '../brush/brush-presets';
import type { PathSpec, PathStrokeStyle } from './bezier-path';

/** A brush by id: library brushes and built-in presets; null when unknown. */
export type BrushResolver = (id: string) => BrushSettings | null;

/** A brush's settings as a path keeps them: a plain copy, without its library identity. */
export function snapshotBrush(brush: BrushSettings): BrushSettings {
  const { id: _id, category: _category, tip: _tip, ...settings } = brush as BrushSettings & { id?: unknown; category?: unknown; tip?: unknown };
  void _id;
  void _category;
  void _tip;
  return structuredClone(settings) as BrushSettings;
}

/** The brush a brush-kind stroke draws with: its own copy, else what its id resolves to, else `fallback`. */
export function strokeBrush(stroke: PathStrokeStyle, resolve: BrushResolver, fallback: BrushSettings): BrushSettings {
  return stroke.brush ?? resolve(stroke.brushId) ?? fallback;
}

/** True for a stroke drawn through the brush engine (not a plain stroke). */
const isBrushStroke = (s: PathStrokeStyle | undefined): s is PathStrokeStyle => !!s && s.kind !== 'plain';

/**
 * `spec` with its stroke's brush frozen to what its id resolves to now, or
 * null when there is nothing to do (no brush stroke, a copy already, or an id
 * that resolves to nothing here).
 */
export function freezeStroke(spec: PathSpec, resolve: BrushResolver): PathSpec | null {
  const s = spec.stroke;
  if (!isBrushStroke(s) || s.brush) return null;
  const found = resolve(s.brushId);
  if (!found) return null;
  return { ...spec, stroke: { ...s, brush: snapshotBrush(found) } };
}

/**
 * The custom tips and grains the strokes of `specs` draw with — the ones the
 * drawing must carry. `builtinTip` / `builtinGrain` say which ids the app
 * itself provides.
 */
export function customAssetIds(
  specs: Iterable<PathSpec>,
  builtinTip: (id: string) => boolean,
  builtinGrain: (id: string) => boolean,
): { tips: Set<string>; grains: Set<string> } {
  const tips = new Set<string>();
  const grains = new Set<string>();
  for (const spec of specs) {
    const s = spec.stroke;
    if (!isBrushStroke(s) || !s.brush) continue;
    if (s.brush.tipId && !builtinTip(s.brush.tipId)) tips.add(s.brush.tipId);
    const g = s.brush.grain?.id;
    if (g && !builtinGrain(g)) grains.add(g);
  }
  return { tips, grains };
}
