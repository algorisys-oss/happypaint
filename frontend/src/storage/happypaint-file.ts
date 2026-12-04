import { lookMetaOf } from '../engine/look-meta';
import type { VectorMaskSpec } from '../engine/vector-mask';
import type { BlendIf, Knockout } from '../engine/look-meta';
import type { AdjustmentKind, AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import type { BlendMode, LayerColor, SmartFilter } from '../engine/layer';
import type { LayerStyles } from '../engine/styles/layer-styles';
import type { StoredSavedSelection } from '../engine/selection/saved-selection';
import type { FileLayerData } from '../engine/paint-engine';
import type { ColorDepth, ColorSpace } from '../engine/renderer/gl-utils';
import type { TextSpec } from '../engine/text/text-renderer';
import type { PathSpec } from '../engine/stroke/bezier-path';
import type { StoredOverflow } from '../engine/layer-overflow';
import { animMetaOf } from '../engine/animation-meta';
import { labelMetaOf } from '../engine/label-meta';
import type { PsdLayerRaw } from '../engine/psd-meta';
import { panelMetaOf, type PanelSpec } from '../engine/panel/panel-meta';
import { DEFAULT_DPI, type StoredAnimation, type StoredGuides, type StoredPsdDoc } from './document-db';
import { FLOAT_TILE_MIME } from './tile-float';
import { checkCanvas, checkManifestSpan, checkNodes, checkRef, FileFormatError, inflateLimited, MAX_MANIFEST_BYTES, nodeRefs, parseManifest } from './container-guard';
import { crc32 } from './crc32';

/**
 * happypaint-file — the native `.happypaint` document format.
 *
 * A custom binary container we own end-to-end, tuned for size and fast open:
 *
 *   [magic "HPNT"][u16 version][u16 flags][u32 manifestLen]
 *   [manifest JSON — deflate-raw compressed, `manifestLen` bytes]
 *   [chunk 0][chunk 1] …                  ← thumbnail + per-layer PNG blobs
 *   ["HPCK"][u32 crc32 of header + manifest]   ← only when FLAG_CHECKSUMS
 *
 * The manifest holds the layer tree plus a TOC (each chunk's offset/length into
 * the chunk section), so a reader can pull the manifest + thumbnail without
 * touching pixels, and slice any single layer lazily. Layers are stored cropped
 * to their content bbox (empty layers carry no pixels) — the main size win.
 *
 * Pixels stay PNG (lossless, native encode/decode, zero deps); only the manifest
 * is deflated (the PNG/JPEG chunks are already compressed). Slicing keeps layer
 * bytes as Blobs — they never enter JS memory until decoded.
 */

const MAGIC = 'HPNT';
// v4: text layers hold multiple objects (node.texts[]); v3 had a single node.text
// (still read via back-compat); v2 added doc.dpi.
// v5: per-layer non-destructive masks (full-canvas grayscale PNG chunk).
// v6: vector path (object) layers (node.paths[]); additive — v≤5 files read fine.
// v7: tiled layer pixels (node.tiles[] — non-empty 256² tile PNGs, deduped
// across the file by content hash) replace bbox+chunk on write; v≤6 files
// (bbox + cropped PNG) still read fine.
// v8: tiled masks (node.maskTiles[] — ALL tiles present; a missing mask tile
// would read back as "hidden") replace the full-canvas mask chunk on write.
// v9: impasto relief height field (node.height — a full-canvas PNG with the R
// channel packed 16-bit); additive — v≤8 files read fine (no relief stored).
// v10: float drawings store exact samples (review F07, v0.207.0): a tile or
// overflow with `fmt: 'f16' | 'f32'` is a float tile (storage/tile-float.ts),
// not a PNG. Masks stay PNG. v≤9 files read fine; v≤9 readers cannot open a
// float drawing written by v10, hence the bump. A file with no float tile is
// still written as v9, so older versions keep opening 8-bit drawings.
// v11: impasto relief as 256² tiles (node.heightTiles, review F14) in place
// of the full-canvas `height` PNG. A v10 reader would drop it silently, so a
// file holding tiled relief says v11; without relief it says v10 or v9.
const VERSION = 11;
const VERSION_FLOAT = 10;
const VERSION_BEFORE_FLOAT = 9;
/** A stored `fmt` as a float tile format; anything else is a broken file. */
function floatFmtOf(fmt: unknown): 'f16' | 'f32' | undefined {
  if (fmt === undefined) return undefined;
  if (fmt === 'f16' || fmt === 'f32') return fmt;
  throw new FileFormatError(`This file stores pixels in an unknown format (${String(fmt).slice(0, 20)}).`);
}
const HEADER_BYTES = 12; // magic(4) + version(2) + flags(2) + manifestLen(4)

/*
 * Header flags (v0.211.4). Two classes, like PNG's ancillary/critical chunks:
 *
 * - Bits 0–7 are OPTIONAL: a reader that doesn't know one ignores it, and loses
 *   nothing it needs to show the drawing.
 * - Bits 8–15 are REQUIRED: a reader refuses a file that sets one it doesn't
 *   know, rather than opening it and dropping data on the next save. Readers
 *   before v0.211.4 ignore every flag, so a writer that sets a required bit
 *   must also stamp the file v12 or later, which those readers refuse.
 *
 * A new feature an older reader would silently drop gets a required bit.
 * Additive manifest keys without one (overflow, guides, …) are the old way,
 * and the reason for this field.
 */
/** Optional: chunk refs carry `crc`, and the file ends with the HPCK trailer. */
const FLAG_CHECKSUMS = 0x0001;
const REQUIRED_FLAGS = 0xff00;
/** Required bits this reader understands. None defined yet. */
const KNOWN_REQUIRED_FLAGS = 0x0000;
const TRAILER_MAGIC = 'HPCK';
const TRAILER_BYTES = 8; // magic(4) + crc32(4)

export const HAPPYPAINT_EXT = '.happypaint';
export const HAPPYPAINT_MIME = 'application/x-happypaint';

export interface HappyPaintMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Print resolution (pixels per inch). */
  dpi?: number;
  /** Document bit depth. Absent on files written before the depth selector. */
  depth?: ColorDepth;
  /** Document display colour space. Absent ⇒ sRGB (files before the selector). */
  colorSpace?: ColorSpace;
  /** Document paper for the wet sim (v0.135.1); absent = smooth. Additive
   *  JSON field — older readers ignore it (no format version bump). */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Live-watercolour physics generation (v0.199.0): 2 = paper absorbs (water
   *  stays where it lands on dry paper); absent = the original physics. */
  wetModel?: number;
  /** Animation Assist settings (docs/animation-spec.md); absent = never used.
   *  Additive JSON — older readers ignore it (no format version bump). */
  animation?: StoredAnimation;
  /** Drawing guides (docs/rulers-guides-spec.md); absent = never set up.
   *  Additive JSON — older readers ignore it (no format version bump). */
  guides?: StoredGuides;
  /** Saved selections (v0.194.0); additive JSON, no version bump. */
  savedSelections?: StoredSavedSelection[];
  /** Artboards (v0.228.0); additive JSON, no version bump. */
  artboards?: import('../engine/artboards').Artboard[];
  /** Symbol library (v0.228.7); additive JSON, no version bump. */
  symbols?: import('../engine/vector/symbol-library').SymbolDef[];
  /** PSD-born document: the original file shell (docs/psd-parity-spec.md). */
  psd?: StoredPsdDoc;
  createdAt?: number;
  updatedAt: number;
}

interface ManifestChunk {
  offset: number;
  len: number;
  /** CRC-32 of the chunk's bytes; present when the file has FLAG_CHECKSUMS. */
  crc?: number;
}

/** A PSD-imported node's original record (engine/psd-meta.ts) as a chunk. */
interface ManifestPsd {
  chunk: ManifestChunk;
  pixelSig?: string;
  maskSig?: string;
  mappedSig?: string;
}

interface ManifestNode {
  /** v10: imported from a PSD — its original record. Additive. */
  psd?: ManifestPsd;
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  /** Metallic paint (v0.136.1); additive JSON — older readers ignore it. */
  metallic?: number;
  holdFrames?: number;
  /** Exposure sheet (docs/animation-tracks-spec.md); additive JSON. */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  inheritAlpha?: boolean;
  bbox?: { x: number; y: number; width: number; height: number };
  /** Layer pixels; absent for groups and empty layers. */
  chunk?: ManifestChunk;
  /** Tiled layer pixels (v7+): non-empty 256² tiles; identical tiles share a
   *  chunk (content-hash dedup). Present ⇒ `bbox`/`chunk` absent. */
  tiles?: Array<{ key: number; hash?: string; chunk: ManifestChunk; fmt?: 'f16' | 'f32' }>;
  /** Non-destructive mask (full-canvas grayscale PNG); absent = none (v5+). */
  mask?: ManifestChunk;
  /** Tiled mask coverage (v8+); `mask` absent then. Deduped like `tiles`. */
  maskTiles?: Array<{ key: number; hash?: string; chunk: ManifestChunk }>;
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Impasto relief height field (v9+): full-canvas PNG, R packed 16-bit. */
  height?: ManifestChunk;
  /** Tiled relief (v11+): 256² PNG tiles with any relief; `height` absent. */
  heightTiles?: Array<{ key: number; hash?: string; chunk: ManifestChunk }>;
  /** Off-canvas pixels (round 22): trimmed rect + PNG chunk. Additive — the
   *  version stays 9; an older reader ignores the key and drops them. */
  overflow?: { rect: { x: number; y: number; width: number; height: number }; chunk: ManifestChunk; fmt?: 'f16' | 'f32' };
  /** Present ⇒ text (vector/object) layer (v4+). */
  texts?: TextSpec[];
  /** @deprecated v3 single-text field; read via back-compat into `texts`. */
  text?: TextSpec;
  /** Present ⇒ vector path (object) layer (v6+). */
  paths?: PathSpec[];
  /** Groups over `paths` (v0.233.0; additive — older readers ignore it). */
  vectorTree?: import('../engine/vector/vector-tree').VectorNode[];
  /** Present ⇒ non-destructive adjustment layer (carries no pixel chunk) (v5+). */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (round 21; additive — older readers ignore it). */
  filters?: SmartFilter[];
  /** Layer styles (round 26; additive — older readers ignore them). */
  styles?: LayerStyles;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  /** Organisational metadata (engine/label-meta.ts): colour label (both kinds),
   *  collapsed (groups). Additive JSON — older readers ignore the keys, so no
   *  format version bump. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  collapsed?: boolean;
  children?: ManifestNode[];
}

interface Manifest {
  app: string;
  doc: {
    id: string;
    name: string;
    width: number;
    height: number;
    dpi: number;
    bitDepth: number;
    colorSpace: string;
    /** Krita-style depth choice; `bitDepth`/`colorSpace` are derived from it. */
    depth?: ColorDepth;
    paper?: { grainId: string; scale?: number; strength: number };
    wetModel?: number;
    animation?: StoredAnimation;
    /** Drawing guides (docs/rulers-guides-spec.md); additive JSON, no version
     *  bump — an older reader simply ignores the key. */
    guides?: StoredGuides;
    /** Saved selections (v0.194.0); additive JSON. */
    savedSelections?: StoredSavedSelection[];
    /** Artboards (v0.228.0); additive JSON. */
    artboards?: import('../engine/artboards').Artboard[];
    /** Symbol library (v0.228.7); additive JSON. */
    symbols?: import('../engine/vector/symbol-library').SymbolDef[];
    /** PSD-born document: its original file shell as a chunk (additive). */
    psd?: { chunk: ManifestChunk; layersIn: StoredPsdDoc['layersIn']; layerCount?: number; layerTrailing?: number };
    createdAt: number;
    updatedAt: number;
  };
  thumbnail?: ManifestChunk;
  nodes: ManifestNode[];
}

/** A node read back from a file: layers carry their cropped PNG + bbox. */
export interface DecodedNode {
  psd?: PsdLayerRaw;
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  clipped?: boolean;
  locked?: boolean;
  alphaLock?: boolean;
  metallic?: number;
  holdFrames?: number;
  /** Exposure sheet (docs/animation-tracks-spec.md); additive JSON. */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  inheritAlpha?: boolean;
  bbox?: { x: number; y: number; width: number; height: number };
  png?: Blob;
  /** Tiled layer pixels (v7+ files); [] = blank layer. `fmt` (v10+) ⇒ a
   *  float tile (tile-float.ts), not a PNG. */
  tiles?: Array<{ key: number; hash?: string; png: Blob; fmt?: 'f16' | 'f32' }>;
  /** Organisational metadata (engine/label-meta.ts): colour label (both kinds),
   *  collapsed (groups). Additive keys — an older reader ignores them. */
  colorLabel?: LayerColor;
  /** Look fields (engine/look-meta.ts): mask density / feather, Blend If. */
  maskDensity?: number;
  maskFeather?: number;
  blendIf?: BlendIf;
  vectorMask?: VectorMaskSpec;
  knockout?: Knockout;
  collapsed?: boolean;
  /** Tiled mask coverage (v8+ files). */
  maskTiles?: Array<{ key: number; hash?: string; png: Blob }>;
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Non-destructive mask (full-canvas grayscale PNG); absent = none. */
  maskPng?: Blob;
  /** Impasto relief height field (v9+ files): full-canvas PNG, R packed 16-bit. */
  heightPng?: Blob;
  /** Tiled relief (v11+ files). */
  heightTiles?: Array<{ key: number; hash?: string; png: Blob }>;
  /** Off-canvas pixels (round 22); absent = none. */
  overflow?: StoredOverflow;
  /** Present ⇒ text (vector/object) layer. */
  texts?: TextSpec[];
  /** Present ⇒ vector path (object) layer. */
  paths?: PathSpec[];
  /** Groups over `paths` (v0.233.0; additive — older readers ignore it). */
  vectorTree?: import('../engine/vector/vector-tree').VectorNode[];
  /** Present ⇒ non-destructive adjustment layer. */
  adjustmentKind?: AdjustmentKind;
  adjustmentParams?: AdjustmentParams;
  /** Smart filter stack (round 21; additive — older readers ignore it). */
  filters?: SmartFilter[];
  /** Layer styles (round 26; additive — older readers ignore them). */
  styles?: LayerStyles;
  /** Panel/frame spec (docs/manga-spec.md P6); groups only. The clip mask is
   *  DERIVED from the outline and never stored — only the recipe travels. */
  panel?: PanelSpec;
  children?: DecodedNode[];
}

export interface DecodedDocument {
  meta: HappyPaintMeta;
  width: number;
  height: number;
  thumbnail: Blob | null;
  nodes: DecodedNode[];
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}


/** Encode a document to a `.happypaint` Blob. */
export async function encodeHappyPaint(
  meta: HappyPaintMeta,
  nodes: FileLayerData[],
  thumbnail: Blob | null,
  appVersion: string,
): Promise<Blob> {
  const chunks: Blob[] = [];
  /** `refs[i]` describes `chunks[i]`; its `crc` is filled in once the tree is built. */
  const refs: ManifestChunk[] = [];
  let offset = 0;
  const push = (b: Blob): ManifestChunk => {
    const ref: ManifestChunk = { offset, len: b.size };
    chunks.push(b);
    refs.push(ref);
    offset += b.size;
    return ref;
  };
  // Content-hash dedup for tiled layers: identical tiles (flat fills, repeated
  // texture) are written once and referenced from every occurrence.
  const tileChunkByHash = new Map<string, ManifestChunk>();
  /** Any float tile written ⇒ the file needs a v10 reader. */
  let hasFloat = false;
  /** Any tiled relief written ⇒ the file needs a v11 reader. */
  let needsTiledRelief = false;
  const pushTile = (hash: string, b: Blob): ManifestChunk => {
    const hit = tileChunkByHash.get(hash);
    if (hit && hit.len === b.size) return hit;
    const ref = push(b);
    tileChunkByHash.set(hash, ref);
    return ref;
  };

  const thumb = thumbnail ? push(thumbnail) : undefined;
  const psdToManifest = (n: FileLayerData): { psd?: ManifestPsd } =>
    n.psd
      ? { psd: { chunk: push(n.psd.raw), pixelSig: n.psd.pixelSig, maskSig: n.psd.maskSig, mappedSig: n.psd.mappedSig } }
      : {};

  const toManifestNode = (n: FileLayerData): ManifestNode => {
    if (n.children) {
      return {
        id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
        blendMode: n.blendMode,
        // The decoder reads these off groups (a TRACK is a group); writing them
        // is what makes an exposure sheet survive a save (docs/animation-tracks-spec.md).
        ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), ...psdToManifest(n), styles: n.styles, children: n.children.map(toManifestNode),
      };
    }
    const m: ManifestNode = {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, metallic: n.metallic, inheritAlpha: n.inheritAlpha, ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n), ...psdToManifest(n), texts: n.texts, paths: n.paths, vectorTree: n.vectorTree,
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
      maskEnabled: n.maskEnabled,
    };
    if (n.tiles) {
      m.tiles = n.tiles.map((t) => {
        if (t.fmt) hasFloat = true;
        return { key: t.key, hash: t.hash, chunk: pushTile(t.hash, t.png), ...(t.fmt ? { fmt: t.fmt } : {}) };
      });
    } else if (n.png && n.bbox) {
      m.bbox = n.bbox;
      m.chunk = push(n.png);
    }
    if (n.maskTiles) {
      m.maskTiles = n.maskTiles.map((t) => ({ key: t.key, hash: t.hash, chunk: pushTile(t.hash, t.png) }));
    } else if (n.maskPng) {
      m.mask = push(n.maskPng);
    }
    if (n.heightTiles) {
      needsTiledRelief = true;
      // Prefixed: a relief tile's hash must never dedup against a colour tile's.
      m.heightTiles = n.heightTiles.map((t) => ({ key: t.key, hash: t.hash, chunk: pushTile(`h:${t.hash}`, t.png) }));
    } else if (n.heightPng) m.height = push(n.heightPng);
    if (n.overflow?.fmt) hasFloat = true;
    if (n.overflow) m.overflow = { rect: n.overflow.rect, chunk: push(n.overflow.png), ...(n.overflow.fmt ? { fmt: n.overflow.fmt } : {}) };
    return m;
  };

  const bitDepth = meta.depth === '32-bit-float' ? 32 : meta.depth === '16-bit-float' ? 16 : 8;
  const manifest: Manifest = {
    app: appVersion,
    doc: {
      id: meta.id, name: meta.name, width: meta.width, height: meta.height,
      dpi: meta.dpi ?? DEFAULT_DPI, bitDepth, colorSpace: meta.colorSpace ?? 'srgb', depth: meta.depth, paper: meta.paper, wetModel: meta.wetModel, animation: meta.animation, guides: meta.guides, savedSelections: meta.savedSelections, artboards: meta.artboards, symbols: meta.symbols,
      ...(meta.psd
        ? { psd: { chunk: push(meta.psd.shell), layersIn: meta.psd.layersIn, layerCount: meta.psd.layerCount, layerTrailing: meta.psd.layerTrailing } }
        : {}),
      createdAt: meta.createdAt ?? meta.updatedAt, updatedAt: meta.updatedAt,
    },
    thumbnail: thumb,
    nodes: nodes.map(toManifestNode),
  };

  // A deduplicated chunk has one ref object shared by every user, so each is
  // checksummed once.
  for (let i = 0; i < chunks.length; i++) refs[i].crc = crc32(new Uint8Array(await chunks[i].arrayBuffer()));

  const manifestBytes = await deflate(new TextEncoder().encode(JSON.stringify(manifest)));

  const header = new ArrayBuffer(HEADER_BYTES);
  const dv = new DataView(header);
  for (let i = 0; i < 4; i++) dv.setUint8(i, MAGIC.charCodeAt(i));
  dv.setUint16(4, needsTiledRelief ? VERSION : hasFloat ? VERSION_FLOAT : VERSION_BEFORE_FLOAT, true);
  dv.setUint16(6, FLAG_CHECKSUMS, true);
  dv.setUint32(8, manifestBytes.byteLength, true);

  // Older readers find chunks by offset from the manifest's end, so bytes past
  // the last chunk are invisible to them.
  const sealed = new Uint8Array(HEADER_BYTES + manifestBytes.byteLength);
  sealed.set(new Uint8Array(header), 0);
  sealed.set(manifestBytes, HEADER_BYTES);
  const trailer = new DataView(new ArrayBuffer(TRAILER_BYTES));
  for (let i = 0; i < 4; i++) trailer.setUint8(i, TRAILER_MAGIC.charCodeAt(i));
  trailer.setUint32(4, crc32(sealed), true);

  return new Blob([header, manifestBytes, ...chunks, trailer.buffer], { type: HAPPYPAINT_MIME });
}

/** Decode a `.happypaint` Blob. Layer pixels are returned as lazily-sliced Blobs. */
export async function decodeHappyPaint(file: Blob): Promise<DecodedDocument> {
  const dv = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== MAGIC) throw new Error('Not a .happypaint file');
  const version = dv.getUint16(4, true);
  if (version > VERSION) throw new Error(`Unsupported .happypaint version ${version}`);
  const flags = dv.getUint16(6, true);
  const manifestLen = dv.getUint32(8, true);
  // Budgets before trust (review F10): see container-guard.ts.
  const what = '.happypaint file';
  if (flags & REQUIRED_FLAGS & ~KNOWN_REQUIRED_FLAGS) {
    throw new FileFormatError(`This ${what} was made by a newer version of happypaint and uses features this version can't read. Update happypaint to open it.`);
  }
  const checksums = (flags & FLAG_CHECKSUMS) !== 0;
  const trailerBytes = checksums ? TRAILER_BYTES : 0;
  checkManifestSpan(HEADER_BYTES, manifestLen, file.size - trailerBytes, what);

  const base = HEADER_BYTES + manifestLen;
  const manifestBytes = new Uint8Array(await file.slice(HEADER_BYTES, base).arrayBuffer());
  if (checksums) {
    const t = new DataView(await file.slice(file.size - TRAILER_BYTES).arrayBuffer());
    const magicOk = [0, 1, 2, 3].every((i) => t.getUint8(i) === TRAILER_MAGIC.charCodeAt(i));
    const sealed = new Uint8Array(base);
    sealed.set(new Uint8Array(dv.buffer), 0);
    sealed.set(manifestBytes, HEADER_BYTES);
    if (!magicOk || t.getUint32(4, true) !== crc32(sealed)) {
      throw new FileFormatError(`This ${what} is damaged (its layer list failed its checksum).`);
    }
  }
  const raw = parseManifest(await inflateLimited(manifestBytes, MAX_MANIFEST_BYTES, what), what);
  const chunkBytes = file.size - base - trailerBytes;
  const rawDoc = raw.doc as Record<string, unknown> | undefined;
  if (!rawDoc || typeof rawDoc !== 'object') throw new FileFormatError(`This ${what} is damaged (no document inside).`);
  checkCanvas(rawDoc.width, rawDoc.height, what);
  checkRef(raw.thumbnail, chunkBytes, what);
  checkRef((rawDoc.psd as { chunk?: unknown } | undefined)?.chunk, chunkBytes, what);
  checkNodes(raw.nodes, chunkBytes, what);
  const manifest = raw as unknown as Manifest;
  const bad = checksums ? await corruptChunks(file, base, manifest) : new Set<string>();
  const isBad = (c: ManifestChunk | undefined) => !!c && bad.has(chunkKey(c));

  // A chunk that failed its checksum reads as an empty blob: the decoders fail
  // on it, and the damage path blanks that part, keeps the layer and says so
  // (decode-stored-node.ts).
  const slice = (c: ManifestChunk | undefined, type: string): Blob | null =>
    !c ? null : isBad(c) ? new Blob([], { type }) : file.slice(base + c.offset, base + c.offset + c.len, type);

  const psdFromManifest = (n: ManifestNode): { psd?: PsdLayerRaw } => {
    // A damaged PSD record is dropped: PSD export falls back to mapping the layer.
    const raw = n.psd && !isBad(n.psd.chunk) && slice(n.psd.chunk, 'application/octet-stream');
    return n.psd && raw ? { psd: { raw, pixelSig: n.psd.pixelSig, maskSig: n.psd.maskSig, mappedSig: n.psd.mappedSig } } : {};
  };
  const toDecoded = (n: ManifestNode): DecodedNode => {
    if (n.children) {
      return {
        id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
        blendMode: n.blendMode, ...animMetaOf(n), ...panelMetaOf(n), ...labelMetaOf(n), ...psdFromManifest(n), styles: n.styles, children: n.children.map(toDecoded),
      };
    }
    const png = slice(n.chunk, 'image/png');
    const tiles = n.tiles?.map((t) => {
      const fmt = floatFmtOf(t.fmt);
      const png = slice(t.chunk, fmt ? FLOAT_TILE_MIME : 'image/png')!;
      return fmt ? { key: t.key, hash: t.hash, png, fmt } : { key: t.key, hash: t.hash, png };
    });
    const maskTiles = n.maskTiles?.map((t) => ({ key: t.key, hash: t.hash, png: slice(t.chunk, 'image/png')! }));
    const maskPng = slice(n.mask, 'image/png');
    const heightPng = slice(n.height, 'image/png');
    const heightTiles = n.heightTiles?.map((t) => ({ key: t.key, hash: t.hash, png: slice(t.chunk, 'image/png')! }));
    const overflowFmt = floatFmtOf(n.overflow?.fmt);
    const overflowPng = n.overflow ? slice(n.overflow.chunk, overflowFmt ? FLOAT_TILE_MIME : 'image/png') : null;
    // Back-compat: v3 files carry a single `text`; lift it into `texts`.
    const texts = n.texts ?? (n.text ? [n.text] : undefined);
    return {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, metallic: n.metallic, inheritAlpha: n.inheritAlpha,
      ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n), ...psdFromManifest(n),
      bbox: n.bbox, png: png ?? undefined, tiles, maskTiles, maskPng: maskPng ?? undefined,
      heightPng: heightPng ?? undefined, heightTiles, texts, paths: n.paths, vectorTree: n.vectorTree,
      overflow: n.overflow && overflowPng
        ? { rect: n.overflow.rect, png: overflowPng, ...(overflowFmt ? { fmt: overflowFmt } : {}) }
        : undefined,
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
      maskEnabled: n.maskEnabled,
    };
  };

  const d = manifest.doc;
  return {
    meta: {
      id: d.id, name: d.name, width: d.width, height: d.height,
      dpi: d.dpi ?? DEFAULT_DPI, depth: d.depth, paper: d.paper, wetModel: typeof d.wetModel === 'number' ? d.wetModel : undefined, animation: d.animation, guides: d.guides, savedSelections: d.savedSelections, artboards: Array.isArray(d.artboards) ? d.artboards : undefined, symbols: Array.isArray(d.symbols) ? d.symbols : undefined,
      ...(d.psd && !isBad(d.psd.chunk)
        ? { psd: { shell: slice(d.psd.chunk, 'application/octet-stream')!, layersIn: d.psd.layersIn, layerCount: d.psd.layerCount, layerTrailing: d.psd.layerTrailing } }
        : {}),
      colorSpace: d.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
      createdAt: d.createdAt, updatedAt: d.updatedAt,
    },
    width: d.width,
    height: d.height,
    thumbnail: isBad(manifest.thumbnail) ? null : slice(manifest.thumbnail, 'image/jpeg'),
    nodes: manifest.nodes.map(toDecoded),
  };
}

const chunkKey = (c: ManifestChunk) => `${c.offset}:${c.len}`;

/**
 * Every chunk whose bytes don't match its stored CRC, as `offset:len` keys.
 * Reads each distinct chunk once (dedup shares them). A ref without a `crc`
 * is taken as is. Refs are already bounds-checked (checkNodes / checkRef).
 */
async function corruptChunks(file: Blob, base: number, manifest: Manifest): Promise<Set<string>> {
  const refs: unknown[] = [manifest.thumbnail, manifest.doc.psd?.chunk];
  const stack: ManifestNode[] = [...manifest.nodes];
  while (stack.length) {
    const n = stack.pop()!;
    refs.push(...nodeRefs(n as unknown as Record<string, unknown>));
    if (n.children) stack.push(...n.children);
  }
  const seen = new Set<string>();
  const bad = new Set<string>();
  for (const r of refs) {
    const c = r as ManifestChunk | undefined;
    if (!c || typeof c.crc !== 'number') continue;
    const key = chunkKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    const bytes = new Uint8Array(await file.slice(base + c.offset, base + c.offset + c.len).arrayBuffer());
    if (crc32(bytes) !== c.crc) bad.add(key);
  }
  return bad;
}
