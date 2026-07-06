import { imageToGrain } from '../engine/brush/brush-grain';
import type { BrushSettings } from '../engine/brush/brush-presets';
import { tipMaskToBase64 } from '../engine/brush/brush-tips';
import { coverageToTipMask, imageToTipMask, transformCoverage } from '../engine/brush/tip-mask';
import { parseAbr } from '../storage/brush-import/abr';
import { mapAbrDescriptor } from '../storage/brush-import/abr-mapping';
import { parseProcreateFile } from '../storage/brush-import/procreate';
import { decodeHappyBrush } from '../storage/happybrush';
import { addImportedBrushes, patchCustomBrush } from './custom-brushes';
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

/**
 * Procreate archive → settings (Phase 2, best-effort: these keys are
 * community-documented rather than corpus-observed — see the caveats column
 * of the mapping table in docs/brush-import-spec.md).
 */
function mapProcreateParams(params?: Record<string, unknown>): Partial<BrushSettings> {
  if (!params) return {};
  const s: Partial<BrushSettings> = {};
  const n = (k: string): number | null =>
    typeof params[k] === 'number' && Number.isFinite(params[k]) ? (params[k] as number) : null;

  const paintSize = n('paintSize');
  // paintSize is a 0..1 fraction of Procreate's max-size slider; 250px reads
  // close for typical canvases (caveat).
  if (paintSize !== null) s.size = clampSize(paintSize * 250);
  const spacing = n('plotSpacing');
  if (spacing !== null && spacing > 0) s.spacing = Math.min(4, Math.max(0.02, spacing));
  const opacity = n('paintOpacity');
  if (opacity !== null) s.opacity = Math.min(1, Math.max(0.05, opacity));
  const pSize = n('dynamicsPressureSize');
  if (pSize !== null) s.sizePressure = Math.min(1, Math.max(0, pSize));
  const pOpacity = n('dynamicsPressureOpacity');
  if (pOpacity !== null) s.flowPressure = Math.min(1, Math.max(0, pOpacity));

  const dyn: NonNullable<BrushSettings['dynamics']> = {};
  const jSize = n('dynamicsJitterSize');
  if (jSize !== null && jSize > 0) {
    dyn.size = [{ sensor: 'random', curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }], min: Math.max(0.05, 1 - jSize), max: 1 }];
  }
  const jOpacity = n('dynamicsJitterOpacity');
  if (jOpacity !== null && jOpacity > 0) {
    dyn.flow = [{ sensor: 'random', curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }], min: Math.max(0.05, 1 - jOpacity), max: 1 }];
  }
  // Stamp scatter/rotation — the mechanics that turn a clump shape (grass,
  // foliage, stipple) into a scattered mark. Procreate splits these two ways
  // and they map to *different* engine fields, so keep them distinct:
  //   • StrokePath "Jitter" (plotJitter) = POSITIONAL offset of each stamp off
  //     the path → dyn.scatter (fraction of size). Values can exceed 1.
  //   • Shape "Scatter" (shapeScatter)   = ROTATIONAL jitter per stamp
  //     → dyn.rotation.jitter (0..1 → ±jitter·π).
  //   • Shape "Rotation" (shapeRotation) = align the stamp to the stroke
  //     direction → dyn.rotation.source 'angle' (sign just flips the heading).
  const posJitter = n('plotJitter');
  if (posJitter !== null && posJitter > 0) dyn.scatter = Math.min(2, posJitter);

  const rot: NonNullable<typeof dyn.rotation> = { source: 'none' };
  const rotScatter = n('shapeScatter');
  if (rotScatter !== null && rotScatter > 0) rot.jitter = Math.min(1, rotScatter);
  const rotation = n('shapeRotation');
  if (rotation !== null && Math.abs(rotation) > 0.25) rot.source = 'angle';
  if (rot.source === 'angle' || rot.jitter) dyn.rotation = rot;

  if (Object.keys(dyn).length) s.dynamics = dyn;
  return s;
}

async function importAbr(bytes: Uint8Array, stem: string): Promise<BrushImportResult> {
  const abr = await parseAbr(bytes);
  warn(stem, abr.warnings);
  const items: { name: string; settings: BrushSettings; tip?: string }[] = [];
  // Phase 2 bookkeeping: item index → its samp UUID (dual-brush link targets)
  // and → the dual tip UUID it wants as a maskTip; resolved after creation.
  const itemUuid: (string | undefined)[] = [];
  const itemDualUuid: (string | undefined)[] = [];
  const unmappedAll = new Set<string>();
  let grains = 0;

  for (const [i, tip] of abr.tips.entries()) {
    // Parameter mapping (Phase 2): the preset's descriptor, when linked.
    const mapped = tip.desc ? mapAbrDescriptor(tip.desc) : null;
    mapped?.unmapped.forEach((u) => unmappedAll.add(u));

    // Bake the tip block's fixed angle/roundness/flips into the bitmap.
    let cov: Uint8Array = tip.data;
    let cw = tip.width;
    let ch = tip.height;
    if (mapped?.tipTransform) {
      const t = transformCoverage(cov, cw, ch, mapped.tipTransform);
      if (t) {
        cov = t.data;
        cw = t.width;
        ch = t.height;
      }
    }
    const mask = coverageToTipMask(cov, cw, ch);
    if (!mask) {
      warn(stem, [`tip #${i + 1} was empty`]);
      continue;
    }
    items.push({
      name: tip.name || `${stem} ${i + 1}`,
      settings: {
        ...IMPORT_DEFAULTS,
        // The sampled bitmap's dimensions are its authored diameter (the
        // descriptor's Dmtr overrides this when present).
        size: clampSize(Math.max(tip.width, tip.height)),
        ...(mapped?.settings ?? {}),
      },
      tip: tipMaskToBase64(mask),
    });
    itemUuid.push(tip.uuid);
    itemDualUuid.push(mapped?.dualTipUuid);
  }
  if (unmappedAll.size) {
    warn(stem, [`unmapped descriptor features: ${[...unmappedAll].join('; ')}`]);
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

  const { persisted, created } = await addImportedBrushes(items);

  // Dual-brush links: the descriptor names another sampled tip by UUID; if
  // that tip was imported in this pack, wire it up as our maskTip.
  const tipIdByUuid = new Map<string, string>();
  for (let i = 0; i < created.length; i++) {
    const u = itemUuid[i];
    if (u && created[i].tipId.startsWith('custom:')) tipIdByUuid.set(u, created[i].tipId);
  }
  for (let i = 0; i < created.length; i++) {
    const dual = itemDualUuid[i];
    if (!dual) continue;
    const maskTipId = tipIdByUuid.get(dual);
    if (maskTipId) patchCustomBrush(created[i].id, { maskTip: { id: maskTipId, strength: 0.7 } });
    else warn(stem, [`dual-brush tip ${dual} not in this pack (maskTip skipped)`]);
  }

  return { brushes: items.length, grains, persisted };
}

async function importProcreate(bytes: Uint8Array, stem: string, filename: string): Promise<BrushImportResult> {
  const parsed = await parseProcreateFile(bytes, filename);
  const items: { name: string; settings: BrushSettings; tip?: string }[] = [];
  let grains = 0;

  for (const b of parsed) {
    const settings: BrushSettings = { ...IMPORT_DEFAULTS, ...mapProcreateParams(b.params) };

    if (b.grainPng) {
      try {
        const bmp = await createImageBitmap(new Blob([b.grainPng]));
        const data = imageToGrain(bmp, bmp.width, bmp.height);
        bmp.close();
        if (data) {
          const grain = addGrainFromData(`${b.name} grain`, data);
          // textureScale/Depth from the archive when present (0..1 fractions,
          // community-documented); paper-ish defaults otherwise.
          const tScale = typeof b.params?.['textureScale'] === 'number' ? (b.params['textureScale'] as number) : null;
          const tDepth = typeof b.params?.['textureDepth'] === 'number' ? (b.params['textureDepth'] as number) : null;
          settings.grain = {
            id: grain.id,
            scale: tScale !== null ? Math.round(30 + Math.min(1, Math.max(0, tScale)) * 170) : 90,
            strength: tDepth !== null ? Math.min(1, Math.max(0.05, tDepth)) : 0.35,
            move: 0,
          };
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
        // Shape.png ships in both polarities (white-on-black *and* grey-on-white
        // botanical/grain shapes), so let the decoder pick per image.
        mask = imageToTipMask(bmp, bmp.width, bmp.height, 'auto');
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
