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
const MAX_ENTRIES = 200;

export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private totalBytes = 0;

  constructor(
    private readonly onChange?: () => void,
    private readonly maxBytes: number = DEFAULT_MAX_BYTES,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    this.totalBytes += entry.bytes;
    // A new edit invalidates the redo branch.
    for (const e of this.redoStack) this.totalBytes -= e.bytes;
    this.redoStack = [];
    // Evict oldest beyond the byte/entry budget (always keep the latest).
    while (
      this.undoStack.length > 1 &&
      (this.totalBytes > this.maxBytes || this.undoStack.length > MAX_ENTRIES)
    ) {
      const evicted = this.undoStack.shift()!;
      this.totalBytes -= evicted.bytes;
    }
    this.onChange?.();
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
