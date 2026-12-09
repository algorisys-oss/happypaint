import { describe, expect, test } from 'bun:test';
import { customGrainData, getGrain } from '../engine/brush/brush-grain';
import { customTipData, getTip, registerImageTip, tipMaskToBase64 } from '../engine/brush/brush-tips';
import { brushAssetsToStored, registerStoredBrushAssets } from './brush-assets';

/**
 * A drawing carries the custom tips and grains its paths use (R5, v0.241.26):
 * saved from the engine's registries as raw bytes, registered again on open.
 */
describe('a drawing’s brush tips and grains', () => {
  const mask = (seed: number) => new Uint8Array(32 * 32).map((_, i) => (i * seed) & 0xff);

  test('saved as raw bytes and registered again on open, byte for byte', async () => {
    const tip = mask(3);
    const grain = mask(5);
    const stored = brushAssetsToStored([
      { kind: 'tip', id: 'custom:test-a', data: tipMaskToBase64(tip) },
      { kind: 'grain', id: 'grain-test-a', name: 'Test grain', data: tipMaskToBase64(grain) },
    ])!;
    expect(new Uint8Array(await stored[0].data.arrayBuffer())).toEqual(tip);
    expect(getTip('custom:test-a').id).not.toBe('custom:test-a'); // not here yet
    await registerStoredBrushAssets(stored);
    expect(getTip('custom:test-a').id).toBe('custom:test-a');
    expect(customTipData('custom:test-a')).toBe(tipMaskToBase64(tip));
    expect(getGrain('grain-test-a')?.name).toBe('Test grain');
    expect(customGrainData('grain-test-a')?.data).toBe(tipMaskToBase64(grain));
  });

  test('one already installed under that id is kept, not replaced', async () => {
    registerImageTip('custom:test-b', tipMaskToBase64(mask(7)));
    await registerStoredBrushAssets(brushAssetsToStored([{ kind: 'tip', id: 'custom:test-b', data: tipMaskToBase64(mask(9)) }]));
    expect(customTipData('custom:test-b')).toBe(tipMaskToBase64(mask(7)));
  });

  test('bytes that are not a square map are skipped', async () => {
    await registerStoredBrushAssets([{ kind: 'tip', id: 'custom:test-c', data: new Blob([new Uint8Array(30)]) }]);
    expect(getTip('custom:test-c').id).not.toBe('custom:test-c');
  });

  test('nothing to carry stores nothing', () => {
    expect(brushAssetsToStored([])).toBeUndefined();
  });
});
