import { createStore } from 'solid-js/store';
import type { PathSpec, PathStrokeStyle, StrokeCap, StrokeJoin } from '../engine/stroke/bezier-path';
import { dashFor, type DashPreset } from '../engine/vector/vector-paths';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { snapshotBrush } from '../engine/stroke/path-brush';
import { ARROW_HEAD_KINDS, flips, type ArrowHead, type ArrowHeadKind } from '../engine/vector/arrowheads';
import { sanitizeArt, type StrokeArt } from '../engine/vector/art-brush';
import { artPreset } from '../engine/vector/art-brush-presets';
import { drawingArtBrushes } from './art-brush-store';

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
  /** Arrowheads on open plain lines (v0.254.0): a kind or 'none'. */
  startHead: ArrowHeadKind | 'none';
  endHead: ArrowHeadKind | 'none';
  /** Head size in percent of the default (4 × the width long): what the
   *  bar's Head field shows and sets for both ends. */
  headScale: number;
  /** Each end on its own (v0.255.0, the Arrowhead options): size in
   *  percent, offset along the line in px, and turned round. */
  startScale: number;
  endScale: number;
  startOffset: number;
  endOffset: number;
  startFlip: boolean;
  endFlip: boolean;
  /** Plain strokes (v0.265.0): an art, scatter or pattern brush's id (a
   *  built-in's or the drawing's), or 'none' for a line. */
  art: string;
}

export type HeadChoice = ArrowHeadKind | 'none';
export const HEAD_CHOICES: readonly HeadChoice[] = ['none', ...ARROW_HEAD_KINDS];
export const HEAD_SCALE_PCT_MIN = 10;
export const HEAD_SCALE_PCT_MAX = 1000;
export const HEAD_OFFSET_PX_MAX = 1000;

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
  startHead: 'none',
  endHead: 'none',
  headScale: 100,
  startScale: 100,
  endScale: 100,
  startOffset: 0,
  endOffset: 0,
  startFlip: false,
  endFlip: false,
  art: 'none',
};

const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  (all as readonly unknown[]).includes(v) ? (v as T) : fallback;

/** A saved style, read back; anything unknown takes the default. Pure. */
export function parseVectorStyle(raw: string | null): VectorStyle {
  const d = DEFAULT_VECTOR_STYLE;
  try {
    const o = raw ? (JSON.parse(raw) as Partial<Record<keyof VectorStyle, unknown>>) : {};
    const w = Number(o.width);
    const hs = Number(o.headScale);
    const pct = (v: unknown, fallback: number) => {
      const n = Number(v);
      return v !== undefined && v !== null && Number.isFinite(n) ? Math.min(HEAD_SCALE_PCT_MAX, Math.max(HEAD_SCALE_PCT_MIN, n)) : fallback;
    };
    const px = (v: unknown) => {
      const n = Number(v);
      return v !== undefined && v !== null && Number.isFinite(n) ? Math.min(HEAD_OFFSET_PX_MAX, Math.max(-HEAD_OFFSET_PX_MAX, n)) : 0;
    };
    const both = Number.isFinite(hs) ? Math.min(HEAD_SCALE_PCT_MAX, Math.max(HEAD_SCALE_PCT_MIN, hs)) : d.headScale;
    return {
      stroke: oneOf(o.stroke, ['brush', 'plain'] as const, d.stroke),
      width: Number.isFinite(w) ? Math.min(VECTOR_WIDTH_MAX, Math.max(VECTOR_WIDTH_MIN, w)) : d.width,
      cap: oneOf(o.cap, ['butt', 'round', 'square'] as const, d.cap),
      join: oneOf(o.join, ['miter', 'round', 'bevel'] as const, d.join),
      dash: oneOf(o.dash, ['solid', 'dash', 'dot'] as const, d.dash),
      fillFrom: oneOf(o.fillFrom, ['fg', 'bg'] as const, d.fillFrom),
      startHead: oneOf(o.startHead, HEAD_CHOICES, d.startHead),
      endHead: oneOf(o.endHead, HEAD_CHOICES, d.endHead),
      headScale: both,
      // A style saved before v0.255.0 has one size for both ends.
      startScale: pct(o.startScale, both),
      endScale: pct(o.endScale, both),
      startOffset: px(o.startOffset),
      endOffset: px(o.endOffset),
      startFlip: o.startFlip === true,
      endFlip: o.endFlip === true,
      art: typeof o.art === 'string' && o.art && o.art.length <= 64 ? o.art : 'none',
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
  store(parseVectorStyle(JSON.stringify({ ...state, ...expandPatch(patch) }))); // validate + clamp
  editor?.(state, patch);
}

/** Show a selected object's style in the bar without applying it anywhere. */
export function loadVectorStyle(patch: Partial<VectorStyle>): void {
  store(parseVectorStyle(JSON.stringify({ ...state, ...expandPatch(patch) })));
}

/** The bar's Head size sets both ends; an end's own size sets what the Head
 *  field shows (the end's, or the start's while there is no end head). */
function expandPatch(patch: Partial<VectorStyle>): Partial<VectorStyle> {
  const out = { ...patch };
  if (patch.headScale !== undefined) {
    if (patch.startScale === undefined) out.startScale = patch.headScale;
    if (patch.endScale === undefined) out.endScale = patch.headScale;
  } else if (patch.startScale !== undefined || patch.endScale !== undefined || patch.endHead !== undefined) {
    const endHead = patch.endHead ?? state.endHead;
    out.headScale = endHead !== 'none' ? (patch.endScale ?? state.endScale) : (patch.startScale ?? state.startScale);
  }
  return out;
}

/** The brush with this id: a built-in's or the drawing's (a copy), or null. */
export function resolveArt(id: string): StrokeArt | null {
  if (!id || id === 'none') return null;
  const own = artPreset(id) ?? drawingArtBrushes().find((b) => b.id === id);
  return own ? sanitizeArt(JSON.parse(JSON.stringify(own))) : null;
}

/** Brush options edited on the selected shapes (v0.265.0): the stroke bar's
 *  Brush options call this; paint-canvas applies it to the selection. */
let artEditor: ((patch: Partial<StrokeArt>) => void) | null = null;
export function registerArtEditor(fn: ((patch: Partial<StrokeArt>) => void) | null): void {
  artEditor = fn;
}
export function editSelectedArt(patch: Partial<StrokeArt>): void {
  artEditor?.(patch);
}

/** A stroke's brush with options changed, cleaned (the art itself stays). */
export function withArtOptions(art: StrokeArt, patch: Partial<StrokeArt>): StrokeArt {
  const { shapes: _s, w: _w, h: _h, id: _i, kind: _k, ...opts } = patch;
  void _s; void _w; void _h; void _i; void _k;
  const merged: Record<string, unknown> = { ...art, ...opts };
  for (const k of Object.keys(opts)) if ((opts as Record<string, unknown>)[k] === undefined) delete merged[k];
  return sanitizeArt(merged) ?? art;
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
  // An art, scatter or pattern brush (v0.265.0): the stroke keeps its own
  // copy, and a seed for the scatter's randomness.
  const art = resolveArt(style.art);
  return {
    kind: 'plain',
    brushId: brush.brushId,
    size: style.width,
    color,
    opacity: brush.opacity,
    cap: style.cap,
    join: style.join,
    ...(dash ? { dash } : {}),
    ...headsFromStyle(style),
    ...(art ? { art, seed: brush.seed } : {}),
  };
}

/** The stroke's arrowhead fields for the bar's choice (none: no fields). */
export function headsFromStyle(style: VectorStyle): { startHead?: ArrowHead; endHead?: ArrowHead } {
  // Defaults are left out, so a plain head stays `{ kind }` as before.
  const head = (k: HeadChoice, pct: number, offset: number, flip: boolean): ArrowHead | undefined => {
    if (k === 'none') return undefined;
    const h: ArrowHead = { kind: k };
    if (pct !== 100) h.scale = pct / 100;
    if (offset !== 0) h.offset = offset;
    if (flip && flips(k)) h.flip = true;
    return h;
  };
  const out: { startHead?: ArrowHead; endHead?: ArrowHead } = {};
  const a = head(style.startHead, style.startScale, style.startOffset, style.startFlip);
  const b = head(style.endHead, style.endScale, style.endOffset, style.endFlip);
  if (a) out.startHead = a;
  if (b) out.endHead = b;
  return out;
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
    startHead: s.startHead?.kind ?? 'none',
    endHead: s.endHead?.kind ?? 'none',
    headScale: Math.round(((s.endHead ?? s.startHead)?.scale ?? 1) * 100),
    startScale: Math.round((s.startHead?.scale ?? 1) * 100),
    endScale: Math.round((s.endHead?.scale ?? 1) * 100),
    startOffset: s.startHead?.offset ?? 0,
    endOffset: s.endHead?.offset ?? 0,
    startFlip: !!s.startHead?.flip,
    endFlip: !!s.endHead?.flip,
    art: s.art?.id ?? 'none',
  };
}

/**
 * A selected object restyled from the bar: the stroke takes the bar's kind and
 * (for plain) width, ends, corners and dashes; its colour, opacity and brush
 * are kept. An object with no stroke gets none. Fill and colours change only
 * through `recolorSpec`. Pure.
 */
export function restyleSpec(spec: PathSpec, style: VectorStyle, resolve: (id: string) => StrokeArt | null = resolveArt): PathSpec {
  const s = spec.stroke;
  if (!s) return spec;
  if (style.stroke === 'brush') {
    const { kind: _k, cap: _c, join: _j, miterLimit: _m, dash: _d, startHead: _h0, endHead: _h1, art: _a, ...rest } = s;
    void _k; void _c; void _j; void _m; void _d; void _h0; void _h1; void _a;
    return { ...spec, stroke: { ...rest, seed: s.seed ?? Math.floor(Math.random() * 0x7fffffff) } };
  }
  const dash = dashFor(style.dash, style.width);
  const { dash: _old, startHead: _h0, endHead: _h1, art: had, ...keep } = s;
  void _old;
  void _h0;
  void _h1;
  // The brush (v0.265.0): the shape keeps its own copy (and any options
  // edited on it) while the bar shows the same brush; another brush is a
  // fresh copy, 'none' a line again.
  const art = style.art === 'none' ? null : had && had.id === style.art ? had : resolve(style.art);
  const seed = art && keep.seed === undefined ? { seed: Math.floor(Math.random() * 0x7fffffff) } : {};
  return {
    ...spec,
    stroke: { ...keep, kind: 'plain', size: style.width, cap: style.cap, join: style.join, ...(dash ? { dash } : {}), ...headsFromStyle(style), ...(art ? { art } : {}), ...seed },
  };
}

/** Same content, whatever the key order (restyleSpec rebuilds the stroke in
 *  its own order, so a plain JSON compare sees a change that is not one). */
export function sameSpec(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameSpec((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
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
  // A pattern fill keeps its pattern (v0.266.0): the new colour tints it.
  else if (fill) out.fill = { color: [...fill] as [number, number, number], opacity: spec.fill?.opacity ?? spec.stroke?.opacity ?? 1, ...(spec.fill?.pattern ? { pattern: spec.fill.pattern } : {}) };
  return out;
}
