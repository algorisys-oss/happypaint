import { type Component, For, Show, Switch, Match, createEffect, createSignal, onCleanup } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import X from 'lucide-solid/icons/x';
import Pencil from 'lucide-solid/icons/pencil';
import Copy from 'lucide-solid/icons/copy';
import Trash2 from 'lucide-solid/icons/trash-2';
import EllipsisVertical from 'lucide-solid/icons/ellipsis-vertical';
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
  setHex,
  setHsv,
  setPickerMode,
} from '../../state/color-store';
import type { PickerMode } from '../../state/color-store';
import { hsvToHex, hsvToRgb01 } from '../../engine/color/color';
import { exportSwatches, parsePaletteFile } from '../../storage/palette-io';
import { extractPaletteColors } from '../../engine/color/median-cut';
import { flashNotice } from '../../state/ui-store';

/**
 * ColorPicker — switchable HSV pickers (Square SV+hue, hue Wheel, Sliders) plus
 * a hex field, named swatch palettes and recents. Pure pointer-event dragging
 * (mouse, pen, touch) via capture; the chosen mode persists.
 */

/** Metal base colours (v0.136.3) — pair with the layer's Metallic paint
 *  toggle: the metallic shader tints its reflection with the paint colour,
 *  so gold paint glints gold, copper glints copper. */
const METALS: { name: string; hex: string }[] = [
  { name: 'Gold', hex: '#d4af37' },
  { name: 'Pale gold', hex: '#e6c860' },
  { name: 'Silver', hex: '#c7c9cc' },
  { name: 'Copper', hex: '#b87333' },
  { name: 'Bronze', hex: '#a97142' },
  { name: 'Rose gold', hex: '#b76e79' },
  { name: 'Emerald', hex: '#2e8b57' },
  { name: 'Gunmetal', hex: '#53565c' },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type PointerHandlers = {
  onPointerDown: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerMove: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerUp: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
  onPointerCancel: (e: PointerEvent & { currentTarget: HTMLElement }) => void;
};

/** Pointer-capture drag; `compute(el, e)` does the work. */
function makeDrag(compute: (el: HTMLElement, e: PointerEvent) => void): PointerHandlers {
  let active = false;
  const release = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };
  return {
    onPointerDown(e) {
      e.preventDefault();
      active = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      compute(e.currentTarget, e);
    },
    onPointerMove(e) {
      if (active) compute(e.currentTarget, e);
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
}

const HUE_GRADIENT = 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';
const RING_GRADIENT = 'conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';

const MODES: Array<{ id: PickerMode; label: string }> = [
  { id: 'square', label: 'Square' },
  { id: 'wheel', label: 'Wheel' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'sliders', label: 'Sliders' },
];

// ── HSV triangle geometry (corners in fractional 0..1 box coords) ──
// Hue (full S+V) at top, white bottom-right, black bottom-left. A point's
// barycentric weights map to S/V: V = wHue + wWhite (= 1 − wBlack), S = wHue / V.
const TRI = {
  hue: { x: 0.5, y: 0.04 },
  white: { x: 0.95, y: 0.74 },
  black: { x: 0.05, y: 0.74 },
};

/** Barycentric weights [hue, white, black] of a fractional point in the box. */
function triBary(px: number, py: number): [number, number, number] {
  const { hue: a, white: b, black: c } = TRI;
  const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  const wa = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / den;
  const wb = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / den;
  return [wa, wb, 1 - wa - wb];
}

/** Paint the SV triangle for hue `h` into a square canvas (transparent outside). */
function drawTriangle(ctx: CanvasRenderingContext2D, size: number, h: number): void {
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const [wHue, wWhite, wBlack] = triBary((px + 0.5) / size, (py + 0.5) / size);
      const i = (py * size + px) * 4;
      if (wHue < 0 || wWhite < 0 || wBlack < 0) {
        d[i + 3] = 0;
        continue;
      }
      const v = wHue + wWhite;
      const s = v > 0 ? wHue / v : 0;
      const [r, g, b] = hsvToRgb01(h, s, v);
      d[i] = r * 255;
      d[i + 1] = g * 255;
      d[i + 2] = b * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * PaletteSection — the active palette's swatches with Procreate-style palette
 * management: a palette dropdown, inline rename, new/duplicate/delete, and
 * drag-to-reorder swatches (click still selects; a >6px drag reorders live).
 */
const PaletteSection: Component = () => {
  const [renaming, setRenaming] = createSignal(false);
  const [dragIdx, setDragIdx] = createSignal(-1);
  const [menuOpen, setMenuOpen] = createSignal(false);

  // Close the ⋮ menu on any outside pointer press.
  const closeOnOutside = (e: PointerEvent) => {
    if (!(e.target as HTMLElement).closest('.color-picker__palette-menu-wrap')) setMenuOpen(false);
  };
  createEffect(() => {
    if (menuOpen()) document.addEventListener('pointerdown', closeOnOutside);
    else document.removeEventListener('pointerdown', closeOnOutside);
  });
  onCleanup(() => document.removeEventListener('pointerdown', closeOnOutside));

  const importPalettes = () => {
    setMenuOpen(false);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.swatches,.aco,.ase,.gpl';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const palettes = await parsePaletteFile(file.name, new Uint8Array(await file.arrayBuffer()));
        for (const p of palettes) createPalette(p.name, p.colors); // creates + activates + persists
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
  };

  const exportActive = () => {
    setMenuOpen(false);
    try {
      const pal = activePalette();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(exportSwatches(pal.name, pal.colors));
      a.download = `${pal.name.replace(/[^\w\- ]+/g, '').trim() || 'palette'}.swatches`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      flashNotice('Could not export the palette');
    }
  };

  // Procreate's "New palette from Photo": median-cut over a small thumbnail.
  const newFromImage = () => {
    setMenuOpen(false);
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
  };
  let grid: HTMLDivElement | undefined;
  // Mutable drag bookkeeping (per interaction, not reactive).
  let from = -1;
  let startX = 0;
  let startY = 0;
  let dragging = false;

  const commitRename = (name: string) => {
    renamePalette(activePalette().id, name);
    setRenaming(false);
  };

  // NB: index is read inside the handlers at event time — Solid event handlers
  // are attached once and would otherwise capture a stale index after reorders.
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
    // Reorder live: whichever swatch the pointer is over becomes the target.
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
    if (from >= 0 && !dragging) setHex(hex); // plain click/tap = select
    endDrag();
  };

  return (
    <>
      <div class="color-picker__palette-bar">
        <Show
          when={!renaming()}
          fallback={
            <input
              class="color-picker__palette-name"
              value={activePalette().name}
              aria-label="Palette name"
              spellcheck={false}
              ref={(el) => setTimeout(() => { el.focus(); el.select(); })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(e.currentTarget.value);
                else if (e.key === 'Escape') setRenaming(false);
              }}
              onBlur={(e) => commitRename(e.currentTarget.value)}
            />
          }
        >
          <select
            class="color-picker__palette-select"
            value={colorState.activePaletteId}
            aria-label="Palette"
            onChange={(e) => setActivePalette(e.currentTarget.value)}
          >
            <For each={colorState.palettes}>{(p) => <option value={p.id}>{p.name}</option>}</For>
          </select>
        </Show>
        <button class="button button--icon" data-tip="Rename palette" aria-label="Rename palette" onClick={() => setRenaming(true)}>
          <Pencil size={12} />
        </button>
        <button class="button button--icon" data-tip="New palette" aria-label="New palette" onClick={() => createPalette()}>
          <Plus size={12} />
        </button>
        <button
          class="button button--icon"
          data-tip="Duplicate palette"
          aria-label="Duplicate palette"
          onClick={() => duplicatePalette(activePalette().id)}
        >
          <Copy size={12} />
        </button>
        <button
          class="button button--icon"
          data-tip="Delete palette"
          aria-label="Delete palette"
          onClick={() => {
            const pal = activePalette();
            if (confirm(`Delete palette "${pal.name}"? This can't be undone.`)) deletePalette(pal.id);
          }}
        >
          <Trash2 size={12} />
        </button>
        <span class="color-picker__palette-menu-wrap">
          <button
            class="button button--icon"
            data-tip="Import / export"
            aria-label="Palette menu"
            aria-expanded={menuOpen()}
            onClick={() => setMenuOpen(!menuOpen())}
          >
            <EllipsisVertical size={12} />
          </button>
          <Show when={menuOpen()}>
            <div class="color-picker__palette-menu" role="menu">
              <button role="menuitem" onClick={importPalettes}>
                <Upload size={12} /> Import palette… <span class="color-picker__menu-hint">.swatches .aco .ase .gpl</span>
              </button>
              <button role="menuitem" onClick={exportActive}>
                <Download size={12} /> Export .swatches
              </button>
              <button role="menuitem" onClick={newFromImage}>
                <ImagePlus size={12} /> New from image…
              </button>
            </div>
          </Show>
        </span>
      </div>
      <div class="color-picker__grid" ref={grid}>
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
    </>
  );
};

const ColorPicker: Component = () => {
  const hueColor = () => `hsl(${colorState.h}, 100%, 50%)`;

  const svDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setHsv({ s: clamp01((e.clientX - r.left) / r.width), v: 1 - clamp01((e.clientY - r.top) / r.height) });
  });
  const hueDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setHsv({ h: clamp01((e.clientX - r.left) / r.width) * 360 });
  });
  const ringDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    setHsv({ h: (((deg + 90) % 360) + 360) % 360 });
  });

  // Hue cursor position on the ring (red at top, clockwise).
  const ringCursor = () => {
    const a = ((colorState.h - 90) * Math.PI) / 180;
    return { x: 50 + 42 * Math.cos(a), y: 50 + 42 * Math.sin(a) };
  };

  const triDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    let [wHue, wWhite, wBlack] = triBary((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    // Outside the triangle: clamp negative weights and renormalise (projects the
    // grab onto the nearest valid S/V).
    wHue = Math.max(0, wHue);
    wWhite = Math.max(0, wWhite);
    wBlack = Math.max(0, wBlack);
    const sum = wHue + wWhite + wBlack || 1;
    const v = (wHue + wWhite) / sum;
    const s = v > 0 ? wHue / sum / v : 0;
    setHsv({ s: clamp01(s), v: clamp01(v) });
  });

  // Triangle cursor: place at the barycentric position of the current S/V.
  const triCursor = () => {
    const wHue = colorState.s * colorState.v;
    const wWhite = colorState.v * (1 - colorState.s);
    const wBlack = 1 - colorState.v;
    return {
      x: (wHue * TRI.hue.x + wWhite * TRI.white.x + wBlack * TRI.black.x) * 100,
      y: (wHue * TRI.hue.y + wWhite * TRI.white.y + wBlack * TRI.black.y) * 100,
    };
  };

  const TriangleSv: Component = () => {
    let canvas: HTMLCanvasElement | undefined;
    createEffect(() => {
      const h = colorState.h; // re-render the triangle whenever hue changes
      const ctx = canvas?.getContext('2d');
      if (ctx) drawTriangle(ctx, canvas!.width, h);
    });
    return (
      <div
        class="color-picker__tri"
        onPointerDown={triDrag.onPointerDown}
        onPointerMove={triDrag.onPointerMove}
        onPointerUp={triDrag.onPointerUp}
        onPointerCancel={triDrag.onPointerCancel}
      >
        <canvas ref={canvas} width={150} height={150} class="color-picker__tri-canvas" />
        <div class="color-picker__tri-cursor" style={{ left: `${triCursor().x}%`, top: `${triCursor().y}%` }} />
      </div>
    );
  };

  const SvSquare: Component = () => (
    <div
      class="color-picker__sv"
      style={{ background: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, ${hueColor()})` }}
      onPointerDown={svDrag.onPointerDown}
      onPointerMove={svDrag.onPointerMove}
      onPointerUp={svDrag.onPointerUp}
      onPointerCancel={svDrag.onPointerCancel}
    >
      <div class="color-picker__sv-cursor" style={{ left: `${colorState.s * 100}%`, top: `${(1 - colorState.v) * 100}%` }} />
    </div>
  );

  const GradientRange: Component<{ label: string; max: number; value: number; track: string; onInput: (v: number) => void }> = (
    props,
  ) => (
    <label class="color-picker__slider">
      <span class="color-picker__slider-label">{props.label}</span>
      <input
        type="range"
        class="color-picker__slider-input"
        style={{ background: props.track }}
        min="0"
        max={props.max}
        value={props.value}
        onInput={(e) => props.onInput(Number(e.currentTarget.value))}
      />
      <span class="color-picker__slider-val">{Math.round(props.value)}</span>
    </label>
  );

  return (
    <div class="color-picker">
      <div class="color-picker__modes" role="group" aria-label="Picker style">
        <For each={MODES}>
          {(m) => (
            <button
              class="color-picker__mode"
              classList={{ 'is-active': colorState.pickerMode === m.id }}
              aria-pressed={colorState.pickerMode === m.id}
              onClick={() => setPickerMode(m.id)}
            >
              {m.label}
            </button>
          )}
        </For>
      </div>

      <Switch>
        <Match when={colorState.pickerMode === 'square'}>
          <SvSquare />
          <div
            class="color-picker__hue"
            style={{ background: HUE_GRADIENT }}
            onPointerDown={hueDrag.onPointerDown}
            onPointerMove={hueDrag.onPointerMove}
            onPointerUp={hueDrag.onPointerUp}
            onPointerCancel={hueDrag.onPointerCancel}
          >
            <div class="color-picker__hue-cursor" style={{ left: `${(colorState.h / 360) * 100}%` }} />
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'wheel'}>
          <div class="color-picker__wheel">
            <div
              class="color-picker__ring"
              style={{ background: RING_GRADIENT }}
              onPointerDown={ringDrag.onPointerDown}
              onPointerMove={ringDrag.onPointerMove}
              onPointerUp={ringDrag.onPointerUp}
              onPointerCancel={ringDrag.onPointerCancel}
            >
              <div class="color-picker__ring-cursor" style={{ left: `${ringCursor().x}%`, top: `${ringCursor().y}%` }} />
            </div>
            <div class="color-picker__wheel-sv">
              <SvSquare />
            </div>
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'triangle'}>
          <div class="color-picker__wheel">
            <div
              class="color-picker__ring"
              style={{ background: RING_GRADIENT }}
              onPointerDown={ringDrag.onPointerDown}
              onPointerMove={ringDrag.onPointerMove}
              onPointerUp={ringDrag.onPointerUp}
              onPointerCancel={ringDrag.onPointerCancel}
            >
              <div class="color-picker__ring-cursor" style={{ left: `${ringCursor().x}%`, top: `${ringCursor().y}%` }} />
            </div>
            <div class="color-picker__wheel-tri">
              <TriangleSv />
            </div>
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'sliders'}>
          <div class="color-picker__sliders">
            <GradientRange label="H" max={360} value={colorState.h} track={HUE_GRADIENT} onInput={(v) => setHsv({ h: v })} />
            <GradientRange
              label="S"
              max={100}
              value={colorState.s * 100}
              track={`linear-gradient(to right, ${hsvToHex(colorState.h, 0, colorState.v)}, ${hsvToHex(colorState.h, 1, colorState.v)})`}
              onInput={(v) => setHsv({ s: v / 100 })}
            />
            <GradientRange
              label="V"
              max={100}
              value={colorState.v * 100}
              track={`linear-gradient(to right, #000, ${hsvToHex(colorState.h, colorState.s, 1)})`}
              onInput={(v) => setHsv({ v: v / 100 })}
            />
          </div>
        </Match>
      </Switch>

      <div class="color-picker__row">
        <span class="color-picker__preview" style={{ background: currentHex() }} />
        <input
          class="color-picker__hex"
          value={currentHex()}
          spellcheck={false}
          aria-label="Hex color"
          onChange={(e) => setHex(e.currentTarget.value)}
        />
        <button
          class="button button--icon"
          data-tip="Save as swatch"
          aria-label="Save as swatch"
          onClick={() => addSwatch(currentHex())}
        >
          <Plus size={14} />
        </button>
      </div>

      <div class="color-picker__section">Metals</div>
      <div class="color-picker__grid">
        <For each={METALS}>
          {(m) => (
            <button
              class="color-picker__swatch"
              style={{ background: m.hex }}
              data-tip={`${m.name} — enable Metallic paint on the layer (layer menu) for the glint`}
              aria-label={`Use ${m.name}`}
              onClick={() => setHex(m.hex)}
            />
          )}
        </For>
      </div>

      <PaletteSection />

      <Show when={colorState.recent.length > 0}>
        <div class="color-picker__section">Recent</div>
        <div class="color-picker__grid">
          <For each={colorState.recent}>
            {(hex) => (
              <button
                class="color-picker__swatch"
                style={{ background: hex }}
                data-tip={hex}
                aria-label={`Use ${hex}`}
                onClick={() => setHex(hex)}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

export default ColorPicker;
