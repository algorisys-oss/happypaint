import { describe, expect, test } from 'bun:test';
import { lodFactor, planStage, scissorRect, stageSize, treeAllowsLod, treeIsPixelLocal, treeReach } from './partial-composite';
import type { Layer, LayerGroup, LayerNode } from './layer';

const tex = {} as WebGLTexture;
const layer = (id: string, extra: Partial<Layer> = {}): Layer =>
  ({
    kind: 'layer', id, name: id, visible: true, opacity: 1, blendMode: 'normal', clipped: false,
    locked: false, alphaLock: false, inheritAlpha: false, maskActive: false,
    texture: tex, framebuffer: {} as WebGLFramebuffer, ...extra,
  }) as Layer;
const group = (id: string, children: LayerNode[], extra: Partial<LayerGroup> = {}): LayerGroup =>
  ({ kind: 'group', id, name: id, visible: true, opacity: 1, blendMode: 'normal', children, ...extra }) as LayerGroup;

describe('treeIsPixelLocal', () => {
  test('plain layers, blend modes, clipping, groups and masks are local', () => {
    const nodes = [
      layer('bg', { locked: true }),
      layer('a', { blendMode: 'multiply' }),
      layer('clip', { clipped: true, blendMode: 'screen' }),
      group('g', [layer('b', { maskTexture: tex, maskEnabled: true })]),
    ];
    expect(treeIsPixelLocal(nodes, 'a', false)).toBe(true);
  });

  test('colour adjustment layers are local, blur and distortions are not', () => {
    expect(treeIsPixelLocal([layer('a'), layer('adj', { adjustmentKind: 'curves' })], 'a', false)).toBe(true);
    expect(treeIsPixelLocal([layer('a'), layer('adj', { adjustmentKind: 'hue-saturation' })], 'a', false)).toBe(true);
    expect(treeIsPixelLocal([layer('a'), layer('adj', { adjustmentKind: 'gaussian-blur' })], 'a', false)).toBe(false);
    expect(treeIsPixelLocal([layer('a'), layer('adj', { adjustmentKind: 'ripple' })], 'a', false)).toBe(false);
  });

  test('a hidden spatial node does not count', () => {
    const nodes = [layer('a'), layer('adj', { adjustmentKind: 'gaussian-blur', visible: false })];
    expect(treeIsPixelLocal(nodes, 'a', false)).toBe(true);
  });

  test('a spatial node nested in a group counts', () => {
    const nodes = [layer('a'), group('g', [layer('adj', { adjustmentKind: 'motion-blur' })])];
    expect(treeIsPixelLocal(nodes, 'a', false)).toBe(false);
  });

  test('smart filters and layer styles anywhere are not local', () => {
    const filters = [{ id: 'f', kind: 'gaussian-blur', params: { radius: 4 }, enabled: true }] as unknown as Layer['filters'];
    expect(treeIsPixelLocal([layer('a'), layer('b', { filters })], 'a', false)).toBe(false);
    const styles = { fillOpacity: 1, effects: [{ kind: 'drop-shadow', enabled: true, opacity: 1 }] } as unknown as Layer['styles'];
    expect(treeIsPixelLocal([layer('a', { styles })], 'a', false)).toBe(false);
    expect(treeIsPixelLocal([group('g', [layer('a')], { styles })], 'a', false)).toBe(false);
  });

  test('painting a feathered mask is not local; painting its colour is', () => {
    const nodes = [layer('a', { maskTexture: tex, maskFeather: 4 })];
    expect(treeIsPixelLocal(nodes, 'a', true)).toBe(false);
    expect(treeIsPixelLocal(nodes, 'a', false)).toBe(true);
  });
});

describe('scissorRect', () => {
  const size = { width: 1000, height: 800 };
  test('pads, scales by the supersample and clamps to the target', () => {
    expect(scissorRect({ x: 10, y: 20, width: 30, height: 40 }, 1, size, 4)).toEqual({ x: 6, y: 16, width: 38, height: 48 });
    expect(scissorRect({ x: 10, y: 20, width: 30, height: 40 }, 2, { width: 2000, height: 1600 }, 4)).toEqual({ x: 12, y: 32, width: 76, height: 96 });
    expect(scissorRect({ x: -50, y: 790, width: 100, height: 100 }, 1, size, 4)).toEqual({ x: 0, y: 786, width: 54, height: 14 });
  });

  test('fractional rects grow outward to whole pixels', () => {
    expect(scissorRect({ x: 10.5, y: 0.2, width: 1, height: 1 }, 1, size, 0)).toEqual({ x: 10, y: 0, width: 2, height: 2 });
  });

  test('a rect entirely off the target is empty', () => {
    expect(scissorRect({ x: 2000, y: 0, width: 10, height: 10 }, 1, size, 4)).toBeNull();
  });
});

describe('planStage', () => {
  const doc = { width: 1000, height: 800 };
  const whole = { x: 0, y: 0, width: 1000, height: 800 };
  const base = { enabled: true, same: true, valid: whole, visible: { x: 100, y: 100, width: 200, height: 100 }, damage: null, reach: 0, doc, ss: 1, pad: 4 };

  test('nothing changed and the view is covered: present the stage as it is', () => {
    expect(planStage(base)).toEqual({ kind: 'reuse' });
  });

  test('a pan inside the valid area costs nothing; outside it, the visible area is composited', () => {
    const valid = { x: 96, y: 96, width: 208, height: 108 };
    expect(planStage({ ...base, valid })).toEqual({ kind: 'reuse' });
    const moved = { x: 150, y: 100, width: 200, height: 100 };
    expect(planStage({ ...base, valid, visible: moved })).toEqual({
      kind: 'box', box: { x: 146, y: 96, width: 208, height: 108 }, valid: { x: 146, y: 96, width: 208, height: 108 },
    });
  });

  test('a change re-composites only the visible area when zoomed in', () => {
    expect(planStage({ ...base, same: false })).toEqual({
      kind: 'box', box: { x: 96, y: 96, width: 208, height: 108 }, valid: { x: 96, y: 96, width: 208, height: 108 },
    });
  });

  test('a stroke inside a covered view composites its damage and keeps the valid area', () => {
    expect(planStage({ ...base, damage: { x: 120, y: 120, width: 10, height: 10 } })).toEqual({
      kind: 'box', box: { x: 116, y: 116, width: 18, height: 18 }, valid: null,
    });
  });

  test('the whole document visible is a full composite', () => {
    expect(planStage({ ...base, same: false, visible: { x: -50, y: -50, width: 2000, height: 2000 } })).toEqual({ kind: 'full' });
  });

  test('neighbour-reading layers, or the switch off, force a full composite when anything must be drawn', () => {
    expect(planStage({ ...base, same: false, reach: Infinity })).toEqual({ kind: 'full' });
    expect(planStage({ ...base, damage: { x: 120, y: 120, width: 10, height: 10 }, reach: Infinity })).toEqual({ kind: 'full' });
    expect(planStage({ ...base, enabled: false })).toEqual({ kind: 'full' });
    // ...but a pure reuse does not depend on locality.
    expect(planStage({ ...base, reach: Infinity })).toEqual({ kind: 'reuse' });
  });

  test('supersampled stages scale the box, not the valid area', () => {
    expect(planStage({ ...base, same: false, ss: 2 })).toEqual({
      kind: 'box', box: { x: 192, y: 192, width: 416, height: 216 }, valid: { x: 96, y: 96, width: 208, height: 108 },
    });
  });

  test('no stage yet (nothing valid) composites the visible area', () => {
    expect(planStage({ ...base, valid: null }).kind).toBe('box');
  });
});

describe('stageSize', () => {
  test('whole factors multiply; fractions round up so no document pixel is lost', () => {
    expect(stageSize({ width: 3840, height: 2160 }, 2)).toEqual({ width: 7680, height: 4320 });
    expect(stageSize({ width: 3840, height: 2160 }, 0.5)).toEqual({ width: 1920, height: 1080 });
    expect(stageSize({ width: 1001, height: 3 }, 0.25)).toEqual({ width: 251, height: 1 });
  });
});

describe('lodFactor', () => {
  test('never below what the screen shows', () => {
    expect(lodFactor(0.27, 1)).toBe(0.5); // a 4K drawing fitted to a 1080p window
    expect(lodFactor(0.2, 1)).toBe(0.25);
    expect(lodFactor(0.1, 1)).toBe(0.25); // floor: a quarter
    expect(lodFactor(0.27, 2)).toBe(1); // HiDPI shows more device pixels
    expect(lodFactor(0.5, 1)).toBe(0.5);
    expect(lodFactor(0.51, 1)).toBe(1);
    expect(lodFactor(1, 1)).toBe(1);
  });
});

describe('treeAllowsLod', () => {
  test('local trees without metallic or dissolve may composite at a lower resolution', () => {
    expect(treeAllowsLod([layer('a', { blendMode: 'multiply' }), layer('adj', { adjustmentKind: 'curves' })])).toBe(true);
    expect(treeAllowsLod([layer('a', { metallic: 0.5 })])).toBe(false);
    expect(treeAllowsLod([group('g', [layer('a', { blendMode: 'dissolve' })])])).toBe(false);
    expect(treeAllowsLod([layer('a', { blendMode: 'dissolve', visible: false })])).toBe(true);
    expect(treeAllowsLod([layer('adj', { adjustmentKind: 'gaussian-blur' })])).toBe(false);
  });
});

describe('treeReach', () => {
  test('colour-only stacks reach 0', () => {
    expect(treeReach([layer('a'), layer('adj', { adjustmentKind: 'curves' })], 'a', false)).toBe(0);
  });
  test('blur and sharpen adjustment layers reach their kernel, summed down the stack', () => {
    const g = layer('g', { adjustmentKind: 'gaussian-blur', adjustmentParams: { radius: 6 } as never });
    const m2 = layer('m', { adjustmentKind: 'motion-blur', adjustmentParams: { distance: 20 } as never });
    expect(treeReach([layer('a'), g], 'a', false)).toBe(16);
    expect(treeReach([layer('a'), g, m2], 'a', false)).toBe(16 + 24);
    expect(treeReach([layer('a'), layer('s', { adjustmentKind: 'sharpen' })], 'a', false)).toBe(10);
  });
  test('smart filters and feathered masks are cached whole: reach 0', () => {
    const filters = [{ id: 'f', kind: 'gaussian-blur', params: { radius: 9 }, enabled: true }] as unknown as Layer['filters'];
    expect(treeReach([layer('a'), layer('b', { filters })], 'a', false)).toBe(0);
    expect(treeReach([layer('a', { maskTexture: tex, maskFeather: 8 })], 'b', false)).toBe(0);
  });
  test('layer styles reach their largest effect', () => {
    const styles = { fillOpacity: 1, effects: [
      { kind: 'drop-shadow', enabled: true, opacity: 1, distance: 8, size: 10, spread: 0 },
      { kind: 'outer-glow', enabled: true, opacity: 1, size: 30, spread: 0 },
    ] } as unknown as Layer['styles'];
    expect(treeReach([layer('a', { styles })], 'a', false)).toBe(34);
  });
  test('unbounded reach: distortions, group styles, painting a feathered mask', () => {
    expect(treeReach([layer('a'), layer('t', { adjustmentKind: 'twirl' })], 'a', false)).toBe(Infinity);
    const styles = { fillOpacity: 1, effects: [{ kind: 'drop-shadow', enabled: true, opacity: 1, distance: 2, size: 2, spread: 0 }] } as unknown as Layer['styles'];
    expect(treeReach([group('g', [layer('a')], { styles })], 'a', false)).toBe(Infinity);
    expect(treeReach([layer('a', { maskTexture: tex, maskFeather: 4 })], 'a', true)).toBe(Infinity);
  });
  test('hidden nodes do not count', () => {
    expect(treeReach([layer('a'), layer('t', { adjustmentKind: 'twirl', visible: false })], 'a', false)).toBe(0);
  });
});

describe('planStage with reach', () => {
  const doc = { width: 1000, height: 800 };
  const whole = { x: 0, y: 0, width: 1000, height: 800 };
  const base = { enabled: true, same: true, valid: whole, visible: { x: 100, y: 100, width: 200, height: 100 }, damage: null, reach: 0, doc, ss: 1, pad: 4 };
  test('a stroke under a blur updates the damage grown by the reach, from a work box grown again', () => {
    expect(planStage({ ...base, reach: 20, damage: { x: 120, y: 120, width: 10, height: 10 } })).toEqual({
      kind: 'box', box: { x: 96, y: 96, width: 58, height: 58 }, valid: null, work: { x: 76, y: 76, width: 98, height: 98 },
    });
  });
  test('a change zoomed in composites the visible area grown by the reach', () => {
    expect(planStage({ ...base, same: false, reach: 20 })).toEqual({
      kind: 'box', box: { x: 96, y: 96, width: 208, height: 108 }, valid: { x: 96, y: 96, width: 208, height: 108 }, work: { x: 76, y: 76, width: 248, height: 148 },
    });
  });
  test('a work box covering most of the canvas is a full composite', () => {
    expect(planStage({ ...base, same: false, reach: 500 })).toEqual({ kind: 'full' });
  });
  test('unbounded reach composites in full; supersampled stages too when reach > 0', () => {
    expect(planStage({ ...base, same: false, reach: Infinity })).toEqual({ kind: 'full' });
    expect(planStage({ ...base, same: false, reach: 20, ss: 2 })).toEqual({ kind: 'full' });
  });
  test('reach 0 behaves exactly as before (no work box)', () => {
    expect(planStage({ ...base, same: false })).toEqual({ kind: 'box', box: { x: 96, y: 96, width: 208, height: 108 }, valid: { x: 96, y: 96, width: 208, height: 108 } });
  });
});
