import type { BrushSettings } from '../engine/brush/brush-presets';
import { getTip, tipMaskToBase64 } from '../engine/brush/brush-tips';
import { getGrain, grainToBase64 } from '../engine/brush/brush-grain';
import { readZip, writeZip } from './brush-import/zip';

/**
 * `.happybrush` — the open brush format (brush-import spec Phase 3, the
 * export half of competitive wedge #4: our brushes should be as easy for
 * OTHERS to import as theirs are for us).
 *
 * A `.happybrush` is a plain **stored zip**:
 *   manifest.json — { format: "happybrush", version: 1, name, settings }
 *                   where `settings` is the full BrushSettings object
 *                   (documented in engine/brush/brush-presets.ts).
 *   tip.png       — optional 128² grayscale PNG; white = full coverage.
 *                   Present when the brush uses a custom/captured image tip;
 *                   built-in tips stay as their `tipId` string.
 *   grain.png     — optional 256² grayscale PNG (tileable tooth map, white =
 *                   high). Present for custom grains; built-in grain ids stay.
 *
 * Everything is inspectable with `unzip` + any image viewer — that is the
 * point. Only user-owned bitmaps are embedded.
 */

export const HAPPYBRUSH_EXT = '.happybrush';
export const HAPPYBRUSH_VERSION = 1;

interface Manifest {
  format: 'happybrush';
  version: number;
  name: string;
  settings: BrushSettings;
}

/** Coverage/tooth bytes → grayscale PNG (white = 255). */
async function bytesToPng(data: Uint8Array, size: number): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('happybrush: no 2d context');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    img.data[i * 4] = data[i];
    img.data[i * 4 + 1] = data[i];
    img.data[i * 4 + 2] = data[i];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('happybrush: PNG encode failed');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Grayscale PNG → raw bytes (R channel), resampled square to `size`. */
async function pngToBytes(png: Uint8Array, size: number): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([png]));
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('happybrush: no 2d context');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, size, size);
  bmp.close();
  const px = ctx.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4];
  return out;
}

const isCustomTip = (tipId: string) => tipId.startsWith('custom:');
const isCustomGrain = (id: string) => id.startsWith('customgrain:');

/** Encode a brush into a `.happybrush` Blob. */
export async function encodeHappyBrush(name: string, settings: BrushSettings): Promise<Blob> {
  const files: { name: string; data: Uint8Array }[] = [];
  const out: BrushSettings = { ...settings };

  if (isCustomTip(settings.tipId)) {
    const mask = getTip(settings.tipId);
    if (mask.kind === 'image' && mask.generate) {
      const tip = mask.generate();
      files.push({ name: 'tip.png', data: await bytesToPng(tip.data, tip.size) });
      out.tipId = 'custom:embedded'; // importer re-links to the embedded PNG
    }
  }
  if (settings.grain && isCustomGrain(settings.grain.id)) {
    const g = getGrain(settings.grain.id);
    if (g) {
      const tex = g.generate();
      files.push({ name: 'grain.png', data: await bytesToPng(tex.data, tex.size) });
      out.grain = { ...settings.grain, id: 'customgrain:embedded' };
    }
  }

  const manifest: Manifest = {
    format: 'happybrush',
    version: HAPPYBRUSH_VERSION,
    name,
    settings: out,
  };
  files.unshift({
    name: 'manifest.json',
    data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
  });
  return writeZip(files);
}

export interface DecodedHappyBrush {
  name: string;
  settings: BrushSettings;
  /** base64 of the 128² tip mask when the file embeds one. */
  tipBase64?: string;
  /** base64 of the 256² grain bytes when the file embeds one. */
  grainBase64?: string;
}

/** Decode a `.happybrush` file (throws on a malformed one). */
export async function decodeHappyBrush(bytes: Uint8Array): Promise<DecodedHappyBrush> {
  const entries = readZip(bytes);
  const byName = new Map(entries.map((e) => [e.name.split('/').pop() ?? e.name, e]));
  const manifestEntry = byName.get('manifest.json');
  if (!manifestEntry) throw new Error('happybrush: no manifest.json');
  const manifest = JSON.parse(new TextDecoder().decode(await manifestEntry.data())) as Manifest;
  if (manifest.format !== 'happybrush' || typeof manifest.settings !== 'object') {
    throw new Error('happybrush: bad manifest');
  }
  if (manifest.version > HAPPYBRUSH_VERSION) {
    // Forward-compat: newer minor additions are ignorable; refuse only if
    // the file says it's a different major shape (we only have v1 so far).
    throw new Error(`happybrush: unsupported version ${manifest.version}`);
  }

  const out: DecodedHappyBrush = {
    name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim() : 'Imported brush',
    settings: manifest.settings,
  };
  const tipEntry = byName.get('tip.png');
  if (tipEntry) out.tipBase64 = tipMaskToBase64(await pngToBytes(await tipEntry.data(), 128));
  const grainEntry = byName.get('grain.png');
  if (grainEntry) out.grainBase64 = grainToBase64(await pngToBytes(await grainEntry.data(), 256));
  return out;
}
