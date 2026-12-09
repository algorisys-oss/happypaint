import { describe, expect, test } from 'bun:test';
import { writePsd } from 'ag-psd';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { decodeRle, encodeRle, predict, unpredict } from './compression';
import { decodeLayer } from './channels';
import { readPsdFile } from './read';
import { writePsdFile } from './write';
import { importPsd } from './import';
import { exportPsd } from './export';
import { layersOf, LONG_KEYS } from './model';
import { PsdFormatError } from './bytes';
import { mappedSigOf } from '../../engine/psd-meta';
import type { FileLayerData } from '../../engine/paint-engine';
import type { StoredNode } from '../document-db';

/**
 * Phase 2 of docs/psd-parity-spec.md: our own PSD container. Files are made
 * with ag-psd's writer (independent of ours) and pushed through import →
 * export the way the app does it, with PNGs encoded by @napi-rs/canvas.
 * `corpus.test.ts` runs the same checks on real Photoshop files when
 * PSD_CORPUS points at some.
 */

const toPng = async (rgba: Uint8ClampedArray, w: number, h: number) => {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const id = ctx.createImageData(w, h);
  id.data.set(rgba);
  ctx.putImageData(id, 0, 0);
  return new Blob([c.toBuffer('image/png')]);
};
const decodePng = async (b: Blob) => {
  const img = await loadImage(Buffer.from(await b.arrayBuffer()));
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, img.width, img.height);
  return { data: new Uint8ClampedArray(d.data), width: img.width, height: img.height };
};

const solid = (w: number, h: number, rgba: number[]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};

/** A small layered PSD: background, a group with two layers (one masked), text-ish block. */
function sample(): Uint8Array {
  const buf = writePsd({
    width: 64,
    height: 48,
    children: [
      { name: 'Background', left: 0, top: 0, right: 64, bottom: 48, imageData: solid(64, 48, [240, 230, 210, 255]) },
      {
        name: 'Group',
        opened: false,
        blendMode: 'pass through',
        children: [
          { name: 'Red', left: 4, top: 4, right: 24, bottom: 20, blendMode: 'multiply', imageData: solid(20, 16, [200, 40, 30, 255]) },
          {
            name: 'Blue',
            left: 30, top: 10, right: 60, bottom: 40,
            opacity: 0.5,
            layerColor: 'blue',
            imageData: solid(30, 30, [30, 60, 200, 255]),
            mask: { left: 30, top: 10, right: 60, bottom: 40, defaultColor: 0, imageData: solid(30, 30, [255, 255, 255, 255]) },
          },
        ],
      },
    ],
  } as never, { generateThumbnail: false });
  return new Uint8Array(buf);
}

/** What serializeLayersForFile would hand the writer for an untouched document. */
function asFile(n: StoredNode, edited: Set<string> = new Set()): FileLayerData {
  const psd = n.psd && { ...n.psd, mappedSig: mappedSigOf(n) };
  if (n.children) return { ...n, psd, children: n.children.map((c) => asFile(c, edited)) } as FileLayerData;
  const changed = edited.has(n.name);
  return { ...n, psd, psdPixelsUnchanged: !changed, psdMaskUnchanged: !changed } as FileLayerData;
}

describe('compression', () => {
  test('RLE round-trips rows of runs and literals', () => {
    const rows = 3, w = 300;
    const plane = new Uint8Array(rows * w);
    for (let i = 0; i < plane.length; i++) plane[i] = i % 97 < 40 ? 7 : (i * 31) & 0xff;
    for (const psb of [false, true]) expect(decodeRle(encodeRle(plane, rows, w, psb), rows, w, psb)).toEqual(plane);
  });

  test('ZIP prediction undoes itself at 8, 16 and 32 bits', () => {
    for (const depth of [8, 16, 32]) {
      const rows = 4, w = 17, n = rows * w * (depth / 8);
      const plane = new Uint8Array(n).map((_, i) => (i * 73 + 11) & 0xff);
      expect(unpredict(predict(plane, rows, w, depth), rows, w, depth)).toEqual(plane);
    }
  });
});

describe('container', () => {
  test('read → write gives back the same bytes', () => {
    const bytes = sample();
    expect(writePsdFile(readPsdFile(bytes))).toEqual(bytes);
  });

  test('a truncated file fails with a message, or opens what is there — never a crash', async () => {
    const bytes = sample();
    // Cut inside the structure: rejected with a PsdFormatError.
    for (const cut of [10, 200, 2000]) expect(() => readPsdFile(bytes.slice(0, cut))).toThrow(PsdFormatError);
    // Cut inside the merged image (the end of the file): the layers still open.
    const imp = await importPsd(bytes.slice(0, bytes.length - 50), 'cut', toPng);
    expect(imp.layers.length).toBe(2);
  });
});

describe('import → export', () => {
  test('the layer tree comes in: group, pass through, blend, opacity, label, mask, collapsed', async () => {
    const imp = await importPsd(sample(), 'sample', toPng);
    expect(imp.layers.map((n) => n.name)).toEqual(['Background', 'Group']);
    const group = imp.layers[1];
    expect(group.blendMode).toBe('pass-through');
    expect(group.collapsed).toBe(true);
    const [red, blue] = group.children!;
    expect(red.blendMode).toBe('multiply');
    expect(blue.opacity).toBeCloseTo(0.5, 2);
    expect(blue.colorLabel).toBe('blue');
    expect(blue.maskTiles?.length).toBeGreaterThan(0); // every mask tile present
    expect(imp.layers.every((n) => n.psd)).toBe(true);
  });

  test('an untouched document exports as the very same file', async () => {
    const bytes = sample();
    const imp = await importPsd(bytes, 'sample', toPng, undefined, 'full');
    const out = await exportPsd({
      width: imp.width, height: imp.height, dpi: imp.dpi,
      nodes: imp.layers.map((n) => asFile(n)), composite: null, psd: imp.psd, decodePng,
    });
    expect(new Uint8Array(await out.arrayBuffer())).toEqual(bytes);
  });

  test('a renamed, re-blended layer keeps its pixels and changes only what changed', async () => {
    const bytes = sample();
    const imp = await importPsd(bytes, 'sample', toPng, undefined, 'full');
    const nodes = imp.layers.map((n) => asFile(n));
    const red = nodes[1].children![0];
    red.name = 'Crimson';
    red.blendMode = 'screen';
    const out = readPsdFile(new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: new Uint8ClampedArray(imp.width * imp.height * 4).fill(255), psd: imp.psd, decodePng,
    })).arrayBuffer()));
    const before = layersOf(readPsdFile(bytes));
    const after = layersOf(out);
    const i = before.findIndex((l) => l.blendKey === 'mul ');
    expect(after[i].blendKey).toBe('scrn');
    expect(after[i].channels).toEqual(before[i].channels); // pixels untouched, byte for byte
    const re = await importPsd(new Uint8Array(await new Blob([writePsdFile(out) as Uint8Array<ArrayBuffer>]).arrayBuffer()), 'x', toPng);
    expect(re.layers[1].children![0].name).toBe('Crimson');
  });

  test('a painted layer is re-encoded, and its content blocks go', async () => {
    const bytes = sample();
    const imp = await importPsd(bytes, 'sample', toPng);
    const nodes = imp.layers.map((n) => asFile(n, new Set(['Red'])));
    const red = nodes[1].children![0];
    // The engine hands over the painted pixels as a cropped PNG + bbox.
    red.png = await toPng(solid(10, 10, [10, 200, 10, 255]).data, 10, 10);
    red.bbox = { x: 2, y: 2, width: 10, height: 10 };
    const out = readPsdFile(new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: null, psd: imp.psd, decodePng,
    })).arrayBuffer()));
    const re = await importPsd(writePsdFile(out), 'x', toPng);
    expect(re.layers[1].children!.map((n) => n.name)).toEqual(['Red', 'Blue']);
    const rec = layersOf(out).find((l) => l.left === 2 && l.top === 2)!;
    expect([rec.right, rec.bottom]).toEqual([12, 12]);
  });
});

describe('Color Lookup (phase 3d)', () => {
  /** A swap-red-and-blue .cube, as Photoshop embeds it, plus a stand-in profile. */
  const swapCube = () => {
    const rows: string[] = [];
    for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push(`${b} ${g} ${r}`);
    return `#Created by: a test\r\nLUT_3D_SIZE 2\r\n${rows.join('\r\n')}\r\n`;
  };
  const withLookup = () =>
    new Uint8Array(writePsd({
      width: 16,
      height: 16,
      children: [
        { name: 'Background', left: 0, top: 0, right: 16, bottom: 16, imageData: solid(16, 16, [200, 100, 50, 255]) },
        {
          name: 'Swap',
          adjustment: {
            type: 'color lookup',
            lookupType: '3dlut',
            name: 'Swap.CUBE',
            dither: true,
            profile: new Uint8Array([0, 0, 1, 2, 3, 4, 5, 6]),
            lutFormat: 'cube',
            lut3DFileData: new TextEncoder().encode(swapCube()),
            lut3DFileName: 'Swap.CUBE',
          },
        },
      ],
    } as never, { generateThumbnail: false }));

  test('comes in live with its table, and an untouched file exports byte-identical (profile and all)', async () => {
    const bytes = withLookup();
    const imp = await importPsd(bytes, 'lut', toPng, undefined, 'full');
    const node = imp.layers[1];
    expect(node.adjustmentKind).toBe('color-lookup');
    expect(node.adjustmentParams?.lut?.text).toBe(swapCube());
    const out = await exportPsd({
      width: imp.width, height: imp.height, dpi: imp.dpi,
      nodes: imp.layers.map((n) => asFile(n)), composite: null, psd: imp.psd, decodePng,
    });
    expect(new Uint8Array(await out.arrayBuffer())).toEqual(bytes);
  });

  test('a replaced table is written as the new file, without the stale profile', async () => {
    const imp = await importPsd(withLookup(), 'lut', toPng);
    const nodes = imp.layers.map((n) => asFile(n));
    const id = 'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n';
    nodes[1].adjustmentParams = { lut: { format: 'cube', name: 'Identity.cube', text: id } };
    const out = new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: null, psd: imp.psd, decodePng,
    })).arrayBuffer());
    const re = await importPsd(out, 'x', toPng);
    expect(re.layers[1].adjustmentParams?.lut).toEqual({ format: 'cube', name: 'Identity.cube', text: id });
    const { readPsd } = await import('ag-psd');
    const ag = readPsd(out, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
    expect((ag.children![1].adjustment as { profile?: unknown }).profile).toBeUndefined();
  });
});

describe('mask density / feather and Blend If (phase 3e)', () => {
  const looked = () =>
    new Uint8Array(writePsd({
      width: 16,
      height: 16,
      children: [
        { name: 'Background', left: 0, top: 0, right: 16, bottom: 16, imageData: solid(16, 16, [40, 40, 40, 255]) },
        {
          name: 'Looked', left: 0, top: 0, right: 16, bottom: 16, imageData: solid(16, 16, [250, 120, 20, 255]),
          mask: { left: 0, top: 0, right: 16, bottom: 16, defaultColor: 255, imageData: solid(16, 16, [0, 0, 0, 255]), userMaskDensity: 0.6, userMaskFeather: 4 },
          blendingRanges: {
            compositeGrayBlendSource: [0, 0, 180, 220],
            compositeGraphBlendDestinationRange: [30, 60, 255, 255],
            ranges: [0, 1, 2].map(() => ({ sourceRange: [0, 0, 255, 255], destRange: [0, 0, 255, 255] })),
          },
        },
      ],
    } as never, { generateThumbnail: false }));

  test('they come in as the layer’s look, and an untouched file exports byte-identical', async () => {
    const bytes = looked();
    const imp = await importPsd(bytes, 'look', toPng, undefined, 'full');
    const n = imp.layers[1];
    expect(n.maskDensity).toBeCloseTo(0.6, 2);
    expect(n.maskFeather).toBe(4);
    expect(n.blendIf![0]).toEqual({ src: [0, 0, 180, 220], dst: [30, 60, 255, 255] });
    const out = await exportPsd({
      width: imp.width, height: imp.height, dpi: imp.dpi,
      nodes: imp.layers.map((x) => asFile(x)), composite: null, psd: imp.psd, decodePng,
    });
    expect(new Uint8Array(await out.arrayBuffer())).toEqual(bytes);
  });

  test('an edit is written back; the pixels, the mask and the rest of the record stay', async () => {
    const bytes = looked();
    const imp = await importPsd(bytes, 'look', toPng, undefined, 'full');
    const nodes = imp.layers.map((x) => asFile(x));
    nodes[1].maskDensity = 0.25;
    nodes[1].maskFeather = undefined;
    nodes[1].blendIf = [{ src: [0, 0, 255, 255], dst: [100, 100, 255, 255] }];
    const out = new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: new Uint8ClampedArray(16 * 16 * 4).fill(255), psd: imp.psd, decodePng,
    })).arrayBuffer());
    const re = await importPsd(out, 'x', toPng);
    expect(re.layers[1].maskDensity).toBeCloseTo(0.25, 2);
    expect(re.layers[1].maskFeather).toBeUndefined();
    expect(re.layers[1].blendIf![0].dst).toEqual([100, 100, 255, 255]);
    const [a, b] = [layersOf(readPsdFile(bytes))[1], layersOf(readPsdFile(out))[1]];
    expect(b.channels).toEqual(a.channels); // pixels and mask, byte for byte
  });
});

describe('vector masks (phase 3e)', () => {
  const tri = [
    { linked: true, points: [8, 4, 8, 4, 8, 4] },
    { linked: true, points: [28, 28, 28, 28, 28, 28] },
    { linked: true, points: [4, 28, 4, 28, 4, 28] },
  ];
  const masked = () =>
    new Uint8Array(writePsd({
      width: 32,
      height: 32,
      children: [
        { name: 'Background', left: 0, top: 0, right: 32, bottom: 32, imageData: solid(32, 32, [255, 255, 255, 255]) },
        {
          name: 'Cut', left: 0, top: 0, right: 32, bottom: 32, imageData: solid(32, 32, [200, 30, 30, 255]),
          vectorMask: { paths: [{ open: false, operation: 'combine', fillRule: 'non-zero', knots: tri }] },
        },
      ],
    } as never, { generateThumbnail: false }));

  test('comes in live as paths; an untouched file exports byte-identical', async () => {
    const bytes = masked();
    const imp = await importPsd(bytes, 'vm', toPng, undefined, 'full');
    const vm = imp.layers[1].vectorMask!;
    expect(vm.paths).toHaveLength(1);
    expect(vm.paths[0].knots.map((k) => [Math.round(k[2]), Math.round(k[3])])).toEqual([[8, 4], [28, 28], [4, 28]]);
    expect(imp.notices.join(' ')).not.toContain('shapes');
    const out = await exportPsd({
      width: imp.width, height: imp.height, dpi: imp.dpi,
      nodes: imp.layers.map((x) => asFile(x)), composite: null, psd: imp.psd, decodePng,
    });
    expect(new Uint8Array(await out.arrayBuffer())).toEqual(bytes);
  });

  test('painted: the pixels are re-encoded and the vector mask is kept', async () => {
    const imp = await importPsd(masked(), 'vm', toPng);
    const nodes = imp.layers.map((x) => asFile(x, new Set(['Cut'])));
    nodes[1].png = await toPng(solid(32, 32, [10, 200, 10, 255]).data, 32, 32);
    nodes[1].bbox = { x: 0, y: 0, width: 32, height: 32 };
    const out = new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: null, psd: imp.psd, decodePng,
    })).arrayBuffer());
    const re = await importPsd(out, 'x', toPng);
    expect(re.layers[1].vectorMask?.paths[0].knots).toHaveLength(3);
  });

  test('edited, it is written back; deleted, it is gone', async () => {
    const imp = await importPsd(masked(), 'vm', toPng);
    const run = async (vm: typeof imp.layers[1]['vectorMask']) => {
      const nodes = imp.layers.map((x) => asFile(x));
      nodes[1].vectorMask = vm;
      const out = new Uint8Array(await (await exportPsd({
        width: imp.width, height: imp.height, nodes, composite: null, psd: imp.psd, decodePng,
      })).arrayBuffer());
      return (await importPsd(out, 'x', toPng)).layers[1].vectorMask;
    };
    const edited = { ...imp.layers[1].vectorMask!, invert: true };
    expect((await run(edited))?.invert).toBe(true);
    expect(await run(undefined)).toBeUndefined();
  });
});

describe('knockout (phase 3e)', () => {
  const knocked = () =>
    new Uint8Array(writePsd({
      width: 16,
      height: 16,
      children: [
        { name: 'Background', left: 0, top: 0, right: 16, bottom: 16, imageData: solid(16, 16, [255, 255, 255, 255]) },
        { name: 'Hole', left: 0, top: 0, right: 16, bottom: 16, knockout: true, imageData: solid(16, 16, [0, 0, 0, 255]) },
      ],
    } as never, { generateThumbnail: false }));

  test('the knko byte comes in (1 = shallow); untouched, the file is byte-identical', async () => {
    const bytes = knocked();
    const imp = await importPsd(bytes, 'ko', toPng, undefined, 'full');
    expect(imp.layers.map((l) => l.knockout)).toEqual([undefined, 'shallow']);
    const out = await exportPsd({
      width: imp.width, height: imp.height, dpi: imp.dpi,
      nodes: imp.layers.map((x) => asFile(x)), composite: null, psd: imp.psd, decodePng,
    });
    expect(new Uint8Array(await out.arrayBuffer())).toEqual(bytes);
  });

  test('deep is written as 2 (beyond ag-psd\'s boolean); none removes the block', async () => {
    const imp = await importPsd(knocked(), 'ko', toPng);
    const run = async (k: 'shallow' | 'deep' | undefined) => {
      const nodes = imp.layers.map((x) => asFile(x));
      nodes[1].knockout = k;
      const out = new Uint8Array(await (await exportPsd({
        width: imp.width, height: imp.height, nodes, composite: null, psd: imp.psd, decodePng,
      })).arrayBuffer());
      return (await importPsd(out, 'x', toPng)).layers[1].knockout;
    };
    expect(await run('deep')).toBe('deep');
    expect(await run(undefined)).toBeUndefined();
    expect(await run('shallow')).toBe('shallow');
  });
});

describe('PSB (large document format)', () => {
  test('the same layers as PSB (8-byte lengths) decode to the same pixels', async () => {
    const psd = readPsdFile(sample());
    const file = readPsdFile(sample());
    // Raw channels are the same in both formats (RLE row tables are not).
    for (const l of layersOf(file)) {
      const w = l.right - l.left;
      const h = l.bottom - l.top;
      for (const ch of l.channels) {
        if (ch.compression !== 1) continue;
        const cw = ch.id === -2 ? 30 : w;
        const chh = ch.id === -2 ? 30 : h;
        ch.data = decodeRle(ch.data, chh, cw, false);
        ch.compression = 0;
      }
    }
    file.header.version = 2;
    const mark = (blocks: { key: string; long: boolean }[]) => blocks.forEach((b) => (b.long = LONG_KEYS.has(b.key)));
    mark(file.globalBlocks);
    layersOf(file).forEach((l) => mark(l.blocks));
    file.merged = null;
    const bytes = writePsdFile(file);
    const back = readPsdFile(bytes);
    expect(back.header.version).toBe(2);
    expect(writePsdFile(back)).toEqual(bytes); // byte-exact in PSB too
    const a = layersOf(psd);
    const b = layersOf(back);
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) {
      const pa = await decodeLayer(psd, a[i]);
      const pb = await decodeLayer(back, b[i]);
      expect(pb?.data).toEqual(pa?.data);
    }
  });
});
