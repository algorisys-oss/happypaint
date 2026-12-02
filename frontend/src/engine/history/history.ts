import type { Layer } from '../layer';
import { applyDelta, coversAll, encodeDelta, wholeDelta } from './pixel-delta';

/**
 * history — bounded undo/redo stack of command entries.
 *
 * Stroke edits snapshot only the dirty bounding box of the affected layer
 * (before + after pixels), not the whole document. Entries are generic
 * undo/redo commands so layer operations (Phase 4) can push their own kinds.
 *
 * Memory-bounded: oldest entries are evicted when the byte budget is
 * exceeded. Region entries keep only the changed 256² tiles, and each tile only
 * its changed pixels (`pixel-delta.ts`).
 */

export interface HistoryEntry {
  /** Approximate retained bytes, for budget eviction. May grow after the
   *  entry is pushed (a deferred stroke snapshot is 0 until its pixels arrive);
   *  the stack reads it live and `rebalance()` re-applies the budget. */
  readonly bytes: number;
  undo(): void;
  redo(): void;
}

/** Memory the undo/redo stacks may retain before the oldest steps go. */
export const HISTORY_MEMORY_BUDGET = 192 * 1024 * 1024;

/** Undo/redo steps retained by default (Settings → History can change it). */
export const DEFAULT_MAX_HISTORY_ENTRIES = 200;

/** A usable step cap from any input — a junk value keeps the default, and
 * even 0 leaves one step, so history is never wiped by a bad setting. */
function clampEntries(n: number): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_MAX_HISTORY_ENTRIES;
  return Math.max(1, v);
}

/** What an undo step is called in the Undo History panel when its caller
 *  gave no name. */
export const DEFAULT_STEP_LABEL = 'Edit';

/** A stacked entry and its name. */
interface Step {
  entry: HistoryEntry;
  label: string;
}

export class History {
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];
  private maxEntries: number;
  /** Depth of nested `transact` calls; entries collect in `pending` above 0. */
  private txDepth = 0;
  private pending: Step[] = [];
  /** The name an open transaction gives its compound step (outermost wins). */
  private txLabel: string | null = null;
  /** Steps have been dropped for memory, not for the step cap, since the
   *  last clear — surfaced in Settings → History. */
  private evictedForMemory = false;

  constructor(
    private readonly onChange?: () => void,
    private readonly maxBytes: number = HISTORY_MEMORY_BUDGET,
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

  /** Undo steps currently kept. */
  get steps(): number {
    return this.undoStack.length;
  }

  /** True once the memory budget, not the step cap, has dropped a step. */
  get memoryLimited(): boolean {
    return this.evictedForMemory;
  }

  /** Approximate bytes retained by both stacks (diagnostics / tests). */
  get bytes(): number {
    let n = 0;
    for (const s of this.undoStack) n += s.entry.bytes;
    for (const s of this.redoStack) n += s.entry.bytes;
    return n;
  }

  /** Re-apply the budget after an entry's size became known (a deferred
   *  snapshot settled). */
  rebalance(): void {
    const before = this.undoStack.length;
    this.evict();
    if (this.undoStack.length !== before) this.onChange?.();
  }

  /**
   * Names of the steps, oldest first: `undo` ends with the step Undo would
   * take back; `redo` starts with the step Redo would bring back. The Undo
   * History panel lists them (docs/pro-workspace-spec.md, phase 3).
   */
  labels(): { undo: string[]; redo: string[] } {
    return {
      undo: this.undoStack.map((s) => s.label),
      redo: this.redoStack.map((s) => s.label).reverse(),
    };
  }

  push(entry: HistoryEntry, label: string = DEFAULT_STEP_LABEL): void {
    if (this.txDepth > 0) {
      this.pending.push({ entry, label });
      return;
    }
    this.undoStack.push({ entry, label });
    // A new edit invalidates the redo branch.
    this.redoStack = [];
    this.evict();
    this.onChange?.();
  }

  /**
   * Run `fn`, collapsing every entry it pushes into ONE undo step.
   *
   * Multi-layer operations are N engine calls but a single thing the artist
   * did: deleting five selected layers must come back with one undo, not five.
   * Children unwind newest-first (a merge undone in push order would restore
   * the wrong pixels). Nested transactions fold into the outermost one, so an
   * op that is itself batched stays safe to call from inside a batch. If `fn`
   * throws, whatever it already pushed is still committed — the document has
   * changed either way, and unreachable changes are worse than a partial step.
   */
  transact(fn: () => void, label?: string): void {
    if (this.txDepth === 0) this.txLabel = label ?? null;
    this.txDepth += 1;
    try {
      fn();
    } finally {
      this.txDepth -= 1;
      if (this.txDepth === 0) {
        const children = this.pending;
        const name = this.txLabel;
        this.pending = [];
        this.txLabel = null;
        if (children.length === 1) this.push(children[0].entry, name ?? children[0].label);
        else if (children.length > 1) {
          this.push(compoundEntry(children.map((c) => c.entry)), name ?? children[0].label);
        }
      }
    }
  }

  /** Drop oldest entries beyond the byte/step budget (always keep the latest). */
  private evict(): void {
    while (
      this.undoStack.length > 1 &&
      (this.bytes > this.maxBytes || this.undoStack.length > this.maxEntries)
    ) {
      if (this.undoStack.length <= this.maxEntries) this.evictedForMemory = true;
      this.undoStack.shift();
    }
  }

  undo(): void {
    const step = this.undoStack.pop();
    if (!step) return;
    step.entry.undo();
    this.redoStack.push(step);
    this.onChange?.();
  }

  redo(): void {
    const step = this.redoStack.pop();
    if (!step) return;
    step.entry.redo();
    this.undoStack.push(step);
    this.onChange?.();
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.pending = [];
    this.txDepth = 0;
    this.txLabel = null;
    this.evictedForMemory = false;
    this.onChange?.();
  }
}

/** Several entries as one step: undo newest-first, redo in push order. */
function compoundEntry(children: HistoryEntry[]): HistoryEntry {
  return {
    get bytes() {
      return children.reduce((n, e) => n + e.bytes, 0);
    },
    undo: () => {
      for (let i = children.length - 1; i >= 0; i -= 1) children[i].undo();
    },
    redo: () => {
      for (const e of children) e.redo();
    },
  };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Reads a layer region's current pixels (same format as the snapshots). */
export type ReadRegion = (rect: Rect) => Uint8Array | Float32Array;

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
  read: ReadRegion | null,
  onApplied: () => void,
  mask = false,
): HistoryEntry {
  return createTileSnapshotEntry(gl, layer, [{ rect, before, after }], read, onApplied, mask);
}

/** One snapshotted 256² tile (clamped at doc edges): its rect + before/after px. */
export interface TileSnapshot {
  rect: Rect;
  before: Uint8Array | Float32Array;
  after: Uint8Array | Float32Array;
}

/**
 * History entry restoring a set of individual tiles of a layer (tile-based
 * history), so a sparse stroke whose bounding box spans most of the document
 * only retains the few tiles it actually painted.
 *
 * Each tile keeps only the pixels the edit changed (`pixel-delta`). Undo/redo
 * read the tile's current pixels back, patch the changed ones and upload — the
 * current pixels are the other side of this edit because history is linear
 * (every pixel write lands as the newest entry, and the wet sim commits before
 * any undo), so the result is the exact snapshot. Pass `read: null` for a
 * layer whose pixels can change outside history (text/path layers re-render
 * while editing): each tile then keeps its full before/after instead.
 */
export function createTileSnapshotEntry(
  gl: WebGL2RenderingContext,
  layer: Layer,
  tiles: TileSnapshot[],
  read: ReadRegion | null,
  onApplied: () => void,
  mask = false,
): HistoryEntry {
  const deltas = tiles
    .map((t) => ({
      rect: t.rect,
      delta: read ? encodeDelta(t.before, t.after) : wholeDelta(t.before, t.after),
    }))
    .filter((t) => t.delta.starts.length > 0);
  const write = (side: 'before' | 'after') => {
    const tex = mask ? layer.maskTexture : layer.texture;
    if (!tex) return;
    // Read every tile before the first upload: reads bind the framebuffer.
    // A delta covering the whole tile needs no readback: it IS the snapshot.
    const current = deltas.map((t) => {
      if (!read || coversAll(t.delta, t.rect.width * t.rect.height)) return t.delta[side];
      const px = read(t.rect);
      applyDelta(px, t.delta, side);
      return px;
    });
    gl.bindTexture(gl.TEXTURE_2D, tex);
    deltas.forEach((t, i) => {
      const px = current[i];
      // Float snapshots restore into RGBA16F layers (UNSIGNED_BYTE into a
      // float texture is invalid GL).
      const type = px instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, t.rect.x, t.rect.y, t.rect.width, t.rect.height, gl.RGBA, type, px);
    });
    gl.bindTexture(gl.TEXTURE_2D, null);
    onApplied();
  };
  let bytes = 0;
  for (const t of deltas) bytes += t.delta.bytes;
  return {
    bytes,
    undo: () => write('before'),
    redo: () => write('after'),
  };
}
