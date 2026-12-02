import { describe, expect, test } from 'bun:test';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';
import type { LayerMeta } from '../engine/paint-engine';
import type { StampPoint } from '../engine/stroke/stroke';
import { brushState, setPreset, setSize } from '../state/brush-store';
import { currentHex } from '../state/color-store';
import { setHistoryAvailability } from '../state/history-store';
import { setTool, toolState } from '../state/tool-store';
import {
  type ApiEngine,
  apiEnabled,
  createPaintingApi,
  installPaintingApi,
  normalizePoints,
} from './painting-api';

type Call = [string, ...unknown[]];

function layer(id: string, extra: Partial<LayerMeta> = {}): LayerMeta {
  return { id, name: id, visible: true, opacity: 1, blendMode: 'normal', kind: 'layer', ...extra } as LayerMeta;
}

function fakeEngine(over: Partial<ApiEngine> = {}) {
  const calls: Call[] = [];
  let active: { erase: boolean } | null = null;
  let wetStroke = false;
  let smudge = false;
  let layers: LayerMeta[] = [layer('L1')];
  const eng: ApiEngine = {
    activeLayerId: 'L1',
    pixelsReadable: true,
    get strokeActive() {
      return active !== null;
    },
    get interactionActive() {
      return active !== null || wetStroke || smudge;
    },
    wetSupported: true,
    wetActive: false,
    get wetStrokeActive() {
      return wetStroke;
    },
    get smudgeActive() {
      return smudge;
    },
    beginWetStroke(first, size, fluid, color, _sym, impasto, tip) {
      calls.push(['beginWet', first, size, fluid, color, impasto, tip]);
      wetStroke = true;
    },
    continueWetStroke(pts) {
      calls.push(['continueWet', pts]);
    },
    endWetStroke() {
      calls.push(['endWet']);
      wetStroke = false;
    },
    beginSmudge(first, size, strength, color, _sym, wet, impasto) {
      calls.push(['beginSmudge', first, size, strength, color, wet, impasto]);
      smudge = true;
    },
    continueSmudge(pts) {
      calls.push(['continueSmudge', pts]);
    },
    endSmudge() {
      calls.push(['endSmudge']);
      smudge = false;
    },
    beginStroke(first: StampPoint, brush: BrushSettings, color, erase) {
      calls.push(['begin', first, brush, color, erase]);
      active = { erase };
    },
    continueStroke(pts: StampPoint[]) {
      calls.push(['continue', pts]);
    },
    endStroke() {
      calls.push(['end']);
      active = null;
    },
    floodFill(point, color, tolerance) {
      calls.push(['fill', point, color, tolerance]);
    },
    fillsReady: () => true,
    batchHistory(fn) {
      calls.push(['batch']);
      fn();
    },
    addLayer() {
      const id = `L${layers.length + 1}`;
      layers = [...layers, layer(id)];
      eng.activeLayerId = id;
      calls.push(['addLayer']);
    },
    setActiveLayer(id) {
      eng.activeLayerId = id;
      calls.push(['setActive', id]);
    },
    commitLayerProps(id, before, after) {
      calls.push(['commitProps', id, before, after]);
      layers = layers.map((l) => (l.id === id ? { ...l, ...after } : l));
    },
    layersMeta: () => layers,
    undo: () => calls.push(['undo']),
    redo: () => calls.push(['redo']),
    compositeToCanvas: () => null,
    width: 800,
    height: 600,
    ...over,
  };
  let dirty = 0;
  const api = createPaintingApi({ engine: eng, markDirty: () => dirty++ });
  return { api, eng, calls, dirty: () => dirty };
}

describe('apiEnabled', () => {
  test('only ?api=1 turns it on', () => {
    expect(apiEnabled('?api=1')).toBe(true);
    expect(apiEnabled('?foo=2&api=1')).toBe(true);
    expect(apiEnabled('')).toBe(false);
    expect(apiEnabled('?api=0')).toBe(false);
    expect(apiEnabled('?api=true')).toBe(false);
  });
});

describe('normalizePoints', () => {
  test('accepts tuples and objects; pressure defaults to 1', () => {
    expect(normalizePoints([[1, 2], [3, 4, 0.5], { x: 5, y: 6 }, { x: 7, y: 8, pressure: 0.2, tiltX: 0.1 }])).toEqual([
      { x: 1, y: 2, pressure: 1 },
      { x: 3, y: 4, pressure: 0.5 },
      { x: 5, y: 6, pressure: 1 },
      { x: 7, y: 8, pressure: 0.2, tiltX: 0.1 },
    ]);
  });

  test('rejects non-finite coordinates and out-of-range pressure', () => {
    expect(() => normalizePoints([[1, NaN]])).toThrow(TypeError);
    expect(() => normalizePoints([{ x: Infinity, y: 0 }])).toThrow(TypeError);
    expect(() => normalizePoints([[0, 0, 2]])).toThrow(TypeError);
    expect(() => normalizePoints([[0, 0, -0.1]])).toThrow(TypeError);
    expect(() => normalizePoints('nope' as never)).toThrow(TypeError);
    expect(() => normalizePoints([null as never])).toThrow(TypeError);
  });
});

describe('stroke', () => {
  test('issues begin/continue/end with document-px size and smoothing off', () => {
    const { api, calls, dirty } = fakeEngine();
    setSize(40);
    expect(api.stroke([[10, 10], [20, 20], [30, 10]], { color: '#ff0000' })).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['begin', 'continue', 'end']);
    const [, first, brush, color, erase] = calls[0] as [string, StampPoint, BrushSettings, number[], boolean];
    expect(first).toEqual({ x: 10, y: 10, pressure: 1 });
    expect(brush.size).toBe(40);
    expect(brush.smoothing).toBe(0);
    expect(brush.stabilizer).toBeUndefined();
    expect(color).toEqual([1, 0, 0]);
    expect(erase).toBe(false);
    expect((calls[1][1] as StampPoint[]).length).toBe(2);
    expect(dirty()).toBeGreaterThan(0);
  });

  test('per-call size/opacity/erase override without touching the brush store', () => {
    const { api, calls } = fakeEngine();
    setSize(12);
    api.stroke([[0, 0], [5, 5]], { size: 99, opacity: 0.5, erase: true });
    const brush = calls[0][2] as BrushSettings;
    expect(brush.size).toBe(99);
    expect(brush.opacity).toBe(0.5);
    expect(calls[0][4]).toBe(true);
    expect(brushState.size).toBe(12);
  });

  test('a single point is a dab: begin + end, no continue', () => {
    const { api, calls } = fakeEngine();
    expect(api.stroke([[3, 3]])).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['begin', 'end']);
  });

  test('simulatePressure tapers both ends', () => {
    const { api, calls } = fakeEngine();
    const pts = Array.from({ length: 50 }, (_, i) => [i * 10, 0] as [number, number]);
    api.stroke(pts, { simulatePressure: true });
    const first = calls[0][1] as StampPoint;
    const rest = calls[1][1] as StampPoint[];
    const mid = rest[24];
    expect(first.pressure).toBeLessThan(mid.pressure);
    expect(rest[rest.length - 1].pressure).toBeLessThan(mid.pressure);
  });

  test('returns false when the engine refuses the stroke', () => {
    const { api, calls } = fakeEngine({ beginStroke: () => {} });
    expect(api.stroke([[0, 0], [1, 1]])).toBe(false);
    expect(calls.length).toBe(0);
  });

  test('returns false while the user is mid-interaction, without touching it', () => {
    const { api, calls } = fakeEngine({ interactionActive: true });
    expect(api.stroke([[0, 0], [1, 1]])).toBe(false);
    expect(calls.length).toBe(0);
  });

  test('returns false when pixels are not readable (lost context)', () => {
    const { api } = fakeEngine({ pixelsReadable: false });
    expect(api.stroke([[0, 0]])).toBe(false);
  });

  test('bad input throws TypeError', () => {
    const { api } = fakeEngine();
    expect(() => api.stroke([])).toThrow(TypeError);
    expect(() => api.stroke([[0, 0]], { color: 'red' })).toThrow(TypeError);
    expect(() => api.stroke([[0, 0]], { size: -1 })).toThrow(TypeError);
    expect(() => api.stroke([[0, 0]], { opacity: 2 })).toThrow(TypeError);
  });

  test('line is a two-point stroke', () => {
    const { api, calls } = fakeEngine();
    expect(api.line(0, 0, 10, 0)).toBe(true);
    expect(calls[0][1]).toEqual({ x: 0, y: 0, pressure: 1 });
    expect(calls[1][1]).toEqual([{ x: 10, y: 0, pressure: 1 }]);
  });
});

describe('brush and colour', () => {
  test('setBrush selects a preset and applies overrides to the store', () => {
    const { api } = fakeEngine();
    const p = BRUSH_PRESETS[1];
    api.setBrush(p.id, { size: 33, opacity: 0.4 });
    expect(brushState.presetId).toBe(p.id);
    expect(brushState.size).toBe(33);
    expect(brushState.opacity).toBe(0.4);
  });

  test('setBrush rejects unknown ids', () => {
    const { api } = fakeEngine();
    expect(() => api.setBrush('no-such-brush')).toThrow(TypeError);
  });

  test('brushes lists the presets', () => {
    const { api } = fakeEngine();
    const list = api.brushes();
    expect(list.length).toBeGreaterThanOrEqual(BRUSH_PRESETS.length);
    expect(list[0]).toEqual({ id: BRUSH_PRESETS[0].id, name: BRUSH_PRESETS[0].name });
  });

  test('setColor validates and sets the foreground', () => {
    const { api } = fakeEngine();
    api.setColor('#3366CC');
    expect(currentHex().toLowerCase()).toBe('#3366cc');
    expect(() => api.setColor('#12345')).toThrow(TypeError);
  });
});

describe('fill, layers, history', () => {
  test('fill passes colour + tolerance and reports refusal', () => {
    const { api, calls } = fakeEngine();
    expect(api.fill(5, 6, { color: '#00ff00', tolerance: 0.3 })).toBe(true);
    expect(calls[0]).toEqual(['fill', { x: 5, y: 6 }, [0, 1, 0], 0.3]);
    expect(api.fill(-1, 5)).toBe(false); // outside the canvas
    expect(api.fill(800, 5)).toBe(false);
    const busy = fakeEngine({ interactionActive: true });
    expect(busy.api.fill(1, 1)).toBe(false);
    expect(() => api.fill(1, 1, { tolerance: 5 })).toThrow(TypeError);
  });

  test('addLayer returns the new id and names it undoably', () => {
    const { api, calls } = fakeEngine();
    const id = api.addLayer('Ink');
    expect(id).toBe('L2');
    // Add + rename in ONE history batch, so one undo removes the layer.
    expect(calls.map((c) => c[0])).toEqual(['batch', 'addLayer', 'commitProps']);
    expect(calls).toContainEqual(['commitProps', 'L2', { name: 'L2' }, { name: 'Ink' }]);
  });

  test('setLayerProps commits one undoable change with the before values', () => {
    const { api, calls } = fakeEngine();
    expect(api.setLayerProps('L1', { opacity: 0.5, blendMode: 'multiply' })).toBe(true);
    expect(calls[0]).toEqual(['commitProps', 'L1', { opacity: 1, blendMode: 'normal' }, { opacity: 0.5, blendMode: 'multiply' }]);
    expect(() => api.setLayerProps('L1', { opacity: 3 })).toThrow(TypeError);
    expect(() => api.setLayerProps('L1', { blendMode: 'bogus' as never })).toThrow(TypeError);
    // Object.prototype names, brush-only and group-only modes are not layer modes.
    for (const m of ['toString', 'constructor', '__proto__', 'pigment', 'pass-through']) {
      expect(() => api.setLayerProps('L1', { blendMode: m as never })).toThrow(TypeError);
    }
    expect(api.setLayerProps('missing', { opacity: 0.5 })).toBe(false);
  });

  test('setActiveLayer reports unknown ids', () => {
    const { api } = fakeEngine();
    expect(api.setActiveLayer('L1')).toBe(true);
    expect(api.setActiveLayer('nope')).toBe(false);
  });

  test('doc flattens groups and reports kinds', () => {
    const { api } = fakeEngine({
      layersMeta: () => [
        layer('G', { kind: 'group', children: [layer('T', { texts: [{}] as never }), layer('P', { paths: [{}] as never })] }),
        layer('A', { adjustmentKind: 'levels' as never }),
      ],
    });
    const d = api.doc();
    expect(d.width).toBe(800);
    expect(d.layers.map((l) => [l.id, l.kind])).toEqual([
      ['G', 'group'],
      ['T', 'text'],
      ['P', 'path'],
      ['A', 'adjustment'],
    ]);
  });

  test('undo/redo are refused mid-stroke and with nothing to step', () => {
    setHistoryAvailability(true, true);
    const { api, calls } = fakeEngine({ interactionActive: true });
    expect(api.undo()).toBe(false);
    expect(calls.length).toBe(0);
    const ok = fakeEngine();
    expect(ok.api.undo()).toBe(true);
    expect(ok.api.redo()).toBe(true);
    setHistoryAvailability(false, false);
    expect(ok.api.undo()).toBe(false);
    expect(ok.api.redo()).toBe(false);
  });
});

describe('review fixes', () => {
  test('fill refuses groups, adjustment, text, locked and hidden layers', () => {
    for (const extra of [
      { kind: 'group' },
      { adjustmentKind: 'levels' },
      { texts: [{}] },
      { paths: [{}] },
      { locked: true },
      { visible: false },
    ] as Partial<LayerMeta>[]) {
      const { api, calls } = fakeEngine({ layersMeta: () => [layer('L1', extra)] });
      expect(api.fill(1, 1)).toBe(false);
      expect(calls.length).toBe(0);
    }
  });

  test('stroke refuses unpaintable layers but paints an active adjustment mask', () => {
    const locked = fakeEngine({ layersMeta: () => [layer('L1', { locked: true })] });
    expect(locked.api.stroke([[1, 1]])).toBe(false);
    const mask = fakeEngine({ layersMeta: () => [layer('L1', { adjustmentKind: 'levels' as never, maskActive: true, hasMask: true })] });
    expect(mask.api.stroke([[1, 1]])).toBe(true);
    const alpha = fakeEngine({ layersMeta: () => [layer('L1', { alphaLock: true })] });
    expect(alpha.api.stroke([[1, 1]], { erase: true })).toBe(false);
    expect(alpha.api.stroke([[1, 1]])).toBe(true);
  });

  test('an empty texts list is paint; an empty paths list is a vector layer, as in the engine', () => {
    const { api } = fakeEngine({ layersMeta: () => [layer('L1', { texts: [] } as never)] });
    expect(api.doc().layers[0].kind).toBe('layer');
    expect(api.stroke([[1, 1]])).toBe(true);
    // A new vector layer starts empty and stays a vector layer (v0.219.0).
    const v = fakeEngine({ layersMeta: () => [layer('V1', { paths: [] } as never)] });
    expect(v.api.doc().layers[0].kind).toBe('path');
  });

  test('simulatePressure tapers a two-point line', () => {
    const { api, calls } = fakeEngine();
    api.line(0, 0, 400, 0, { simulatePressure: true });
    const rest = calls[1][1] as StampPoint[];
    expect(rest.length).toBeGreaterThan(100);
    const peak = Math.max(...rest.map((p) => p.pressure));
    expect(peak).toBeGreaterThan(0.9);
    expect((calls[0][1] as StampPoint).pressure).toBeLessThan(0.2);
  });

  test('tilt must be normalized -1..1', () => {
    expect(() => normalizePoints([{ x: 0, y: 0, tiltX: 45 }])).toThrow(TypeError);
    expect(normalizePoints([{ x: 0, y: 0, tiltX: -0.5, twist: 270 }])[0]).toEqual({ x: 0, y: 0, pressure: 1, tiltX: -0.5, twist: 270 });
  });

  test('a wet brush paints through the smudge path, as the pointer does', () => {
    const { api, calls } = fakeEngine();
    api.setBrush('watercolor', { size: 30, opacity: 0.6 });
    expect(api.stroke([[1, 1], [20, 1]], { color: '#0000ff' })).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['beginSmudge', 'continueSmudge', 'endSmudge']);
    const [, , size, strength, color, wet] = calls[0] as [string, StampPoint, number, number, number[], { wetness: number }];
    expect(size).toBe(30);
    expect(strength).toBe(0.6);
    expect(color).toEqual([0, 0, 1]);
    expect(wet.wetness).toBeGreaterThan(0);
    setPreset(BRUSH_PRESETS[0].id);
  });

  test('a fluid brush paints into the wet simulation, or dry without GPU support', () => {
    const { api, calls } = fakeEngine();
    api.setBrush('watercolor-live');
    expect(api.stroke([[1, 1], [20, 1]])).toBe(true);
    expect(calls.map((c) => c[0])).toEqual(['beginWet', 'continueWet', 'endWet']);
    const noGpu = fakeEngine({ wetSupported: false });
    expect(noGpu.api.stroke([[1, 1]])).toBe(true);
    expect(noGpu.calls[0][0]).not.toBe('beginWet');
    setPreset(BRUSH_PRESETS[0].id);
  });

  test('erasing with a wet brush is a dry alpha-erase', () => {
    const { api, calls } = fakeEngine();
    api.setBrush('watercolor');
    api.stroke([[1, 1]], { erase: true });
    expect(calls[0][0]).toBe('begin');
    expect(calls[0][4]).toBe(true);
    setPreset(BRUSH_PRESETS[0].id);
  });

  test('a refused wet stroke returns false', () => {
    const { api } = fakeEngine({ beginSmudge: () => {} });
    api.setBrush('watercolor');
    expect(api.stroke([[1, 1]])).toBe(false);
    setPreset(BRUSH_PRESETS[0].id);
  });

  test('undo counts still-wet paint as undoable', () => {
    setHistoryAvailability(false, false);
    const { api } = fakeEngine({ wetActive: true });
    expect(api.undo()).toBe(true);
  });

  test('painting switches to the Brush tool so it uses the brush, not the eraser', () => {
    setTool('eraser');
    const { api } = fakeEngine();
    api.setBrush(BRUSH_PRESETS[0].id);
    expect(toolState.tool).toBe('brush');
    setTool('eraser');
    api.stroke([[1, 1]]);
    expect(toolState.tool).toBe('brush');
  });

  test('setBrush validates before changing anything; sizes clamp; opacity 0 is rejected', () => {
    const { api } = fakeEngine();
    setPreset(BRUSH_PRESETS[0].id);
    expect(() => api.setBrush(BRUSH_PRESETS[1].id, { size: -5 })).toThrow(TypeError);
    expect(brushState.presetId).toBe(BRUSH_PRESETS[0].id);
    expect(() => api.setBrush(BRUSH_PRESETS[1].id, { opacity: 0 })).toThrow(TypeError);
    api.setBrush(BRUSH_PRESETS[1].id, { size: 1e9 });
    expect(brushState.size).toBeLessThanOrEqual(10000);
  });

  test('a kept reference stops working once the drawing is closed', async () => {
    const { api, calls } = fakeEngine({ pixelsReadable: false });
    expect(api.setLayerProps('L1', { opacity: 0.5 })).toBe(false);
    expect(api.setActiveLayer('L1')).toBe(false);
    expect(api.addLayer()).toBe(null);
    expect(() => api.setColor('#000000')).toThrow(/closed/);
    expect(() => api.setBrush(BRUSH_PRESETS[0].id)).toThrow(/closed/);
    await expect(api.exportPng()).rejects.toThrow();
    expect(calls.length).toBe(0);
  });

  test('exportPng waits for pattern fills', async () => {
    const { api } = fakeEngine({ fillsReady: () => false });
    await expect(api.exportPng()).rejects.toThrow(/pattern/);
  });
});

describe('install', () => {
  test('the uninstaller only removes its own instance', () => {
    const g = globalThis as unknown as { happypaint?: unknown };
    const a = fakeEngine().api;
    const b = fakeEngine().api;
    const offA = installPaintingApi(a);
    expect(g.happypaint).toBe(a);
    const offB = installPaintingApi(b);
    offA();
    expect(g.happypaint).toBe(b);
    offB();
    expect(g.happypaint).toBeUndefined();
  });
});
