import type { Component } from 'solid-js';
import { createSignal, For, onCleanup, onMount } from 'solid-js';
import type { ColorDepth } from '../../engine/renderer/gl-utils';
import { DEFAULT_COLOR_DEPTH } from '../../engine/renderer/gl-utils';
import { DEFAULT_DPI } from '../../storage/document-db';
import { pushEscape } from '../../utils/escape-stack';

/**
 * NewDocumentDialog — name + canvas size + print resolution (presets or custom).
 * Sizes are clamped to safe WebGL texture limits. DPI is print metadata only —
 * it doesn't change the pixel dimensions, just the physical size on export/print.
 */

export interface NewDocumentSpec {
  name: string;
  width: number;
  height: number;
  dpi: number;
  depth: ColorDepth;
}

// Bit-depth choices (Krita-style). 16-bit float is the default — smoother
// gradients without the memory cost of 32-bit. No web-practical 16-bit integer.
const DEPTHS: { value: ColorDepth; label: string; hint: string }[] = [
  { value: '8-bit', label: '8-bit', hint: 'Standard, smallest memory' },
  { value: '16-bit-float', label: '16-bit float', hint: 'Smoother gradients — recommended' },
  { value: '32-bit-float', label: '32-bit float', hint: 'HDR / pro, ~2× the memory' },
];

const MIN_SIZE = 64;
const MAX_SIZE = 4096;
const MIN_DPI = 1;
const MAX_DPI = 1200;

// Screen presets carry the web-standard 72; print/art presets default to 300.
const PRESETS = [
  { label: 'Screen (1600 × 1200)', width: 1600, height: 1200, dpi: 72 },
  { label: 'HD (1920 × 1080)', width: 1920, height: 1080, dpi: 72 },
  { label: 'Square (2048 × 2048)', width: 2048, height: 2048, dpi: 300 },
  { label: 'Portrait (1536 × 2048)', width: 1536, height: 2048, dpi: 300 },
  { label: 'A4 Print (2480 × 3508)', width: 2480, height: 3508, dpi: 300 },
  { label: 'Letter Print (2550 × 3300)', width: 2550, height: 3300, dpi: 300 },
];

const clampSize = (v: number) =>
  Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(v) || MIN_SIZE));
const clampDpi = (v: number) =>
  Math.min(MAX_DPI, Math.max(MIN_DPI, Math.round(v) || DEFAULT_DPI));

/** Physical size label for the given pixel dims at `dpi` (e.g. "6.83 × 5.12 in"). */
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
  const [width, setWidth] = createSignal(PRESETS[0].width);
  const [height, setHeight] = createSignal(PRESETS[0].height);
  const [dpi, setDpi] = createSignal(PRESETS[0].dpi);
  const [depth, setDepth] = createSignal<ColorDepth>(DEFAULT_COLOR_DEPTH);
  onMount(() => onCleanup(pushEscape(() => props.onClose())));

  const create = () => {
    props.onCreate({
      name: name().trim() || 'Untitled',
      width: clampSize(width()),
      height: clampSize(height()),
      dpi: clampDpi(dpi()),
      depth: depth(),
    });
  };

  const depthHint = () => DEPTHS.find((d) => d.value === depth())?.hint ?? '';

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="dialog" role="dialog" aria-label="New drawing">
        <h2 class="dialog__title">New drawing</h2>

        <label class="dialog__field">
          Name
          <input
            value={name()}
            onInput={(e) => setName(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
          />
        </label>

        <div class="dialog__field">
          Size
          <div class="dialog__presets">
            <For each={PRESETS}>
              {(p) => (
                <button
                  class="button"
                  classList={{
                    'is-active': width() === p.width && height() === p.height && dpi() === p.dpi,
                  }}
                  onClick={() => {
                    setWidth(p.width);
                    setHeight(p.height);
                    setDpi(p.dpi);
                  }}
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
              min={MIN_SIZE}
              max={MAX_SIZE}
              value={width()}
              onInput={(e) => setWidth(Number(e.currentTarget.value))}
            />
          </label>
          <label class="dialog__field">
            Height
            <input
              type="number"
              min={MIN_SIZE}
              max={MAX_SIZE}
              value={height()}
              onInput={(e) => setHeight(Number(e.currentTarget.value))}
            />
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

        <p class="dialog__hint">{physicalSize(clampSize(width()), clampSize(height()), clampDpi(dpi()))}</p>

        <label class="dialog__field">
          Color depth
          <select value={depth()} onChange={(e) => setDepth(e.currentTarget.value as ColorDepth)}>
            <For each={DEPTHS}>
              {(d) => <option value={d.value}>{d.label}</option>}
            </For>
          </select>
        </label>
        <p class="dialog__hint">{depthHint()}</p>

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
