import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';

/**
 * video-export — encode a sequence of canvas frames to a video / animated GIF.
 * Backends:
 *   - webm via MediaRecorder (real-time captureStream; broad support)
 *   - mp4  via WebCodecs VideoEncoder + mp4-muxer (fast, exact timing)
 *   - gif  via gifenc (per-frame 256-colour quantize; universal, but bigger)
 * The caller renders frame `f` into `cap` via `renderFrame(f)`.
 */

type RenderFrame = (f: number) => void;
type OnProgress = (pct: number) => void;

/** Thrown when an export is cancelled (user or stall watchdog). */
export class ExportAborted extends Error {
  constructor() {
    super('Export aborted');
    this.name = 'ExportAborted';
  }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new ExportAborted();
};

/** webm: drive a manual captureStream at `fps`, paced in real time. */
export async function renderToWebm(
  cap: HTMLCanvasElement,
  fps: number,
  totalFrames: number,
  renderFrame: RenderFrame,
  onProgress: OnProgress,
  signal?: AbortSignal,
): Promise<Blob> {
  const mime =
    ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
      (c) => MediaRecorder.isTypeSupported(c),
    ) ?? '';
  const stream = cap.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 12_000_000 } : undefined);
  const chunks: Blob[] = [];
  mr.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((res) => (mr.onstop = () => res()));
  mr.start();
  try {
    for (let f = 0; f < totalFrames; f++) {
      checkAbort(signal);
      renderFrame(f);
      track.requestFrame();
      onProgress((f + 1) / totalFrames);
      await sleep(1000 / fps);
    }
  } finally {
    if (mr.state !== 'inactive') mr.stop();
  }
  // Don't trust onstop to always fire — race it against a short deadline so a
  // wedged MediaRecorder can't pin the UI in the export state forever.
  await Promise.race([stopped, sleep(4000)]);
  return new Blob(chunks, { type: mime || 'video/webm' });
}

/** True when WebCodecs H.264 is available for an mp4 export at this size. */
export async function canExportMp4(width: number, height: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  // Try a few H.264 levels (low → high) and use the first the encoder accepts.
  for (const codec of ['avc1.42001f', 'avc1.4d0028', 'avc1.640028', 'avc1.640034']) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({ codec, width, height });
      if (supported) return codec;
    } catch {
      /* try next */
    }
  }
  return null;
}

/** mp4: encode frames as fast as the CPU allows (timestamps drive playback). */
export async function renderToMp4(
  cap: HTMLCanvasElement,
  fps: number,
  totalFrames: number,
  renderFrame: RenderFrame,
  onProgress: OnProgress,
  codec: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: cap.width, height: cap.height },
    fastStart: 'in-memory',
  });
  // Capture an async encoder error so it surfaces as a rejected flush() rather
  // than an uncatchable throw inside the browser-invoked callback.
  let encErr: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encErr = e;
    },
  });
  encoder.configure({ codec, width: cap.width, height: cap.height, bitrate: 12_000_000, framerate: fps });
  const usPerFrame = 1_000_000 / fps;
  for (let f = 0; f < totalFrames; f++) {
    checkAbort(signal);
    if (encErr) throw encErr;
    renderFrame(f);
    const frame = new VideoFrame(cap, {
      timestamp: Math.round(f * usPerFrame),
      duration: Math.round(usPerFrame),
    });
    encoder.encode(frame, { keyFrame: f % fps === 0 });
    frame.close();
    onProgress((f + 1) / totalFrames);
    if (f % 8 === 0) await sleep(0); // keep the UI alive
  }
  await encoder.flush();
  if (encErr) throw encErr;
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

/** gif: render each frame, quantize to ≤256 colours, write an animated GIF.
 *  CPU-bound (quantize per frame) — keep `cap` small (the caller downscales). */
export async function renderToGif(
  cap: HTMLCanvasElement,
  fps: number,
  totalFrames: number,
  renderFrame: RenderFrame,
  onProgress: OnProgress,
  signal?: AbortSignal,
): Promise<Blob> {
  const ctx = cap.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  const gif = GIFEncoder();
  const delay = Math.round(1000 / fps); // ms between frames
  for (let f = 0; f < totalFrames; f++) {
    checkAbort(signal);
    renderFrame(f);
    const { data } = ctx.getImageData(0, 0, cap.width, cap.height);
    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    // `repeat: 0` on the first frame writes the loop block → loops forever.
    gif.writeFrame(index, cap.width, cap.height, { palette, delay, repeat: f === 0 ? 0 : undefined });
    onProgress((f + 1) / totalFrames);
    if (f % 4 === 0) await sleep(0); // keep the UI alive
  }
  gif.finish();
  return new Blob([gif.bytesView()], { type: 'image/gif' });
}
