import { renderToGif, renderToMp4, renderToWebm, canExportMp4 } from './video-export';
import { writeZip } from './brush-import/zip';

/**
 * animation-export — export the flipbook as GIF / MP4 / WebM / PNG-sequence
 * (docs/animation-export-plan.md). Frames come from the engine's
 * `renderAnimationFrame` (solo frame + role layers, no onion ghosts); this
 * module only sequences slots and drives the shared video-export encoders.
 */

export type AnimFormat = 'gif' | 'mp4' | 'webm' | 'png-zip';

export interface AnimFrameSource {
  width: number;
  height: number;
  totalSlots: number;
  /** Composited RGBA canvas for a timeline slot (holds already expanded). */
  frameForSlot(slot: number): HTMLCanvasElement | null;
}

export interface AnimExportOpts {
  fps: number;
  scale?: number; // 1 = document size; 0.5 = half, etc.
  /** Fill behind each frame: a hex colour, or 'transparent' (default). Video
   *  formats (MP4/WebM) have no alpha, so 'transparent' reads as black there —
   *  the UI defaults them to a colour. GIF/PNG keep alpha when transparent. */
  background?: string;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** Draw a slot's frame onto `cap` at export size, over `background` (a hex fill
 *  or 'transparent'/undefined for a cleared, alpha-preserving canvas). */
function drawSlot(src: AnimFrameSource, slot: number, cap: HTMLCanvasElement, background?: string): void {
  const ctx = cap.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, cap.width, cap.height);
  if (background && background !== 'transparent') {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, cap.width, cap.height);
  }
  const frame = src.frameForSlot(slot);
  if (frame) ctx.drawImage(frame, 0, 0, cap.width, cap.height);
}

function exportCanvas(src: AnimFrameSource, scale: number): HTMLCanvasElement {
  const cap = document.createElement('canvas');
  cap.width = Math.max(1, Math.round(src.width * scale));
  cap.height = Math.max(1, Math.round(src.height * scale));
  return cap;
}

/** Encode the animation to a Blob in the chosen format. */
export async function exportAnimation(
  src: AnimFrameSource,
  format: AnimFormat,
  opts: AnimExportOpts,
): Promise<Blob> {
  const scale = opts.scale ?? 1;
  const cap = exportCanvas(src, scale);
  const total = src.totalSlots;
  // Video has no alpha: a transparent request would render as black, so for
  // mp4/webm coerce it to white. GIF/PNG keep the requested transparency.
  const isVideo = format === 'mp4' || format === 'webm';
  const bg = isVideo && (!opts.background || opts.background === 'transparent') ? '#ffffff' : opts.background;
  // video-export's RenderFrame draws onto the SHARED cap it was given; OnProgress
  // takes a 0..1 fraction.
  const renderFrame = (i: number) => drawSlot(src, i, cap, bg);
  const onProgress = (pct: number) => opts.onProgress?.(Math.round(pct * total), total);

  if (format === 'png-zip') {
    const files: { name: string; data: Uint8Array }[] = [];
    const pad = String(total).length;
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      drawSlot(src, i, cap, bg);
      const blob = await new Promise<Blob | null>((r) => cap.toBlob(r, 'image/png'));
      if (blob) files.push({ name: `frame-${String(i + 1).padStart(pad, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
      opts.onProgress?.(i + 1, total);
    }
    return writeZip(files);
  }

  if (format === 'gif') return renderToGif(cap, opts.fps, total, renderFrame, onProgress, opts.signal);
  if (format === 'webm') return renderToWebm(cap, opts.fps, total, renderFrame, onProgress, opts.signal);
  // mp4 needs a supported codec (probe at export size).
  const codec = await canExportMp4(cap.width, cap.height);
  if (!codec) throw new Error('MP4 export is not supported in this browser — use WebM or GIF.');
  return renderToMp4(cap, opts.fps, total, renderFrame, onProgress, codec, opts.signal);
}

/** MP4 support probe (codec availability) at the export size. */
export function mp4Supported(width: number, height: number): Promise<string | null> {
  return canExportMp4(width, height);
}

export const ANIM_EXT: Record<AnimFormat, string> = {
  gif: 'gif',
  mp4: 'mp4',
  webm: 'webm',
  'png-zip': 'zip',
};

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

const esc = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Self-contained standalone player (docs/animation-export-plan.md, approach A):
 * a single .html that anyone can double-click open — no happypaint, no server,
 * fully offline. The animation is encoded once (MP4 if the browser supports it,
 * else GIF) and embedded as a data: URI inside a minimal loop/scrub shell.
 * MP4/WebM get native play/pause/scrub controls; GIF just loops.
 */
export async function exportStandaloneHtml(
  src: AnimFrameSource,
  opts: AnimExportOpts & { title?: string },
): Promise<Blob> {
  const scale = opts.scale ?? 1;
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const title = opts.title?.trim() || 'Animation';

  // Prefer MP4 (small, scrubbable); fall back to WebM, then GIF.
  let media: { kind: 'video' | 'img'; type: string; dataUrl: string };
  const mp4Codec = await canExportMp4(w, h);
  if (mp4Codec) {
    const blob = await exportAnimation(src, 'mp4', opts);
    media = { kind: 'video', type: 'video/mp4', dataUrl: await blobToDataUrl(blob) };
  } else {
    try {
      const blob = await exportAnimation(src, 'webm', opts);
      media = { kind: 'video', type: 'video/webm', dataUrl: await blobToDataUrl(blob) };
    } catch {
      const blob = await exportAnimation(src, 'gif', opts);
      media = { kind: 'img', type: 'image/gif', dataUrl: await blobToDataUrl(blob) };
    }
  }

  const player =
    media.kind === 'video'
      ? `<video src="${media.dataUrl}" width="${w}" height="${h}" controls loop autoplay muted playsinline></video>`
      : `<img src="${media.dataUrl}" width="${w}" height="${h}" alt="${esc(title)}">`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark light; }
  html, body { margin: 0; height: 100%; }
  body {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 14px; min-height: 100vh; background: #1a1a1a; color: #ddd;
    font: 14px/1.4 system-ui, sans-serif;
  }
  h1 { font-size: 1rem; font-weight: 600; margin: 0; color: #fff; }
  .stage {
    max-width: 96vw; max-height: 80vh; border-radius: 8px; overflow: hidden;
    box-shadow: 0 8px 30px rgba(0,0,0,.5); background:
      conic-gradient(#2a2a2a 0 25%, transparent 0 50%, #2a2a2a 0 75%, transparent 0) 0 0 / 24px 24px, #222;
  }
  .stage > * { display: block; max-width: 96vw; max-height: 80vh; width: auto; height: auto; }
  a.dl { color: #6ab0ff; text-decoration: none; font-size: 0.85rem; }
  a.dl:hover { text-decoration: underline; }
  footer { color: #888; font-size: 0.75rem; }
  @media (prefers-color-scheme: light) {
    body { background: #f4f4f4; color: #333; } h1 { color: #111; }
  }
</style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <div class="stage">${player}</div>
  <a class="dl" href="${media.dataUrl}" download="${esc(title)}.${media.kind === 'video' ? (media.type === 'video/mp4' ? 'mp4' : 'webm') : 'gif'}">Download the ${media.kind === 'video' ? 'video' : 'GIF'}</a>
  <footer>${src.totalSlots} frame${src.totalSlots === 1 ? '' : 's'} · ${opts.fps} fps · made with HappyPaint</footer>
</body>
</html>`;
  return new Blob([html], { type: 'text/html' });
}
