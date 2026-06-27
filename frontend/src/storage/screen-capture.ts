/**
 * screen-capture — full-fidelity "screencast" recording via getDisplayMedia +
 * MediaRecorder. Where the command-log recorder stores editable intents (small,
 * replayable, branchable), this captures the actual screen pixels — menus,
 * cursor, panels, dialogs, everything the user sees — to a single video, the
 * way Procreate's frame-capture timelapse works but for the whole UI, not just
 * the canvas. The trade-off (large file, not editable, not branchable, not
 * re-exportable) is exactly why it's the *second* option, not the default.
 */

export interface ScreenCaptureHandle {
  /** Container mime type of the produced blob (e.g. `video/webm`). */
  mime: string;
  /** Stop, flush the recorder, release the display stream, resolve the blob. */
  stop: () => Promise<Blob>;
}

/** getDisplayMedia + MediaRecorder must both exist (and a secure context). */
export function isScreenCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getDisplayMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

// Prefer mp4 where the platform can emit it from MediaRecorder (Safari), else
// webm. Bitrate is generous so UI text stays crisp.
const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Begin a screen capture. The browser prompts the user to pick a tab / window /
 * screen. `onAutoEnd` fires with the finished blob if the user stops sharing
 * via the browser's own "Stop sharing" affordance (the track `ended` event) —
 * so the caller can persist it without the in-app Stop button being pressed.
 */
export async function startScreenCapture(
  onAutoEnd: (blob: Blob) => void,
): Promise<ScreenCaptureHandle> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30 },
    audio: false,
  });
  const mime = MIME_CANDIDATES.find((c) => MediaRecorder.isTypeSupported(c)) ?? '';
  const mr = new MediaRecorder(
    stream,
    mime ? { mimeType: mime, videoBitsPerSecond: 12_000_000 } : undefined,
  );
  const chunks: Blob[] = [];
  mr.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((res) => (mr.onstop = () => res()));
  const type = mr.mimeType || mime || 'video/webm';

  let finalized = false;
  const finalize = async (): Promise<Blob> => {
    finalized = true;
    if (mr.state !== 'inactive') mr.stop();
    // Don't trust onstop to always fire — race a short deadline so a wedged
    // recorder can't leave the UI pinned in the capturing state forever.
    await Promise.race([stopped, sleep(4000)]);
    stream.getTracks().forEach((t) => t.stop());
    return new Blob(chunks, { type });
  };

  // Browser "Stop sharing" ends the video track; finalize and hand the blob up.
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    if (finalized) return;
    void finalize().then(onAutoEnd);
  });

  mr.start();
  return {
    mime: type,
    stop: async () => {
      if (finalized) return new Blob(chunks, { type });
      return finalize();
    },
  };
}
