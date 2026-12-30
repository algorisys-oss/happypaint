import { type Component, createEffect, onCleanup, onMount, Show, createSignal } from 'solid-js';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import ImagePlus from 'lucide-solid/icons/image-plus';
import Hand from 'lucide-solid/icons/hand';
import Pipette from 'lucide-solid/icons/pipette';
import Maximize from 'lucide-solid/icons/maximize';
import Trash2 from 'lucide-solid/icons/trash-2';
import X from 'lucide-solid/icons/x';
import {
  clearReference,
  referenceState,
  setReferenceImage,
  setReferencePan,
  setReferencePos,
  setReferenceSize,
  setReferenceZoom,
} from '../../state/reference-store';
import { pushRecent, setHex } from '../../state/color-store';
import { toggleReference } from '../../state/ui-store';
import { createFloatDrag } from '../../utils/float-drag';
import { applyPanelDrop, FLOAT_RESIZE, floatHome, panelDropPreview, registerFloatPositioner, setDockPreview } from '../../state/dock-store';

// A floating group dissolving down to the reference window floats it where the group was.
registerFloatPositioner('reference', (p) => setReferencePos(p));
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import './reference-window.css';

const hex2 = (n: number) => n.toString(16).padStart(2, '0');
const rgbToHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/**
 * ReferenceWindow — a floating companion that shows an imported reference image
 * with pan/zoom and lets you eyedrop colours from it. Single pointer: Pick mode
 * samples (live), Move mode pans; two fingers always pinch-pan-zoom; wheel zooms.
 *
 * Dockable (dock Phase 3): drag the title into a left/right edge band to dock
 * it as a section (DockZone renders `ReferenceBody`); drag the docked title
 * back out to float it. Placement 'home' = this classic floating window at
 * `referenceState.pos` (the panel predates dock-store, so its float position
 * stays in reference-store).
 */

// Dockable chrome at MODULE scope (yappy float-drag pattern): tearing the
// docked section off re-mounts the panel, so the drag state + element ref
// must outlive any single component instance.
let refPanelEl: HTMLElement | undefined;
export const setRefPanelEl = (el: HTMLElement): void => {
  refPanelEl = el;
};
export const refDrag = createFloatDrag(
  () => refPanelEl,
  (pos) => {
    // Pointer-down on a DOCKED title pins + undocks back to the floating home.
    floatHome('reference'); // leave a dock or a floating group first
    setReferencePos(pos);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, refPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('reference', e, refPanelEl);
    },
  },
);

/** Title bar + canvas body — shared by the floating window and a dock section. */
export const ReferenceBody: Component<{ docked?: boolean }> = (props) => {
  let canvasEl: HTMLCanvasElement | undefined;
  const [mode, setMode] = createSignal<'pick' | 'move'>('pick');
  const [loupe, setLoupe] = createSignal<{ x: number; y: number; hex: string } | null>(null);

  // ── Draw the image into the body canvas (fit-contain × zoom, panned) ──
  const draw = () => {
    const canvas = canvasEl;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const img = referenceState.image;
    if (!img) return;
    const fit = Math.min(cw / img.width, ch / img.height);
    const s = fit * referenceState.zoom;
    const dw = img.width * s;
    const dh = img.height * s;
    const dx = (cw - dw) / 2 + referenceState.panX;
    const dy = (ch - dh) / 2 + referenceState.panY;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, dw, dh);
  };
  createEffect(() => {
    // track reactive deps
    void referenceState.image;
    void referenceState.panX;
    void referenceState.panY;
    void referenceState.zoom;
    void referenceState.size.w;
    void referenceState.size.h;
    queueMicrotask(draw); // after layout so clientWidth is current
  });
  onMount(() => {
    const ro = new ResizeObserver(draw);
    if (canvasEl) ro.observe(canvasEl);
    onCleanup(() => ro.disconnect());
  });

  /** Sample the displayed pixel under a client point → hex, or null if empty/outside. */
  const sampleAt = (clientX: number, clientY: number): string | null => {
    const canvas = canvasEl;
    if (!canvas || !referenceState.image) return null;
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left;
    const y = clientY - r.top;
    if (x < 0 || y < 0 || x >= r.width || y >= r.height) return null;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const px = ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
    if (px[3] === 0) return null; // transparent margin around the image
    return rgbToHex(px[0], px[1], px[2]);
  };

  // ── Body interaction: pick (sample) / move (pan); two-finger pinch-pan-zoom ──
  const pointers = new Map<number, { x: number; y: number }>();
  let panStart: { x: number; y: number; panX: number; panY: number } | null = null;
  let pinchStart: { dist: number; zoom: number; cx: number; cy: number; panX: number; panY: number } | null = null;
  let lastHex: string | null = null;

  const twoFingerCenterDist = () => {
    const pts = [...pointers.values()];
    const dx = pts[0].x - pts[1].x;
    const dy = pts[0].y - pts[1].y;
    return { dist: Math.hypot(dx, dy), cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 };
  };

  const onBodyDown = (e: PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const { dist, cx, cy } = twoFingerCenterDist();
      pinchStart = { dist, zoom: referenceState.zoom, cx, cy, panX: referenceState.panX, panY: referenceState.panY };
      panStart = null;
      return;
    }
    if (mode() === 'pick') {
      const hex = sampleAt(e.clientX, e.clientY);
      if (hex) {
        lastHex = hex;
        setHex(hex);
        setLoupe({ x: e.clientX, y: e.clientY, hex });
      }
    } else {
      panStart = { x: e.clientX, y: e.clientY, panX: referenceState.panX, panY: referenceState.panY };
    }
  };

  const onBodyMove = (e: PointerEvent) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinchStart) {
      const { dist, cx, cy } = twoFingerCenterDist();
      setReferenceZoom((pinchStart.zoom * dist) / (pinchStart.dist || 1));
      setReferencePan(pinchStart.panX + (cx - pinchStart.cx), pinchStart.panY + (cy - pinchStart.cy));
      return;
    }
    if (panStart) {
      setReferencePan(panStart.panX + (e.clientX - panStart.x), panStart.panY + (e.clientY - panStart.y));
      return;
    }
    if (mode() === 'pick' && pointers.has(e.pointerId)) {
      const hex = sampleAt(e.clientX, e.clientY);
      if (hex) {
        lastHex = hex;
        setHex(hex);
        setLoupe({ x: e.clientX, y: e.clientY, hex });
      }
    }
  };

  const onBodyUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (pointers.size === 0) {
      panStart = null;
      if (mode() === 'pick' && lastHex) pushRecent(lastHex);
      lastHex = null;
      setLoupe(null);
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    setReferenceZoom(referenceState.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  };

  // ── Import (file picker + drag-drop) ──
  const pickFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void setReferenceImage(f);
    };
    input.click();
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith('image/')) void setReferenceImage(f);
  };

  const fit = () => {
    setReferenceZoom(1);
    setReferencePan(0, 0);
  };

  return (
    <>
      <div
        class="ref-window__title panel-title"
        onPointerDown={refDrag.down}
        onDblClick={onFloatTitleDblClick('reference', () => !props.docked)}
      >
        <GripHorizontal size={14} class="ref-window__grip panel-title__grip" />
        <span class="panel-title__name">Reference</span>
        <div class="ref-window__title-actions">
          <PinButton id="reference" />
          <Show when={!props.docked}>
            <FloatCollapseButton id="reference" />
          </Show>
          <button
            class="button button--icon"
            classList={{ 'is-active': mode() === 'pick' }}
            data-tip="Eyedropper (sample colours)"
            aria-label="Eyedropper mode"
            onClick={() => setMode('pick')}
          >
            <Pipette size={14} />
          </button>
          <button
            class="button button--icon"
            classList={{ 'is-active': mode() === 'move' }}
            data-tip="Pan the reference"
            aria-label="Pan mode"
            onClick={() => setMode('move')}
          >
            <Hand size={14} />
          </button>
          <button class="button button--icon" data-tip="Fit" aria-label="Fit" onClick={fit}>
            <Maximize size={14} />
          </button>
          <Show when={referenceState.image}>
            <button class="button button--icon" data-tip="Import another image" aria-label="Import image" onClick={pickFile}>
              <ImagePlus size={14} />
            </button>
            <button class="button button--icon" data-tip="Remove reference" aria-label="Remove reference" onClick={() => clearReference()}>
              <Trash2 size={14} />
            </button>
          </Show>
          <button class="button button--icon panel-title__close" data-tip="Close" aria-label="Close reference" onClick={() => toggleReference(false)}>
            <X size={14} />
          </button>
        </div>
      </div>

      <div class="ref-window__body" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <Show
          when={referenceState.image}
          fallback={
            <button class="ref-window__empty" onClick={pickFile}>
              <ImagePlus size={28} />
              <span>Import a reference image</span>
              <span class="ref-window__empty-hint">click, or drop an image here</span>
            </button>
          }
        >
          <canvas
            ref={canvasEl}
            class="ref-window__canvas"
            classList={{ 'is-pick': mode() === 'pick', 'is-move': mode() === 'move' }}
            onPointerDown={onBodyDown}
            onPointerMove={onBodyMove}
            onPointerUp={onBodyUp}
            onPointerCancel={onBodyUp}
            onWheel={onWheel}
          />
        </Show>
      </div>

      {/* Every edge and corner, like the other floating panels (round 15); the
          corner keeps its visible grip since that is where people look. */}
      <Show when={!props.docked}>
        <div class="ref-window__resize" aria-hidden="true" />
        <FloatResizeHandles
          getEl={() => refPanelEl}
          min={FLOAT_RESIZE.reference.min}
          onResize={(r) => {
            setReferencePos({ x: r.x, y: r.y });
            setReferenceSize({ w: r.w, h: r.h });
          }}
        />
      </Show>

      <Show when={loupe()}>
        {(l) => (
          <div class="ref-window__loupe" style={{ left: `${l().x + 16}px`, top: `${l().y + 16}px` }}>
            <span class="ref-window__loupe-swatch" style={{ background: l().hex }} />
            <span>{l().hex}</span>
          </div>
        )}
      </Show>
    </>
  );
};

/** The classic floating window (placement 'home'); docked form lives in DockZone. */
const ReferenceWindow: Component = () => {
  return (
    <div
      ref={setRefPanelEl}
      class="ref-window"
      data-float-panel="reference"
    classList={{ ...floatCollapsedClass('reference', true), ...floatDropClass('reference') }}
      style={{
        left: `${referenceState.pos.x}px`,
        top: `${referenceState.pos.y}px`,
        'z-index': floatZ('reference'),
        width: `${referenceState.size.w}px`,
        height: `${referenceState.size.h}px`,
      }}
      role="dialog"
      aria-label="Reference"
    >
      <ReferenceBody />
    </div>
  );
};

export default ReferenceWindow;
