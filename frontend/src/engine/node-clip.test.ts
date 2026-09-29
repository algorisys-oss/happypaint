import { describe, expect, test } from 'bun:test';
import { clipLayerCount, fitMaskToSize, type ClipNode } from './node-clip';
import type { Layer, LayerGroup } from './layer';

/**
 * Layer/group clipboard helpers (artist feedback round 21). The mask fit is the
 * part that can go wrong silently: a copied mask pasted into a different-size
 * or different-depth drawing must stay anchored, reveal what it didn't cover,
 * and change pixel type rather than being uploaded as the wrong one.
 *
 * Run with `bun run test` (from `frontend/`).
 */
describe('fitMaskToSize', () => {
  // 2×2 mask: black, grey / white, black.
  const src8 = new Uint8Array([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255, 0, 0, 0, 255]);

  test('same size, same type is a copy', () => {
    expect(Array.from(fitMaskToSize(src8, 2, 2, 2, 2, false))).toEqual(Array.from(src8));
  });

  test('bigger target: anchored top-left, the rest reveals', () => {
    const out = fitMaskToSize(src8, 2, 2, 3, 1, false);
    expect(Array.from(out)).toEqual([0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255]);
  });

  test('smaller target crops', () => {
    const out = fitMaskToSize(src8, 2, 2, 1, 2, false);
    expect(Array.from(out)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  test('8-bit into float and back', () => {
    const f = fitMaskToSize(src8, 2, 2, 2, 2, true);
    expect(f).toBeInstanceOf(Float32Array);
    expect(f[4]).toBeCloseTo(128 / 255, 5);
    const back = fitMaskToSize(f, 2, 2, 2, 2, false);
    expect(Array.from(back)).toEqual(Array.from(src8));
  });
});

describe('clipLayerCount', () => {
  const layer = (): ClipNode => ({ kind: 'layer', props: {} as Layer, rect: null, pixels: null, mask: null });
  test('counts the layers inside nested groups', () => {
    const tree: ClipNode = {
      kind: 'group',
      props: {} as LayerGroup,
      children: [layer(), { kind: 'group', props: {} as LayerGroup, children: [layer(), layer()] }],
    };
    expect(clipLayerCount(tree)).toBe(3);
    expect(clipLayerCount(layer())).toBe(1);
  });
});
