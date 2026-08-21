import type { Layer } from '../layer';

/**
 * history — bounded undo/redo stack of command entries.
 *
 * Stroke edits snapshot only the dirty bounding box of the affected layer
 * (before + after pixels), not the whole document. Entries are generic
 * undo/redo commands so layer operations (Phase 4) can push their own kinds.
 *
 * Memory-bounded: oldest entries are evicted when the byte budget is
 * exceeded. Tile-based history for very large documents is a later item.
 */

export interface HistoryEntry {
  /** Approximate retained bytes, for budget eviction. */
  bytes: number;
  undo(): void;
  redo(): void;
}

const DEFAULT_MAX_BYTES = 192 * 1024 * 1024;

/** Undo/redo steps retained by default (Settings → History can change it). */
export const DEFAULT_MAX_HISTORY_ENTRIES = 200;

/** A usable step cap from any input — a junk value keeps the default, and
 * even 0 leaves one step, so history is never wiped by a bad setting. */
function clampEntries(n: number): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_MAX_HISTORY_ENTRIES;
  return Math.max(1, v);
}

export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private totalBytes = 0;
  private maxEntries: number;

  constructor(
    private readonly onChange?: () => void,
    private readonly maxBytes: number = DEFAULT_MAX_BYTES,
    maxEntries: number = DEFAULT_MAX_HISTORY_ENTRIES,
  ) {
    this.maxEntries = clampEntries(maxEntries);
  }

  /**
   * Change the step cap while the stack holds entries (the user moved the
   * Settings slider). Lowering it evicts the oldest steps immediately rather
   * than waiting for the next push, so the memory is actually released.
   */
  setMaxEntries(n: number): void {
    this.maxEntries = clampEntries(n);
    this.evict();
    this.onChange?.();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Approximate bytes retained by both stacks (diagnostics / tests). */
  get bytes(): number {
    return this.totalBytes;
  }

  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    this.totalBytes += entry.bytes;
    // A new edit invalidates the redo branch.
    for (const e of this.redoStack) this.totalBytes -= e.bytes;
    this.redoStack = [];
    this.evict();
    this.onChange?.();
  }

  /** Drop oldest entries beyond the byte/step budget (always keep the latest). */
  private evict(): void {
    while (
      this.undoStack.length > 1 &&
      (this.totalBytes > this.maxBytes || this.undoStack.length > this.maxEntries)
    ) {
      const evicted = this.undoStack.shift()!;
      this.totalBytes -= evicted.bytes;
    }
  }

  undo(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    entry.undo();
    this.redoStack.push(entry);
    this.onChange?.();
  }

  redo(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    entry.redo();
    this.undoStack.push(entry);
    this.onChange?.();
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.totalBytes = 0;
    this.onChange?.();
  }
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * History entry restoring a rectangular pixel region of a layer's texture
 * (the per-stroke snapshot). `before`/`after` are tightly packed RGBA rows in
 * document orientation, matching readPixels from a layer framebuffer.
 */
export function createLayerRegionEntry(
  gl: WebGL2RenderingContext,
  layer: Layer,
  rect: Rect,
  before: Uint8Array | Float32Array,
  after: Uint8Array | Float32Array,
  onApplied: () => void,
  mask = false,
): HistoryEntry {
  const write = (pixels: Uint8Array | Float32Array) => {
    // Match the upload type to the buffer: float snapshots restore into RGBA16F
    // layers (UNSIGNED_BYTE into a float texture is invalid GL).
    const type = pixels instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
    const tex = mask ? layer.maskTexture : layer.texture;
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height, gl.RGBA, type, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
    onApplied();
  };
  return {
    bytes: before.byteLength + after.byteLength,
    undo: () => write(before),
    redo: () => write(after),
  };
}

/** One snapshotted 256² tile (clamped at doc edges): its rect + before/after px. */
export interface TileSnapshot {
  rect: Rect;
  before: Uint8Array | Float32Array;
  after: Uint8Array | Float32Array;
}

/**
 * History entry restoring a set of individual tiles of a layer (tile-based
 * history). Like `createLayerRegionEntry` but writes each touched 256² tile
 * back independently, so a sparse stroke whose bounding box spans most of the
 * document only retains the few tiles it actually painted.
 */
export function createTileSnapshotEntry(
  gl: WebGL2RenderingContext,
  layer: Layer,
  tiles: TileSnapshot[],
  onApplied: () => void,
  mask = false,
): HistoryEntry {
  const write = (pick: 'before' | 'after') => {
    const tex = mask ? layer.maskTexture : layer.texture;
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const t of tiles) {
      const px = t[pick];
      const type = px instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, t.rect.x, t.rect.y, t.rect.width, t.rect.height, gl.RGBA, type, px);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    onApplied();
  };
  let bytes = 0;
  for (const t of tiles) bytes += t.before.byteLength + t.after.byteLength;
  return {
    bytes,
    undo: () => write('before'),
    redo: () => write('after'),
  };
}
