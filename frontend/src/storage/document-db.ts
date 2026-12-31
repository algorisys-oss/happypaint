import { APP_VERSION } from '../utils/app-version';
import type { AnimMotion } from '../engine/anim/motion';
import type { VectorMaskSpec } from '../engine/vector-mask';
import type { BlendIf, Knockout } from '../engine/look-meta';
import type { AdjustmentKind, AdjustmentParams } from '../engine/adjustments/adjustment-renderer';
import type { BlendMode, LayerColor, SmartFilter } from '../engine/layer';
import type { PsdLayerRaw } from '../engine/psd-meta';
import type { LayerStyles } from '../engine/styles/layer-styles';
import type { StoredSavedSelection } from '../engine/selection/saved-selection';
import type { ColorDepth, ColorSpace } from '../engine/renderer/gl-utils';
import type { TextSpec } from '../engine/text/text-renderer';
import type { PathSpec } from '../engine/stroke/bezier-path';
import { DocumentConflictError, NewerWriterError, nextRevision, writtenByNewer } from './doc-revision';
import type { PanelSpec } from '../engine/panel/panel-meta';
import type { StoredOverflow } from '../engine/layer-overflow';
import { createWriteBarrier } from './write-barrier';
import { storedBlobBytes } from './stored-size';
import { idbBytesMode, storedBlobSize, unpackBlobs, withBlobFallback } from './idb-bytes';
import { openIdb } from './idb-open';

/**
 * document-db — IndexedDB persistence for documents.
 *
 * Two object stores so the gallery can list cheaply:
 *   meta — id, name, size, updatedAt, thumbnail blob (small)
 *   data — id, layers with pixels as PNG blobs (large)
 */

const DB_NAME = 'happypaint';
/**
 * v2 (v0.176.0) adds the `projects` store for multi-page books
 * (docs/manga-spec.md P5). Additive only: `meta` and `data` are untouched, so
 * every existing document opens unchanged and a v1 database upgrades in place
 * with no migration pass.
 */
const DB_VERSION = 2;
const META = 'meta';
const DATA = 'data';
const PROJECTS = 'projects';

/** Print resolution for new documents (Krita/Photoshop print default). */
export const DEFAULT_DPI = 300;

export interface StoredNode {
  /** Imported from a PSD: the original record (engine/psd-meta.ts). */
  psd?: PsdLayerRaw;
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: BlendMode;
  /** Clipping-mask flag (paint layers). */
  clipped?: boolean;
  /** Locked flag (paint layers) — pixel edits blocked. */
  locked?: boolean;
  /** Alpha/transparency-lock flag (paint layers). */
  alphaLock?: boolean;
  /** Metallic paint strength (v0.136.1); absent = off. */
  metallic?: number;
  holdFrames?: number;
  /** Exposure sheet (docs/animation-tracks-spec.md): a group with `animTrack`
   *  is a TRACK whose children are its sheets; `animStart` pins a sheet to a
   *  column (absent ⇒ packed after the previous one). */
  animTrack?: boolean;
  animStart?: number;
  animRole?: 'background' | 'foreground';
  /** Keyframed movement of the whole node (animation A1, engine/anim/motion.ts). */
  animMotion?: AnimMotion;
  /** Inherit-alpha flag (paint layers) — clip to the composite below. */
  inheritAlpha?: boolean;
  /** @deprecated pre-v0.134.4 full-canvas layer PNG; new saves write `tiles`. */
  png?: Blob;
  /** Layer pixels as non-empty 256² tiles (v0.134.4+; [] = blank layer).
   *  `fmt` set ⇒ `png` holds exact float samples (storage/tile-float.ts) of a
   *  16/32-bit drawing (v0.207.0, review F07); a layer may mix both. */
  tiles?: { key: number; hash?: string; png: Blob; fmt?: 'f16' | 'f32' }[];
  /** @deprecated pre-v0.134.5 full-canvas mask PNG; new saves write maskTiles. */
  maskPng?: Blob;
  /** Mask coverage as 256² tiles (v0.134.5+; all tiles present). */
  maskTiles?: { key: number; hash?: string; png: Blob }[];
  /** Mask effect on/off without deleting it. Absent/true = enabled, matching the
   *  compositor's `maskEnabled !== false`, so only a deliberately disabled mask
   *  needs storing. Additive — an older reader ignores the key. */
  maskEnabled?: boolean;
  /** Impasto relief height field (v0.143.0+): R channel packed 16-bit into a
   *  full-canvas PNG; absent = no thick-paint relief. */
  heightPng?: Blob;
  /** Impasto relief as 256² tiles, R packed 16-bit per tile (v0.208.0+,
   *  review F14); replaces `heightPng` on save. */
  heightTiles?: { key: number; hash?: string; png: Blob }[];
  /** Off-canvas pixels (round 22); absent = none. */
  overflow?: StoredOverflow;
  /** Present ⇒ a text (vector/object) layer (re-editable after reload). */
  texts?: TextSpec[];
  /** @deprecated legacy single-text field; readers lift it into `texts`. */
  text?: TextSpec;
  /** Present ⇒ a vector path (object) layer (re-editable after reload). */
  paths?: PathSpec[];
  /** Groups over `paths` (v0.233.0). */
  vectorTree?: import('../engine/vector/vector-tree').VectorNode[];
  /** Present ⇒ a non-destructive adjustment layer (carries no pixels). */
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
   *  collapsed (groups). Additive — an older reader ignores the keys. */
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
  /** Present ⇒ this node is a group; its children may be groups too. */
  children?: StoredNode[];
}

/** @deprecated old name; docs saved before groups have flat StoredNode[]. */
export type StoredLayer = StoredNode;

/**
 * Per-document working state (v0.131.0, "pick up where you left off"):
 * restored when the document opens so the canvas looks exactly as it was
 * left. Metadata only — ids and small scalars, never pixels; the brush is a
 * full settings snapshot so even a since-deleted custom brush restores.
 */
export interface StoredWorkspace {
  /** flipX / flipY: Mirror canvas (v0.240.5); absent = not mirrored. */
  viewport?: { scale: number; rotation: number; offsetX: number; offsetY: number; flipX?: boolean; flipY?: boolean };
  tool?: string;
  activeLayerId?: string;
  brush?: { presetId: string; settings: Record<string, unknown> };
  colorHex?: string;
  /** Per-tool brush size + opacity memory (brush/eraser/smudge), v0.150.0.
   *  Absent on older docs — they just start with an empty memory. */
  sizeByTool?: Record<string, number>;
  opacityByTool?: Record<string, number>;
  /** Per-tool **whole-brush** memory (v0.151.0): each of brush/eraser/smudge
   *  keeps its own preset/tip/grain/dynamics, so choosing a proper eraser stops
   *  swapping the brush tool's. Full BrushUiState snapshots (same rationale as
   *  `brush` above — a since-deleted custom brush still restores). Absent on
   *  older docs, which fall back to the size/opacity maps. */
  brushByTool?: Record<string, unknown>;
}

/** Animation Assist per-document settings (additive; old builds ignore). */
export interface StoredAnimation {
  enabled: boolean;
  fps: number;
  loop: 'loop' | 'pingpong' | 'once';
  /** Onion skins on/off; absent on docs saved before v0.158.0 (⇒ on). */
  onionEnabled?: boolean;
  onionBefore: number;
  onionAfter: number;
  onionOpacity: number;
  onionTint: boolean;
  /** Onion II (v0.160.0+): tint colours, front/behind, scrub, muted neighbours. */
  onionColorBefore?: string;
  onionColorAfter?: string;
  onionFront?: boolean;
  onionHideWhileScrubbing?: boolean;
  onionMuted?: number[];
  /** Out-of-pegs display offsets per frame id (v0.161.0+); pixels never move. */
  outOfPegs?: Record<string, { dx: number; dy: number; rot: number; scale: number }>;
  /** Ruler markers (v0.159.0+); absent on older docs. */
  markers?: { slot: number; name: string; color: string }[];
  /** Play range in timeline slots; null/absent ⇒ the whole timeline. */
  markIn?: number | null;
  markOut?: number | null;
}

/**
 * Drawing guides saved with the document (additive; old builds ignore it).
 *
 * Guides are part of how a drawing is *constructed*, not of how you happened to
 * be looking at it, so they live here rather than in `StoredWorkspace` — and
 * they travel with an exported `.happypaint` file. Before v0.171.0 nothing was
 * saved at all and every open reset them, which was tolerable for a grid you
 * re-enable in a second and useless for guides placed against a specific
 * drawing. Transient edit modes are deliberately absent.
 */
export interface StoredGuides {
  grid?: { enabled: boolean; size: number; subdivisions: number; snap: boolean; color: string };
  symmetry?: {
    mode: string;
    cx: number;
    cy: number;
    radialCount: number;
    angle: number;
  };
  perspective?: {
    enabled: boolean;
    points: { x: number; y: number }[];
    snap: string;
    curved: boolean;
    density: number;
    color: string;
    /** The vector Perspective Grid's origin (where its walls meet the
     *  floor), doc fractions. Absent before v0.270.0: the default spot. */
    origin?: { x: number; y: number };
  };
  snapHV?: boolean;
  visible?: boolean;
  lines?: { id: string; x: number; y: number; angle: number; locked?: boolean }[];
  /** Guide-line colour, `#rrggbb`. Absent on documents saved before v0.171.3. */
  lineColor?: string;
  rulers?: boolean;
  units?: string;
  snapGuides?: boolean;
}

export interface StoredDocMeta {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Print resolution (pixels per inch). Absent on docs saved before v0.6. */
  dpi?: number;
  /** Document bit depth. Absent on docs saved before the depth selector ⇒
   * treated as 16-bit float (the prior global default). Stores the *requested*
   * depth, so a doc reopened on a more capable GPU regains its chosen precision. */
  depth?: ColorDepth;
  /** Document display colour space. Absent ⇒ sRGB (docs before the selector). */
  colorSpace?: ColorSpace;
  /** Document paper for the wet sim (v0.135.1); absent = smooth. */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Live-watercolour physics (v0.199.0): 2 = paper absorbs; absent = original. */
  wetModel?: number;
  /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
  pigmentModel?: number;
  /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
  addModel?: number;
  /** New-document background: hex colour or 'transparent'; undefined = white.
   *  Only consulted while `data.layers` is empty (first open creates them). */
  background?: string;
  /** Animation Assist settings (docs/animation-spec.md); absent = never used. */
  animation?: StoredAnimation;
  /** Drawing guides (docs/rulers-guides-spec.md); absent = never set up. */
  guides?: StoredGuides;
  /**
   * Imported from a PSD: the original file minus its layers (header, colour
   * mode, resources, global blocks, merged image) — what export writes back
   * around the layers (docs/psd-parity-spec.md). Carried forward by the
   * writer like `projectId`; `null` clears it.
   */
  psd?: StoredPsdDoc | null;
  /** Saved selections (v0.194.0): named binary masks as run lengths. */
  savedSelections?: StoredSavedSelection[];
  /** Artboards (v0.228.0; engine/artboards.ts); additive, old builds ignore it. */
  artboards?: import('../engine/artboards').Artboard[];
  /** Symbol library (v0.228.7; engine/vector/symbol-library.ts); additive. */
  symbols?: import('../engine/vector/symbol-library').SymbolDef[];
  /** Global swatches (v0.245.0; engine/vector/global-swatches.ts); additive. */
  swatches?: import('../engine/vector/global-swatches').GlobalSwatch[];
  /** Art, scatter and pattern brushes (v0.265.0; engine/vector/art-brush.ts); additive. */
  artBrushes?: import('../engine/vector/art-brush').StrokeArt[];
  /** The drawing's fill patterns (v0.266.0). */
  fillPatterns?: import('../engine/vector/pattern-fill').PatternDef[];
  /** Custom brush tips and grains the drawing's paths (and paper) use, so it
   *  redraws the same where they are not installed (R5, v0.241.26); since
   *  v0.241.27 also the imported fonts its text uses (kind `font`). */
  brushAssets?: StoredAsset[];
  /** Stylesheet fonts its text uses, loaded from their URL on opening (v0.241.27). */
  fontLinks?: StoredFontLink[];
  /** false: the drawing carries no fonts (v0.241.27; absent = it does). */
  embedFonts?: false;
  /**
   * The app version that first created the document (docs/file-format-spec.md
   * §4). Stamped by `putDocument` on a document's FIRST write and carried
   * forward after that, so no save path has to know about it. Absent = made
   * before the field existed (unknown). An import passes the file's value, or
   * `null` when the file doesn't say — an import is not a creation.
   */
  createdWith?: string | null;
  /**
   * The app version that last wrote the drawing in full (R2,
   * docs/file-format-spec.md §2.3). Stamped by `putDocument` on EVERY write; an
   * older app refuses to write over a newer stamp (`NewerWriterError`) and the
   * editor won't open it, since its next save would drop what the newer
   * version added. Absent = written before v0.241.23 (never blocks).
   */
  writtenBy?: string;
  updatedAt: number;
  thumbnail: Blob | null;
  /** Working state to restore on open (absent on docs saved before v0.131). */
  workspace?: StoredWorkspace;
  /**
   * The book this page belongs to, if any (v0.176.0) — a DENORMALISED HINT, not
   * the truth. `StoredProject.pageIds` is authoritative and holds the order;
   * this exists so the gallery can group and filter pages without loading every
   * project, and so an orphaned page can be recognised. When the two disagree,
   * `pageIds` wins and `repairProject` reconciles.
   */
  projectId?: string | null;
  /**
   * Set on a copy the app made of another document because part of it would
   * not decode on open (review F03): that document's id and its `updatedAt`
   * when copied. One copy per stored state of the source; a copy is never
   * copied again.
   */
  recoveryOf?: { id: string; savedAt: number };
  /**
   * Write counter (review F11): every `putDocument` stores one more than the
   * stored value; absent = 0 (saved before v0.206.0). Meta-only patches
   * (workspace, rename, paper, DPI, book) keep it. The editor's autosave passes
   * the revision it loaded, so a save from a tab that missed another tab's
   * write is refused rather than overwriting it — see doc-revision.ts.
   */
  rev?: number;
}

/** A reference image saved with the document (companion, not a layer). */
export interface StoredDocReference {
  png: Blob;
  panX: number;
  panY: number;
  zoom: number;
  pos: { x: number; y: number };
  size: { w: number; h: number };
}

/**
 * A custom brush tip or grain carried by a drawing (R5, v0.241.26;
 * engine/stroke/path-brush.ts): its registry id and raw bytes — a tip is a
 * square 8-bit coverage mask, a grain a square 8-bit height map.
 */
export interface StoredAsset {
  kind: 'tip' | 'grain' | 'font';
  /** The registry id; for a font, its CSS family as the text names it. */
  id: string;
  /** Grains and fonts: the name the picker shows. */
  name?: string;
  /** Fonts: SHA-256 of the bytes (hex), to tell two fonts of one name apart. */
  sha256?: string;
  data: Blob;
}
/** @deprecated The v0.241.26 name. */
export type StoredBrushAsset = StoredAsset;

/** A stylesheet font (Google Fonts) a drawing's text uses (v0.241.27). */
export interface StoredFontLink {
  family: string;
  label: string;
  url: string;
}

/** A PSD-born document's original file shell (storage/psd/import.ts). */
export interface StoredPsdDoc {
  /** A PSD with no layers: the original header, resources, global data and merged image. */
  shell: Blob;
  /** Where the layers lived: the layer info section ('main') or a global block. */
  layersIn: 'main' | 'Lr16' | 'Lr32' | 'Layr';
  /** The original layer count as stored (negative: the merged image has
   *  transparency). An untouched document exports with it and its merged image. */
  layerCount?: number;
  /** Padding bytes after the layer section's channel data, as the file had them. */
  layerTrailing?: number;
  /** The shell's merged image may be ZIP with prediction (storage/psd/slim.ts). */
  compact?: true;
}

export interface StoredDocData {
  id: string;
  /** Empty array = fresh document (engine creates the default layers). */
  layers: StoredNode[];
  /** Optional reference image + view state (absent on older docs). */
  reference?: StoredDocReference;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * Thrown when another open tab is holding the old database version and blocking
 * an upgrade. Distinct from a plain open failure because the fix is different:
 * the user has to close their other tabs, and nothing the app does will help.
 */
export class IndexedDbBlockedError extends Error {
  constructor() {
    super('happypaint is open in another tab — close it to finish updating.');
    this.name = 'IndexedDbBlockedError';
  }
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = openIdb(DB_NAME, DB_VERSION, {
    upgrade: (db) => {
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
    },
    /**
     * Another tab is holding the previous version open, so the upgrade cannot
     * run. Without this handler the promise NEVER SETTLES: no success, no
     * error, and the app hangs at boot with nothing on screen and nothing in
     * the console. It costs nothing while `DB_VERSION` never changes, and it is
     * the difference between a clear message and a white screen the first time
     * it does (docs/manga-spec.md P5 risk 1).
     */
    onBlocked: () => new IndexedDbBlockedError(),
  }).then(
    (db) => {
      /**
       * A newer tab wants to upgrade and we are the one in its way. Close the
       * connection so it can proceed — holding on would block *them* forever,
       * the same hang seen from the other side.
       */
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      return db;
    },
    (err) => {
      dbPromise = null;
      throw err;
    },
  );
  return dbPromise;
}

function requestAsPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export async function listDocuments(): Promise<StoredDocMeta[]> {
  const db = await openDb();
  const metas = await requestAsPromise(
    db.transaction(META, 'readonly').objectStore(META).getAll() as IDBRequest<StoredDocMeta[]>,
  );
  return metas.map(unpackBlobs).sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Writes still in the air, per document id — so a read cannot overtake the
 * write that would have given it the newer pixels. See `write-barrier.ts` for
 * the switch-away-and-straight-back race this closes.
 */
const writes = createWriteBarrier();

/** A document's meta only (no layer reads), or null if it is not stored. */
export async function getDocumentMeta(id: string): Promise<StoredDocMeta | null> {
  await writes.drain(id);
  const db = await openDb();
  const meta = await requestAsPromise(
    db.transaction(META, 'readonly').objectStore(META).get(id) as IDBRequest<StoredDocMeta | undefined>,
  );
  return meta ? unpackBlobs(meta) : null;
}

/** A PSD-born document's original file shell (meta only — no layer reads). */
export async function getDocumentPsd(id: string): Promise<StoredPsdDoc | null> {
  await writes.drain(id);
  const db = await openDb();
  const meta = await requestAsPromise(
    db.transaction(META, 'readonly').objectStore(META).get(id) as IDBRequest<StoredDocMeta | undefined>,
  );
  return meta?.psd ? unpackBlobs(meta.psd) : null;
}

export async function getDocument(
  id: string,
): Promise<{ meta: StoredDocMeta; data: StoredDocData } | null> {
  await writes.drain(id);
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readonly');
  const [meta, data] = await Promise.all([
    requestAsPromise(tx.objectStore(META).get(id) as IDBRequest<StoredDocMeta | undefined>),
    requestAsPromise(tx.objectStore(DATA).get(id) as IDBRequest<StoredDocData | undefined>),
  ]);
  if (!meta) return null;
  return { meta: unpackBlobs(meta), data: data ? unpackBlobs(data) : { id, layers: [] } };
}

/**
 * Write a drawing (meta + layers), replacing the stored one. Resolves to the
 * revision stored. With `expectRev`, the write is refused with
 * `DocumentConflictError` unless the stored revision is still that one
 * (review F11) — the check and the write share one transaction.
 */
export function putDocument(meta: StoredDocMeta, data: StoredDocData, opts?: { expectRev?: number }): Promise<number> {
  return writes.track(meta.id, writeDocument(meta, data, opts?.expectRev));
}

/**
 * Told after each drawing write commits (v0.253.7). The editor's last save
 * lands after the gallery has already listed the drawings (it is fired from
 * the editor's teardown and not awaited), so the gallery listens to replace
 * that card's thumbnail: on iPad the one it had read was the replaced record's,
 * which WebKit no longer serves — the card showed "empty" on every other
 * return to the gallery (field report 2026-12-22).
 */
const writtenListeners = new Set<(id: string) => void>();
export function onDocumentWritten(cb: (id: string) => void): () => void {
  writtenListeners.add(cb);
  return () => writtenListeners.delete(cb);
}

/**
 * Write a drawing, as Blobs or — where the browser cannot store Blobs — as
 * bytes (`idb-bytes.ts`, v0.255.5: Chrome on an iPad failed every autosave).
 * The values are converted before the transaction opens: it would commit on
 * the first await inside it.
 */
async function writeDocument(meta: StoredDocMeta, data: StoredDocData, expectRev: number | undefined): Promise<number> {
  return withBlobFallback(async (prep) => {
    let m = meta;
    // The stored PSD shell is carried forward inside the transaction; in
    // bytes mode a shell stored as a Blob must be converted first.
    // Read directly: this write is itself what `writes.drain` would wait for.
    if (idbBytesMode() && m.psd === undefined) {
      const db = await openDb();
      const prev = await requestAsPromise(
        db.transaction(META, 'readonly').objectStore(META).get(m.id) as IDBRequest<StoredDocMeta | undefined>,
      );
      if (prev?.psd) m = { ...m, psd: unpackBlobs(prev.psd) };
    }
    return writeDocumentOnce(await prep(m), await prep(data), expectRev);
  });
}

async function writeDocumentOnce(meta: StoredDocMeta, data: StoredDocData, expectRev: number | undefined): Promise<number> {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readwrite');
  const metaStore = tx.objectStore(META);
  /**
   * Carry `projectId` forward when the writer did not supply one.
   *
   * A meta record is REPLACED, not merged, and the autosave path builds its
   * meta by hand from the canvas's props — which have no idea the document is a
   * page of a book. Without this, the first autosave after a stroke silently
   * un-books the page: the bar vanishes, the project loses a page, and nothing
   * errors. (Found in the browser, v0.176.0 — the page turned fine until you
   * drew on it.)
   *
   * Fixing it HERE rather than at the call site is the point: `projectId` is
   * owned by the project layer, so no save path should have to remember it, and
   * a future save path cannot reintroduce the bug. A writer that genuinely
   * means to clear the hint passes `projectId: null`.
   */
  // The same rule carries a PSD-born document's original file shell (`psd`):
  // owned by the PSD import, so autosave never has to know about it.
  const prev = await requestAsPromise(metaStore.get(meta.id) as IDBRequest<StoredDocMeta | undefined>);
  // A newer app saved this drawing: writing would drop what it added (R2).
  if (writtenByNewer(prev, APP_VERSION)) {
    tx.abort();
    throw new NewerWriterError(meta.id, prev!.rev ?? 0, expectRev ?? 0, prev!.writtenBy!, APP_VERSION);
  }
  const rev = nextRevision(prev, expectRev);
  if (rev === null) {
    tx.abort();
    throw new DocumentConflictError(meta.id, prev ? (prev.rev ?? 0) : null, expectRev ?? 0);
  }
  meta = { ...meta, rev, writtenBy: APP_VERSION };
  if (meta.projectId === undefined && prev?.projectId) meta = { ...meta, projectId: prev.projectId };
  if (meta.psd === undefined && prev?.psd) meta = { ...meta, psd: prev.psd };
  // createdWith: carried like `psd`; stamped only when nothing is stored yet.
  if (meta.createdWith === undefined) meta = { ...meta, createdWith: prev ? prev.createdWith : APP_VERSION };
  if (meta.createdWith == null) meta = { ...meta, createdWith: undefined };
  if (meta.projectId === null) meta = { ...meta, projectId: undefined };
  if (meta.psd === null) meta = { ...meta, psd: undefined };
  // The failing request carries the browser's reason; the transaction's own
  // `error` is still null when its error event fires (it is set at the abort
  // that follows), so reading only that lost the cause: an iPad's autosave
  // failed 64 times as just "IndexedDB write failed" (2026-12-22, v0.253.6).
  let cause: DOMException | null = null;
  let failedWrite = '';
  const note = (req: IDBRequest, what: string) => {
    req.onerror = () => {
      if (cause || !req.error) return;
      cause = req.error;
      failedWrite = what;
    };
  };
  note(metaStore.put(meta), 'drawing details');
  note(tx.objectStore(DATA).put(data), 'layers');
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(writeError(cause ?? tx.error, failedWrite, 'IndexedDB write failed'));
    tx.onabort = () => reject(writeError(cause ?? tx.error, failedWrite, 'IndexedDB write aborted'));
  });
  for (const cb of writtenListeners) {
    try {
      cb(meta.id);
    } catch (e) {
      console.warn('[db] written listener failed:', e);
    }
  }
  return rev;
}

/** The browser's reason for a failed write, its name kept as the error's (a
 *  QuotaExceededError is what the autosave's storage-full notice looks for). */
function writeError(e: DOMException | null, what: string, fallback: string): Error {
  if (!e) return new Error(`${fallback} (the browser gave no reason)`);
  const err = new Error(`${e.message || 'no message'}${what ? ` (writing the ${what})` : ''}`);
  err.name = e.name;
  return err;
}

/**
 * Bytes a stored document's blobs take — tiles, masks, relief, off-canvas
 * pixels, PSD data, reference image and thumbnail (see stored-size.ts; review
 * F25). Returns 0 if absent.
 */
export async function getDocumentSize(id: string): Promise<number> {
  const stored = await getDocument(id);
  return stored ? storedBlobBytes(stored.meta, stored.data) : 0;
}

/**
 * Patch just the workspace on a document's meta (viewport pans and tool
 * switches must not re-encode every layer the way a full autosave does).
 * No-op if the document doesn't exist yet.
 */
export async function updateDocumentWorkspace(id: string, workspace: StoredWorkspace): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  if (meta) store.put({ ...meta, workspace });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB workspace write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB workspace write aborted'));
  });
}

/** Rename a document (meta only; pixels untouched). Also bumps updatedAt so the
 *  gallery re-sorts as if freshly touched. */
export async function renameDocument(id: string, name: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  if (meta) store.put({ ...meta, name, updatedAt: Date.now() });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB rename write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB rename write aborted'));
  });
}

/** Patch just the document's paper (changeable on existing docs, v0.136.4). */
export async function updateDocumentPaper(
  id: string,
  paper: { grainId: string; scale?: number; strength: number } | undefined,
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  if (meta) store.put({ ...meta, paper });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB paper write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB paper write aborted'));
  });
}

/**
 * Drop a PSD-born document's original file shell (Image ▸ Remove Photoshop
 * data); resolves to the bytes freed. Meta only: the layers' records go with
 * the next full save, which no longer carries the shell forward.
 */
export async function clearDocumentPsd(id: string): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  const freed = meta?.psd?.shell.size ?? 0;
  if (meta?.psd) {
    const rest = { ...meta };
    delete rest.psd;
    store.put(rest);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB psd clear failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB psd clear aborted'));
  });
  return freed;
}

/**
 * Replace a PSD-born document's shell with its compacted form (v0.241.25,
 * storage/psd/compact-old.ts) — only while the stored one is still the one
 * that was compacted (same size, not compact yet); resolves to whether it
 * was replaced. Saves carry the stored shell forward, so a meta patch is all
 * it takes.
 */
export async function replaceDocumentPsdShell(id: string, wasSize: number, shell: Blob): Promise<boolean> {
  return withBlobFallback(async (prep) => replacePsdShellOnce(id, wasSize, await prep(shell)));
}

async function replacePsdShellOnce(id: string, wasSize: number, shell: Blob): Promise<boolean> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  const ok = !!meta?.psd && !meta.psd.compact && storedBlobSize(meta.psd.shell) === wasSize;
  // The request's error carries the browser's reason (the transaction's is
  // still null when its error fires) — what withBlobFallback looks for.
  const req = ok ? store.put({ ...meta, psd: { ...meta.psd!, shell, compact: true } }) : null;
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(req?.error ?? tx.error ?? new Error('IndexedDB psd shell write failed'));
    tx.onabort = () => reject(req?.error ?? tx.error ?? new Error('IndexedDB psd shell write aborted'));
  });
  return ok;
}

/** Update just a document's DPI (print-resolution metadata; pixels untouched). */
export async function updateDocumentDpi(id: string, dpi: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  if (meta) store.put({ ...meta, dpi });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB dpi write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB dpi write aborted'));
  });
}

export async function deleteDocument(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META, DATA], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(DATA).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
  });
}

/* ------------------------------------------------------------------------- *
 * Projects (books) — docs/manga-spec.md P5
 * ------------------------------------------------------------------------- */

/**
 * A book: an ordered list of page document ids, plus how they read.
 *
 * **Order lives here, on the project** — not as a sort key on each page.
 * Reordering 200 pages has to be one small write, and a per-page index would be
 * 200 writes that can half-fail and leave the book in an order no one chose.
 *
 * Pages are ordinary documents. Everything per-document already works per-page
 * (workspace restore, tiled autosave, thumbnails, undo, `/editor/:id`); pages
 * as layers would inherit none of it.
 */
export interface StoredProject {
  id: string;
  name: string;
  /** 'pages' spread-paired like a book; 'strip' a continuous webtoon scroll. */
  layout: 'pages' | 'strip';
  /** Authoritative page order. */
  pageIds: string[];
  /**
   * The document spec every new page is created from — the whole spec, not just
   * the size. A page added on chapter three has to match page one in depth,
   * colour space and paper as well, or the book composites differently halfway
   * through and nothing says why.
   */
  pageSpec: {
    width: number;
    height: number;
    dpi?: number;
    depth?: ColorDepth;
    colorSpace?: ColorSpace;
    paper?: { grainId: string; scale?: number; strength: number };
    wetModel?: number;
    /** Pigment-mixing model (v0.257.0): 2 = spectral; absent = the original. */
    pigmentModel?: number;
    /** How Add sums in a float drawing (v0.272.5): 2 = as in 8-bit; absent = linear light. */
    addModel?: number;
    background?: string;
  };
  /** Reading direction — mirrors spreads without changing which pages pair. */
  readingDirection?: 'ltr' | 'rtl';
  /** Whether page one is a recto standing alone (so pairing begins at page 2). */
  startsOn?: 'left' | 'right';
  updatedAt: number;
}

export async function listProjects(): Promise<StoredProject[]> {
  const db = await openDb();
  const all = await requestAsPromise(
    db.transaction(PROJECTS, 'readonly').objectStore(PROJECTS).getAll() as IDBRequest<
      StoredProject[]
    >,
  );
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<StoredProject | null> {
  const db = await openDb();
  const p = await requestAsPromise(
    db.transaction(PROJECTS, 'readonly').objectStore(PROJECTS).get(id) as IDBRequest<
      StoredProject | undefined
    >,
  );
  return p ?? null;
}

export async function saveProject(project: StoredProject): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(PROJECTS, 'readwrite');
  tx.objectStore(PROJECTS).put({ ...project, updatedAt: Date.now() });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB project write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB project write aborted'));
  });
}

/**
 * Delete a book. `withPages` also deletes its pages — which is destructive in a
 * way deleting a project alone is not, so it is never the default: without it
 * the pages survive as ordinary documents in the gallery, which is what you
 * want if you only meant to un-book them.
 */
export async function deleteProject(id: string, withPages = false): Promise<void> {
  const project = withPages ? await getProject(id) : null;
  const db = await openDb();
  const tx = db.transaction([PROJECTS, META, DATA], 'readwrite');
  tx.objectStore(PROJECTS).delete(id);
  for (const pageId of project?.pageIds ?? []) {
    tx.objectStore(META).delete(pageId);
    tx.objectStore(DATA).delete(pageId);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB project delete failed'));
  });
}

/** Stamp the denormalised book hint onto a page's meta. */
export async function setDocumentProject(id: string, projectId: string | undefined): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const meta = await requestAsPromise(store.get(id) as IDBRequest<StoredDocMeta | undefined>);
  // Writes the meta directly (not through putDocument), so `undefined` here
  // really does clear the hint rather than meaning "leave it alone".
  if (meta) store.put({ ...meta, projectId });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB project hint write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB project hint write aborted'));
  });
}
