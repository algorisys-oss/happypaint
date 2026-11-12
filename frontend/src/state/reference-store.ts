import { createStore } from 'solid-js/store';

/**
 * Reference store — the floating reference image (a companion artists draw from)
 * and its view state. Document-scoped: loaded when a document opens, persisted
 * with the document (IndexedDB). Holds the decoded `image` for drawing/sampling
 * plus `srcBlob` (the original bytes) for re-saving without re-encoding.
 *
 * Pixels here are a *reference*, not artwork — they never go through the paint
 * engine; colour-pick samples them straight into the colour store.
 */

export interface ReferenceState {
  image: ImageBitmap | null;
  /** Original image bytes, kept so persistence re-saves losslessly. */
  srcBlob: Blob | null;
  /** Pan offset (CSS px) of the image within the window body. */
  panX: number;
  panY: number;
  /** Zoom factor (1 = fit-contain baseline). */
  zoom: number;
  /** Window position (screen px) and size (px). */
  pos: { x: number; y: number };
  size: { w: number; h: number };
}

const DEFAULT_POS = { x: 80, y: 96 };
const DEFAULT_SIZE = { w: 280, h: 320 };

const [state, setState] = createStore<ReferenceState>({
  image: null,
  srcBlob: null,
  panX: 0,
  panY: 0,
  zoom: 1,
  pos: { ...DEFAULT_POS },
  size: { ...DEFAULT_SIZE },
});

export const referenceState = state;

/**
 * Bumped by every change of image. A decode that finishes after a newer
 * change is stale — opening drawing A and then B before A's reference had
 * decoded put A's image on B, and B's next save kept it (review F16).
 */
let generation = 0;

/** Swap in a new bitmap, closing the one it replaces (GPU/heap memory). */
function swapImage(image: ImageBitmap | null, rest: Partial<ReferenceState>): void {
  const old = state.image;
  setState({ ...rest, image });
  if (old && old !== image) old.close?.();
}

/** Set the reference from an image blob (decodes to a bitmap); resets pan/zoom. */
export async function setReferenceImage(blob: Blob): Promise<void> {
  const gen = ++generation;
  let image: ImageBitmap | null = null;
  try {
    image = await createImageBitmap(blob);
  } catch {
    return; // not a decodable image — ignore
  }
  if (gen !== generation) {
    image.close?.();
    return;
  }
  swapImage(image, { srcBlob: blob, panX: 0, panY: 0, zoom: 1 });
}

/** Clear the reference image (keeps the window open/position). */
export function clearReference(): void {
  generation++;
  swapImage(null, { srcBlob: null, panX: 0, panY: 0, zoom: 1 });
}

export function setReferencePan(panX: number, panY: number): void {
  setState({ panX, panY });
}

export function setReferenceZoom(zoom: number): void {
  setState('zoom', Math.max(0.1, Math.min(20, zoom)));
}

export function setReferencePos(pos: { x: number; y: number }): void {
  setState('pos', pos);
}

export function setReferenceSize(size: { w: number; h: number }): void {
  setState('size', { w: Math.max(160, size.w), h: Math.max(160, size.h) });
}

/** Persisted shape stored with the document. */
export interface StoredReference {
  png: Blob;
  panX: number;
  panY: number;
  zoom: number;
  pos: { x: number; y: number };
  size: { w: number; h: number };
}

/** Snapshot the current reference for saving (null when there's no image). */
export function referenceForSave(): StoredReference | null {
  if (!state.srcBlob) return null;
  return {
    png: state.srcBlob,
    panX: state.panX,
    panY: state.panY,
    zoom: state.zoom,
    pos: { ...state.pos },
    size: { ...state.size },
  };
}

/** Restore a saved reference when a document loads (null = none → reset). */
export async function loadReference(saved: StoredReference | null | undefined): Promise<void> {
  if (!saved) {
    clearReference();
    setState({ pos: { ...DEFAULT_POS }, size: { ...DEFAULT_SIZE } });
    return;
  }
  // What a save reads (the blob and view) is this document's at once; only
  // the bitmap waits for the decode.
  const gen = ++generation;
  swapImage(null, {
    srcBlob: saved.png,
    panX: saved.panX,
    panY: saved.panY,
    zoom: saved.zoom,
    pos: { ...saved.pos },
    size: { ...saved.size },
  });
  let image: ImageBitmap | null = null;
  try {
    image = await createImageBitmap(saved.png);
  } catch {
    /* corrupt — leave empty */
  }
  if (gen !== generation) {
    image?.close?.();
    return;
  }
  swapImage(image, {});
}
