import { type Component, createSignal, onCleanup, onMount, Show } from 'solid-js';
import CameraIcon from 'lucide-solid/icons/camera';
import SwitchCamera from 'lucide-solid/icons/switch-camera';
import AlertCircle from 'lucide-solid/icons/circle-alert';
import { pushEscape } from '../../utils/escape-stack';
import './camera-capture.css';

export { isCameraAvailable } from '../../utils/camera';

interface Props {
  /** Receives the captured frame as a PNG blob. The dialog closes after. */
  onCapture: (blob: Blob) => void;
  onClose: () => void;
  /** Verb for the shutter button, e.g. "Insert" or "Create". Defaults to "Capture". */
  captureLabel?: string;
}

/** Live camera preview with a shutter + front/rear toggle (Procreate "Take a Photo"). */
const CameraCapture: Component<Props> = (props) => {
  let video: HTMLVideoElement | undefined;
  const [error, setError] = createSignal<string | null>(null);
  const [ready, setReady] = createSignal(false);
  const [facing, setFacing] = createSignal<'environment' | 'user'>('environment');
  let stream: MediaStream | null = null;

  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };

  const start = async () => {
    stop();
    setReady(false);
    setError(null);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing(), width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (video) {
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        await video.play().catch(() => {});
        setReady(true);
      }
    } catch (e) {
      const err = e as DOMException;
      setError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access and try again.'
          : err?.name === 'NotFoundError'
            ? 'No camera was found on this device.'
            : `Couldn't start the camera: ${err?.message ?? String(e)}`,
      );
    }
  };

  onMount(() => {
    void start();
    onCleanup(pushEscape(() => props.onClose()));
  });
  onCleanup(stop);

  const flip = () => {
    setFacing((f) => (f === 'environment' ? 'user' : 'environment'));
    void start();
  };

  const capture = () => {
    if (!video || !ready()) return;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(video, 0, 0, w, h);
    c.toBlob((b) => {
      if (!b) return;
      props.onCapture(b);
      props.onClose();
    }, 'image/png');
  };

  return (
    <div
      class="dialog-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}
    >
      <div class="dialog camera-dialog" role="dialog" aria-label="Camera">
        <h2 class="dialog__title">Camera</h2>
        <Show
          when={!error()}
          fallback={
            <div class="camera-dialog__error">
              <AlertCircle size={18} />
              <span>{error()}</span>
            </div>
          }
        >
          <div class="camera-dialog__stage">
            <video ref={video} class="camera-dialog__video" />
            <Show when={!ready()}>
              <div class="camera-dialog__loading">Starting camera…</div>
            </Show>
          </div>
        </Show>
        <div class="dialog__actions">
          <Show when={!error()}>
            <button
              class="button button--icon"
              data-tip="Switch front / rear camera"
              aria-label="Switch camera"
              onClick={flip}
            >
              <SwitchCamera size={16} />
            </button>
          </Show>
          <span style={{ flex: 1 }} />
          <button class="button" onClick={() => props.onClose()}>
            Cancel
          </button>
          <Show
            when={!error()}
            fallback={
              <button class="button button--primary" onClick={() => void start()}>
                Retry
              </button>
            }
          >
            <button class="button button--primary" disabled={!ready()} onClick={capture}>
              <CameraIcon size={16} /> {props.captureLabel ?? 'Capture'}
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
};

export default CameraCapture;
