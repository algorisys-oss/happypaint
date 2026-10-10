import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readPsdFile } from './read';
import { writePsdFile } from './write';
import { layersOf } from './model';
import { PsdFormatError } from './bytes';
import { createCanvas } from '@napi-rs/canvas';
import { importPsd } from './import';
import { exportPsd } from './export';
import { mappedSigOf } from '../../engine/psd-meta';
import type { FileLayerData } from '../../engine/paint-engine';
import type { StoredNode } from '../document-db';

/**
 * Real Photoshop files, read and written back unchanged: the bytes must match.
 * The files are not in the repo (licences, size); point `PSD_CORPUS` at
 * directories or files, colon-separated, to run this:
 *   PSD_CORPUS=~/psd-samples bun run test src/storage/psd
 */
const roots = (process.env.PSD_CORPUS ?? '').split(':').filter(Boolean);
const files: string[] = [];
const walk = (p: string) => {
  if (!existsSync(p)) return;
  if (statSync(p).isDirectory()) for (const f of readdirSync(p)) walk(join(p, f));
  else if (/\.ps[db]$/i.test(p) && statSync(p).size < Number(process.env.PSD_CORPUS_MAX_MB ?? 64) * 1024 * 1024) files.push(p);
};
roots.forEach(walk);

/** Files known to be malformed (Krita's own suite excludes them too): they
 *  must be rejected with a message, not crash or hang. */
const BROKEN = new Set(['vector.psd']);
/** Files whose structure parses but whose pixels are cut short: import must
 *  reject them with a message. */
const BROKEN_PIXELS = new Set(['100x100multichannel8.psd']);

describe.skipIf(files.length === 0)('PSD corpus: read → write is byte-exact', () => {
  for (const f of files) {
    test(f.split('/').slice(-2).join('/'), () => {
      const bytes = new Uint8Array(readFileSync(f));
      if (BROKEN.has(f.split('/').pop()!)) {
        expect(() => readPsdFile(bytes)).toThrow(PsdFormatError);
        return;
      }
      const file = readPsdFile(bytes);
      const out = writePsdFile(file);
      expect(layersOf(file).length).toBeGreaterThanOrEqual(0);
      if (out.byteLength !== bytes.byteLength || !out.every((b, i) => b === bytes[i])) {
        let i = 0;
        while (i < out.byteLength && out[i] === bytes[i]) i++;
        throw new Error(`differs at byte ${i} (in ${bytes.byteLength}, out ${out.byteLength})`);
      }
    });
  }
});

describe.skipIf(files.length === 0)('PSD corpus: import → untouched export is the same file', () => {
  const toPng = async (rgba: Uint8ClampedArray, w: number, h: number) => {
    const c = createCanvas(w, h);
    const ctx = c.getContext('2d');
    const id = ctx.createImageData(w, h);
    id.data.set(rgba);
    ctx.putImageData(id, 0, 0);
    return new Blob([c.toBuffer('image/png')]);
  };
  const asFile = (n: StoredNode): FileLayerData => {
    const psd = n.psd && { ...n.psd, mappedSig: mappedSigOf(n) };
    return (n.children
      ? { ...n, psd, children: n.children.map(asFile) }
      : { ...n, psd, psdPixelsUnchanged: true, psdMaskUnchanged: true }) as FileLayerData;
  };
  for (const f of files) {
    if (BROKEN.has(f.split('/').pop()!)) continue;
    test(f.split('/').slice(-2).join('/'), async () => {
      const bytes = new Uint8Array(readFileSync(f));
      if (BROKEN_PIXELS.has(f.split('/').pop()!)) {
        await expect(importPsd(bytes, 'x', toPng)).rejects.toThrow(PsdFormatError);
        return;
      }
      const imp = await importPsd(bytes, 'x', toPng);
      const guides = (imp.guides ?? []).map((g) =>
        g.angle === 0 ? { location: g.y, direction: 'horizontal' as const } : { location: g.x, direction: 'vertical' as const },
      );
      const out = await exportPsd({
        width: imp.width, height: imp.height, dpi: imp.dpi, guides,
        nodes: imp.layers.map(asFile), composite: null, psd: imp.psd,
        decodePng: () => Promise.reject(new Error('nothing should be re-encoded')),
      });
      const back = new Uint8Array(await out.arrayBuffer());
      let i = 0;
      while (i < back.byteLength && back[i] === bytes[i]) i++;
      if (i !== bytes.byteLength || back.byteLength !== bytes.byteLength) {
        throw new Error(`differs at byte ${i} (in ${bytes.byteLength}, out ${back.byteLength})`);
      }
    }, 120_000);
  }
});
