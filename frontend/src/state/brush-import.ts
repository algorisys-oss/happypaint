import { imageToGrain } from '../engine/brush/brush-grain';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { tipMaskToBase64 } from '../engine/brush/brush-tips';
import { coverageToTipMask, imageToTipMask } from '../engine/brush/tip-mask';
import { parseAbr } from '../storage/brush-import/abr';
import { parseProcreateFile } from '../storage/brush-import/procreate';
import { decodeHappyBrush } from '../storage/happybrush';
import { addImportedBrushes } from './custom-brushes';
import { addGrainFromData } from './custom-grains';

/**
 * Brush-file import (Phase 1 of docs/brush-import-spec.md): turn a Photoshop
 * `.abr` or Procreate `.brush`/`.brushset` into custom brushes (tip bitmaps →
 * image tips) and custom grains (texture/pattern bitmaps). Parameters beyond
 * size are ignored — each brush lands with sane defaults (Phase 2 is the
 * faithful parameter mapping). Parse warnings go to the dev console so
 * fidelity gaps are visible, never silent.
 */

export function isBrushFile(name: string): boolean {
  return /\.(abr|brush|brushset|happybrush)$/i.test(name);
}

export interface BrushImportResult {
  brushes: number;
  grains: number;
  /** False when the pack was too large for localStorage (session-only import). */
  persisted: boolean;
}

/** Neutral defaults for an imported stamp brush (parameters land in Phase 2). */
const IMPORT_DEFAULTS: BrushSettings = {
  size: 60,
  spacing: 0.12,
  hardness: 0.9,
  flow: 0.9,
  opacity: 1,
  sizePressure: 0.85,
  flowPressure: 0.3,
  smoothing: 0.15,
  wash: false,
  tiltStrength: 0,
  pressureCurve: 1,
  tipId: 'round',
  opaqueLinearize: 0.9,
};

const clampSize = (px: number): number => Math.min(512, Math.max(8, Math.round(px)));

/** Render a grayscale byte plane onto a canvas (for `imageToGrain`'s resample). */
function grayscaleToCanvas(data: Uint8Array, w: number, h: number): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = data[i];
    img.data[i * 4 + 1] = data[i];
    img.data[i * 4 + 2] = data[i];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function warn(context: string, messages: string[]): void {
  if (import.meta.env.DEV) {
    for (const m of messages) console.warn(`[brush-import] ${context}: ${m}`);
  }
}

async function importAbr(bytes: Uint8Array, stem: string): Promise<BrushImportResult> {
  const abr = await parseAbr(bytes);
  warn(stem, abr.warnings);
  const items: { name: string; settings: BrushSettings; tip?: string }[] = [];
  let grains = 0;

  for (const [i, tip] of abr.tips.entries()) {
    const mask = coverageToTipMask(tip.data, tip.width, tip.height);
    if (!mask) {
      warn(stem, [`tip #${i + 1} was empty`]);
      continue;
    }
    items.push({
      name: tip.name || `${stem} ${i + 1}`,
      settings: {
        ...IMPORT_DEFAULTS,
        // The sampled bitmap's dimensions are its authored diameter.
        size: clampSize(Math.max(tip.width, tip.height)),
      },
      tip: tipMaskToBase64(mask),
    });
  }

  for (const [i, cb] of abr.computed.entries()) {
    items.push({
      name: cb.name || `${stem} round ${i + 1}`,
      settings: {
        ...IMPORT_DEFAULTS,
        tipId: 'round',
        size: clampSize(cb.diameter),
        hardness: cb.hardness,
        spacing: Math.min(1, cb.spacing),
      },
    });
  }

  for (const p of abr.patterns) {
    const canvas = grayscaleToCanvas(p.data, p.width, p.height);
    const resampled = canvas && imageToGrain(canvas, p.width, p.height);
    if (resampled) {
      addGrainFromData(p.name, resampled);
      grains++;
    }
  }

  const { persisted } = await addImportedBrushes(items);
  return { brushes: items.length, grains, persisted };
}

async function importProcreate(bytes: Uint8Array, stem: string, filename: string): Promise<BrushImportResult> {
  const parsed = await parseProcreateFile(bytes, filename);
  const items: { name: string; settings: BrushSettings; tip?: string }[] = [];
  let grains = 0;

  for (const b of parsed) {
    const settings: BrushSettings = { ...IMPORT_DEFAULTS };

    if (b.grainPng) {
      try {
        const bmp = await createImageBitmap(new Blob([b.grainPng]));
        const data = imageToGrain(bmp, bmp.width, bmp.height);
        bmp.close();
        if (data) {
          const grain = addGrainFromData(`${b.name} grain`, data);
          // Tile size/strength are Phase-2 parameters; paper-ish defaults.
          settings.grain = { id: grain.id, scale: 90, strength: 0.35, move: 0 };
          grains++;
        }
      } catch {
        warn(stem, [`could not decode Grain.png for "${b.name}"`]);
      }
    }

    let mask: Uint8Array | null = null;
    if (b.shapePng) {
      try {
        const bmp = await createImageBitmap(new Blob([b.shapePng]));
        // Shape.png is white-on-black/transparent, so light = paint.
        mask = imageToTipMask(bmp, bmp.width, bmp.height, true);
        bmp.close();
      } catch {
        warn(stem, [`could not decode Shape.png for "${b.name}"`]);
      }
    }
    // No usable shape (round-tip brush or undecodable PNG) → default tip.
    items.push({ name: b.name, settings, tip: mask ? tipMaskToBase64(mask) : undefined });
  }

  const { persisted } = await addImportedBrushes(items);
  return { brushes: items.length, grains, persisted };
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Our own open format: settings restore verbatim, embedded tip/grain
 *  bitmaps re-link to fresh custom ids. Unresolvable custom references
 *  (a file exported without its bitmaps) degrade to safe built-ins. */
async function importHappyBrush(bytes: Uint8Array): Promise<BrushImportResult> {
  const decoded = await decodeHappyBrush(bytes);
  const settings: BrushSettings = { ...decoded.settings };
  let grains = 0;
  if (decoded.grainBase64 && settings.grain) {
    const grain = addGrainFromData(`${decoded.name} grain`, base64ToBytes(decoded.grainBase64));
    settings.grain = { ...settings.grain, id: grain.id };
    grains = 1;
  } else if (settings.grain?.id.startsWith('customgrain:')) {
    delete settings.grain;
  }
  if (!decoded.tipBase64 && settings.tipId.startsWith('custom:')) {
    settings.tipId = 'round';
  }
  const { persisted } = await addImportedBrushes([
    { name: decoded.name, settings, tip: decoded.tipBase64 },
  ]);
  return { brushes: 1, grains, persisted };
}

/**
 * Import every brush/grain in a `.abr`/`.brush`/`.brushset`/`.happybrush`
 * file into the custom libraries. Throws when the file is wholly unreadable;
 * individual malformed brushes inside a readable file are skipped (and
 * dev-logged).
 */
export async function importBrushesFromFile(file: File): Promise<BrushImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const stem = file.name.replace(/\.[a-z0-9]+$/i, '') || 'Imported';
  if (/\.abr$/i.test(file.name)) return importAbr(bytes, stem);
  if (/\.happybrush$/i.test(file.name)) return importHappyBrush(bytes);
  return importProcreate(bytes, stem, file.name);
}
