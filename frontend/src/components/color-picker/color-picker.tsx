import { type Component, For, Show, Switch, Match, createEffect } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import SlidersHorizontal from 'lucide-solid/icons/sliders-horizontal';
import {
  addSwatch,
  colorState,
  pickerHex,
  pickerHsv,
  pickerTarget,
  pickerTargetLabel,
  setActivePalette,
  setHarmonyType,
  setPickerHex,
  setPickerHsv,
  setPickerMode,
} from '../../state/color-store';
import type { HarmonyType, PickerMode } from '../../state/color-store';
import { hsvToHex, hsvToRgb01 } from '../../engine/color/color';
import { PaletteSwatchGrid } from '../palette-panel/palette-panel';
import { togglePanel } from '../../state/panel-toggle';
import { toolState } from '../../state/tool-store';
import GradientSection from './gradient-section';
import MixSection from './mix-section';
import { activeGradientFillId, selectedShapeGradient } from '../../state/gradient-target';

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
  { id: 'harmony', label: 'Harmony' },
  { id: 'mix', label: 'Mix' },
];

/** Hue offsets (degrees from the current hue) per harmony relationship. */
const HARMONIES: Record<HarmonyType, number[]> = {
  complementary: [180],
  split: [150, 210],
  analogous: [-30, 30],
  triadic: [120, 240],
  tetradic: [90, 180, 270],
};

const HARMONY_LABELS: Array<{ id: HarmonyType; label: string }> = [
  { id: 'complementary', label: 'Complementary' },
  { id: 'split', label: 'Split-complementary' },
  { id: 'analogous', label: 'Analogous' },
  { id: 'triadic', label: 'Triadic' },
  { id: 'tetradic', label: 'Tetradic' },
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
 * PaletteSection — the compact "use" surface of palettes inside the picker:
 * a dropdown to switch palettes and the active palette's swatch grid (shared
 * PaletteSwatchGrid: tap select, drag reorder). Management — cards, rename,
 * duplicate/delete, import/export, from-image — lives in the Palettes panel
 * (components/palette-panel), opened by the Manage button.
 */
const PaletteSection: Component = () => (
  <>
    <div class="color-picker__palette-bar">
      <select
        class="color-picker__palette-select"
        value={colorState.activePaletteId}
        aria-label="Palette"
        onChange={(e) => setActivePalette(e.currentTarget.value)}
      >
        <For each={colorState.palettes}>{(p) => <option value={p.id}>{p.name}</option>}</For>
      </select>
      <button
        class="button button--icon"
        data-tip="Manage palettes (new, import, export, from image)"
        aria-label="Manage palettes"
        onClick={() => togglePanel('palettes')}
      >
        <SlidersHorizontal size={12} />
      </button>
    </div>
    <PaletteSwatchGrid />
  </>
);

const ColorPicker: Component = () => {
  const hueColor = () => `hsl(${pickerHsv().h}, 100%, 50%)`;

  const svDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setPickerHsv({ s: clamp01((e.clientX - r.left) / r.width), v: 1 - clamp01((e.clientY - r.top) / r.height) });
  });
  const hueDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    setPickerHsv({ h: clamp01((e.clientX - r.left) / r.width) * 360 });
  });
  const ringDrag = makeDrag((el, e) => {
    const r = el.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    setPickerHsv({ h: (((deg + 90) % 360) + 360) % 360 });
  });

  // Position of a hue on the ring (red at top, clockwise), in % of the box.
  const ringPos = (hue: number) => {
    const a = ((hue - 90) * Math.PI) / 180;
    return { x: 50 + 42 * Math.cos(a), y: 50 + 42 * Math.sin(a) };
  };
  const ringCursor = () => ringPos(pickerHsv().h);

  /** Companion hues for the selected harmony, at the current S/V. */
  const harmonyHues = () => HARMONIES[colorState.harmonyType].map((d) => (((pickerHsv().h + d) % 360) + 360) % 360);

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
    setPickerHsv({ s: clamp01(s), v: clamp01(v) });
  });

  // Triangle cursor: place at the barycentric position of the current S/V.
  const triCursor = () => {
    const wHue = pickerHsv().s * pickerHsv().v;
    const wWhite = pickerHsv().v * (1 - pickerHsv().s);
    const wBlack = 1 - pickerHsv().v;
    return {
      x: (wHue * TRI.hue.x + wWhite * TRI.white.x + wBlack * TRI.black.x) * 100,
      y: (wHue * TRI.hue.y + wWhite * TRI.white.y + wBlack * TRI.black.y) * 100,
    };
  };

  const TriangleSv: Component = () => {
    let canvas: HTMLCanvasElement | undefined;
    createEffect(() => {
      const h = pickerHsv().h; // re-render the triangle whenever hue changes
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
      <div class="color-picker__sv-cursor" style={{ left: `${pickerHsv().s * 100}%`, top: `${(1 - pickerHsv().v) * 100}%` }} />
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
      {/* The Gradient tool's options live here, not in another panel (round 25):
          shown first while that tool is active, gone the moment you switch —
          and whenever a Gradient fill layer is selected, which it then edits. */}
      <Show when={toolState.tool === 'gradient' || activeGradientFillId() !== null || selectedShapeGradient() !== null}>
        <GradientSection />
      </Show>
      <Show when={pickerTarget() !== 'fg'}>
        <div class="color-picker__target" data-testid="picker-target">
          Editing: {pickerTargetLabel()}
        </div>
      </Show>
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
            <div class="color-picker__hue-cursor" style={{ left: `${(pickerHsv().h / 360) * 100}%` }} />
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
            <GradientRange label="H" max={360} value={pickerHsv().h} track={HUE_GRADIENT} onInput={(v) => setPickerHsv({ h: v })} />
            <GradientRange
              label="S"
              max={100}
              value={pickerHsv().s * 100}
              track={`linear-gradient(to right, ${hsvToHex(pickerHsv().h, 0, pickerHsv().v)}, ${hsvToHex(pickerHsv().h, 1, pickerHsv().v)})`}
              onInput={(v) => setPickerHsv({ s: v / 100 })}
            />
            <GradientRange
              label="V"
              max={100}
              value={pickerHsv().v * 100}
              track={`linear-gradient(to right, #000, ${hsvToHex(pickerHsv().h, pickerHsv().s, 1)})`}
              onInput={(v) => setPickerHsv({ v: v / 100 })}
            />
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'harmony'}>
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
              {/* Companion dots are indicators; selection happens in the row below
                  (interactive children would fight the ring's pointer capture). */}
              <For each={harmonyHues()}>
                {(h) => (
                  <div
                    class="color-picker__ring-mate"
                    style={{
                      left: `${ringPos(h).x}%`,
                      top: `${ringPos(h).y}%`,
                      background: hsvToHex(h, pickerHsv().s, pickerHsv().v),
                    }}
                    aria-hidden="true"
                  />
                )}
              </For>
            </div>
            <div class="color-picker__wheel-sv">
              <SvSquare />
            </div>
          </div>
          <div class="color-picker__harmony-bar">
            <select
              class="color-picker__palette-select"
              value={colorState.harmonyType}
              aria-label="Harmony"
              onChange={(e) => setHarmonyType(e.currentTarget.value as HarmonyType)}
            >
              <For each={HARMONY_LABELS}>{(h) => <option value={h.id}>{h.label}</option>}</For>
            </select>
            <button
              class="button button--icon"
              data-tip="Save all harmony colours to the palette"
              aria-label="Save harmony colours to palette"
              onClick={() => {
                addSwatch(pickerHex());
                for (const h of harmonyHues()) addSwatch(hsvToHex(h, pickerHsv().s, pickerHsv().v));
              }}
            >
              <Plus size={12} />
            </button>
          </div>
          <div class="color-picker__grid" data-harmony-swatches>
            <button
              class="color-picker__swatch color-picker__swatch--current"
              style={{ background: pickerHex() }}
              data-tip={`${pickerHex()} (current)`}
              aria-label="Current colour"
            />
            <For each={harmonyHues()}>
              {(h) => {
                const hex = () => hsvToHex(h, pickerHsv().s, pickerHsv().v);
                return (
                  <button
                    class="color-picker__swatch"
                    style={{ background: hex() }}
                    data-tip={hex()}
                    aria-label={`Use ${hex()}`}
                    onClick={() => setPickerHsv({ h })}
                  />
                );
              }}
            </For>
          </div>
        </Match>

        <Match when={colorState.pickerMode === 'mix'}>
          <MixSection />
        </Match>
      </Switch>

      <div class="color-picker__row">
        <span class="color-picker__preview" style={{ background: pickerHex() }} />
        <input
          class="color-picker__hex"
          value={pickerHex()}
          spellcheck={false}
          aria-label="Hex color"
          onChange={(e) => setPickerHex(e.currentTarget.value)}
        />
        <button
          class="button button--icon"
          data-tip="Save as swatch"
          aria-label="Save as swatch"
          onClick={() => addSwatch(pickerHex())}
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
              onClick={() => setPickerHex(m.hex)}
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
                onClick={() => setPickerHex(hex)}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
};

export default ColorPicker;
