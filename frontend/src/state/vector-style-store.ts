import { createStore } from 'solid-js/store';
import type { PathSpec, PathStrokeStyle, StrokeCap, StrokeJoin } from '../engine/stroke/bezier-path';
import { dashFor, type DashPreset } from '../engine/vector/vector-paths';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { snapshotBrush } from '../engine/stroke/path-brush';

/**
 * vector-style-store — how the Pen draws a new Shape path (the first step of
 * the vector port, docs/pro-vector-roadmap.md). Remembered across sessions.
 *
 * - `stroke`: 'brush' is the textured nib, as before; 'plain' is an exact
 *   vector stroke of `width`, `cap`, `join` and `dash`, crisp at any zoom.
 * - `fillFrom`: which swatch fills a closed path. Foreground (the default,
 *   as before) fills in the stroke's colour; background gives a two-colour
 *   shape — stroke in the foreground, fill in the background, as in
 *   Illustrator.
 */

export interface VectorStyle {
  stroke: 'brush' | 'plain';
  /** Plain stroke width, document px. */
  width: number;
  cap: StrokeCap;
  join: StrokeJoin;
  dash: DashPreset;
  fillFrom: 'fg' | 'bg';
}

const KEY = 'happypaint:vector-style';
export const VECTOR_WIDTH_MIN = 0.5;
export const VECTOR_WIDTH_MAX = 500;

export const DEFAULT_VECTOR_STYLE: VectorStyle = {
  stroke: 'brush',
  width: 4,
  cap: 'round',
  join: 'round',
  dash: 'solid',
  fillFrom: 'fg',
};

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  (all as readonly unknown[]).includes(v) ? (v as T) : fallback;

/** A saved style, read back; anything unknown takes the default. Pure. */
export function parseVectorStyle(raw: string | null): VectorStyle {
  const d = DEFAULT_VECTOR_STYLE;
  try {
    const o = raw ? (JSON.parse(raw) as Partial<Record<keyof VectorStyle, unknown>>) : {};
    const w = Number(o.width);
    return {
      stroke: oneOf(o.stroke, ['brush', 'plain'] as const, d.stroke),
      width: Number.isFinite(w) ? Math.min(VECTOR_WIDTH_MAX, Math.max(VECTOR_WIDTH_MIN, w)) : d.width,
      cap: oneOf(o.cap, ['butt', 'round', 'square'] as const, d.cap),
      join: oneOf(o.join, ['miter', 'round', 'bevel'] as const, d.join),
      dash: oneOf(o.dash, ['solid', 'dash', 'dot'] as const, d.dash),
      fillFrom: oneOf(o.fillFrom, ['fg', 'bg'] as const, d.fillFrom),
    };
  } catch {
    return { ...d };
  }
}

const load = (): string | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  } catch {
    return null;
  }
};

const [state, setState] = createStore<VectorStyle>(parseVectorStyle(load()));
export const vectorStyle = state;

/** Something the bar's edits also apply to — the Select Shape tool's
 *  selection. Called after the style changed, with the new style. */
let editor: ((style: VectorStyle, patch: Partial<VectorStyle>) => void) | null = null;
export function registerStyleEditor(fn: ((style: VectorStyle, patch: Partial<VectorStyle>) => void) | null): void {
  editor = fn;
}

function store(next: VectorStyle): void {
  setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* non-fatal */
  }
}

/** A change made in the bar: the style for new shapes, and (through the
 *  registered editor) the selected shapes too. */
export function setVectorStyle(patch: Partial<VectorStyle>): void {
  store(parseVectorStyle(JSON.stringify({ ...state, ...patch }))); // validate + clamp
  editor?.(state, patch);
}

/** Show a selected object's style in the bar without applying it anywhere. */
export function loadVectorStyle(patch: Partial<VectorStyle>): void {
  store(parseVectorStyle(JSON.stringify({ ...state, ...patch })));
}

/**
 * The stroke a new Shape path gets. `brush` is what the Pen made before
 * (a snapshot of the current brush); `plain` adds the vector style.
 */
export function strokeForNewPath(
  style: VectorStyle,
  brush: { brushId: string; size: number; opacity: number; seed: number; settings?: BrushSettings },
  color: [number, number, number],
): PathStrokeStyle {
  if (style.stroke === 'brush') {
    // A copy of the brush as it is now (R5, engine/stroke/path-brush.ts): the
    // path redraws with it whatever happens to the library or the presets.
    const own = brush.settings ? { brush: snapshotBrush(brush.settings) } : {};
    return { brushId: brush.brushId, size: brush.size, color, opacity: brush.opacity, seed: brush.seed, ...own };
  }
  const dash = dashFor(style.dash, style.width);
  return {
    kind: 'plain',
    brushId: brush.brushId,
    size: style.width,
    color,
    opacity: brush.opacity,
    cap: style.cap,
    join: style.join,
    ...(dash ? { dash } : {}),
  };
}

export function resetVectorStyleForTests(): void {
  setState({ ...DEFAULT_VECTOR_STYLE });
}

/**
 * The fill a new closed shape gets, or none: the Pen's and Shape tool's Fill
 * toggle, in the foreground or background swatch (`fillFrom`).
 */
export function fillForNewPath(
  style: VectorStyle,
  on: boolean,
  fg: [number, number, number],
  bg: [number, number, number],
  opacity: number,
): { color: [number, number, number]; opacity: number } | undefined {
  return on ? { color: style.fillFrom === 'bg' ? bg : fg, opacity } : undefined;
}

// ── Editing selected objects (the Select Shape tool) ──

/** The dash preset nearest a stored dash pattern (for showing it in the bar). */
export function dashPresetOf(dash: readonly number[] | undefined, width: number): DashPreset {
  if (!dash || dash.length < 2 || !dash.some((d) => d > 0)) return 'solid';
  return dash[0] >= Math.max(0.5, width) * 2 ? 'dash' : 'dot';
}

/** What the bar shows for a selected object: its stroke kind and settings. */
export function styleFromSpec(spec: PathSpec): Partial<VectorStyle> {
  const s = spec.stroke;
  if (!s) return {};
  if (s.kind !== 'plain') return { stroke: 'brush' };
  return {
    stroke: 'plain',
    width: s.size,
    cap: s.cap ?? 'round',
    join: s.join ?? 'round',
    dash: dashPresetOf(s.dash, s.size),
  };
}

/**
 * A selected object restyled from the bar: the stroke takes the bar's kind and
 * (for plain) width, ends, corners and dashes; its colour, opacity and brush
 * are kept. An object with no stroke gets none. Fill and colours change only
 * through `recolorSpec`. Pure.
 */
export function restyleSpec(spec: PathSpec, style: VectorStyle): PathSpec {
  const s = spec.stroke;
  if (!s) return spec;
  if (style.stroke === 'brush') {
    const { kind: _k, cap: _c, join: _j, miterLimit: _m, dash: _d, ...rest } = s;
    void _k; void _c; void _j; void _m; void _d;
    return { ...spec, stroke: { ...rest, seed: s.seed ?? Math.floor(Math.random() * 0x7fffffff) } };
  }
  const dash = dashFor(style.dash, style.width);
  const { dash: _old, ...keep } = s;
  void _old;
  return {
    ...spec,
    stroke: { ...keep, kind: 'plain', size: style.width, cap: style.cap, join: style.join, ...(dash ? { dash } : {}) },
  };
}

/**
 * Recolour a selected object: the stroke in `stroke`, the fill (if `fill` is
 * set) in `fill`; `fill: null` removes the fill, `undefined` leaves it alone.
 * Opacities are kept; a new fill takes the stroke's opacity, or 1.
 */
export function recolorSpec(
  spec: PathSpec,
  stroke: [number, number, number] | undefined,
  fill: [number, number, number] | null | undefined,
): PathSpec {
  const out: PathSpec = { ...spec };
  // A new colour ends a global-swatch link (the fill is rebuilt without one).
  if (stroke && spec.stroke) {
    const { swatch: _unlinked, ...rest } = spec.stroke;
    out.stroke = { ...rest, color: [...stroke] as [number, number, number] };
  }
  if (fill === null) delete out.fill;
  else if (fill) out.fill = { color: [...fill] as [number, number, number], opacity: spec.fill?.opacity ?? spec.stroke?.opacity ?? 1 };
  return out;
}
