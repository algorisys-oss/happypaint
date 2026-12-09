import { describe, expect, test } from 'bun:test';
import { writePsd } from 'ag-psd';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { decodeLayer, decodeMask, mergedPlanes } from './channels';
import { Compression } from './compression';
import { readPsdFile } from './read';
import { importPsd } from './import';
import { exportPsd } from './export';
import { recordsFromBlob } from './layer-raw';
import { compactRecord, rleRecord } from './slim';
import { layersOf, type LayerRecord, type PsdFile } from './model';
import { mappedSigOf } from '../../engine/psd-meta';
import { TILE_SIZE } from '../../engine/history/tile-grid';
import type { FileLayerData } from '../../engine/paint-engine';
import type { StoredNode } from '../document-db';

/**
 * PSD data stored compactly (v0.241.24, storage/psd/slim.ts): a layer whose
 * pixels happypaint holds exactly drops Photoshop's copy of them, the rest is
 * stored as ZIP, and export gives Photoshop back the same pixels, the same
 * records and the same merged image — as RLE, the way Photoshop writes 8-bit.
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

const W = 300, H = 280;

/** Noisy, opaque pixels: RLE can't squeeze them, so a dropped copy shows. */
const noise = (w: number, h: number, seed: number) => {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  for (let i = 0; i < w * h; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    data[i * 4] = s & 0xff;
    data[i * 4 + 1] = (s >>> 8) & 0xff;
    data[i * 4 + 2] = ((i % w) * 3) & 0xff; // a gradient: ZIP prediction helps here
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
};
/** A disc with a soft edge: semi-transparent pixels, so it can't drop its copy. */
const softDisc = (w: number, h: number) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - w / 2, y - h / 2);
      const a = Math.max(0, Math.min(255, Math.round((w / 2 - d) * 20)));
      data.set([200, (x * 5) & 0xff, 90, a], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
};

function sample(): Uint8Array {
  const buf = writePsd({
    width: W,
    height: H,
    imageData: noise(W, H, 7), // the merged image
    children: [
      { name: 'Opaque', left: 0, top: 0, right: W, bottom: H, imageData: noise(W, H, 1) },
      { name: 'Soft', left: 20, top: 30, right: 120, bottom: 130, imageData: softDisc(100, 100) },
      { name: 'Past the edge', left: 250, top: 200, right: 340, bottom: 300, imageData: noise(90, 100, 3) },
      {
        name: 'Masked',
        left: 40, top: 40, right: 140, bottom: 140,
        imageData: noise(100, 100, 5),
        mask: { left: 40, top: 40, right: 140, bottom: 140, defaultColor: 0, imageData: softDisc(100, 100) },
      },
    ],
  } as never, { generateThumbnail: false });
  return new Uint8Array(buf);
}

/** The layer's pixels as the engine hands them to export: a cropped PNG + bbox. */
async function withPixels(n: StoredNode): Promise<FileLayerData> {
  const psd = n.psd && { ...n.psd, mappedSig: mappedSigOf(n) };
  const base = { ...n, psd, psdPixelsUnchanged: true, psdMaskUnchanged: true } as FileLayerData;
  if (!n.tiles?.length) return base;
  const full = new Uint8ClampedArray(W * H * 4);
  for (const t of n.tiles) {
    const tx = (t.key >>> 16) & 0xffff, ty = t.key & 0xffff;
    const img = await decodePng(t.png);
    for (let y = 0; y < img.height; y++) {
      const dy = ty * TILE_SIZE + y;
      if (dy >= H) break;
      for (let x = 0; x < img.width; x++) {
        const dx = tx * TILE_SIZE + x;
        if (dx >= W) break;
        full.set(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4), (dy * W + dx) * 4);
      }
    }
  }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (full[(y * W + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (x1 < 0) return base;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const crop = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) crop.set(full.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x1 + 1) * 4), y * bw * 4);
  return { ...base, png: await toPng(crop, bw, bh), bbox: { x: x0, y: y0, width: bw, height: bh } };
}

const exportOf = async (imp: Awaited<ReturnType<typeof importPsd>>) =>
  readPsdFile(new Uint8Array(await (await exportPsd({
    width: imp.width, height: imp.height, dpi: imp.dpi,
    nodes: await Promise.all(imp.layers.map(withPixels)), composite: null, psd: imp.psd, decodePng,
  })).arrayBuffer()));

/** Visible pixels equal: RGBA, with every fully transparent pixel counted as one value. */
function samePixels(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3]) return false;
    if (a[i + 3] && (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2])) return false;
  }
  return true;
}

async function expectSameLayers(before: PsdFile, after: PsdFile) {
  const a = layersOf(before), b = layersOf(after);
  expect(b.length).toBe(a.length);
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i], b[i]];
    expect([y.left, y.top, y.right, y.bottom]).toEqual([x.left, x.top, x.right, x.bottom]);
    expect(y.channels.map((c) => c.id)).toEqual(x.channels.map((c) => c.id));
    expect(y.blocks.map((k) => [k.key, Buffer.from(k.data).toString('hex')])).toEqual(x.blocks.map((k) => [k.key, Buffer.from(k.data).toString('hex')]));
    expect(Buffer.from(y.mask).equals(Buffer.from(x.mask))).toBe(true);
    const [pa, pb] = [await decodeLayer(before, x), await decodeLayer(after, y)];
    expect(samePixels(pa!.data, pb!.data)).toBe(true);
    const [ma, mb] = [await decodeMask(before, x), await decodeMask(after, y)];
    expect(mb?.data).toEqual(ma?.data);
    // 8-bit goes back to Photoshop as RLE, as it writes it.
    for (const c of y.channels) expect(c.compression === Compression.Rle || c.data.byteLength === 0).toBe(true);
  }
}

const rawSize = async (n: StoredNode): Promise<number> => (n.psd?.raw.size ?? 0) + (await Promise.all((n.children ?? []).map(rawSize))).reduce((s, x) => s + x, 0);

describe('PSD data stored compactly', () => {
  test('a layer happypaint holds exactly drops its copy; the others keep theirs, compressed', async () => {
    const imp = await importPsd(sample(), 's', toPng);
    const by = Object.fromEntries(imp.layers.map((n) => [n.name, n]));
    expect(by['Opaque'].psd?.slim).toBe(true);
    expect(by['Masked'].psd?.slim).toBe(true); // opaque pixels; the soft mask is its own channel
    expect(by['Soft'].psd?.slim).toBeUndefined(); // semi-transparent: kept
    expect(by['Past the edge'].psd?.slim).toBeUndefined(); // pixels outside the canvas: kept
    expect(imp.layers.every((n) => n.psd?.compact)).toBe(true);
    const slim = (await recordsFromBlob(by['Opaque'].psd!.raw)).records[0];
    expect(slim.channels.filter((c) => c.id >= -1).every((c) => c.data.byteLength === 0)).toBe(true);
    const mask = (await recordsFromBlob(by['Masked'].psd!.raw)).records[0].channels.find((c) => c.id === -2);
    expect(mask!.data.byteLength).toBeGreaterThan(0);
  });

  test('it is much smaller than keeping everything', async () => {
    const full = await importPsd(sample(), 's', toPng, undefined, 'full');
    const compact = await importPsd(sample(), 's', toPng);
    const fullBytes = (await Promise.all(full.layers.map(rawSize))).reduce((s, x) => s + x, 0);
    const compactBytes = (await Promise.all(compact.layers.map(rawSize))).reduce((s, x) => s + x, 0);
    expect(compactBytes).toBeLessThan(fullBytes * 0.5);
    expect(compact.psd!.compact).toBe(true);
    expect(compact.psd!.shell.size).toBeLessThan(full.psd!.shell.size);
  });

  test('an untouched drawing goes back to Photoshop with the same layers, pixels and merged image', async () => {
    const bytes = sample();
    const before = readPsdFile(bytes);
    const after = await exportOf(await importPsd(bytes, 's', toPng));
    expect(after.header).toEqual(before.header);
    expect(after.resources.map((r) => r.id)).toEqual(before.resources.map((r) => r.id));
    await expectSameLayers(before, after);
    expect(after.merged?.compression).toBe(Compression.Rle);
    expect(await mergedPlanes(after)).toEqual(await mergedPlanes(before));
  });

  test('and that export opens again with the same pixels', async () => {
    const bytes = sample();
    const first = await exportOf(await importPsd(bytes, 's', toPng));
    const again = await exportOf(await importPsd(new Uint8Array((await new Blob([(await import('./write')).writePsdFile(first) as Uint8Array<ArrayBuffer>]).arrayBuffer())), 's2', toPng));
    await expectSameLayers(readPsdFile(bytes), again);
  });

  test('a painted slim layer is re-encoded like any painted layer', async () => {
    const imp = await importPsd(sample(), 's', toPng);
    const nodes = await Promise.all(imp.layers.map(withPixels));
    const opaque = nodes.find((n) => n.name === 'Opaque')!;
    opaque.psdPixelsUnchanged = false;
    opaque.png = await toPng(new Uint8ClampedArray(10 * 10 * 4).fill(255), 10, 10);
    opaque.bbox = { x: 5, y: 6, width: 10, height: 10 };
    const out = readPsdFile(new Uint8Array(await (await exportPsd({
      width: imp.width, height: imp.height, nodes, composite: new Uint8ClampedArray(W * H * 4).fill(255), psd: imp.psd, decodePng,
    })).arrayBuffer()));
    const rec = layersOf(out).find((l) => l.left === 5 && l.top === 6)!;
    expect([rec.right, rec.bottom]).toEqual([15, 16]);
    expect((await decodeLayer(out, rec))!.data.every((v) => v === 255)).toBe(true);
  });

  test('ZIP channels back to RLE: the same samples', async () => {
    // The big opaque layer: its channels are over the size worth compacting.
    const rec: LayerRecord = layersOf(readPsdFile(sample())).find((l) => l.right - l.left === W)!;
    const zipped = await compactRecord(rec, false);
    expect(zipped.channels.some((c) => c.compression === Compression.ZipPredict)).toBe(true);
    const back = await rleRecord(zipped, 8, false);
    const file = readPsdFile(sample());
    expect((await decodeLayer(file, back))!.data).toEqual((await decodeLayer(file, rec))!.data);
  });
});

describe('Keep Photoshop data off', () => {
  test('nothing of the PSD is kept, and nothing promises it goes back unchanged', async () => {
    const imp = await importPsd(sample(), 's', toPng, undefined, 'none');
    expect(imp.psd).toBeUndefined();
    expect(imp.layers.every((n) => !n.psd)).toBe(true);
    expect(imp.layers.map((n) => n.name)).toEqual(['Opaque', 'Soft', 'Past the edge', 'Masked']);
    expect(imp.notices.some((s) => s.includes('unchanged'))).toBe(false);
  });

  test('its PSD export is a new file with the same layers', async () => {
    const imp = await importPsd(sample(), 's', toPng, undefined, 'none');
    const out = await exportOf(imp);
    expect(layersOf(out).length).toBe(4);
  });
});

/**
 * Drawings imported before v0.241.24 kept every record in full; the editor
 * compacts them in the background (compact-old.ts), in-process here.
 */
describe('compacting a drawing imported before v0.241.24', () => {
  /** compactOldPsdData over a 'full' import, applying results to its nodes. */
  async function compactFull(opts: { edit?: (imp: Awaited<ReturnType<typeof importPsd>>) => void; stopAfter?: number } = {}) {
    const { compactOldPsdData } = await import('./compact-old');
    const { createCompactor } = await import('./compact-job');
    const imp = await importPsd(sample(), 's', toPng, undefined, 'full');
    const compactor = createCompactor();
    let jobs = 0;
    const result = await compactOldPsdData({
      shell: imp.psd!,
      targets: imp.layers.map((n) => ({ id: n.id, raw: n.psd!.raw, plain: !n.adjustmentKind })),
      replaceRecord: (id, was, raw, slim) => {
        const n = imp.layers.find((l) => l.id === id);
        if (!n?.psd || n.psd.raw !== was) return false;
        n.psd = { ...n.psd, raw, compact: true, ...(slim ? { slim: true as const } : {}) };
        return true;
      },
      replaceShell: async (wasSize, shell) => {
        if (imp.psd!.shell.size !== wasSize) return false;
        imp.psd = { ...imp.psd!, shell, compact: true };
        return true;
      },
      stillCurrent: () => opts.stopAfter === undefined || jobs <= opts.stopAfter,
      exec: async (job) => {
        jobs++;
        if (jobs === 2) opts.edit?.(imp); // between the shell and the first record
        return compactor.run(job);
      },
    });
    return { imp, result };
  }

  test('it ends up as small as a new import stores it', async () => {
    const { imp, result } = await compactFull();
    const fresh = await importPsd(sample(), 's', toPng);
    const slim = (l: StoredNode[]) => l.map((n) => [n.name, !!n.psd?.slim]);
    expect(slim(imp.layers)).toEqual(slim(fresh.layers));
    // A record compacting doesn't shrink (small channels) is left as it was,
    // unmarked: marking it would make older versions refuse the drawing for
    // nothing. A new import marks every record.
    expect(imp.layers.filter((n) => n.psd?.compact).map((n) => n.name)).toEqual(['Opaque', 'Masked']);
    expect(result.records).toBe(2);
    expect(result.shell).toBe(true);
    expect(imp.psd!.compact).toBe(true);
    const bytes = (await Promise.all(imp.layers.map(rawSize))).reduce((s, x) => s + x, 0);
    const freshBytes = (await Promise.all(fresh.layers.map(rawSize))).reduce((s, x) => s + x, 0);
    expect(bytes).toBe(freshBytes);
    expect(result.saved).toBeGreaterThan(0);
  });

  test('and it still goes back to Photoshop with the same layers, pixels and merged image', async () => {
    const before = readPsdFile(sample());
    const { imp } = await compactFull();
    const after = await exportOf(imp);
    await expectSameLayers(before, after);
    expect(await mergedPlanes(after)).toEqual(await mergedPlanes(before));
  });

  test('a layer whose record changed meanwhile keeps the new one', async () => {
    const other = new Blob([new Uint8Array([1, 2, 3])]);
    const { imp, result } = await compactFull({ edit: (i) => (i.layers.find((n) => n.name === 'Opaque')!.psd!.raw = other) });
    const opaque = imp.layers.find((n) => n.name === 'Opaque')!;
    expect(opaque.psd!.raw).toBe(other);
    expect(opaque.psd!.compact).toBeUndefined();
    expect(result.records).toBe(1); // Masked; the other two gain nothing
  });

  test('leaving the drawing stops it', async () => {
    const { imp, result } = await compactFull({ stopAfter: 2 }); // the shell and one record
    expect(result.records).toBe(1);
    expect(imp.layers.filter((n) => n.psd?.compact).length).toBe(1);
  });
});
