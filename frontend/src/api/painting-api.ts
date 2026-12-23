/**
 * painting-api — the opt-in in-page scripting API, `window.happypaint`.
 *
 * Installed only when the URL carries `?api=1` (before the hash:
 * `/app/?api=1#/editor/<id>`), so normal visitors never get the global. It is
 * a thin facade over the same engine entry points the pointer uses, so
 * anything it paints is undoable, autosaved and shown in the layer panel: the
 * engine's host callbacks keep the UI in sync whoever calls it.
 *
 * All coordinates and sizes are **document pixels**. Bad arguments throw a
 * `TypeError`; a refusal by the engine (locked/hidden/text/path layer, the
 * user mid-stroke, a lost GL context) returns `false` instead.
 *
 * Spec: docs/painting-api-spec.md
 */
import type { BrushSettings } from '../engine/brush/brush-presets';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';
import { hexToRgb01, type Rgb } from '../engine/color/color';
import type { BlendMode } from '../engine/layer';
import { type FluidParams, routeBrush, type WetSmudgeParams } from '../engine/brush/brush-route';
import type { LayerMeta, WetStrokeTip } from '../engine/paint-engine';
import { simulatedPressure } from '../engine/stroke/bezier-path';
import type { StampPoint } from '../engine/stroke/stroke';
import { BLEND_MODES, GROUP_BLEND_MODES } from '../components/layer-panel/blend-modes';
import { applyBrush, effectiveBrush, setOpacity, setPreset, setSize } from '../state/brush-store';
import { currentHex, setHex } from '../state/color-store';
import { customBrushes } from '../state/custom-brushes';
import { historyState } from '../state/history-store';
import { settingsState } from '../state/settings-store';
import { setTool, toolState } from '../state/tool-store';

/** The slice of PaintEngine the API drives (a fake stands in for it in tests). */
export interface ApiEngine {
  readonly width: number;
  readonly height: number;
  readonly activeLayerId: string | null;
  readonly strokeActive: boolean;
  readonly interactionActive: boolean;
  readonly pixelsReadable: boolean;
  /** The GPU can run the wet simulation (fluid brushes). */
  readonly wetSupported: boolean;
  /** Wet paint still simulating: it commits to history when it dries. */
  readonly wetActive: boolean;
  readonly wetStrokeActive: boolean;
  readonly smudgeActive: boolean;
  beginStroke(first: StampPoint, brush: BrushSettings, color: Rgb, erase: boolean): void;
  continueStroke(points: StampPoint[]): void;
  endStroke(): void;
  beginWetStroke(first: StampPoint, size: number, fluid: FluidParams, color: Rgb, symmetry?: undefined, impasto?: number, tip?: WetStrokeTip): void;
  continueWetStroke(points: StampPoint[]): void;
  endWetStroke(): void;
  beginSmudge(first: StampPoint, size: number, strength: number, color: Rgb | null, symmetry: undefined, wet: WetSmudgeParams, impasto?: number): void;
  continueSmudge(points: StampPoint[]): void;
  endSmudge(): void;
  floodFill(point: { x: number; y: number }, color: Rgb, tolerance: number, grow?: number, gap?: number): void;
  /** False while an imported pattern fill is still decoding (it would export as nothing). */
  fillsReady(): boolean;
  /** Run several edits as one undo step. */
  batchHistory(fn: () => void): void;
  addLayer(): void;
  setActiveLayer(id: string): void;
  commitLayerProps(id: string, before: LayerPropPatch, after: LayerPropPatch): void;
  layersMeta(): LayerMeta[];
  undo(): void;
  redo(): void;
  compositeToCanvas(opts?: { surface?: boolean }): HTMLCanvasElement | null;
}

export interface PaintingApiDeps {
  engine: ApiEngine;
  /** Ask the canvas to redraw (the display does not repaint on its own). */
  markDirty: () => void;
}

/** `[x, y]`, `[x, y, pressure]`, or an object with optional pen data. */
export type ApiPoint =
  | [number, number]
  | [number, number, number]
  | { x: number; y: number; pressure?: number; tiltX?: number; tiltY?: number; twist?: number };

export interface StrokeOptions {
  erase?: boolean;
  /** `#rrggbb`; defaults to the current foreground colour. */
  color?: string;
  /** Document px; defaults to the brush size. */
  size?: number;
  /** 0..1; defaults to the brush opacity. */
  opacity?: number;
  /** Replace the points' pressure with a natural taper at both ends. */
  simulatePressure?: boolean;
}

export interface LayerPropPatch {
  name?: string;
  opacity?: number;
  visible?: boolean;
  blendMode?: BlendMode;
}

export type ApiLayerKind = 'layer' | 'group' | 'text' | 'path' | 'adjustment';

export interface ApiLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  kind: ApiLayerKind;
}

export interface HappypaintApi {
  readonly version: string;
  doc(): { width: number; height: number; activeLayerId: string | null; layers: ApiLayer[] };
  brushes(): { id: string; name: string }[];
  setBrush(id: string, opts?: { size?: number; opacity?: number }): void;
  setColor(hex: string): void;
  stroke(points: ApiPoint[], opts?: StrokeOptions): boolean;
  line(x0: number, y0: number, x1: number, y1: number, opts?: StrokeOptions): boolean;
  fill(x: number, y: number, opts?: { color?: string; tolerance?: number }): boolean;
  addLayer(name?: string): string | null;
  setActiveLayer(id: string): boolean;
  setLayerProps(id: string, props: LayerPropPatch): boolean;
  undo(): boolean;
  redo(): boolean;
  exportPng(): Promise<Blob>;
}

declare global {
  interface Window {
    happypaint?: HappypaintApi;
  }
}

/** True when the page was opened with `?api=1`. */
export function apiEnabled(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('api') === '1';
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function fail(msg: string): never {
  throw new TypeError(`happypaint: ${msg}`);
}

function checkUnit(v: unknown, what: string): number {
  if (!finite(v) || v < 0 || v > 1) fail(`${what} must be a number in 0..1, got ${String(v)}`);
  return v;
}

function parseHex(hex: unknown): string {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) fail(`colour must be '#rrggbb', got ${String(hex)}`);
  return hex.toLowerCase();
}

/** Normalize API points to engine StampPoints, validating as it goes. */
export function normalizePoints(points: ApiPoint[]): StampPoint[] {
  if (!Array.isArray(points)) fail('points must be an array');
  return points.map((p, i) => {
    let x: unknown, y: unknown, pressure: unknown;
    let pen: Pick<StampPoint, 'tiltX' | 'tiltY' | 'twist'> = {};
    if (Array.isArray(p)) {
      [x, y, pressure] = p;
    } else if (p && typeof p === 'object') {
      ({ x, y, pressure } = p);
      for (const k of ['tiltX', 'tiltY', 'twist'] as const) {
        if (p[k] === undefined) continue;
        const v = p[k];
        if (!finite(v)) fail(`point ${i}: ${k} must be a finite number`);
        // Tilt is the engine's normalized lean (degrees ÷ 90), twist is degrees.
        if (k !== 'twist' && (v < -1 || v > 1)) fail(`point ${i}: ${k} must be in -1..1 (degrees ÷ 90)`);
        pen = { ...pen, [k]: v };
      }
    } else {
      fail(`point ${i} must be [x, y], [x, y, pressure] or {x, y, ...}`);
    }
    if (!finite(x) || !finite(y)) fail(`point ${i} has a non-finite coordinate`);
    const pr = pressure === undefined ? 1 : checkUnit(pressure, `point ${i} pressure`);
    return { x, y, pressure: pr, ...pen };
  });
}

function kindOf(m: LayerMeta): ApiLayerKind {
  if (m.kind === 'group') return 'group';
  // Same test as the engine's isTextLayer / isPathLayer: an empty text list is
  // paint, but any paths list (even empty) is a vector layer.
  if (m.texts?.length) return 'text';
  if (m.paths) return 'path';
  if (m.adjustmentKind) return 'adjustment';
  return 'layer';
}

function flatten(nodes: LayerMeta[], out: LayerMeta[] = []): LayerMeta[] {
  for (const m of nodes) {
    out.push(m);
    if (m.children) flatten(m.children, out);
  }
  return out;
}

const toApiLayer = (m: LayerMeta): ApiLayer => ({
  id: m.id,
  name: m.name,
  visible: m.visible,
  opacity: m.opacity,
  blendMode: m.blendMode,
  kind: kindOf(m),
});

const LAYER_BLENDS = new Set<string>(BLEND_MODES.map((b) => b.id));
const GROUP_BLENDS = new Set<string>(GROUP_BLEND_MODES.map((b) => b.id));

/** Insert points so no gap exceeds `step` px (pressure and tilt interpolated). */
function densify(pts: StampPoint[], step = 2): StampPoint[] {
  const out: StampPoint[] = [pts[0]];
  const lerp = (a: number | undefined, b: number | undefined, t: number) =>
    a === undefined || b === undefined ? a : a + (b - a) * t;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
    for (let j = 1; j < n; j++) {
      const t = j / n;
      const q: StampPoint = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, pressure: a.pressure + (b.pressure - a.pressure) * t };
      for (const k of ['tiltX', 'tiltY', 'twist'] as const) {
        const v = lerp(a[k], b[k], t);
        if (v !== undefined) q[k] = v;
      }
      out.push(q);
    }
    out.push(b);
  }
  return out;
}

function checkSize(v: unknown): number {
  if (!finite(v) || v <= 0) fail(`size must be a positive number, got ${String(v)}`);
  return Math.min(settingsState.maxBrushSize, Math.max(1, v));
}

/** 0 < opacity <= 1 — a zero-opacity stroke would be a silent no-op. */
function checkOpacity(v: unknown): number {
  if (!finite(v) || v <= 0 || v > 1) fail(`opacity must be a number in (0, 1], got ${String(v)}`);
  return v;
}

export function createPaintingApi({ engine, markDirty }: PaintingApiDeps): HappypaintApi {
  /** The drawing is still open (a kept reference outlives a closed drawing). */
  const alive = () => engine.pixelsReadable;
  /** The engine is free for a scripted edit: no pointer interaction, GPU alive. */
  const ready = () => alive() && !engine.interactionActive;
  const layers = () => flatten(engine.layersMeta());
  const findLayer = (id: string) => layers().find((l) => l.id === id) ?? null;
  const activeLayer = () => (engine.activeLayerId ? findLayer(engine.activeLayerId) : null);
  /** The same refusals beginStroke / floodFill apply, decided up front. */
  const paintable = (m: LayerMeta | null, fill: boolean): boolean => {
    if (!m || !m.visible || m.locked) return false;
    const kind = kindOf(m);
    if (kind === 'group' || kind === 'text' || kind === 'path') return false;
    // An adjustment layer has no pixels: a stroke may paint its active mask, a fill never.
    if (kind === 'adjustment') return !fill && !!m.maskActive && m.hasMask;
    return true;
  };
  const insideDoc = (x: number, y: number) => x >= 0 && y >= 0 && x < engine.width && y < engine.height;
  /** Scripted painting uses the Brush tool's brush (each tool keeps its own). */
  const useBrushTool = () => {
    if (toolState.tool !== 'brush') setTool('brush');
  };

  const stroke = (points: ApiPoint[], opts: StrokeOptions = {}): boolean => {
    let pts = normalizePoints(points);
    if (pts.length === 0) fail('stroke needs at least one point');
    const color = hexToRgb01(opts.color === undefined ? currentHex() : parseHex(opts.color));
    const size = opts.size === undefined ? undefined : checkSize(opts.size);
    const opacity = opts.opacity === undefined ? undefined : checkOpacity(opts.opacity);
    if (!ready()) return false;
    useBrushTool();
    const base = effectiveBrush();
    const target = activeLayer();
    if (!paintable(target, false)) return false;
    // Erasing on an alpha-locked layer changes nothing (the engine drops it).
    if (opts.erase && target?.alphaLock && !target.maskActive) return false;
    if (opts.simulatePressure) {
      // The taper is computed per point, so give it points to work with: two
      // far-apart points would both get the end pressure.
      pts = densify(pts);
      const pr = simulatedPressure(pts);
      pts.forEach((p, i) => (p.pressure = pr[i]));
    }
    // Document px straight through — no `docBrushSize`, so the result does not
    // depend on the zoom. Smoothing and the stabilizer are off so the brush
    // follows the given points exactly (as Stroke Path does).
    const brush: BrushSettings = {
      ...base,
      size: size ?? base.size,
      opacity: opacity ?? base.opacity,
      smoothing: 0,
      stabilizer: undefined,
    };
    // Fluid and wet brushes start on their own engine paths, exactly as the
    // pointer routes them (engine/brush/brush-route.ts). Erasing is always a
    // dry alpha-erase.
    const route = opts.erase ? ({ kind: 'dry' } as const) : routeBrush(brush, { fluid: engine.wetSupported });
    const rest = pts.slice(1);
    if (route.kind === 'fluid') {
      engine.beginWetStroke(pts[0], brush.size, route.fluid, color, undefined, route.impasto, route.tip);
      if (!engine.wetStrokeActive) return false;
      if (rest.length) engine.continueWetStroke(rest);
      engine.endWetStroke();
    } else if (route.kind === 'wet') {
      engine.beginSmudge(pts[0], brush.size, route.strength, color, undefined, route.wet, route.impasto);
      if (!engine.smudgeActive) return false;
      if (rest.length) engine.continueSmudge(rest);
      engine.endSmudge();
    } else {
      engine.beginStroke(pts[0], brush, color, !!opts.erase);
      if (!engine.strokeActive) return false;
      if (rest.length) engine.continueStroke(rest);
      engine.endStroke();
    }
    markDirty();
    return true;
  };

  const historyStep = (dir: 'undo' | 'redo'): boolean => {
    if (!ready()) return false;
    // Wet paint has no history entry until it dries; undo dries it first and
    // then takes it back, so it counts as something to undo.
    const can = dir === 'undo' ? historyState.canUndo || engine.wetActive : historyState.canRedo;
    if (!can) return false;
    engine[dir]();
    markDirty();
    return true;
  };

  return {
    version: typeof __APP_VERSION__ === 'undefined' ? 'dev' : __APP_VERSION__,

    doc: () => ({
      width: engine.width,
      height: engine.height,
      activeLayerId: engine.activeLayerId,
      layers: layers().map(toApiLayer),
    }),

    brushes: () => [
      ...BRUSH_PRESETS.map((p) => ({ id: p.id, name: p.name })),
      ...customBrushes().map((b) => ({ id: b.id, name: b.name })),
    ],

    setBrush(id, opts = {}) {
      // Validate everything before changing anything.
      const custom = customBrushes().find((b) => b.id === id);
      const preset = BRUSH_PRESETS.some((p) => p.id === id);
      if (!preset && !custom) fail(`unknown brush id '${String(id)}' (see happypaint.brushes())`);
      const size = opts.size === undefined ? undefined : checkSize(opts.size);
      const opacity = opts.opacity === undefined ? undefined : checkOpacity(opts.opacity);
      if (!alive()) fail('this drawing is closed');
      useBrushTool();
      if (preset) setPreset(id);
      else if (custom) applyBrush(custom);
      if (size !== undefined) setSize(size);
      if (opacity !== undefined) setOpacity(opacity);
    },

    setColor(hex) {
      const h = parseHex(hex);
      if (!alive()) fail('this drawing is closed');
      setHex(h);
    },

    stroke,

    line: (x0, y0, x1, y1, opts) =>
      stroke(
        [
          [x0, y0],
          [x1, y1],
        ],
        opts,
      ),

    fill(x, y, opts = {}) {
      const [p] = normalizePoints([[x, y]]);
      const color = hexToRgb01(opts.color === undefined ? currentHex() : parseHex(opts.color));
      const tolerance = opts.tolerance === undefined ? toolState.fillTolerance : checkUnit(opts.tolerance, 'tolerance');
      if (!ready() || !insideDoc(p.x, p.y) || !paintable(activeLayer(), true)) return false;
      engine.floodFill({ x: p.x, y: p.y }, color, tolerance, toolState.fillGrow, toolState.fillCloseGap);
      markDirty();
      return true;
    },

    addLayer(name) {
      if (name !== undefined && typeof name !== 'string') fail('layer name must be a string');
      if (!ready()) return null;
      const before = engine.activeLayerId;
      let id: string | null = null;
      // Add + name as ONE undo step.
      engine.batchHistory(() => {
        engine.addLayer();
        const added = engine.activeLayerId;
        if (!added || added === before) return;
        id = added;
        const old = findLayer(added)?.name ?? '';
        if (name !== undefined && name !== old) engine.commitLayerProps(added, { name: old }, { name });
      });
      if (id) markDirty();
      return id;
    },

    setActiveLayer(id) {
      if (!ready() || !findLayer(id)) return false;
      engine.setActiveLayer(id);
      return engine.activeLayerId === id;
    },

    setLayerProps(id, props) {
      if (!props || typeof props !== 'object') fail('props must be an object');
      const cur = findLayer(id);
      const after: LayerPropPatch = {};
      if (props.name !== undefined) {
        if (typeof props.name !== 'string') fail('name must be a string');
        after.name = props.name;
      }
      if (props.opacity !== undefined) after.opacity = checkUnit(props.opacity, 'opacity');
      if (props.visible !== undefined) {
        if (typeof props.visible !== 'boolean') fail('visible must be a boolean');
        after.visible = props.visible;
      }
      if (props.blendMode !== undefined) {
        // Only the modes the layer panel offers ('pass-through' on groups only).
        const allowed = cur?.kind === 'group' ? GROUP_BLENDS : LAYER_BLENDS;
        if (typeof props.blendMode !== 'string' || !allowed.has(props.blendMode)) {
          fail(`unknown blend mode '${String(props.blendMode)}'`);
        }
        after.blendMode = props.blendMode;
      }
      if (!cur || !ready()) return false;
      const before: LayerPropPatch = {};
      for (const k of Object.keys(after) as (keyof LayerPropPatch)[]) (before as Record<string, unknown>)[k] = cur[k];
      // One undo step, the same path the layer panel commits through.
      engine.commitLayerProps(id, before, after);
      markDirty();
      return true;
    },

    undo: () => historyStep('undo'),
    redo: () => historyStep('redo'),

    exportPng() {
      // Same guards as File › Export. `surface: true` matches it too: paper
      // tooth and relief included.
      if (!alive()) return Promise.reject(new Error('happypaint: the drawing cannot be read right now'));
      if (!engine.fillsReady()) return Promise.reject(new Error('happypaint: a pattern fill is still loading; try again'));
      const canvas = engine.compositeToCanvas({ surface: true });
      if (!canvas) return Promise.reject(new Error('happypaint: the drawing cannot be read right now'));
      return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('happypaint: PNG encoding failed'))), 'image/png'),
      );
    },
  };
}

/** Publish `api` as `window.happypaint`; the returned function removes it if still ours. */
export function installPaintingApi(api: HappypaintApi): () => void {
  const g = globalThis as unknown as { happypaint?: HappypaintApi };
  g.happypaint = api;
  return () => {
    if (g.happypaint === api) delete g.happypaint;
  };
}
