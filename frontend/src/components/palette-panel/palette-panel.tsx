import { type Component, createSignal, For, Show } from 'solid-js';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import Plus from 'lucide-solid/icons/plus';
import X from 'lucide-solid/icons/x';
import Pencil from 'lucide-solid/icons/pencil';
import Copy from 'lucide-solid/icons/copy';
import Trash2 from 'lucide-solid/icons/trash-2';
import Upload from 'lucide-solid/icons/upload';
import Download from 'lucide-solid/icons/download';
import ImagePlus from 'lucide-solid/icons/image-plus';
import {
  activePalette,
  addSwatch,
  colorState,
  createPalette,
  currentHex,
  deletePalette,
  duplicatePalette,
  moveSwatch,
  removeSwatchAt,
  renamePalette,
  setActivePalette,
  setPickerHex,
} from '../../state/color-store';
import type { Palette } from '../../state/color-store';
import { exportSwatches, parsePaletteFile } from '../../storage/palette-io';
import { extractPaletteColors } from '../../engine/color/median-cut';
import { flashNotice, togglePalettes } from '../../state/ui-store';
import { createFloatDrag } from '../../utils/float-drag';
import {
  applyPanelDrop,
  FLOAT_RESIZE,
  floatHome,
  panelDropPreview,
  panelSizeStyle,
  registerFloatPositioner,
  setDockPreview,
  setPanelSize,
} from '../../state/dock-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { floatZ } from '../../state/float-stack';
import { askConfirm } from '../ask-dialog/ask';
import { fallbackNote, saveRendered } from '../../storage/save-file';
import './palette-panel.css';

/**
 * PalettePanel — the palette *management* window (Procreate's Palettes panel):
 * palette cards (tap to activate, inline rename, duplicate/export/delete),
 * import/new/from-image in the header, and a roomy reorder grid for the
 * active palette. The colour picker keeps only the compact "use" surface
 * (dropdown + swatch grid); everything heavier lives here. Dockable like the
 * other panels (6th DockZone section); the floating position persists.
 */

// ── Floating position (module scope; persists like the reference window) ──
const POS_KEY = 'happypaint-palette-panel-pos';
function loadPos(): { x: number; y: number } {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? '') as { x: number; y: number };
    if (typeof p.x === 'number' && typeof p.y === 'number') return p;
  } catch {
    /* default below */
  }
  return { x: 90, y: 70 };
}
const [panelPos, setPanelPosSignal] = createSignal(loadPos());
function setPanelPos(pos: { x: number; y: number }): void {
  setPanelPosSignal(pos);
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
  } catch {
    /* non-fatal */
  }
}
// A floating group dissolving down to this panel floats it where the group was.
registerFloatPositioner('palettes', (p) => setPanelPos(p));

// Dockable chrome at module scope (yappy float-drag pattern): tearing the
// docked section off re-mounts the panel, so drag state must outlive it.
let palPanelEl: HTMLElement | undefined;
export const setPalettePanelEl = (el: HTMLElement): void => {
  palPanelEl = el;
};
export const palDrag = createFloatDrag(
  () => palPanelEl,
  (pos) => {
    floatHome('palettes'); // leave a dock or a floating group first
    setPanelPos(pos);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, palPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('palettes', e, palPanelEl);
    },
  },
);

// ── Shared swatch grid (used here and by the colour picker) ─────────────────

/**
 * The active palette's swatches: tap selects, >6px drag reorders live, hover
 * (or tap-sticky-hover on touch) reveals ✕ remove. Index is read inside the
 * handlers at event time — Solid handlers attach once and would otherwise go
 * stale after reorders.
 */
export const PaletteSwatchGrid: Component<{ large?: boolean }> = (props) => {
  const [dragIdx, setDragIdx] = createSignal(-1);
  let grid: HTMLDivElement | undefined;
  let from = -1;
  let startX = 0;
  let startY = 0;
  let dragging = false;

  const onSwatchDown = (i: number, e: PointerEvent & { currentTarget: HTMLElement }) => {
    e.preventDefault();
    from = i;
    startX = e.clientX;
    startY = e.clientY;
    dragging = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onSwatchMove = (e: PointerEvent) => {
    if (from < 0) return;
    if (!dragging && Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
      dragging = true;
      setDragIdx(from);
    }
    if (!dragging || !grid) return;
    for (const el of grid.querySelectorAll<HTMLElement>('[data-idx]')) {
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        const to = Number(el.dataset.idx);
        if (to !== from) {
          moveSwatch(from, to);
          from = to;
          setDragIdx(to);
        }
        break;
      }
    }
  };
  const endDrag = () => {
    from = -1;
    dragging = false;
    setDragIdx(-1);
  };
  const onSwatchUp = (hex: string) => {
    if (from >= 0 && !dragging) setPickerHex(hex);
    endDrag();
  };

  return (
    <div class="color-picker__grid" classList={{ 'color-picker__grid--large': props.large }} ref={grid}>
      <For each={activePalette().colors}>
        {(hex, i) => (
          <span class="color-picker__swatch-wrap" data-idx={i()}>
            <button
              class="color-picker__swatch color-picker__swatch--draggable"
              classList={{ 'is-dragging': dragIdx() === i() }}
              style={{ background: hex }}
              data-tip={hex}
              aria-label={`Use ${hex}`}
              onPointerDown={(e) => onSwatchDown(i(), e)}
              onPointerMove={onSwatchMove}
              onPointerUp={() => onSwatchUp(hex)}
              onPointerCancel={endDrag}
            />
            <button class="color-picker__swatch-remove" aria-label={`Remove ${hex}`} onClick={() => removeSwatchAt(i())}>
              <X size={9} />
            </button>
          </span>
        )}
      </For>
      <Show when={activePalette().colors.length === 0}>
        <span class="color-picker__palette-empty">Empty — save colours with +</span>
      </Show>
    </div>
  );
};

// ── Import / export / from-image actions ─────────────────────────────────────

function importPalettes(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.swatches,.aco,.ase,.gpl';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const palettes = await parsePaletteFile(file.name, new Uint8Array(await file.arrayBuffer()));
      for (const p of palettes) createPalette(p.name, p.colors);
      flashNotice(
        palettes.length === 1
          ? `Imported palette "${palettes[0].name}" (${palettes[0].colors.length} colours)`
          : `Imported ${palettes.length} palettes`,
      );
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Could not read that palette file');
    }
  };
  input.click();
}

async function exportPalette(pal: Palette): Promise<void> {
  try {
    const out = await saveRendered(
      `${pal.name.replace(/[^\w\- ]+/g, '').trim() || 'palette'}.swatches`,
      { description: 'Swatches palette', mime: 'application/octet-stream', ext: '.swatches' },
      () => exportSwatches(pal.name, pal.colors),
    );
    const note = fallbackNote(out);
    if (note) flashNotice(note, 6000);
  } catch {
    flashNotice('Could not export the palette');
  }
}

function newFromImage(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const colors = extractPaletteColors(ctx.getImageData(0, 0, w, h).data, 30);
      if (colors.length === 0) throw new Error('no opaque pixels');
      createPalette(file.name.replace(/\.[a-z0-9]+$/i, ''), colors);
      flashNotice(`Palette from image — ${colors.length} colours`);
    } catch {
      flashNotice('Could not build a palette from that image');
    }
  };
  input.click();
}

// ── Panel body (shared by the floating window and the dock section) ─────────

export const PalettePanelBody: Component<{ docked?: boolean }> = (props) => {
  const [renamingId, setRenamingId] = createSignal<string | null>(null);

  const commitRename = (id: string, name: string) => {
    renamePalette(id, name);
    setRenamingId(null);
  };

  return (
    <>
      <div
        class="palette-panel__title panel-title"
        onPointerDown={palDrag.down}
        onDblClick={onFloatTitleDblClick('palettes', () => !props.docked)}
      >
        <GripHorizontal size={14} class="palette-panel__grip panel-title__grip" />
        <span class="panel-title__name">Palettes</span>
        <div class="palette-panel__title-actions">
          <PinButton id="palettes" />
          <Show when={!props.docked}>
            <FloatCollapseButton id="palettes" />
          </Show>
          <button class="button button--icon" data-tip="New palette" aria-label="New palette" onClick={() => createPalette()}>
            <Plus size={14} />
          </button>
          <button
            class="button button--icon"
            data-tip="Import palette (.swatches .aco .ase .gpl)"
            aria-label="Import palette"
            onClick={importPalettes}
          >
            <Upload size={14} />
          </button>
          <button
            class="button button--icon"
            data-tip="New palette from image"
            aria-label="New palette from image"
            onClick={newFromImage}
          >
            <ImagePlus size={14} />
          </button>
          <button class="button button--icon panel-title__close" data-tip="Close" aria-label="Close palettes" onClick={() => togglePalettes(false)}>
            <X size={14} />
          </button>
        </div>
      </div>

      <div class="palette-panel__body">
        <div class="palette-panel__cards">
          <For each={colorState.palettes}>
            {(pal) => (
              <div
                class="palette-panel__card"
                classList={{ 'is-active': pal.id === colorState.activePaletteId }}
                onClick={() => setActivePalette(pal.id)}
              >
                <div class="palette-panel__card-head">
                  <Show
                    when={renamingId() !== pal.id}
                    fallback={
                      <input
                        class="palette-panel__card-name-input"
                        value={pal.name}
                        aria-label="Palette name"
                        spellcheck={false}
                        ref={(el) => setTimeout(() => { el.focus(); el.select(); })}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(pal.id, e.currentTarget.value);
                          else if (e.key === 'Escape') setRenamingId(null);
                        }}
                        onBlur={(e) => commitRename(pal.id, e.currentTarget.value)}
                      />
                    }
                  >
                    <span class="palette-panel__card-name">{pal.name}</span>
                  </Show>
                  <span class="palette-panel__card-count">{pal.colors.length}</span>
                  <div class="palette-panel__card-actions">
                    <button
                      class="button button--icon"
                      data-tip="Rename"
                      aria-label={`Rename ${pal.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingId(pal.id);
                      }}
                    >
                      <Pencil size={11} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Duplicate"
                      aria-label={`Duplicate ${pal.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicatePalette(pal.id);
                      }}
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Export .swatches"
                      aria-label={`Export ${pal.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void exportPalette(pal);
                      }}
                    >
                      <Download size={11} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Delete"
                      aria-label={`Delete ${pal.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void askConfirm({
                          title: `Delete palette "${pal.name}"?`,
                          message: "This can't be undone.",
                          confirmLabel: 'Delete',
                          danger: true,
                        }).then((ok) => {
                          if (ok) deletePalette(pal.id);
                        });
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                <div class="palette-panel__card-preview" aria-hidden="true">
                  <For each={pal.colors.slice(0, 14)}>{(hex) => <span style={{ background: hex }} />}</For>
                </div>
              </div>
            )}
          </For>
        </div>

        <div class="palette-panel__active">
          <div class="palette-panel__active-head">
            <span class="color-picker__section">{activePalette().name}</span>
            <button
              class="button button--icon"
              data-tip="Save current colour"
              aria-label="Save current colour into this palette"
              onClick={() => addSwatch(currentHex())}
            >
              <Plus size={12} />
            </button>
          </div>
          <PaletteSwatchGrid large />
          <div class="palette-panel__hint">Tap a swatch to paint with it · drag to reorder</div>
        </div>
      </div>
    </>
  );
};

/** The floating window (placement 'home'/'float'); docked form lives in DockZone. */
const PalettePanel: Component = () => (
  <div
    ref={setPalettePanelEl}
    class="palette-panel"
    data-float-panel="palettes"
    classList={{ ...floatCollapsedClass('palettes', true), ...floatDropClass('palettes') }}
    style={{ left: `${panelPos().x}px`, top: `${panelPos().y}px`, ...panelSizeStyle('palettes'), 'z-index': floatZ('palettes') }}
    role="dialog"
    aria-label="Palettes"
  >
    <PalettePanelBody />
    <FloatResizeHandles
      getEl={() => palPanelEl}
      min={FLOAT_RESIZE.palettes.min}
      onResize={(r) => {
        setPanelPos({ x: r.x, y: r.y });
        setPanelSize('palettes', { w: r.w, h: r.h });
      }}
    />
  </div>
);

export default PalettePanel;
