import type { Component } from 'solid-js';
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import type { ColorDepth, ColorSpace } from '../../engine/renderer/gl-utils';
import { DEFAULT_COLOR_DEPTH, DEFAULT_COLOR_SPACE } from '../../engine/renderer/gl-utils';
import { DEFAULT_DPI } from '../../storage/document-db';
import { pushEscape } from '../../utils/escape-stack';

/**
 * NewDocumentDialog — name + canvas size + print resolution (presets or custom).
 * Width/Height can be entered in px, inches, mm or cm; physical units convert to
 * pixels through the DPI. Sizes are clamped to safe WebGL texture limits. DPI is
 * print metadata — it sets the physical size, not extra pixels.
 *
 * Color mode is shown read-only ("RGB · sRGB", v0.150.1): documents are always
 * RGB and there is nothing to choose, but print users were left guessing — the
 * hint points them at the soft-proof and CMYK TIFF export instead.
 */

import { PAPER_PRESETS } from '../../utils/paper-presets';

export interface NewDocumentSpec {
  name: string;
  width: number;
  height: number;
  dpi: number;
  depth: ColorDepth;
  colorSpace: ColorSpace;
  /** Wet-sim paper (v0.135.1); undefined = smooth. */
  paper?: { grainId: string; scale?: number; strength: number };
  /** Background layer fill: a hex colour, or 'transparent' for none.
   *  Undefined = white (the classic default). */
  background?: string;
}


const DEPTHS: { value: ColorDepth; label: string; hint: string }[] = [
  { value: '8-bit', label: '8-bit', hint: 'Standard, smallest memory' },
  { value: '16-bit-float', label: '16-bit float', hint: 'Smoother gradients — recommended' },
  { value: '32-bit-float', label: '32-bit float', hint: 'HDR / pro, ~2× the memory' },
];

const COLOR_SPACES: { value: ColorSpace; label: string; hint: string }[] = [
  { value: 'srgb', label: 'sRGB', hint: 'Standard web/display gamut' },
  { value: 'display-p3', label: 'Display-P3', hint: 'Wide gamut (P3 screens)' },
];

/**
 * The Color-space selector is hidden for now. Phase A wired the Display-P3
 * *display* path (canvas tag + present re-encode + persistence), but until A.2
 * lands the *capture* side — a P3 colour picker and P3 image-import
 * preservation — a P3 document looks identical to sRGB (all content is in-gamut
 * sRGB), so offering the choice would be a visible no-op. The engine/persistence
 * support stays in place; flip this to `true` (with A.2) to re-expose it.
 */
const COLOR_SPACE_UI = false;

/** True when the browser can tag a WebGL canvas Display-P3 (else only sRGB). */
const p3Supported = (() => {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') as unknown as { drawingBufferColorSpace?: string } | null;
    if (!gl || !('drawingBufferColorSpace' in gl)) return false;
    gl.drawingBufferColorSpace = 'display-p3';
    return gl.drawingBufferColorSpace === 'display-p3';
  } catch {
    return false;
  }
})();

type Unit = 'px' | 'in' | 'mm' | 'cm';
const UNITS: { value: Unit; label: string }[] = [
  { value: 'px', label: 'px' },
  { value: 'in', label: 'inch' },
  { value: 'cm', label: 'cm' },
  { value: 'mm', label: 'mm' },
];

const MIN_SIZE = 64;
const MAX_SIZE = 4096;
const MIN_DPI = 1;
const MAX_DPI = 1200;

/** Pixels per one of `unit` at `dpi` (1 in = 2.54 cm = 25.4 mm). */
const pxPerUnit = (unit: Unit, dpi: number): number =>
  unit === 'px' ? 1 : unit === 'in' ? dpi : unit === 'cm' ? dpi / 2.54 : dpi / 25.4;
const toPx = (value: number, unit: Unit, dpi: number) => value * pxPerUnit(unit, dpi);
const fromPx = (px: number, unit: Unit, dpi: number) => px / pxPerUnit(unit, dpi);
/** px values are integers; physical values keep 2 decimals. */
const roundUnit = (v: number, unit: Unit) => (unit === 'px' ? Math.round(v) : Math.round(v * 100) / 100);

const clampSize = (v: number) =>
  Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(v) || MIN_SIZE));
const clampDpi = (v: number) =>
  Math.min(MAX_DPI, Math.max(MIN_DPI, Math.round(v) || DEFAULT_DPI));

// Screen presets carry the web-standard 72; print/art presets default to 300.
const PRESETS = [
  { label: 'Screen (1600 × 1200)', width: 1600, height: 1200, dpi: 72 },
  { label: 'HD (1920 × 1080)', width: 1920, height: 1080, dpi: 72 },
  { label: 'Square (2048 × 2048)', width: 2048, height: 2048, dpi: 300 },
  { label: 'Portrait (1536 × 2048)', width: 1536, height: 2048, dpi: 300 },
  { label: 'A4 Print (2480 × 3508)', width: 2480, height: 3508, dpi: 300 },
  { label: 'Letter Print (2550 × 3300)', width: 2550, height: 3300, dpi: 300 },
];

/** Physical size label for pixel dims at `dpi` (e.g. "6.83 × 5.12 in"). */
const physicalSize = (w: number, h: number, dpi: number): string => {
  if (!(dpi > 0)) return '';
  const inch = (px: number) => Math.round((px / dpi) * 100) / 100;
  return `${inch(w)} × ${inch(h)} in`;
};

const NewDocumentDialog: Component<{
  onCreate(spec: NewDocumentSpec): void;
  onClose(): void;
}> = (props) => {
  const [name, setName] = createSignal('Untitled');
  const [unit, setUnit] = createSignal<Unit>('px');
  // width/height are stored in the *current* unit; px is derived via the DPI.
  const [width, setWidth] = createSignal<number>(PRESETS[0].width);
  const [height, setHeight] = createSignal<number>(PRESETS[0].height);
  const [dpi, setDpi] = createSignal(PRESETS[0].dpi);
  const [depth, setDepth] = createSignal<ColorDepth>(DEFAULT_COLOR_DEPTH);
  const [paper, setPaper] = createSignal('smooth');
  const [colorSpace, setColorSpace] = createSignal<ColorSpace>(DEFAULT_COLOR_SPACE);
  const [bgColor, setBgColor] = createSignal('#ffffff');
  const [bgTransparent, setBgTransparent] = createSignal(false);
  let nameInput: HTMLInputElement | undefined;
  onMount(() => {
    onCleanup(pushEscape(() => props.onClose()));
    // Focus (and select) the name so you can type a title and hit Enter without
    // ever touching the mouse — and so Enter has a target inside the dialog.
    nameInput?.focus();
    nameInput?.select();
  });

  const widthPx = () => clampSize(toPx(width(), unit(), clampDpi(dpi())));
  const heightPx = () => clampSize(toPx(height(), unit(), clampDpi(dpi())));

  // Switching unit preserves the physical size (convert the current values).
  const changeUnit = (next: Unit) => {
    const d = clampDpi(dpi());
    const wpx = toPx(width(), unit(), d);
    const hpx = toPx(height(), unit(), d);
    setUnit(next);
    setWidth(roundUnit(fromPx(wpx, next, d), next));
    setHeight(roundUnit(fromPx(hpx, next, d), next));
  };

  const usePreset = (p: (typeof PRESETS)[number]) => {
    setUnit('px'); // presets are defined in pixels
    setWidth(p.width);
    setHeight(p.height);
    setDpi(p.dpi);
  };

  const create = () => {
    const pp = PAPER_PRESETS.find((x) => x.id === paper());
    props.onCreate({
      name: name().trim() || 'Untitled',
      width: widthPx(),
      height: heightPx(),
      dpi: clampDpi(dpi()),
      depth: depth(),
      colorSpace: COLOR_SPACE_UI && p3Supported ? colorSpace() : 'srgb',
      paper: pp?.paper,
      background: bgTransparent() ? 'transparent' : bgColor(),
    });
  };

  const depthHint = () => DEPTHS.find((d) => d.value === depth())?.hint ?? '';

  // Enter anywhere in the dialog = Create (the primary action), so the keyboard
  // path works from the size/DPI fields too, not just Name. Controls that own
  // the key themselves are skipped: buttons/links already fire on Enter (which
  // would double-trigger), and a select is mid-choice.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A') return;
    e.preventDefault();
    create();
  };

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog" role="dialog" aria-label="New drawing" tabIndex={-1} onKeyDown={onKeyDown}>
        <h2 class="dialog__title">New drawing</h2>

        <label class="dialog__field">
          Name
          <input ref={nameInput} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
        </label>

        <div class="dialog__field">
          Size
          <div class="dialog__presets">
            <For each={PRESETS}>
              {(p) => (
                <button
                  class="button"
                  classList={{
                    'is-active':
                      unit() === 'px' && width() === p.width && height() === p.height && dpi() === p.dpi,
                  }}
                  onClick={() => usePreset(p)}
                >
                  {p.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="dialog__row">
          <label class="dialog__field">
            Width
            <input
              type="number"
              min={0}
              step={unit() === 'px' ? 1 : 0.01}
              value={width()}
              onInput={(e) => setWidth(Number(e.currentTarget.value))}
            />
          </label>
          <label class="dialog__field">
            Height
            <input
              type="number"
              min={0}
              step={unit() === 'px' ? 1 : 0.01}
              value={height()}
              onInput={(e) => setHeight(Number(e.currentTarget.value))}
            />
          </label>
          <label class="dialog__field">
            Unit
            <select value={unit()} onChange={(e) => changeUnit(e.currentTarget.value as Unit)}>
              <For each={UNITS}>{(u) => <option value={u.value}>{u.label}</option>}</For>
            </select>
          </label>
          <label class="dialog__field">
            DPI
            <input
              type="number"
              min={MIN_DPI}
              max={MAX_DPI}
              value={dpi()}
              onInput={(e) => setDpi(Number(e.currentTarget.value))}
            />
          </label>
        </div>

        <p class="dialog__hint">
          {physicalSize(widthPx(), heightPx(), clampDpi(dpi()))}
          <Show when={unit() !== 'px'}>
            {' '}· {widthPx()} × {heightPx()} px
          </Show>
        </p>

        <label class="dialog__field">
          Color depth
          <select value={depth()} onChange={(e) => setDepth(e.currentTarget.value as ColorDepth)}>
            <For each={DEPTHS}>
              {(d) => <option value={d.value}>{d.label}</option>}
            </For>
          </select>
        </label>
        <p class="dialog__hint">{depthHint()}</p>

        <div class="dialog__field">
          Color mode
          <span class="dialog__static">RGB · sRGB</span>
        </div>
        <p class="dialog__hint">
          Painting is always RGB. For print, use View → Print preview (CMYK
          proof) and Export → TIFF (CMYK), which accepts your press's .icc
          profile.
        </p>

        <label class="dialog__field">
          Paper
          <select value={paper()} onChange={(e) => setPaper(e.currentTarget.value)}>
            <For each={PAPER_PRESETS}>
              {(pp) => <option value={pp.id}>{pp.label}</option>}
            </For>
          </select>
        </label>
        <p class="dialog__hint">
          {PAPER_PRESETS.find((x) => x.id === paper())?.hint ?? ''} · You'll see
          the surface on the canvas, and wet media spreads and granulates into
          its tooth.
        </p>

        <label class="dialog__field">
          Background
          <span class="dialog__bg-row">
            <input
              type="color"
              value={bgColor()}
              disabled={bgTransparent()}
              aria-label="Background colour"
              onInput={(e) => setBgColor(e.currentTarget.value)}
            />
            <label class="dialog__bg-check">
              <input
                type="checkbox"
                checked={bgTransparent()}
                onChange={(e) => setBgTransparent(e.currentTarget.checked)}
              />
              Transparent
            </label>
          </span>
        </label>

        <Show when={COLOR_SPACE_UI && p3Supported}>
          <label class="dialog__field">
            Color space
            <select
              value={colorSpace()}
              onChange={(e) => setColorSpace(e.currentTarget.value as ColorSpace)}
            >
              <For each={COLOR_SPACES}>{(s) => <option value={s.value}>{s.label}</option>}</For>
            </select>
          </label>
          <p class="dialog__hint">
            {COLOR_SPACES.find((s) => s.value === colorSpace())?.hint ?? ''}
          </p>
        </Show>

        <div class="dialog__actions">
          <button class="button" onClick={() => props.onClose()}>
            Cancel
          </button>
          <button class="button button--primary" onClick={create}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
};

export default NewDocumentDialog;
