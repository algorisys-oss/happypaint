import { lookMetaOf } from '../engine/look-meta';
import type { AnimMotion } from '../engine/anim/motion';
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
import { parseVersion } from '../utils/app-version';
import { panelMetaOf, type PanelSpec } from '../engine/panel/panel-meta';
import { DEFAULT_DPI, type StoredAnimation, type StoredGuides, type StoredPsdDoc } from './document-db';
import { FLOAT_TILE_MIME } from './tile-float';
import { checkCanvas, checkManifestSpan, checkNodes, checkRef, FileFormatError, inflateLimited, MAX_MANIFEST_BYTES, nodeRefs, parseManifest } from './container-guard';
import { crc32 } from './crc32';
import { storedPigmentModel } from '../engine/color/pigment-model';
import { storedAddModel } from '../engine/color/add-model';

/**
 * happypaint-file — the native `.happypaint` document format.
 *
 * A custom binary container we own end-to-end, tuned for size and fast open.
 * The normative description is docs/file-format-spec.md; generation 12 (the
 * 1.0 layout) is:
 *
 *   [magic "HPNT"][u16 version=12][u16 flags][u32 headerLen][u32 manifestLen]
 *   [u32 headCrc — CRC-32 of header (this field zeroed) + manifest]
 *   [manifest JSON — deflate-raw compressed, `manifestLen` bytes]
 *   [chunk 0][chunk 1] …                  ← thumbnail + per-layer PNG blobs
 *
 * Generations ≤ 11 (read only) had a 12-byte header without headerLen/headCrc
 * and, with FLAG_CHECKSUMS, an ["HPCK"][u32 crc32] trailer instead.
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
// v12 (generation 12, the 1.0 layout; docs/file-format-spec.md): the header
// gains headerLen + headCrc and the trailer goes. From here `version` is the
// CONTAINER GENERATION — it changes only with the byte layout. Every file is
// written as 12; new drawing features are gated by the manifest's `requires`
// list instead of a version bump (review R1).
const VERSION = 12;
/** Last generation with the 12-byte header and the HPCK trailer. */
const VERSION_TRAILER = 11;
const HEAD_BYTES_V12 = 20; // magic(4) version(2) flags(2) headerLen(4) manifestLen(4) headCrc(4)
const HEAD_CRC_AT = 16;
/** A header longer than this is damage, not a future field list. */
const MAX_HEADER_BYTES = 65_536;
/**
 * Features this reader understands beyond the generation-12 baseline. A file
 * whose `requires` names anything else is refused by name (spec §2), and a
 * writer lists one only when the file uses it. Each maps to the first app
 * version that reads it (the file's `minApp`).
 * - `psd-compact` (v0.241.24): PSD records and shell stored compactly
 *   (storage/psd/slim.ts) — a record may lack its colour data (`slim`) or hold
 *   8-bit channels as ZIP. An older reader would export a broken PSD from it.
 * - `overflow-tiles` (v0.241.29, review R7): off-canvas pixels as 256² tiles
 *   at signed grid indices (`node.overflow.tiles`). An older reader would
 *   open the drawing without them and lose them on its next save.
 */
const FEATURE_MIN_APP: Readonly<Record<string, string>> = { 'psd-compact': '0.241.24', 'overflow-tiles': '0.241.29' };
const KNOWN_FEATURES: ReadonlySet<string> = new Set<string>(Object.keys(FEATURE_MIN_APP));
/**
 * The decode constants this reader implements, written into every file so a
 * later reader with different ones can tell (spec §4, review R6).
 */
const PIXEL_CONVENTIONS = { tileSize: 256, png: 'straight', float: 'premultiplied-linear', reliefRange: 16 } as const;
const COLOR_SPACES: readonly string[] = ['srgb', 'display-p3'];
/** Largest |tile index| an off-canvas tile may have: past it the tile would
 *  lie millions of pixels from the canvas, beyond any overflow the engine
 *  makes (clampRenderRect bounds it by the GPU side). */
const MAX_OVERFLOW_TILE_INDEX = 4096;

/** Order `major.minor.patch` strings numerically (unparsable first). */
function compareVersions(a: string, b: string): number {
  const x = parseVersion(a) ?? [-1, -1, -1];
  const y = parseVersion(b) ?? [-1, -1, -1];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
const DEPTHS: readonly string[] = ['8-bit', '16-bit-float', '32-bit-float'];
/** First version with the depth selector; before it every layer was RGBA8. */
const DEPTH_SELECTOR_APP = '0.47.0';
/**
 * The depth of a file that names none. Versions before the selector painted
 * in 8 bits only, so their files open as 8-bit: opened at today's default
 * (16-bit float) they composited differently (R10 corpus, 2026-12-12). A file
 * from a later version without the key keeps the default it opened with.
 */
function depthBeforeSelector(app: unknown): ColorDepth | undefined {
  return typeof app === 'string' && parseVersion(app) && compareVersions(app, DEPTH_SELECTOR_APP) < 0 ? '8-bit' : undefined;
}
/** A stored `fmt` as a float tile format; anything else is a broken file. */
function floatFmtOf(fmt: unknown): 'f16' | 'f32' | undefined {
  if (fmt === undefined) return undefined;
  if (fmt === 'f16' || fmt === 'f32') return fmt;
  throw new FileFormatError(`This file stores pixels in an unknown format (${String(fmt).slice(0, 20)}).`);
}
const HEADER_BYTES = 12; // generations ≤ 11: magic(4) + version(2) + flags(2) + manifestLen(4)

/*
 * Header flags (v0.211.4). Two classes, like PNG's ancillary/critical chunks:
 *
 * - Bits 0–7 are OPTIONAL: a reader that doesn't know one ignores it, and loses
 *   nothing it needs to show the drawing.
 * - Bits 8–15 are REQUIRED: a reader refuses a file that sets one it doesn't
 *   know. Reserved for container-level changes.
 *
 * Drawing features an older reader would show wrongly or drop on save are NOT
 * flags: they go in the manifest's `requires` list (spec §2), which has room
 * for any number of them and names them in the refusal.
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
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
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
  /** Global swatches (v0.245.0); additive JSON, no version bump. */
  swatches?: import('../engine/vector/global-swatches').GlobalSwatch[];
  /** The drawing's art, scatter and pattern brushes (v0.265.0); additive JSON. */
  artBrushes?: import('../engine/vector/art-brush').StrokeArt[];
  /** The drawing's fill patterns (v0.266.0); additive JSON. A fill keeps its own copy. */
  fillPatterns?: import('../engine/vector/pattern-fill').PatternDef[];
  /** Custom brush tips and grains (R5, v0.241.26) and fonts (v0.241.27) the drawing uses. */
  brushAssets?: import('./document-db').StoredAsset[];
  /** Stylesheet fonts its text uses (v0.241.27). */
  fontLinks?: import('./document-db').StoredFontLink[];
  /** false: it carries no fonts (v0.241.27). */
  embedFonts?: false;
  /** PSD-born document: the original file shell (docs/psd-parity-spec.md). */
  psd?: StoredPsdDoc;
  /** App version that first created the document (spec §4); absent = unknown. */
  createdWith?: string;
  /** App version that wrote the file (manifest `app`); read by an import (R2). */
  writtenBy?: string;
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
  /** Stored compactly / colour data dropped (engine/psd-meta.ts); needs `psd-compact`. */
  compact?: true;
  slim?: true;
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
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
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
  /** Off-canvas pixels: `tiles` (R7, v0.241.29; feature `overflow-tiles`)
   *  are 256² tiles at signed grid indices; `chunk` (round 22 – v0.241.28) is
   *  one image of the whole rect. A writer sets exactly one of them. */
  overflow?: {
    rect: { x: number; y: number; width: number; height: number };
    chunk?: ManifestChunk;
    tiles?: Array<{ x: number; y: number; chunk: ManifestChunk }>;
    fmt?: 'f16' | 'f32';
  };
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
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
  collapsed?: boolean;
  children?: ManifestNode[];
}

interface Manifest {
  /** The app version that last wrote the file. */
  app: string;
  /** Features beyond the generation-12 baseline that a reader must know
   *  (spec §2). Absent = none. */
  requires?: string[];
  /** Lowest app version that reads every feature in `requires`. */
  minApp?: string;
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
    /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
    pigmentModel?: number;
    /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
    addModel?: number;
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
    /** Global swatches (v0.245.0); additive JSON. */
    swatches?: import('../engine/vector/global-swatches').GlobalSwatch[];
    /** Art, scatter and pattern brushes (v0.265.0); additive JSON. */
    artBrushes?: import('../engine/vector/art-brush').StrokeArt[];
    /** Fill patterns (v0.266.0); additive JSON. */
    fillPatterns?: import('../engine/vector/pattern-fill').PatternDef[];
    /** Custom brush tips and grains, one chunk each (R5, v0.241.26; additive:
     *  an older reader ignores them and its paths redraw as they did there). */
    assets?: { kind: 'tip' | 'grain' | 'font'; id: string; name?: string; sha256?: string; chunk: ManifestChunk }[];
    /** Stylesheet fonts by URL (v0.241.27; additive). */
    fontLinks?: import('./document-db').StoredFontLink[];
    /** false: the drawing carries no fonts (v0.241.27; additive). */
    embedFonts?: false;
    /** PSD-born document: its original file shell as a chunk (additive). */
    psd?: { chunk: ManifestChunk; layersIn: StoredPsdDoc['layersIn']; layerCount?: number; layerTrailing?: number; compact?: true };
    /** Decode conventions (spec §4; generation 12+). Absent = the 1.0 values. */
    pixels?: { tileSize: number; png: string; float: string; reliefRange: number };
    /** App version that first created the document; absent = unknown. */
    createdWith?: string;
    createdAt: number;
    updatedAt: number;
  };
  thumbnail?: ManifestChunk;
  /**
   * The drawing as one full-size PNG, as File ▸ Export PNG makes it (review
   * R4, v0.241.28): so other tools, and a happypaint that can't open the
   * layers, can still show it. Optional; an older reader ignores it.
   */
  composite?: { chunk: ManifestChunk; type: 'image/png'; width: number; height: number };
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
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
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
  /** Manga panels (v0.256.4): this path layer is its panel group\'s border. */
  panelBorder?: true;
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
  /** The full-size picture (R4); null when the file has none or it is damaged. */
  composite: Blob | null;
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
  /** The full-size picture (R4): a PNG of the whole canvas, or null for none. */
  composite: Blob | null = null,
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
  const pushTile = (hash: string, b: Blob): ManifestChunk => {
    const hit = tileChunkByHash.get(hash);
    if (hit && hit.len === b.size) return hit;
    const ref = push(b);
    tileChunkByHash.set(hash, ref);
    return ref;
  };

  const thumb = thumbnail ? push(thumbnail) : undefined;
  // Right after the thumbnail, near the front: a file cut short keeps its
  // picture longest, and a viewer reads it without passing the layers.
  const picture = composite ? push(composite) : undefined;
  const requires = new Set<string>();
  const psdToManifest = (n: FileLayerData): { psd?: ManifestPsd } => {
    if (n.psd?.compact) requires.add('psd-compact');
    return n.psd
      ? { psd: { chunk: push(n.psd.raw), pixelSig: n.psd.pixelSig, maskSig: n.psd.maskSig, mappedSig: n.psd.mappedSig, ...(n.psd.compact ? { compact: true as const } : {}), ...(n.psd.slim ? { slim: true as const } : {}) } }
      : {};
  };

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
      // Prefixed: a relief tile's hash must never dedup against a colour tile's.
      m.heightTiles = n.heightTiles.map((t) => ({ key: t.key, hash: t.hash, chunk: pushTile(`h:${t.hash}`, t.png) }));
    } else if (n.heightPng) m.height = push(n.heightPng);
    if (n.overflow?.tiles) {
      requires.add('overflow-tiles');
      m.overflow = {
        rect: n.overflow.rect,
        tiles: n.overflow.tiles.map((t) => ({ x: t.x, y: t.y, chunk: push(t.png) })),
        ...(n.overflow.fmt ? { fmt: n.overflow.fmt } : {}),
      };
    } else if (n.overflow?.png) {
      // Still in the single-image form (stored before v0.241.29 and written
      // from storage without an engine, e.g. a book page): kept as it is.
      m.overflow = { rect: n.overflow.rect, chunk: push(n.overflow.png), ...(n.overflow.fmt ? { fmt: n.overflow.fmt } : {}) };
    }
    return m;
  };

  const bitDepth = meta.depth === '32-bit-float' ? 32 : meta.depth === '16-bit-float' ? 16 : 8;
  const manifest: Manifest = {
    app: appVersion,
    doc: {
      id: meta.id, name: meta.name, width: meta.width, height: meta.height,
      dpi: meta.dpi ?? DEFAULT_DPI, bitDepth, colorSpace: meta.colorSpace ?? 'srgb', depth: meta.depth, paper: meta.paper, wetModel: meta.wetModel, pigmentModel: storedPigmentModel(meta.pigmentModel), addModel: storedAddModel(meta.addModel), animation: meta.animation, guides: meta.guides, savedSelections: meta.savedSelections, artboards: meta.artboards, symbols: meta.symbols, swatches: meta.swatches, artBrushes: meta.artBrushes, fillPatterns: meta.fillPatterns,
      ...(meta.brushAssets?.length
        ? { assets: meta.brushAssets.map((a) => ({ kind: a.kind, id: a.id, ...(a.name ? { name: a.name } : {}), ...(a.sha256 ? { sha256: a.sha256 } : {}), chunk: push(a.data) })) }
        : {}),
      ...(meta.fontLinks?.length ? { fontLinks: meta.fontLinks } : {}),
      ...(meta.embedFonts === false ? { embedFonts: false as const } : {}),
      ...(meta.psd
        ? { psd: { chunk: push(meta.psd.shell), layersIn: meta.psd.layersIn, layerCount: meta.psd.layerCount, layerTrailing: meta.psd.layerTrailing, ...(meta.psd.compact ? { compact: true as const } : {}) } }
        : {}),
      pixels: { ...PIXEL_CONVENTIONS },
      ...(meta.createdWith ? { createdWith: meta.createdWith } : {}),
      createdAt: meta.createdAt ?? meta.updatedAt, updatedAt: meta.updatedAt,
    },
    thumbnail: thumb,
    ...(picture ? { composite: { chunk: picture, type: 'image/png' as const, width: meta.width, height: meta.height } } : {}),
    nodes: nodes.map(toManifestNode),
  };
  if (meta.psd?.compact) requires.add('psd-compact');
  if (requires.size) {
    manifest.requires = [...requires].sort();
    manifest.minApp = manifest.requires.map((f) => FEATURE_MIN_APP[f]).sort(compareVersions).at(-1);
  }

  // A deduplicated chunk has one ref object shared by every user, so each is
  // checksummed once.
  for (let i = 0; i < chunks.length; i++) refs[i].crc = crc32(new Uint8Array(await chunks[i].arrayBuffer()));

  const manifestBytes = await deflate(new TextEncoder().encode(JSON.stringify(manifest)));

  // Generation 12 header (spec §1). headCrc covers the header with its own
  // field zeroed, then the manifest — at the FRONT, so a file cut short still
  // has a verifiable manifest and can be salvaged (review R3).
  const header = new Uint8Array(HEAD_BYTES_V12);
  const dv = new DataView(header.buffer);
  for (let i = 0; i < 4; i++) dv.setUint8(i, MAGIC.charCodeAt(i));
  dv.setUint16(4, VERSION, true);
  dv.setUint16(6, FLAG_CHECKSUMS, true);
  dv.setUint32(8, HEAD_BYTES_V12, true);
  dv.setUint32(12, manifestBytes.byteLength, true);
  dv.setUint32(HEAD_CRC_AT, headCrc(header, manifestBytes), true);

  return new Blob([header, manifestBytes, ...chunks], { type: HAPPYPAINT_MIME });
}

/**
 * CRC-32 of a generation-12 header with its headCrc field zeroed, followed by
 * the manifest bytes (spec §1). `header` is not modified.
 */
function headCrc(header: Uint8Array, manifestBytes: Uint8Array): number {
  const sealed = new Uint8Array(header.byteLength + manifestBytes.byteLength);
  sealed.set(header, 0);
  sealed.fill(0, HEAD_CRC_AT, HEAD_CRC_AT + 4);
  sealed.set(manifestBytes, header.byteLength);
  return crc32(sealed);
}

/**
 * The header of any generation: where the manifest is, where the chunk area
 * ends, and whether the manifest checked out. Throws on a file it can't read.
 */
async function readHeader(file: Blob, what: string): Promise<{ flags: number; base: number; manifestBytes: Uint8Array; chunkEnd: number }> {
  if (file.size < HEADER_BYTES) throw new Error('Not a .happypaint file');
  const dv = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== MAGIC) throw new Error('Not a .happypaint file');
  const version = dv.getUint16(4, true);
  if (version > VERSION) {
    throw new FileFormatError(`This ${what} was made by a newer version of happypaint (file format ${version}). Update happypaint to open it.`);
  }
  const flags = dv.getUint16(6, true);

  if (version > VERSION_TRAILER) {
    // Generation 12+: headerLen + headCrc, no trailer.
    if (file.size < HEAD_BYTES_V12) throw new FileFormatError(`This ${what} is damaged or incomplete (its header is cut short).`);
    const headerLen = dv.getUint32(8, true);
    if (headerLen < HEAD_BYTES_V12 || headerLen > MAX_HEADER_BYTES) {
      throw new FileFormatError(`This ${what} is damaged (its header is unreadable).`);
    }
    const manifestLen = new DataView(await file.slice(12, 16).arrayBuffer()).getUint32(0, true);
    checkManifestSpan(headerLen, manifestLen, file.size, what);
    const header = new Uint8Array(await file.slice(0, headerLen).arrayBuffer());
    const base = headerLen + manifestLen;
    const manifestBytes = new Uint8Array(await file.slice(headerLen, base).arrayBuffer());
    const stored = new DataView(header.buffer).getUint32(HEAD_CRC_AT, true);
    if (stored !== headCrc(header, manifestBytes)) {
      throw new FileFormatError(`This ${what} is damaged (its layer list failed its checksum).`);
    }
    return { flags, base, manifestBytes, chunkEnd: file.size };
  }

  // Generations ≤ 11: 12-byte header; with FLAG_CHECKSUMS an HPCK trailer.
  const manifestLen = dv.getUint32(8, true);
  const checksums = (flags & FLAG_CHECKSUMS) !== 0;
  const t = checksums && file.size >= HEADER_BYTES + TRAILER_BYTES
    ? new DataView(await file.slice(file.size - TRAILER_BYTES).arrayBuffer())
    : null;
  // No trailer where one should be: the file was cut short. Salvage it — the
  // manifest at the front is parsed unverified and each chunk is still checked
  // against its own CRC (spec §5). A trailer that is there but wrong is damage.
  const hasTrailer = !!t && [0, 1, 2, 3].every((i) => t.getUint8(i) === TRAILER_MAGIC.charCodeAt(i));
  const chunkEnd = hasTrailer ? file.size - TRAILER_BYTES : file.size;
  checkManifestSpan(HEADER_BYTES, manifestLen, chunkEnd, what);
  const base = HEADER_BYTES + manifestLen;
  const manifestBytes = new Uint8Array(await file.slice(HEADER_BYTES, base).arrayBuffer());
  if (hasTrailer) {
    const sealed = new Uint8Array(base);
    sealed.set(new Uint8Array(dv.buffer), 0);
    sealed.set(manifestBytes, HEADER_BYTES);
    if (t!.getUint32(4, true) !== crc32(sealed)) {
      throw new FileFormatError(`This ${what} is damaged (its layer list failed its checksum).`);
    }
  }
  return { flags, base, manifestBytes, chunkEnd };
}

/**
 * The manifest rules a generation-12 reader enforces before trusting the
 * drawing (spec §2, §4): features it doesn't know, conventions it doesn't
 * implement, colour spaces and depths it can't show.
 */
function checkPolicy(raw: Record<string, unknown>, rawDoc: Record<string, unknown>, what: string): void {
  if (raw.requires !== undefined) {
    if (!Array.isArray(raw.requires) || !raw.requires.every((f) => typeof f === 'string')) {
      throw new FileFormatError(`This ${what} is damaged (its feature list is unreadable).`);
    }
    const missing = (raw.requires as string[]).filter((f) => !KNOWN_FEATURES.has(f));
    if (missing.length) {
      const min = typeof raw.minApp === 'string' ? ` ${raw.minApp.slice(0, 20)} or later` : '';
      throw new FileFormatError(
        `This ${what} uses features this version of happypaint can't read (${missing.map((f) => f.slice(0, 40)).join(', ')}). Update happypaint${min} to open it.`,
      );
    }
  }
  const px = rawDoc.pixels as Record<string, unknown> | undefined;
  if (px !== undefined) {
    const same = !!px && typeof px === 'object' &&
      (Object.keys(PIXEL_CONVENTIONS) as (keyof typeof PIXEL_CONVENTIONS)[]).every((k) => px[k] === undefined || px[k] === PIXEL_CONVENTIONS[k]);
    if (!same) throw new FileFormatError(`This ${what} stores its pixels in a layout this version of happypaint can't read. Update happypaint to open it.`);
  }
  if (rawDoc.colorSpace !== undefined && !COLOR_SPACES.includes(rawDoc.colorSpace as string)) {
    throw new FileFormatError(`This ${what} uses a colour space this version of happypaint can't show (${String(rawDoc.colorSpace).slice(0, 20)}). Update happypaint to open it.`);
  }
  if (rawDoc.depth !== undefined && !DEPTHS.includes(rawDoc.depth as string)) {
    throw new FileFormatError(`This ${what} uses a colour depth this version of happypaint can't show (${String(rawDoc.depth).slice(0, 20)}). Update happypaint to open it.`);
  }
}

/** Decode a `.happypaint` Blob. Layer pixels are returned as lazily-sliced Blobs. */
export async function decodeHappyPaint(file: Blob): Promise<DecodedDocument> {
  // Budgets before trust (review F10): see container-guard.ts.
  const what = '.happypaint file';
  const { flags, base, manifestBytes, chunkEnd } = await readHeader(file, what);
  if (flags & REQUIRED_FLAGS & ~KNOWN_REQUIRED_FLAGS) {
    throw new FileFormatError(`This ${what} was made by a newer version of happypaint and uses features this version can't read. Update happypaint to open it.`);
  }
  const checksums = (flags & FLAG_CHECKSUMS) !== 0;
  const raw = parseManifest(await inflateLimited(manifestBytes, MAX_MANIFEST_BYTES, what), what);
  const chunkBytes = chunkEnd - base;
  const rawDoc = raw.doc as Record<string, unknown> | undefined;
  if (!rawDoc || typeof rawDoc !== 'object') throw new FileFormatError(`This ${what} is damaged (no document inside).`);
  checkPolicy(raw, rawDoc, what);
  checkCanvas(rawDoc.width, rawDoc.height, what);
  // Refs are checked for shape here; one that runs past the end of the file
  // is DAMAGE, not a refusal — a cut-short file keeps everything before the
  // cut (spec §5, review R3). damagedChunks() marks those.
  checkRef(raw.thumbnail, Number.MAX_SAFE_INTEGER, what);
  // The picture is optional: a malformed entry is dropped, never a refusal.
  if (!compositeRef(raw)) delete raw.composite;
  checkRef((rawDoc.psd as { chunk?: unknown } | undefined)?.chunk, Number.MAX_SAFE_INTEGER, what);
  checkNodes(raw.nodes, Number.MAX_SAFE_INTEGER, what);
  const manifest = raw as unknown as Manifest;
  const bad = await damagedChunks(file, base, chunkBytes, manifest, checksums);
  const isBad = (c: ManifestChunk | undefined) => !!c && bad.has(chunkKey(c));

  // A chunk that failed its checksum reads as an empty blob: the decoders fail
  // on it, and the damage path blanks that part, keeps the layer and says so
  // (decode-stored-node.ts).
  const slice = (c: ManifestChunk | undefined, type: string): Blob | null =>
    !c ? null : isBad(c) ? new Blob([], { type }) : file.slice(base + c.offset, base + c.offset + c.len, type);

  /** The drawing's custom brush tips and grains; a malformed or damaged one is
   *  dropped (its paths then redraw as they would where it is not installed). */
  const readAssets = (list: unknown[]): import('./document-db').StoredAsset[] =>
    list.flatMap((a) => {
      const x = a as { kind?: unknown; id?: unknown; name?: unknown; sha256?: unknown; chunk?: ManifestChunk };
      if ((x.kind !== 'tip' && x.kind !== 'grain' && x.kind !== 'font') || typeof x.id !== 'string' || !x.id || x.id.length > 200 || !x.chunk || isBad(x.chunk)) return [];
      const data = slice(x.chunk, 'application/octet-stream');
      if (!data) return [];
      const sha = typeof x.sha256 === 'string' && /^[0-9a-f]{64}$/.test(x.sha256) ? { sha256: x.sha256 } : {};
      return [{ kind: x.kind, id: x.id, ...(typeof x.name === 'string' ? { name: x.name.slice(0, 200) } : {}), ...sha, data }];
    });
  const readFontLinks = (list: unknown[]): import('./document-db').StoredFontLink[] =>
    list.flatMap((l) => {
      const x = l as { family?: unknown; label?: unknown; url?: unknown };
      return typeof x.family === 'string' && typeof x.url === 'string' && x.family.length <= 200 && x.url.length <= 2000
        ? [{ family: x.family, label: typeof x.label === 'string' ? x.label.slice(0, 200) : x.family, url: x.url }]
        : [];
    });

  const psdFromManifest = (n: ManifestNode): { psd?: PsdLayerRaw } => {
    // A damaged PSD record is dropped: PSD export falls back to mapping the layer.
    const raw = n.psd && !isBad(n.psd.chunk) && slice(n.psd.chunk, 'application/octet-stream');
    return n.psd && raw
      ? { psd: { raw, pixelSig: n.psd.pixelSig, maskSig: n.psd.maskSig, mappedSig: n.psd.mappedSig, ...(n.psd.compact === true ? { compact: true as const } : {}), ...(n.psd.slim === true ? { slim: true as const } : {}) } }
      : {};
  };
  /** Off-canvas pixels in either stored form. A tile entry with a malformed
   *  index is dropped (its area reads as transparent); a damaged chunk reads
   *  as an empty blob, which the decoder reports per tile. */
  const overflowFromManifest = (ov: ManifestNode['overflow']): StoredOverflow | undefined => {
    if (!ov) return undefined;
    const fmt = floatFmtOf(ov.fmt);
    const type = fmt ? FLOAT_TILE_MIME : 'image/png';
    const extra = fmt ? { fmt } : {};
    if (Array.isArray(ov.tiles)) {
      const index = (v: unknown) => Number.isInteger(v) && Math.abs(v as number) <= MAX_OVERFLOW_TILE_INDEX;
      const tiles = ov.tiles.flatMap((t) => {
        const png = index(t?.x) && index(t?.y) ? slice(t.chunk, type) : null;
        return png ? [{ x: t.x, y: t.y, png }] : [];
      });
      return { rect: ov.rect, tiles, ...extra };
    }
    const png = slice(ov.chunk, type);
    return png ? { rect: ov.rect, png, ...extra } : undefined;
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
    const overflow = overflowFromManifest(n.overflow);
    // Back-compat: v3 files carry a single `text`; lift it into `texts`.
    const texts = n.texts ?? (n.text ? [n.text] : undefined);
    return {
      id: n.id, name: n.name, visible: n.visible, opacity: n.opacity,
      blendMode: n.blendMode, clipped: n.clipped, locked: n.locked,
      alphaLock: n.alphaLock, metallic: n.metallic, inheritAlpha: n.inheritAlpha,
      ...animMetaOf(n), ...labelMetaOf(n), ...lookMetaOf(n), ...psdFromManifest(n),
      bbox: n.bbox, png: png ?? undefined, tiles, maskTiles, maskPng: maskPng ?? undefined,
      heightPng: heightPng ?? undefined, heightTiles, texts, paths: n.paths, vectorTree: n.vectorTree,
      overflow,
      adjustmentKind: n.adjustmentKind, adjustmentParams: n.adjustmentParams, filters: n.filters, styles: n.styles,
      maskEnabled: n.maskEnabled,
    };
  };

  const d = manifest.doc;
  return {
    meta: {
      id: d.id, name: d.name, width: d.width, height: d.height,
      dpi: d.dpi ?? DEFAULT_DPI, depth: d.depth ?? depthBeforeSelector(manifest.app), paper: d.paper, wetModel: typeof d.wetModel === 'number' ? d.wetModel : undefined, pigmentModel: storedPigmentModel(d.pigmentModel), addModel: storedAddModel(d.addModel), animation: d.animation, guides: d.guides, savedSelections: d.savedSelections, artboards: Array.isArray(d.artboards) ? d.artboards : undefined, symbols: Array.isArray(d.symbols) ? d.symbols : undefined, swatches: Array.isArray(d.swatches) ? d.swatches : undefined, artBrushes: Array.isArray(d.artBrushes) ? d.artBrushes : undefined, fillPatterns: Array.isArray(d.fillPatterns) ? d.fillPatterns : undefined,
      ...(Array.isArray(d.assets) ? { brushAssets: readAssets(d.assets) } : {}),
      ...(Array.isArray(d.fontLinks) ? { fontLinks: readFontLinks(d.fontLinks) } : {}),
      ...(d.embedFonts === false ? { embedFonts: false as const } : {}),
      ...(d.psd && !isBad(d.psd.chunk)
        ? { psd: { shell: slice(d.psd.chunk, 'application/octet-stream')!, layersIn: d.psd.layersIn, layerCount: d.psd.layerCount, layerTrailing: d.psd.layerTrailing, ...(d.psd.compact === true ? { compact: true as const } : {}) } }
        : {}),
      colorSpace: d.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
      ...(typeof d.createdWith === 'string' ? { createdWith: d.createdWith.slice(0, 40) } : {}),
      ...(typeof manifest.app === 'string' ? { writtenBy: manifest.app.slice(0, 40) } : {}),
      createdAt: d.createdAt, updatedAt: d.updatedAt,
    },
    width: d.width,
    height: d.height,
    thumbnail: isBad(manifest.thumbnail) ? null : slice(manifest.thumbnail, 'image/jpeg'),
    composite: !manifest.composite || isBad(manifest.composite.chunk) ? null : slice(manifest.composite.chunk, 'image/png'),
    nodes: manifest.nodes.map(toDecoded),
  };
}

const chunkKey = (c: ManifestChunk) => `${c.offset}:${c.len}`;

/**
 * The manifest's `composite` entry if it is well formed (a PNG, a chunk ref,
 * a size within the canvas limits), else null.
 */
function compositeRef(raw: Record<string, unknown>): ManifestChunk | null {
  const c = raw.composite as Record<string, unknown> | undefined;
  if (!c || typeof c !== 'object' || c.type !== 'image/png') return null;
  const ref = c.chunk as Record<string, unknown> | undefined;
  if (!ref || typeof ref !== 'object' || !Number.isSafeInteger(ref.offset) || !Number.isSafeInteger(ref.len)) return null;
  if ((ref.offset as number) < 0 || (ref.len as number) <= 0) return null;
  if (ref.crc !== undefined && !Number.isInteger(ref.crc)) return null;
  const okSide = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1 << 20;
  if (!okSide(c.width) || !okSide(c.height)) return null;
  return ref as unknown as ManifestChunk;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** A drawing's full-size picture, read on its own (see readSavedPicture). */
export interface SavedPicture {
  png: Blob;
  width: number;
  height: number;
  /** The drawing's name, when the manifest has one. */
  name?: string;
}

/**
 * The full-size picture a `.happypaint` file was saved with (R4), read without
 * decoding the drawing — for the files `decodeHappyPaint` refuses or can't
 * read: one from a newer happypaint (newer generation, unknown `requires`,
 * other pixel conventions or colour space), or one whose manifest failed its
 * checksum. Spec §6: every later generation keeps the generation-12 header
 * layout and the manifest's `composite` entry, so this keeps working.
 *
 * Trusts nothing it can check: the manifest must inflate within budget and
 * parse, the chunk must lie inside the file, match its CRC when it has one,
 * and start with the PNG signature. Null when any of that fails.
 */
export async function readSavedPicture(file: Blob): Promise<SavedPicture | null> {
  try {
    if (file.size < HEADER_BYTES) return null;
    const dv = new DataView(await file.slice(0, HEADER_BYTES).arrayBuffer());
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== MAGIC) return null;
    // Generations ≤ 11 never had a picture.
    if (dv.getUint16(4, true) <= VERSION_TRAILER || file.size < HEAD_BYTES_V12) return null;
    const headerLen = dv.getUint32(8, true);
    const manifestLen = new DataView(await file.slice(12, 16).arrayBuffer()).getUint32(0, true);
    if (headerLen < HEAD_BYTES_V12 || headerLen > MAX_HEADER_BYTES) return null;
    if (manifestLen < 1 || manifestLen > MAX_MANIFEST_BYTES || headerLen + manifestLen > file.size) return null;
    const base = headerLen + manifestLen;
    const raw = parseManifest(
      await inflateLimited(new Uint8Array(await file.slice(headerLen, base).arrayBuffer()), MAX_MANIFEST_BYTES, '.happypaint file'),
      '.happypaint file',
    );
    const ref = compositeRef(raw);
    if (!ref || base + ref.offset + ref.len > file.size) return null;
    const png = file.slice(base + ref.offset, base + ref.offset + ref.len, 'image/png');
    const bytes = new Uint8Array(await png.arrayBuffer());
    if (typeof ref.crc === 'number' && crc32(bytes) !== ref.crc) return null;
    if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return null;
    const c = raw.composite as { width: number; height: number };
    const doc = raw.doc as Record<string, unknown> | undefined;
    const name = doc && typeof doc.name === 'string' && doc.name.trim() ? doc.name.slice(0, 200) : undefined;
    return { png, width: c.width, height: c.height, ...(name ? { name } : {}) };
  } catch {
    return null;
  }
}

/**
 * Every damaged chunk, as `offset:len` keys (spec §5): one that runs past the
 * end of the chunk area (a cut-short file), or — when the file has checksums —
 * whose bytes don't match its stored CRC. Reads each distinct chunk once
 * (dedup shares them). A ref without a `crc` is taken as is. Refs have
 * already passed the shape checks (checkNodes / checkRef).
 */
async function damagedChunks(file: Blob, base: number, chunkBytes: number, manifest: Manifest, checksums: boolean): Promise<Set<string>> {
  const refs: unknown[] = [
    manifest.thumbnail,
    manifest.composite?.chunk,
    manifest.doc.psd?.chunk,
    ...(Array.isArray(manifest.doc.assets) ? manifest.doc.assets.map((a) => (a as { chunk?: unknown } | null)?.chunk) : []),
  ];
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
    if (!c) continue;
    const key = chunkKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    if (c.offset + c.len > chunkBytes) {
      bad.add(key);
      continue;
    }
    if (!checksums || typeof c.crc !== 'number') continue;
    const bytes = new Uint8Array(await file.slice(base + c.offset, base + c.offset + c.len).arrayBuffer());
    if (crc32(bytes) !== c.crc) bad.add(key);
  }
  return bad;
}
