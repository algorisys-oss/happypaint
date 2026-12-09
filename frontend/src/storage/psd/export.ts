import type { Layer as AgLayer } from 'ag-psd';
import { sameVectorMask, vectorMaskFromPsd, vectorMaskToPsd } from './vector-mask-map';
import { readBlendIf, readMaskParams, sameBlendIf, writeBlendIf, writeMaskParams } from './mask-params';
import { blendIfIsOff } from '../../engine/look-meta';
import { fromBlendMode } from 'ag-psd/dist-es/helpers';
import type { FileLayerData } from '../../engine/paint-engine';
import type { StoredPsdDoc } from '../document-db';
import { blendToPsd } from '../../engine/psd-blend';
import { globalLightOf } from '../../engine/styles/layer-styles';
import { adjustmentToPsd, fillToPsd } from '../psd-map';
import { stylesToPsd } from '../psd-effects';
import { mappedSigOf } from '../../engine/psd-meta';
import { agLayerOf, readResources, writeBlock, writeResource } from './blocks';
import { Writer } from './bytes';
import { Compression } from './compression';
import { colorChannels, encodeChannels, encodeMaskChannel, mergedPlanes } from './channels';
import { recordsFromBlob } from './layer-raw';
import { refillSlim, rleImage, rleMerged, rleRecord } from './slim';
import { ColorMode, type ImageResource, type LayerRecord, type PsdFile, type TaggedBlock } from './model';
import { readPsdFile } from './read';
import { writePsdFile } from './write';

/**
 * export — our document as a PSD, through our own writer (phase 2 of
 * docs/psd-parity-spec.md).
 *
 * A document that came from a PSD is written around its original shell —
 * header (colour mode, depth, PSB), resources, global blocks, extra channels —
 * and every layer whose pixels are unchanged goes back as its original record:
 * channel bytes as they came (16-bit samples, CMYK inks), text / smart object /
 * vector blocks included, with only the properties the artist can change here
 * patched in. Edited and new layers are encoded at the file's mode and depth;
 * an edited layer loses the blocks that described its old content.
 *
 * A document that never was a PSD is written as 8-bit RGB.
 */

export interface PsdExportInput {
  width: number;
  height: number;
  dpi?: number;
  guides?: { location: number; direction: 'horizontal' | 'vertical' }[];
  nodes: FileLayerData[];
  /** The flattened picture, 8-bit straight RGBA, document-sized. */
  composite: Uint8ClampedArray | null;
  /** The original file shell, when the document came from a PSD. */
  psd: StoredPsdDoc | null;
  /** Decode a stored PNG to straight RGBA. */
  decodePng: (png: Blob) => Promise<{ data: Uint8ClampedArray; width: number; height: number }>;
}

/** Blocks that describe a layer's content: dropped when its pixels change. */
const CONTENT_KEYS = new Set([
  'TySh', 'tySh', 'SoLd', 'PlLd', 'SoLE', 'vmsk', 'vsms', 'vstk', 'vogk', 'vscg', 'vowv', 'sn2P', 'shmd',
  'levl', 'curv', 'brit', 'expA', 'vibA', 'hue2', 'hue ', 'blnc', 'blwh', 'phfl', 'mixr', 'clrL', 'nvrt', 'post', 'thrs', 'grdm', 'selc',
  'SoCo', 'GdFl', 'PtFl', 'FMsk', 'artb', 'artd', 'abdd',
]);
const EFFECT_KEYS = new Set(['lfx2', 'lmfx', 'lrFX']);
const ADJUST_KEYS = ['levl', 'curv', 'brit', 'expA', 'vibA', 'hue2', 'blnc', 'blwh', 'phfl', 'mixr', 'clrL', 'nvrt', 'post', 'thrs', 'grdm', 'selc'];
const FILL_KEYS = ['SoCo', 'GdFl', 'PtFl'];

function pascalName(name: string): Uint8Array {
  const ascii = [...name].map((c) => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63)).slice(0, 255);
  const total = Math.ceil((1 + ascii.length) / 4) * 4;
  const out = new Uint8Array(total);
  out[0] = ascii.length;
  out.set(ascii, 1);
  return out;
}

const blendKey = (mode: FileLayerData['blendMode'], group: boolean): string => {
  const friendly = blendToPsd(mode === 'pass-through' && !group ? 'normal' : mode);
  return (fromBlendMode as Record<string, string>)[friendly] ?? 'norm';
};

/** Replace (or insert, before `before` keys) the block `key`; null removes it. */
function setBlock(rec: LayerRecord, key: string, block: TaggedBlock | null): void {
  const i = rec.blocks.findIndex((b) => b.key === key);
  if (block) {
    if (i >= 0) rec.blocks[i] = block;
    else rec.blocks.push(block);
  } else if (i >= 0) {
    rec.blocks.splice(i, 1);
  }
}

function emptyRecord(): LayerRecord {
  return {
    top: 0, left: 0, bottom: 0, right: 0,
    channels: [],
    blendSig: '8BIM', blendKey: 'norm', opacity: 255, clipping: 0, flags: 0, filler: 0,
    mask: new Uint8Array(0), blendRanges: new Uint8Array(0),
    name: pascalName(''),
    blocks: [],
  };
}

/** The fields we patch, as ag-psd sees them, for a block-by-block compare. */
function propsOf(n: FileLayerData): Partial<AgLayer> & { fillOpacity?: number } {
  const p: Partial<AgLayer> & { fillOpacity?: number } = { name: n.name };
  if (n.locked || n.alphaLock) p.protected = { composite: !!n.locked, position: !!n.locked, transparency: !!(n.locked || n.alphaLock) };
  else p.protected = { composite: false, position: false, transparency: false };
  p.layerColor = n.colorLabel ?? 'none';
  if (n.styles && n.styles.fillOpacity < 1) p.fillOpacity = n.styles.fillOpacity;
  return p;
}

/**
 * Patch the artist-editable properties onto `rec`. A block is regenerated
 * only when its value differs from what the record already says, so an
 * untouched layer keeps its bytes.
 */
function patchProps(rec: LayerRecord, n: FileLayerData, ctx: { width: number; height: number }, group: boolean): boolean {
  const was = agLayerOf(rec, ctx, '');
  const want = propsOf(n);
  const before = `${rec.opacity},${rec.flags},${rec.clipping},${rec.blendKey},${rec.blocks.length}`;
  const blocksBefore = rec.blocks.slice();
  rec.opacity = Math.round(Math.min(1, Math.max(0, n.opacity)) * 255);
  rec.flags = n.visible ? rec.flags & ~0x02 : rec.flags | 0x02;
  if (!group) rec.clipping = n.clipped ? 1 : 0;
  // A group's mode lives in its section divider (patched by emitGroup); its
  // record's own key is left as the file had it.
  if (!group) {
    const key = blendKey(n.blendMode, false);
    if (rec.blendKey !== key) rec.blendKey = key;
  }
  if (was.name !== want.name) {
    rec.name = pascalName(want.name ?? '');
    setBlock(rec, 'luni', writeBlock('luni', { name: want.name }, ctx));
  }
  // Compare what the lock MEANS here (import reads lock-all, or position +
  // transparency as Photoshop's Background has it, as our lock): a Background
  // keeps its own bits unless the artist changed the lock.
  const p0 = was.protected ?? {};
  const wasLocked = !!(p0.composite || (p0.position && p0.transparency));
  const wasAlpha = !wasLocked && !!p0.transparency;
  if (wasLocked !== !!n.locked || wasAlpha !== (!n.locked && !!n.alphaLock)) {
    setBlock(rec, 'lspf', writeBlock('lspf', { protected: want.protected }, ctx));
  }
  if ((was.layerColor ?? 'none') !== want.layerColor) setBlock(rec, 'lclr', writeBlock('lclr', { layerColor: want.layerColor }, ctx));
  const f0 = (was as { fillOpacity?: number }).fillOpacity ?? 1;
  const f1 = want.fillOpacity ?? 1;
  if (Math.abs(f0 - f1) > 0.5 / 255) setBlock(rec, 'iOpa', f1 < 1 ? writeBlock('iOpa', { fillOpacity: f1 }, ctx) : null);
  const after = `${rec.opacity},${rec.flags},${rec.clipping},${rec.blendKey},${rec.blocks.length}`;
  return before !== after || rec.blocks.some((b, i) => b !== blocksBefore[i]);
}

/** Effects / adjustment / fill blocks from our model (replacing the record's). */
function writeMapped(rec: LayerRecord, n: FileLayerData, ctx: { width: number; height: number }): void {
  for (const k of EFFECT_KEYS) setBlock(rec, k, null);
  const effects = stylesToPsd(n.styles);
  if (effects) {
    const src = { effects };
    setBlock(rec, 'lmfx', writeBlock('lmfx', src, ctx));
    setBlock(rec, 'lfx2', writeBlock('lfx2', src, ctx));
  }
  if (n.adjustmentKind) {
    for (const k of [...ADJUST_KEYS, ...FILL_KEYS]) setBlock(rec, k, null);
    const fill = fillToPsd(n.adjustmentKind, n.adjustmentParams ?? {}, ctx);
    const adj = fill ? null : adjustmentToPsd(n.adjustmentKind, n.adjustmentParams ?? {});
    const src = fill ? { vectorFill: fill } : adj ? { adjustment: adj } : null;
    if (src) {
      for (const k of fill ? FILL_KEYS : ADJUST_KEYS) {
        const b = writeBlock(k, src, ctx);
        if (b) {
          setBlock(rec, k, b);
          break;
        }
      }
    }
  }
}

/** Layer mask data (no vector mask): full-canvas rectangle, default white. */
function maskData(disabled: boolean, w: number, h: number): Uint8Array {
  const out = new Uint8Array(20);
  const v = new DataView(out.buffer);
  v.setInt32(0, 0);
  v.setInt32(4, 0);
  v.setInt32(8, h);
  v.setInt32(12, w);
  out[16] = 255;
  out[17] = disabled ? 0x02 : 0;
  return out;
}

function newShell(input: PsdExportInput): PsdFile {
  return {
    header: { version: 1, channels: 3, height: input.height, width: input.width, depth: 8, mode: ColorMode.RGB },
    colorModeData: new Uint8Array(0),
    resources: [],
    layerInfo: null,
    hasLmi: true,
    globalMask: new Uint8Array(0),
    globalBlocks: [],
    lmiTrailing: new Uint8Array(0),
    merged: null,
  };
}

export async function exportPsd(input: PsdExportInput): Promise<Blob> {
  const { width: W, height: H } = input;
  const file = input.psd ? readPsdFile(new Uint8Array(await input.psd.shell.arrayBuffer())) : newShell(input);
  const layersIn = input.psd?.layersIn ?? 'main';
  const original = { width: file.header.width, height: file.header.height };
  const ctx = { width: W, height: H };
  // Indexed and bitmap images can't hold layers: anything re-encoded goes out
  // as 8-bit RGB. (Untouched, they go back exactly as they were — below.)
  const toRgb = file.header.mode === ColorMode.Indexed || file.header.mode === ColorMode.Bitmap;
  const enc: PsdFile = toRgb ? { ...file, header: { ...file.header, mode: ColorMode.RGB, depth: 8 } } : file;
  const psb = file.header.version === 2 || W > 30000 || H > 30000;
  // The depth the kept records were stored at (the header may change below).
  const srcDepth = file.header.depth;
  /** A slim record's colour + alpha, rebuilt from the layer's pixels over its bounds (slim.ts). */
  const slimChannels = async (rec: LayerRecord, n: FileLayerData) => {
    const w = rec.right - rec.left;
    const h = rec.bottom - rec.top;
    const rgba = new Uint8ClampedArray(w * h * 4);
    if (n.png && n.bbox) {
      const img = await input.decodePng(n.png);
      for (let y = 0; y < img.height; y++) {
        const sy = n.bbox.y + y - rec.top;
        if (sy < 0 || sy >= h) continue;
        for (let x = 0; x < img.width; x++) {
          const sx = n.bbox.x + x - rec.left;
          if (sx < 0 || sx >= w) continue;
          const si = (y * img.width + x) * 4;
          rgba.set(img.data.subarray(si, si + 4), (sy * w + sx) * 4);
        }
      }
    }
    return encodeChannels(enc, rgba, w, h);
  };

  const records: LayerRecord[] = [];
  // Still exactly the file that was opened? Then its merged image, thumbnail
  // and layer count go back as they were too.
  let pristine = !!input.psd;
  let mergedOnly = false;
  const seenIds = new Set<number>();
  const dropDuplicateId = (rec: LayerRecord) => {
    const b = rec.blocks.find((x) => x.key === 'lyid');
    if (!b || b.data.byteLength < 4) return;
    const id = new DataView(b.data.buffer, b.data.byteOffset).getUint32(0);
    if (seenIds.has(id)) setBlock(rec, 'lyid', null);
    else seenIds.add(id);
  };

  const emitLayer = async (n: FileLayerData) => {
    // The merged image of a flattened file, untouched: no layer record at all.
    if (n.psd && n.psd.raw.size === 0 && n.psdPixelsUnchanged && n.psdMaskUnchanged && !n.maskPng) {
      mergedOnly = true;
      return;
    }
    const raw = n.psd ? (await recordsFromBlob(n.psd.raw)).records[0] ?? null : null;
    const mappedChanged = !n.psd || mappedSigOf(n) !== n.psd.mappedSig;
    if (!raw || !n.psdPixelsUnchanged || !n.psdMaskUnchanged || mappedChanged) pristine = false;
    let rec: LayerRecord;
    if (raw && n.psdPixelsUnchanged) {
      rec = n.psd?.slim ? refillSlim(raw, await slimChannels(raw, n)) : raw;
    } else {
      rec = raw ?? emptyRecord();
      // Its old content no longer matches its pixels.
      if (raw) rec.blocks = rec.blocks.filter((b) => !CONTENT_KEYS.has(b.key));
      rec.channels = [];
      if (n.png && n.bbox) {
        const img = await input.decodePng(n.png);
        rec.left = n.bbox.x;
        rec.top = n.bbox.y;
        rec.right = n.bbox.x + img.width;
        rec.bottom = n.bbox.y + img.height;
        rec.channels = await encodeChannels(enc, img.data, img.width, img.height);
      } else {
        rec.left = rec.top = rec.right = rec.bottom = 0;
        rec.channels = Array.from({ length: colorChannels(enc.header.mode) + 1 }, (_, i) => ({
          id: i < colorChannels(enc.header.mode) ? i : -1,
          compression: Compression.Raw,
          data: new Uint8Array(0),
        }));
      }
      if (!raw) rec.name = pascalName(n.name);
    }
    if (!raw || !n.psdMaskUnchanged) {
      rec.channels = rec.channels.filter((c) => c.id !== -2 && c.id !== -3);
      rec.mask = new Uint8Array(0);
      if (n.maskPng) {
        const m = await input.decodePng(n.maskPng);
        const gray = new Uint8Array(m.width * m.height);
        for (let i = 0; i < gray.length; i++) gray[i] = m.data[i * 4];
        rec.channels.push(await encodeMaskChannel(enc, gray, m.width, m.height));
        rec.mask = maskData(n.maskEnabled === false, m.width, m.height);
      }
    }
    if (!raw) setBlock(rec, 'luni', writeBlock('luni', { name: n.name }, ctx));
    // Mask density / feather and Blend If (phase 3e): rewritten only when they
    // differ from what the record holds, so an untouched layer stays identical.
    if (rec.mask.byteLength >= 18) {
      const have = readMaskParams(rec.mask);
      const want = { ...have, density: n.maskDensity, feather: n.maskFeather };
      const near = (a: number | undefined, b: number | undefined, d: number, eps: number) => Math.abs((a ?? d) - (b ?? d)) <= eps;
      if (!near(have.density, want.density, 1, 0.5 / 255) || !near(have.feather, want.feather, 0, 1e-9)) {
        rec.mask = writeMaskParams(rec.mask, want);
        pristine = false;
      }
    }
    // Vector mask (phase 3e): ours on an ordinary layer — written when it
    // differs from the record, removed when it was deleted. A shape layer's
    // path is its content and is left to the content rules above.
    const before = raw ? agLayerOf(raw, ctx, '') : null;
    if (!before?.vectorFill) {
      const had = rec.blocks.find((b) => b.key === 'vmsk' || b.key === 'vsms');
      const hadSpec = had ? (agLayerOf(rec, ctx, '').vectorMask ?? null) : null;
      const want = n.vectorMask ?? null;
      if (!sameVectorMask(hadSpec && vectorMaskFromPsd(hadSpec), want)) {
        setBlock(rec, 'vmsk', want ? writeBlock('vmsk', { vectorMask: vectorMaskToPsd(want) }, ctx) : null);
        setBlock(rec, 'vsms', null);
        pristine = false;
      }
    }
    // Knockout: the `knko` byte (0 none, 1 shallow, 2 deep), written only
    // when it differs. ag-psd's writer knows a boolean, so the value is set
    // on its block.
    {
      const had = rec.blocks.find((b) => b.key === 'knko')?.data[0] ?? 0;
      const want = n.knockout === 'shallow' ? 1 : n.knockout === 'deep' ? 2 : 0;
      if (had !== want) {
        const b = want ? writeBlock('knko', { knockout: true }, ctx) : null;
        if (b) b.data[0] = want;
        setBlock(rec, 'knko', b);
        pristine = false;
      }
    }
    // Ranges are RGB here; a CMYK / Lab file's are per ink and stay as they are.
    if (enc.header.mode === ColorMode.RGB && !sameBlendIf(readBlendIf(rec.blendRanges), n.blendIf)) {
      rec.blendRanges = blendIfIsOff(n.blendIf) && !raw ? new Uint8Array(0) : writeBlendIf(n.blendIf, 3);
      pristine = false;
    }
    if (patchProps(rec, n, ctx, false)) pristine = false;
    if (mappedChanged) writeMapped(rec, n, ctx);
    dropDuplicateId(rec);
    records.push(await rleRecord(rec, srcDepth, psb));
  };

  const emitGroup = async (n: FileLayerData) => {
    const raw = n.psd ? (await recordsFromBlob(n.psd.raw)).records : [];
    let end = raw.length === 2 ? raw[0] : null;
    let folder = raw.length ? raw[raw.length - 1] : null;
    if (!end || !folder) pristine = false;
    if (!end) {
      end = emptyRecord();
      end.name = pascalName('</Layer group>');
      setBlock(end, 'lsct', writeBlock('lsct', { sectionDivider: { type: 3 } }, ctx));
    }
    if (!folder) {
      folder = emptyRecord();
      folder.name = pascalName(n.name);
      setBlock(folder, 'luni', writeBlock('luni', { name: n.name }, ctx));
    }
    records.push(await rleRecord(end, srcDepth, psb));
    for (const c of n.children ?? []) await emit(c);
    if (patchProps(folder, n, ctx, true)) pristine = false;
    // The section divider carries the group's open state and blend mode.
    const type = n.collapsed ? 2 : 1;
    const key = blendKey(n.blendMode, true);
    const was = agLayerOf(folder, ctx, '').sectionDivider;
    const wasKey = was?.key ?? folder.blendKey;
    if (!was || was.type !== type || wasKey !== key) {
      pristine = false;
      setBlock(folder, 'lsct', writeBlock('lsct', { sectionDivider: { type, key } }, ctx));
      // Photoshop writes a pass-through group's record as Normal; anything
      // else carries the mode on the record too.
      folder.blendKey = key === 'pass' ? 'norm' : key;
    }
    if (!n.psd || mappedSigOf(n) !== n.psd.mappedSig) {
      pristine = false;
      writeMapped(folder, n, ctx);
    }
    dropDuplicateId(folder);
    records.push(await rleRecord(folder, srcDepth, psb));
  };

  const emit = (n: FileLayerData): Promise<void> => (n.children ? emitGroup(n) : emitLayer(n));
  for (const n of input.nodes) await emit(n);
  const originalCount = input.psd?.layerCount ?? 0;
  if (records.length !== Math.abs(originalCount) || original.width !== W || original.height !== H) pristine = false;
  if (mergedOnly && records.length) pristine = false;
  if (toRgb && records.length) pristine = false;
  if (pristine || (mergedOnly && records.length === 0 && original.width === W && original.height === H)) {
    // Untouched: the original merged image, header and count; only the
    // resources the artist can change (resolution, guides) are refreshed.
    // A merged image stored compactly goes back to RLE (slim.ts).
    file.merged = (await rleMerged(file)).merged;
    const info = records.length
      ? { count: originalCount, layers: records, trailing: new Uint8Array(input.psd?.layerTrailing ?? 0) }
      : null;
    if (layersIn === 'main') file.layerInfo = info;
    else {
      const block = file.globalBlocks.find((b) => b.key === layersIn);
      if (block && info) block.layerInfo = info;
    }
    refreshResources(file, input);
    return new Blob([writePsdFile(file) as Uint8Array<ArrayBuffer>], { type: 'image/vnd.adobe.photoshop' });
  }

  // The original merged image's planes (for its extra channels), read with
  // the header it was written with.
  const origHeader = { ...file.header };
  const before = input.psd ? await mergedPlanes(file, original) : [];
  // Re-encoded from here on: the header follows what was written.
  if (toRgb) {
    file.header.mode = ColorMode.RGB;
    file.header.depth = 8;
    file.colorModeData = new Uint8Array(0);
    file.resources = file.resources.filter((r) => r.id !== 1047 && r.id !== 1046);
  }
  file.header.width = W;
  file.header.height = H;
  if (psb) file.header.version = 2;

  // ── Merged image ──
  const mode = file.header.mode;
  const depth = file.header.depth;
  const colour = colorChannels(mode);
  const comp = input.composite ?? new Uint8ClampedArray(W * H * 4);
  let transparent = false;
  for (let i = 3; i < comp.length; i += 4) if (comp[i] < 255) { transparent = true; break; }
  const mergedChannels = await encodeChannels(file, comp, W, H, 'planes');
  const planes = mergedChannels.map((c) => c.data); // raw planes: colour…, alpha
  const out: Uint8Array[] = planes.slice(0, colour);
  if (transparent) out.push(planes[colour]);
  // Extra (alpha / spot) channels of the original survive when the canvas size did.
  const origColour = colorChannels(origHeader.mode);
  const origInfo = file.layerInfo ?? file.globalBlocks.find((b) => b.layerInfo)?.layerInfo ?? null;
  const origAlpha = !!origInfo && origInfo.count < 0;
  const extras = before.slice(origColour + (origAlpha ? 1 : 0));
  const keepExtras = extras.length > 0 && original.width === W && original.height === H;
  if (keepExtras) out.push(...extras);
  else if (extras.length) file.resources = file.resources.filter((r) => ![1006, 1045, 1053, 1077].includes(r.id));
  file.header.channels = out.length;
  const rowBytes = W * (depth / 8);
  if (depth === 8) {
    // RLE: one table for every channel, then every channel's rows.
    file.merged = { compression: Compression.Rle, data: rleImage(out, H, rowBytes, psb) };
  } else {
    const w = new Writer();
    out.forEach((p) => w.bytes(p));
    file.merged = { compression: Compression.Raw, data: w.result() };
  }

  // ── Layers ──
  const count = transparent ? -records.length : records.length;
  const info = { count, layers: records };
  if (layersIn === 'main') {
    file.layerInfo = records.length ? info : null;
  } else {
    file.layerInfo = null;
    const block = file.globalBlocks.find((b) => b.key === layersIn);
    if (block) block.layerInfo = info;
    else file.globalBlocks.push({ sig: '8BIM', key: layersIn, data: new Uint8Array(0), long: psb, pad: 0, layerInfo: info });
  }
  file.hasLmi = true;
  if (!file.globalMask) file.globalMask = new Uint8Array(0);

  refreshResources(file, input);
  file.resources = file.resources.filter((r: ImageResource) => r.id !== 1033 && r.id !== 1036);
  return new Blob([writePsdFile(file) as Uint8Array<ArrayBuffer>], { type: 'image/vnd.adobe.photoshop' });
}


/** Resolution, guides and global light, rewritten only where their meaning
 *  changed — an untouched one keeps its bytes (units, grid and all). */
function refreshResources(file: PsdFile, input: PsdExportInput): void {
  const was = readResources(file) as {
    resolutionInfo?: { horizontalResolution: number; horizontalResolutionUnit: string } & Record<string, unknown>;
    gridAndGuidesInformation?: { grid?: { horizontal: number; vertical: number }; guides?: { location: number; direction: string }[] };
    globalAngle?: number;
    globalAltitude?: number;
  };
  const put = (id: number, typed: object) => {
    const fresh = writeResource(id, typed);
    if (!fresh) return;
    const i = file.resources.findIndex((r) => r.id === id);
    if (i >= 0) file.resources[i] = { ...fresh, name: file.resources[i].name };
    else file.resources.push(fresh);
  };
  // Resolution.
  // A file without one is 72 ppi to Photoshop; leave it out unless changed.
  const wasDpi = was.resolutionInfo
    ? was.resolutionInfo.horizontalResolution * (was.resolutionInfo.horizontalResolutionUnit === 'PPCM' ? 2.54 : 1)
    : file.resources.length || input.psd ? 72 : undefined;
  if (input.dpi && input.dpi > 0 && (wasDpi === undefined || Math.abs(wasDpi - input.dpi) > 0.01)) {
    put(1005, {
      resolutionInfo: {
        horizontalResolution: input.dpi, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches',
        verticalResolution: input.dpi, verticalResolutionUnit: 'PPI', heightUnit: 'Inches',
      },
    });
  }
  // Guides (Photoshop's grid spacing kept as the file had it).
  const key = (g: { location: number; direction: string }[] | undefined) =>
    (g ?? []).map((x) => `${x.direction[0]}${Math.round(x.location * 32)}`).sort().join(',');
  const guides = input.guides ?? [];
  if (key(guides) !== key(was.gridAndGuidesInformation?.guides)) {
    put(1032, { gridAndGuidesInformation: { grid: was.gridAndGuidesInformation?.grid ?? { horizontal: 576, vertical: 576 }, guides } });
  }
  // Global light.
  const styles: FileLayerData['styles'][] = [];
  const collect = (ns: FileLayerData[]) => ns.forEach((n) => { styles.push(n.styles); if (n.children) collect(n.children); });
  collect(input.nodes);
  // Only effects that "use global light" say anything about it; with none,
  // the file's own value stays (globalLightOf would answer the default).
  const none = globalLightOf([]);
  const light = globalLightOf(styles);
  const linked = light.angle !== none.angle || light.altitude !== none.altitude || styles.some((st) => st?.effects?.length);
  if (linked) {
    if (was.globalAngle !== light.angle) put(1037, { globalAngle: light.angle });
    if (was.globalAltitude !== light.altitude) put(1049, { globalAltitude: light.altitude });
  }
}
