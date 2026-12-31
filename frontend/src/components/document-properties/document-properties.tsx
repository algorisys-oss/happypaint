import { type Component, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { ColorDepth, ColorSpace } from '../../engine/renderer/gl-utils';
import { PAPER_PRESETS, PAPER_SCALE_MAX, PAPER_SCALE_MIN, paperPresetId } from '../../utils/paper-presets';
import { documentMemory } from '../../engine/memory-budget';
import { deviceMemoryBudget } from '../../utils/device-memory';
import { artworkBounds, documentState, fillBackground, resizeCanvas, scaleImage } from '../../state/document-store';
import PaperPicker from '../paper-picker/paper-picker';
import {
  beginCanvasResize,
  canvasExtendFill,
  canvasResizeState,
  setCanvasExtendColor,
} from '../../state/canvas-resize-store';
import { CANVAS_EXTEND_CHOICES, trimRect, type CanvasExtendColor } from '../../utils/canvas-resize';
import { flashNotice } from '../../state/ui-store';
import type { LayerMeta } from '../../state/document-store';
import { getDocumentSize } from '../../storage/document-db';
import { pushEscape } from '../../utils/escape-stack';
import { embedFontsOn, setEmbedFonts } from '../../state/drawing-fonts';
import { pigmentModelBound, pigmentModelNow, setPigmentModel } from '../../state/pigment-mixing';
import { pigmentModelOf } from '../../engine/color/pigment-model';
import { addModelBound, addModelNow, setAddModel } from '../../state/add-blending';
import { addModelOf } from '../../engine/color/add-model';

/**
 * DocumentProperties — a read-only summary of the open document: name, pixel
 * dimensions, print size/resolution, color mode/depth (flagging a GPU
 * downgrade), and layer count. Opened from the status-bar size readout. Mirrors
 * Krita's "Image Properties" / Photoshop's "Image Size" info panes.
 *
 * Color mode is stated (always RGB) rather than offered: the engine composites
 * in RGB float textures, and print goes through the soft-proof + CMYK TIFF
 * export path. Print users asked to see this instead of inferring it (v0.150.1).
 */

const DEPTH_LABEL: Record<ColorDepth, string> = {
  '8-bit': '8-bit integer',
  '16-bit-float': '16-bit float',
  '32-bit-float': '32-bit float',
};

/** Total paint-layer count, descending into groups. */
function countMasks(layers: LayerMeta[]): number {
  let n = 0;
  for (const l of layers) n += l.children ? countMasks(l.children) : l.hasMask ? 1 : 0;
  return n;
}

function countLayers(layers: LayerMeta[]): number {
  let n = 0;
  for (const l of layers) n += l.children ? countLayers(l.children) : 1;
  return n;
}

/** Human-readable byte size (B / KB / MB). */
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const DocumentProperties: Component<{
  width: number;
  height: number;
  dpi: number;
  depth: ColorDepth;
  colorSpace: ColorSpace;
  /** Wet-sim paper (v0.135.1); undefined = smooth. */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Change the document's paper (v0.136.4); absent = read-only. */
  onChangePaper?: (paper: { grainId: string; scale?: number; strength: number } | undefined) => void;
  /** Change the document's DPI (print metadata only); absent = read-only. */
  onChangeDpi?: (dpi: number) => void;
  onClose(): void;
}> = (props) => {
  onMount(() => onCleanup(pushEscape(() => props.onClose())));

  // On-disk size is async (reads stored blob sizes from IndexedDB); show the
  // last-saved footprint, or "—" until it resolves / if the doc isn't saved yet.
  const [diskSize, setDiskSize] = createSignal<string>('…');
  onMount(() => {
    const id = documentState.documentId;
    if (!id) {
      setDiskSize('not saved yet');
      return;
    }
    void getDocumentSize(id)
      .then((n) => setDiskSize(n > 0 ? formatBytes(n) : 'not saved yet'))
      .catch(() => setDiskSize('—'));
  });

  // ── Resize canvas (crop/extend, with an anchor) ──
  const [rw, setRw] = createSignal(props.width);
  const [rh, setRh] = createSignal(props.height);
  // 3×3 anchor: where the existing content sits in the new canvas. Default centre.
  const [anchorCol, setAnchorCol] = createSignal(1); // 0 left · 1 centre · 2 right
  const [anchorRow, setAnchorRow] = createSignal(1); // 0 top · 1 middle · 2 bottom
  const changed = () =>
    Number.isFinite(rw()) && Number.isFinite(rh()) && rw() >= 1 && rh() >= 1 &&
    (Math.round(rw()) !== props.width || Math.round(rh()) !== props.height);

  const applyResize = () => {
    if (!changed()) return;
    const nw = Math.round(rw());
    const nh = Math.round(rh());
    // Top-left offset of the old content within the new canvas, from the anchor.
    const dx = anchorCol() === 0 ? 0 : anchorCol() === 2 ? nw - props.width : Math.round((nw - props.width) / 2);
    const dy = anchorRow() === 0 ? 0 : anchorRow() === 2 ? nh - props.height : Math.round((nh - props.height) / 2);
    resizeCanvas(nw, nh, dx, dy, canvasExtendFill());
    props.onClose();
  };

  // ── Scale image (resample all layers to new px dimensions) ──
  const aspect = props.width / props.height;
  const [scaleLock, setScaleLock] = createSignal(true);
  const [sw, setSw] = createSignal(props.width);
  const [sh, setSh] = createSignal(props.height);
  const onScaleW = (v: number) => {
    setSw(v);
    if (scaleLock() && Number.isFinite(v)) setSh(Math.max(1, Math.round(v / aspect)));
  };
  const onScaleH = (v: number) => {
    setSh(v);
    if (scaleLock() && Number.isFinite(v)) setSw(Math.max(1, Math.round(v * aspect)));
  };
  const scaleChanged = () =>
    Number.isFinite(sw()) && Number.isFinite(sh()) && sw() >= 1 && sh() >= 1 &&
    (Math.round(sw()) !== props.width || Math.round(sh()) !== props.height);
  const applyScale = () => {
    if (!scaleChanged()) return;
    scaleImage(Math.round(sw()), Math.round(sh()));
    props.onClose();
  };

  const inch = (px: number) => Math.round((px / props.dpi) * 100) / 100;
  const megapixels = () => Math.round((props.width * props.height) / 1e5) / 10;
  // The depth actually running this session (may be downgraded from the doc's).
  const active = () => documentState.activeColorDepth;
  const downgraded = () => active() != null && active() !== props.depth;

  // Graphics memory (review F15): every layer and mask is a canvas-sized
  // texture, plus the engine's fixed working targets. An estimate — relief
  // fields and an operation's temporary buffers come on top.
  const textures = () => countLayers(documentState.layers) + countMasks(documentState.layers);
  const memoryAt = (w: number, h: number) =>
    documentMemory(w, h, active() ?? props.depth, textures(), deviceMemoryBudget());

  const rows = (): { label: string; value: string }[] => [
    { label: 'Name', value: documentState.documentName || 'Untitled' },
    { label: 'Dimensions', value: `${props.width} × ${props.height} px` },
    { label: 'Print size', value: `${inch(props.width)} × ${inch(props.height)} in` },
    { label: 'Megapixels', value: `${megapixels()} MP` },
    {
      label: 'Color depth',
      value: downgraded()
        ? `${DEPTH_LABEL[props.depth]} (running as ${DEPTH_LABEL[active()!]})`
        : DEPTH_LABEL[props.depth],
    },
    { label: 'Color mode', value: 'RGB' },
    { label: 'Color space', value: props.colorSpace === 'display-p3' ? 'Display-P3' : 'sRGB' },
    { label: 'Layers', value: String(countLayers(documentState.layers)) },
    {
      label: 'Memory',
      value: `~${formatBytes(memoryAt(props.width, props.height).bytes)}${memoryAt(props.width, props.height).over ? ' — over this device’s likely budget' : ''}`,
    },
    { label: 'Size on disk', value: diskSize() },
  ];

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog" role="dialog" aria-label="Document properties">
        <h2 class="dialog__title">Document properties</h2>

        <dl class="docprops">
          <For each={rows()}>
            {(r) => (
              <div class="docprops__row">
                <dt class="docprops__label">{r.label}</dt>
                <dd class="docprops__value">{r.value}</dd>
              </div>
            )}
          </For>
          <div class="docprops__row">
            <dt class="docprops__label">Resolution</dt>
            <dd class="docprops__value">
              <Show when={props.onChangeDpi} fallback={`${props.dpi} DPI`}>
                <span class="docprops__dpi">
                  <input
                    type="number"
                    min="1"
                    max="1200"
                    value={props.dpi}
                    aria-label="Document DPI"
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 1) props.onChangeDpi?.(v);
                      else e.currentTarget.value = String(props.dpi);
                    }}
                  />
                  DPI
                </span>
              </Show>
            </dd>
          </div>
          <div class="docprops__row">
            <dt class="docprops__label">Fonts</dt>
            <dd class="docprops__value">
              <label class="docprops__check" data-tip="Store the fonts you added yourself inside this drawing, so its text looks the same on any device. The app's own fonts never need it.">
                <input type="checkbox" checked={embedFontsOn()} onChange={(e) => setEmbedFonts(e.currentTarget.checked)} />
                Keep added fonts in this drawing
              </label>
            </dd>
          </div>
          <Show when={pigmentModelBound()}>
            <div class="docprops__row">
              <dt class="docprops__label">Pigment mixing</dt>
              <dd class="docprops__value">
                <select
                  class="docprops__pigment"
                  aria-label="Pigment mixing model"
                  data-tip="How wet paint, the mixer brushes and Pigment Glaze mix colours in this drawing. Spectral gives olive from black and yellow, mid blues from navy and white, and clean oranges. Spectral, covering (new drawings since v0.271.3) is the same, but white and pale paint cover dark paint better. Classic is the earliest model. A drawing keeps the model it was made with. Changing it affects only paint you mix from now on."
                  value={String(pigmentModelNow())}
                  onChange={(e) => setPigmentModel(pigmentModelOf(Number(e.currentTarget.value)))}
                >
                  <option value="3">Spectral, covering</option>
                  <option value="2">Spectral</option>
                  <option value="1">Classic</option>
                </select>
              </dd>
            </div>
          </Show>
          <Show when={addModelBound() && (active() ?? props.depth) !== '8-bit'}>
            <div class="docprops__row">
              <dt class="docprops__label">Add blending</dt>
              <dd class="docprops__value">
                <select
                  class="docprops__pigment"
                  aria-label="Add blending"
                  data-tip="How the Add blend mode brightens in this 16 or 32-bit drawing. Same as 8-bit gives full, bright glows (new drawings since v0.272.5). Softer adds in linear light, so glows are dimmer; drawings made earlier keep it. Changing it redraws every layer and group set to Add; flattened paint stays as it is."
                  value={String(addModelNow())}
                  onChange={(e) => setAddModel(addModelOf(Number(e.currentTarget.value)))}
                >
                  <option value="2">Same as 8-bit</option>
                  <option value="1">Softer (linear light)</option>
                </select>
              </dd>
            </div>
          </Show>
          <div class="docprops__row">
            <dt class="docprops__label">Paper</dt>
            <dd class="docprops__value">
              <Show
                when={props.onChangePaper}
                fallback={PAPER_PRESETS.find((x) => x.id === paperPresetId(props.paper))?.label ?? 'Smooth'}
              >
                {PAPER_PRESETS.find((x) => x.id === paperPresetId(props.paper))?.label ?? 'Smooth'}
              </Show>
            </dd>
          </div>
          <Show when={props.onChangePaper}>
            <div class="docprops__paper">
              <PaperPicker
                value={paperPresetId(props.paper)}
                onPick={(preset) => props.onChangePaper?.(preset.paper)}
              />
              {(() => {
                const tint = () => PAPER_PRESETS.find((x) => x.id === paperPresetId(props.paper))?.tint;
                return (
                  <Show when={tint()}>
                    <button
                      type="button"
                      class="docprops__paper-apply"
                      data-tip="Fill the Background layer with this paper's sheet colour (one undo step)"
                      onClick={() => {
                        if (!fillBackground(tint()!)) {
                          flashNotice('The bottom layer is not a plain paint layer, so there is no Background to fill.');
                        }
                      }}
                    >
                      <span class="docprops__paper-chip" style={{ background: tint() }} />
                      Apply paper colour to Background
                    </button>
                  </Show>
                );
              })()}
            </div>
          </Show>
          {/* Texture scale only means something once the document has a paper,
              so the slider is hidden on Smooth. Keep the labelled row visible
              either way — with the slider gone AND the label gone, artists went
              looking for a "texture slider" that appeared not to exist. */}
          <Show when={props.onChangePaper && props.paper}>
            <div class="docprops__row">
              <dt class="docprops__label">Texture scale</dt>
              <dd class="docprops__value">
                <span class="docprops__scale">
                  <input
                    type="range"
                    aria-label="Paper texture scale"
                    min={PAPER_SCALE_MIN * 100}
                    max={PAPER_SCALE_MAX * 100}
                    step="5"
                    value={Math.round((props.paper!.scale ?? 1) * 100)}
                    onInput={(e) => {
                      const scale = Number(e.currentTarget.value) / 100;
                      props.onChangePaper?.({ ...props.paper!, scale });
                    }}
                  />
                  {(props.paper!.scale ?? 1).toFixed(2)}×
                </span>
              </dd>
            </div>
          </Show>
          <Show when={props.onChangePaper && !props.paper}>
            <div class="docprops__row">
              <dt class="docprops__label">Texture scale</dt>
              <dd class="docprops__value docprops__note">
                Pick a paper above to unlock
              </dd>
            </div>
          </Show>
        </dl>
        <p class="dialog__hint">
          The paper is visible on the canvas and shapes the LIVE wet media
          (blooms, drying, granulation) — dried paint keeps the paper it was
          painted on.
        </p>
        <Show
          when={props.paper}
          fallback={
            <p class="dialog__hint">
              Smooth is a flat surface with no tooth. Pick a paper above to
              paint on a texture — the Texture scale slider appears with it.
            </p>
          }
        >
          <p class="dialog__hint">
            Texture scale sizes the tooth. The papers are sized in millimetres
            (they follow the DPI), so 1× is the real sheet; lower it for a finer
            grain, raise it for a coarser one. Only new
            strokes pick up the change — paint already down keeps the tooth it
            was laid with.
          </p>
        </Show>
        <p class="dialog__hint">
          Painting is RGB. For print, use View → Print preview (CMYK proof) and
          Export → TIFF (CMYK), which accepts your press's .icc profile.
        </p>

        <Show when={downgraded()}>
          <p class="dialog__hint">
            This device's GPU can't render the chosen depth — the document keeps it
            and will use it on capable hardware.
          </p>
        </Show>

        <section class="docprops__resize">
          <h3 class="docprops__section-title">Resize canvas</h3>
          <p class="dialog__hint">
            Crops or extends the canvas — layers keep their size (not scaled). New
            area is transparent. Nothing is deleted: art a smaller canvas cuts off
            is kept outside it and comes back if the canvas grows again. Type the
            size here, drag the edges on the canvas, or trim it to fit the artwork
            (previewed first, then apply or cancel).
          </p>
          <div class="docprops__resize-row">
            <label class="docprops__field">
              Width
              <input
                type="number"
                min="1"
                max="16384"
                value={rw()}
                onInput={(e) => setRw(Number(e.currentTarget.value))}
              />
            </label>
            <label class="docprops__field">
              Height
              <input
                type="number"
                min="1"
                max="16384"
                value={rh()}
                onInput={(e) => setRh(Number(e.currentTarget.value))}
              />
            </label>
            <div class="docprops__anchor" role="group" aria-label="Anchor">
              <For each={[0, 1, 2]}>
                {(row) => (
                  <For each={[0, 1, 2]}>
                    {(col) => (
                      <button
                        class="docprops__anchor-cell"
                        classList={{ 'is-active': anchorRow() === row && anchorCol() === col }}
                        aria-label={`Anchor ${['top', 'middle', 'bottom'][row]} ${['left', 'centre', 'right'][col]}`}
                        aria-pressed={anchorRow() === row && anchorCol() === col}
                        onClick={() => {
                          setAnchorRow(row);
                          setAnchorCol(col);
                        }}
                      />
                    )}
                  </For>
                )}
              </For>
            </div>
            <button
              class="button docprops__apply"
              disabled={!changed()}
              onClick={() => applyResize()}
            >
              Resize
            </button>
          </div>
          <Show when={changed()}>
            <p class="dialog__hint" classList={{ 'dialog__hint--warn': memoryAt(rw(), rh()).over }}>
              At {rw()} × {rh()}: {memoryAt(rw(), rh()).text}
            </p>
          </Show>
          {/* Photoshop's "Canvas extension color" — what fills the area a
              GROWN canvas exposes. Shared with the edge-drag session, so the
              choice holds whichever way you resize. */}
          <div class="docprops__resize-row">
            <label class="docprops__field">
              New area
              <select
                aria-label="Colour for the newly exposed canvas area"
                value={canvasResizeState.extendColor}
                onChange={(e) => setCanvasExtendColor(e.currentTarget.value as CanvasExtendColor)}
              >
                <For each={CANVAS_EXTEND_CHOICES}>
                  {(c) => <option value={c.id}>{c.label}</option>}
                </For>
              </select>
            </label>
            <span class="dialog__hint">
              Only applies where the canvas grows, and only to the bottom layer —
              everything above it stays transparent there.
            </span>
          </div>
          {/* The two keyboard-free routes to the same operation (v0.173.0):
              drag the edges where the artwork is, or let the artwork itself
              decide the size. */}
          <div class="docprops__resize-row">
            <button
              class="button"
              onClick={() => {
                beginCanvasResize(props.width, props.height);
                props.onClose();
                flashNotice('Drag the canvas edges — Enter applies, Esc cancels', 3500);
              }}
            >
              Drag the edges on canvas
            </button>
            <button
              class="button"
              onClick={() => {
                // A preview, not an instant crop (round 20): open the edge-drag
                // session on the artwork's bounds, so the ✓ / ✕ in the top
                // strip (or Enter / Esc) decide, and the edges can be nudged.
                const rect = trimRect(artworkBounds(), props.width, props.height);
                if (!rect) {
                  flashNotice('Nothing to trim — the artwork already fills the canvas');
                  return;
                }
                beginCanvasResize(props.width, props.height, rect);
                props.onClose();
                flashNotice('Trim preview — ✓ applies, ✕ cancels (Enter / Esc)', 3500);
              }}
            >
              Trim to artwork
            </button>
          </div>
        </section>

        <section class="docprops__resize">
          <h3 class="docprops__section-title">Scale image</h3>
          <p class="dialog__hint">
            Resamples the artwork to new pixel dimensions (everything scales).
          </p>
          <div class="docprops__resize-row">
            <label class="docprops__field">
              Width
              <input
                type="number"
                min="1"
                max="16384"
                value={sw()}
                onInput={(e) => onScaleW(Number(e.currentTarget.value))}
              />
            </label>
            <label class="docprops__field">
              Height
              <input
                type="number"
                min="1"
                max="16384"
                value={sh()}
                onInput={(e) => onScaleH(Number(e.currentTarget.value))}
              />
            </label>
            <label class="docprops__lock" title="Keep aspect ratio">
              <input
                type="checkbox"
                checked={scaleLock()}
                onChange={(e) => setScaleLock(e.currentTarget.checked)}
              />
              Lock ratio
            </label>
            <button
              class="button docprops__apply"
              disabled={!scaleChanged()}
              onClick={() => applyScale()}
            >
              Scale
            </button>
          </div>
          <Show when={scaleChanged()}>
            <p class="dialog__hint" classList={{ 'dialog__hint--warn': memoryAt(sw(), sh()).over }}>
              At {sw()} × {sh()}: {memoryAt(sw(), sh()).text}
            </p>
          </Show>
        </section>

        <div class="dialog__actions">
          <button class="button button--primary" onClick={() => props.onClose()}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default DocumentProperties;
