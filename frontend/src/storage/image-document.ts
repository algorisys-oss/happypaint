/**
 * image-document — turn a plain image (a camera capture or an imported picture)
 * into a fresh IndexedDB document sized to the image, with a white Background
 * layer and the photo on its own layer. Used by the gallery's "New from camera".
 */

import { CURRENT_WET_MODEL } from '../engine/wet/wet-model';
import { CURRENT_PIGMENT_MODEL } from '../engine/color/pigment-model';
import { CURRENT_ADD_MODEL } from '../engine/color/add-model';
import { DEFAULT_DPI, putDocument, type StoredNode } from './document-db';

/** Cap the longest side so a phone's multi-megapixel sensor can't spawn a huge canvas. */
const MAX_DIM = 4096;

function canvasToPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'),
  );
}

/** Small JPEG thumbnail for the gallery card (bounded to 320×240). */
async function makeThumbnail(src: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  const scale = Math.min(1, 320 / w, 240 / h);
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tw, th);
  ctx.drawImage(src, 0, 0, tw, th);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.7));
}

/**
 * Create a new document from an image blob. Returns the new document id.
 * The image is scaled down to {@link MAX_DIM} on its longest side.
 */
export async function createDocumentFromImage(blob: Blob, name = 'Photo'): Promise<string> {
  const bmp = await createImageBitmap(blob);
  let w = bmp.width;
  let h = bmp.height;
  const longest = Math.max(w, h);
  if (longest > MAX_DIM) {
    const s = MAX_DIM / longest;
    w = Math.max(1, Math.round(w * s));
    h = Math.max(1, Math.round(h * s));
  }

  const bg = document.createElement('canvas');
  bg.width = w;
  bg.height = h;
  const bgCtx = bg.getContext('2d')!;
  bgCtx.fillStyle = '#ffffff';
  bgCtx.fillRect(0, 0, w, h);

  const photo = document.createElement('canvas');
  photo.width = w;
  photo.height = h;
  const pCtx = photo.getContext('2d')!;
  pCtx.imageSmoothingEnabled = true;
  pCtx.imageSmoothingQuality = 'high';
  pCtx.drawImage(bmp, 0, 0, w, h);

  const layers: StoredNode[] = [
    {
      id: crypto.randomUUID(), name: 'Background', visible: true, opacity: 1,
      blendMode: 'normal', png: await canvasToPng(bg),
    },
    {
      id: crypto.randomUUID(), name, visible: true, opacity: 1,
      blendMode: 'normal', png: await canvasToPng(photo),
    },
  ];

  const thumbnail = await makeThumbnail(photo, w, h);
  bmp.close?.();

  const id = crypto.randomUUID();
  await putDocument(
    { id, name, width: w, height: h, dpi: DEFAULT_DPI, depth: '8-bit', wetModel: CURRENT_WET_MODEL, pigmentModel: CURRENT_PIGMENT_MODEL, addModel: CURRENT_ADD_MODEL, updatedAt: Date.now(), thumbnail },
    { id, layers },
  );
  return id;
}
