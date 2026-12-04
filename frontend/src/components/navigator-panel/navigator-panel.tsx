import { type Component, createEffect, createMemo, createSignal, on, onCleanup, Show } from 'solid-js';
import ZoomIn from 'lucide-solid/icons/zoom-in';
import ZoomOut from 'lucide-solid/icons/zoom-out';
import Maximize from 'lucide-solid/icons/maximize';
import FlipHorizontal2 from 'lucide-solid/icons/flip-horizontal-2';
import FlipVertical2 from 'lucide-solid/icons/flip-vertical-2';
import { documentState } from '../../state/document-store';
import { pointerReadout } from '../../state/pointer-readout';
import { requestNavigatorThumbnail } from '../../state/navigator-store';
import { restoreViewport, viewportState } from '../../state/viewport-store';
import { toggleNavigatorPanel } from '../../state/ui-store';
import { runAction } from '../../state/action-runner';
import { fitThumbnail, offsetCentring, viewQuad } from '../../utils/navigator-geometry';
import { createDockableWindow } from '../dock/dockable-window';
import './navigator-panel.css';

/**
 * Navigator — Krita's Overview docker (docs/pro-workspace-spec.md, phase 3):
 * the whole document small, with the part the canvas shows outlined. Press or
 * drag on it to centre the view there. Below it, zoom out / the zoom / zoom in
 * / fit, the same actions as the View menu.
 *
 * The picture comes from the engine through `state/navigator-store.ts`, read
 * back off the GPU without stalling, and only after the pixels settle: a
 * redraw waits REFRESH_MS after the last change, so a stroke costs one
 * thumbnail, not one per frame.
 */

const REFRESH_MS = 250;

const shell = createDockableWindow({
  id: 'navigator',
  label: 'Navigator',
  posKey: 'happypaint:navigator-panel-pos',
  // Bottom-left of the window, clear of the right dock and the tool rail.
  defaultPos: () => ({ x: 80, y: Math.max(80, (typeof window !== 'undefined' ? window.innerHeight : 800) - 300) }),
  close: () => toggleNavigatorPanel(false),
});
export const navigatorDrag = shell.drag;
export const setNavigatorPanelEl = shell.setEl;

export const NavigatorPanelBody: Component<{ docked?: boolean }> = (props) => {
  const [box, setBox] = createSignal({ width: 0, height: 0 });
  let canvas: HTMLCanvasElement | undefined;

  const doc = () => ({ width: documentState.docWidth, height: documentState.docHeight });
  const thumb = createMemo(() => fitThumbnail(doc(), box()));
  const view = () => ({ width: pointerReadout.viewWidth, height: pointerReadout.viewHeight });

  const watchBox = (el: HTMLElement) => {
    const ro = new ResizeObserver(() => {
      const w = Math.floor(el.clientWidth);
      const h = Math.floor(el.clientHeight);
      if (w !== box().width || h !== box().height) setBox({ width: w, height: h });
    });
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  };

  // Redraw the picture after pixels, layers or the size change — debounced.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ticket = 0;
  const redraw = async () => {
    const t = thumb();
    if (!canvas || t.scale <= 0) return;
    // Read at device pixels, so the picture is sharp on a HiDPI screen.
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const w = Math.max(1, Math.min(doc().width, Math.round(t.width * dpr)));
    const h = Math.max(1, Math.min(doc().height, Math.round(t.height * dpr)));
    // The GPU shrinks in one bilinear step, which reads only 2×2 source pixels
    // per output pixel: at 1600→64 a 14px line falls between samples and
    // vanishes. Read back at up to 4× and let the 2D canvas average it down
    // (the gallery thumbnail does the same at 2×).
    const k = Math.max(1, Math.min(4, doc().width / w, doc().height / h, 1024 / Math.max(w, h)));
    const rw = Math.max(1, Math.round(w * k));
    const rh = Math.max(1, Math.round(h * k));
    const mine = ++ticket;
    const px = await requestNavigatorThumbnail(rw, rh);
    if (!px || mine !== ticket || !canvas) return; // a newer request won
    const src = document.createElement('canvas');
    src.width = rw;
    src.height = rh;
    src.getContext('2d')?.putImageData(new ImageData(px, rw, rh), 0, 0);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
  };
  createEffect(
    on(
      () => [documentState.contentVersion, documentState.layers, thumb().width, thumb().height, doc().width] as const,
      () => {
        clearTimeout(timer);
        timer = setTimeout(() => void redraw(), REFRESH_MS);
      },
    ),
  );
  onCleanup(() => clearTimeout(timer));

  /** The view's outline in thumbnail pixels (an SVG polygon). */
  const outline = () => {
    const t = thumb();
    const v = view();
    if (t.scale <= 0 || v.width <= 0) return '';
    return viewQuad(viewportState, v, doc())
      .map((p) => `${(p.x * t.scale).toFixed(1)},${(p.y * t.scale).toFixed(1)}`)
      .join(' ');
  };

  /** Centre the canvas view on the document point under the pointer. */
  const centreAt = (e: PointerEvent, el: Element) => {
    const t = thumb();
    if (t.scale <= 0) return;
    const r = el.getBoundingClientRect();
    const d = doc();
    const x = Math.min(d.width, Math.max(0, (e.clientX - r.left) / t.scale));
    const y = Math.min(d.height, Math.max(0, (e.clientY - r.top) / t.scale));
    restoreViewport({ ...viewportState, ...offsetCentring({ x, y }, viewportState, d) });
  };
  let dragging = false;

  return (
    <>
      <shell.Title docked={props.docked} />
      <div class="navigator__body" data-testid="navigator-body">
        <div class="navigator__stage" ref={watchBox}>
          <Show when={thumb().scale > 0} fallback={<p class="navigator__empty">No document open.</p>}>
            <div class="navigator__thumb" style={{ width: `${thumb().width}px`, height: `${thumb().height}px` }}>
              <canvas ref={canvas} class="navigator__canvas" data-testid="navigator-thumb" />
              <svg
                class="navigator__overlay"
                width={thumb().width}
                height={thumb().height}
                data-testid="navigator-view"
                role="slider"
                aria-label="Canvas view: press or drag to move it"
                aria-valuetext={`${Math.round(viewportState.scale * 100)}% zoom`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragging = true;
                  centreAt(e, e.currentTarget);
                }}
                onPointerMove={(e) => dragging && centreAt(e, e.currentTarget)}
                onPointerUp={() => (dragging = false)}
                onPointerCancel={() => (dragging = false)}
              >
                <polygon class="navigator__view" points={outline()} />
              </svg>
            </div>
          </Show>
        </div>
        <div class="navigator__zoom" role="group" aria-label="Zoom">
          <button class="button button--icon" data-tip="Zoom out" aria-label="Zoom out" onClick={() => runAction('zoom-out')}>
            <ZoomOut size={15} />
          </button>
          <button
            class="navigator__pct"
            data-testid="navigator-zoom"
            data-tip="Actual size (100%)"
            aria-label="Zoom to actual size"
            onClick={() => runAction('zoom-100')}
          >
            {Math.round(viewportState.scale * 100)}%
          </button>
          <button class="button button--icon" data-tip="Zoom in" aria-label="Zoom in" onClick={() => runAction('zoom-in')}>
            <ZoomIn size={15} />
          </button>
          <button class="button button--icon" data-tip="Fit to screen" aria-label="Fit to screen" onClick={() => runAction('zoom-fit')}>
            <Maximize size={15} />
          </button>
          <button
            class="button button--icon"
            classList={{ 'is-active': viewportState.flipX === true }}
            data-tip="Flip canvas horizontally (view only — checks proportions)"
            aria-label="Flip canvas horizontally"
            aria-pressed={viewportState.flipX === true}
            onClick={() => runAction('flip-horizontal')}
          >
            <FlipHorizontal2 size={15} />
          </button>
          <button
            class="button button--icon"
            classList={{ 'is-active': viewportState.flipY === true }}
            data-tip="Flip canvas vertically (view only)"
            aria-label="Flip canvas vertically"
            aria-pressed={viewportState.flipY === true}
            onClick={() => runAction('flip-vertical')}
          >
            <FlipVertical2 size={15} />
          </button>
        </div>
      </div>
    </>
  );
};

const NavigatorPanel: Component = () => (
  <shell.Window>
    <NavigatorPanelBody />
  </shell.Window>
);

export default NavigatorPanel;
