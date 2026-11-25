import { createEffect, createSignal, onMount, Show } from 'solid-js';
import { compositeToCanvas } from '../../state/document-store';
import { activePressProfile, requirePressProfile } from '../../state/press-profile-store';
import { proofThroughLut } from '../../engine/color/press-profile';
import {
  fitPreview,
  flattenOnWhite,
  keepsTransparency,
  type ExportFormat,
} from '../../utils/export-preview';

/** CSS box the thumbnail fits in; the backing store is this × devicePixelRatio. */
const MAX_W = 380;
const MAX_H = 220;

/**
 * ExportPreview — a thumbnail of the drawing at the top of the Export dialog
 * (v0.211.12; the dialog used to show no image at all). The document is
 * composited ONCE when the dialog opens (same `surface: true` composite the
 * exporters use) and downscaled; switching format only re-runs the cheap
 * per-pixel treatment on the small copy (see `utils/export-preview.ts`).
 */
export function ExportPreview(props: { format: ExportFormat }) {
  const [base, setBase] = createSignal<ImageData | null>(null);
  const [cssSize, setCssSize] = createSignal({ width: MAX_W, height: MAX_H });
  let canvas: HTMLCanvasElement | undefined;

  onMount(() => {
    // Composite after the dialog has painted, so opening it never stalls on a
    // big document.
    requestAnimationFrame(() => {
      try {
        const composite = compositeToCanvas({ surface: true });
        if (!composite || composite.width === 0 || composite.height === 0) return;
        const css = fitPreview(composite.width, composite.height, MAX_W, MAX_H);
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const px = fitPreview(composite.width, composite.height, MAX_W * dpr, MAX_H * dpr);
        const small = document.createElement('canvas');
        small.width = px.width;
        small.height = px.height;
        const ctx = small.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(composite, 0, 0, px.width, px.height);
        setCssSize(css);
        setBase(ctx.getImageData(0, 0, px.width, px.height));
      } catch {
        // A lost context or similar: the dialog still exports without a preview.
      }
    });
  });

  createEffect(() => {
    const src = base();
    const format = props.format;
    // Re-proof when the artist loads/removes a press profile.
    const press = format === 'tiff' ? (activePressProfile() ?? requirePressProfile()) : null;
    if (!src || !canvas) return;
    const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
    if (!keepsTransparency(format)) flattenOnWhite(out.data);
    if (press) proofThroughLut(press, out.data);
    canvas.width = src.width;
    canvas.height = src.height;
    canvas.getContext('2d')?.putImageData(out, 0, 0);
  });

  return (
    <div class="export__preview">
      <Show when={!base()}>
        <span class="export__preview-loading">Preparing preview…</span>
      </Show>
      <canvas
        ref={canvas}
        class="export__preview-canvas"
        classList={{ 'is-transparent': keepsTransparency(props.format), 'is-hidden': !base() }}
        style={{ width: `${cssSize().width}px` }}
        role="img"
        aria-label="Preview of the exported image"
      />
    </div>
  );
}
