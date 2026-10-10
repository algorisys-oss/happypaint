import { describe, expect, test } from 'bun:test';
import { guidesFromPsd, guidesToPsd } from './psd-file';
import { decodeLayer } from './psd/channels';
import type { LayerRecord, PsdFile } from './psd/model';
import { blendFromPsd, blendToPsd } from '../engine/psd-blend';
import { BLEND_MODES, GROUP_BLEND_MODES } from '../components/layer-panel/blend-modes';

describe('16 / 32-bit pixels come down to 8-bit (v0.200.1, now storage/psd/channels.ts)', () => {
  // One raw (uncompressed) RGB + alpha layer, 2 × 1 px, at the given depth.
  const fileAt = (depth: number, samples: number[][]): { file: PsdFile; layer: LayerRecord } => {
    const bytes = depth / 8;
    const plane = (vals: number[]) => {
      const out = new Uint8Array(vals.length * bytes);
      const v = new DataView(out.buffer);
      vals.forEach((x, i) => (depth === 16 ? v.setUint16(i * 2, x) : v.setFloat32(i * 4, x)));
      return out;
    };
    const ids = [0, 1, 2, -1];
    const layer: LayerRecord = {
      top: 0, left: 0, bottom: 1, right: 2,
      channels: ids.map((id, c) => ({ id, compression: 0, data: plane(samples[c]) })),
      blendSig: '8BIM', blendKey: 'norm', opacity: 255, clipping: 0, flags: 0, filler: 0,
      mask: new Uint8Array(0), blendRanges: new Uint8Array(0), name: new Uint8Array(4), blocks: [],
    };
    const file: PsdFile = {
      header: { version: 1, channels: 4, height: 1, width: 2, depth, mode: 3 },
      colorModeData: new Uint8Array(0), resources: [], layerInfo: { count: 1, layers: [layer] },
      hasLmi: true, globalMask: null, globalBlocks: [], lmiTrailing: new Uint8Array(0), merged: null,
    };
    return { file, layer };
  };

  test('16-bit scales instead of clamping to 255', async () => {
    const { file, layer } = fileAt(16, [[0, 65535], [32896, 0], [65535, 0], [65535, 32896]]);
    const img = (await decodeLayer(file, layer))!;
    expect([...img.data]).toEqual([0, 128, 255, 255, 255, 0, 0, 128]);
  });

  test('32-bit colour is linear light: sRGB-encoded; alpha is not', async () => {
    const { file, layer } = fileAt(32, [[0.2140411, 1], [0, 0], [1, 0], [0.5, 1]]);
    const img = (await decodeLayer(file, layer))!;
    // linear 0.214 is sRGB 0.5 (127.49… → 127); alpha 0.5 stays linear (128).
    expect([...img.data]).toEqual([127, 0, 255, 128, 255, 0, 0, 255]);
  });
});

describe('guides', () => {
  test('horizontal and vertical guides round-trip; angled ones are left out', () => {
    const ours = [
      { x: 0, y: 120, angle: 0 },
      { x: 300, y: 0, angle: Math.PI / 2 },
      { x: 10, y: 10, angle: 0.3 },
      { x: 0, y: 40, angle: Math.PI },
    ];
    const psd = guidesToPsd(ours);
    expect(psd).toEqual([
      { location: 120, direction: 'horizontal' },
      { location: 300, direction: 'vertical' },
      { location: 40, direction: 'horizontal' },
    ]);
    const back = guidesFromPsd(psd).map(({ x, y, angle }) => ({ x, y, angle }));
    expect(back).toEqual([
      { x: 0, y: 120, angle: 0 },
      { x: 300, y: 0, angle: Math.PI / 2 },
      { x: 0, y: 40, angle: 0 },
    ]);
  });
});

describe('blend modes', () => {
  test("every mode in the Layers panel maps to Photoshop's and back", () => {
    for (const { id } of GROUP_BLEND_MODES) expect(blendFromPsd(blendToPsd(id))).toBe(id);
  });

  test("all of Photoshop's modes are covered: 27 for layers, plus Pass Through for groups", () => {
    expect(BLEND_MODES.length).toBe(27);
    expect(GROUP_BLEND_MODES.length).toBe(28);
    expect(new Set(GROUP_BLEND_MODES.map((m) => blendToPsd(m.id))).size).toBe(28);
  });
});

describe('through real PSD bytes (ag-psd write → read)', () => {
  test('locks, colour labels, collapsed groups, pass through, DPI and guides survive', async () => {
    const { writePsd, readPsd } = await import('ag-psd');
    const buf = writePsd({
      width: 64,
      height: 64,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: 300,
          horizontalResolutionUnit: 'PPI',
          widthUnit: 'Inches',
          verticalResolution: 300,
          verticalResolutionUnit: 'PPI',
          heightUnit: 'Inches',
        },
        gridAndGuidesInformation: { guides: [{ location: 32, direction: 'vertical' }] },
      },
      children: [
        {
          name: 'Group',
          opened: false,
          blendMode: 'pass through',
          layerColor: 'violet',
          children: [
            {
              name: 'Locked',
              left: 0,
              top: 0,
              right: 0,
              bottom: 0,
              blendMode: 'vivid light',
              protected: { composite: true, position: true, transparency: true },
            },
          ],
        },
      ],
    });
    const psd = readPsd(buf, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    const group = psd.children![0];
    expect(group.opened).toBe(false);
    expect(blendFromPsd(group.blendMode)).toBe('pass-through');
    expect(group.layerColor).toBe('violet');
    const layer = group.children![0];
    expect(blendFromPsd(layer.blendMode)).toBe('vivid-light');
    expect(layer.protected?.composite).toBe(true);
    expect(psd.imageResources?.resolutionInfo?.horizontalResolution).toBe(300);
    expect(psd.imageResources?.gridAndGuidesInformation?.guides).toEqual([{ location: 32, direction: 'vertical' }]);
  });
});
