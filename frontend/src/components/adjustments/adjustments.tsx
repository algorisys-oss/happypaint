import { type Component, For, Match, Show, Switch, createEffect, createSignal, on, onCleanup, onMount } from 'solid-js';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import Pipette from 'lucide-solid/icons/pipette';
import type { AdjustmentKind } from '../../engine/adjustments/adjustment-renderer';
import type { CurvePoint } from '../../engine/brush/dynamics';
import CurveEditor from '../brush-panel/curve-editor';
import { type MenuSection, adjustmentSections } from './adjustment-menu';
import GradientStops, { gradientStopsOf } from './gradient-stops';
import BlurPins from './blur-pins';
import ColorSampleStack, { newColorSample } from './color-samples';
import CmykRanges from './cmyk-ranges';
import LutPicker from './lut-picker';
import { ADJUSTMENT_LAYERS, visibleFields } from '../properties-panel/adjustment-editor';
import type { ColorSample } from '../../engine/adjustments/selective-color';
import {
  ADJUSTMENT_LABELS,
  adjustmentsState,
  applyAdjustment,
  cancelAdjustment,
  setAdjustmentParam,
  setAdjustmentSampling,
  startAdjustment,
  applyAsSmartFilter,
  retargetAdjustment,
} from '../../state/adjustments-store';
import { isSmartFilterKind } from '../../engine/layer';
import { compositeToCanvas, createPathLayer, documentState } from '../../state/document-store';
import { focusLines, speedLines } from '../../engine/stroke/speed-lines';
import { brushState, effectiveBrush } from '../../state/brush-store';
import { snapshotBrush } from '../../engine/stroke/path-brush';
import { currentHex } from '../../state/color-store';
import { hexToRgb01 } from '../../engine/color/color';
import './adjustments.css';

/** Labelled slider + numeric stepper; an optional gradient track tints the bar. */
const rgbToHex = (c: [number, number, number]) =>
  '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');
const hexToRgb = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const Slider: Component<{
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  track?: string;
  onInput: (v: number) => void;
}> = (props) => {
  const set = (raw: string) => {
    const v = Number(raw);
    if (!Number.isNaN(v)) props.onInput(v);
  };
  return (
    <div class="adj-row">
      <span class="adj-row__label">{props.label}</span>
      <input
        type="range"
        class="adj-row__range"
        classList={{ 'has-track': !!props.track }}
        style={props.track ? { background: props.track } : undefined}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onInput={(e) => set(e.currentTarget.value)}
      />
      <input
        type="number"
        class="adj-row__num"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onInput={(e) => set(e.currentTarget.value)}
      />
    </div>
  );
};

// Krita's HSV/HSL adjustment "Type" options. UI only for now — every variant
// drives the same HSV math (the alternate colour models come later).
const HSV_TYPES = [
  'Hue/Saturation/Value',
  'Hue/Saturation/Lightness',
  'Hue/Saturation/Intensity',
  'Hue/Saturation/Luma',
  'Blue Chroma/Red Chroma/Luma',
];
const HUE_TRACK =
  'linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)';
const SAT_TRACK = 'linear-gradient(to right,#808080,#f00)';
const VAL_TRACK = 'linear-gradient(to right,#000,#fff)';

const HueSatPanel: Component = () => {
  const p = () => adjustmentsState.params;
  const [type, setType] = createSignal(HSV_TYPES[0]);
  const labels = () => type().split('/');

  return (
    <>
      <div class="adj-row adj-row--type">
        <span class="adj-row__label">Type</span>
        <select value={type()} onChange={(e) => setType(e.currentTarget.value)}>
          <For each={HSV_TYPES}>{(t) => <option value={t}>{t}</option>}</For>
        </select>
      </div>
      {/* A layer from before v0.241.12 keeps its old Brightness math, so the
          drawing looks as it did; one click moves it to the new one. */}
      <Show when={!p().hsMixLight}>
        <p class="adj-hint" data-testid="hs-legacy-lightness">
          This layer uses the older Brightness, which cannot lighten pure colours.{' '}
          <button class="button button--small" data-testid="hs-use-new-lightness" onClick={() => setAdjustmentParam({ hsMixLight: true })}>
            Use new Brightness
          </button>
        </p>
      </Show>
      <Slider
        label={labels()[0]}
        min={-180}
        max={180}
        value={Math.round(p().hue ?? 0)}
        track={HUE_TRACK}
        onInput={(v) => setAdjustmentParam({ hue: v })}
      />
      <Slider
        label={labels()[1]}
        min={-100}
        max={100}
        value={Math.round((p().saturation ?? 0) * 100)}
        track={SAT_TRACK}
        onInput={(v) => setAdjustmentParam({ saturation: v / 100 })}
      />
      <Slider
        label={labels()[2]}
        min={-100}
        max={100}
        value={Math.round((p().brightness ?? 0) * 100)}
        track={VAL_TRACK}
        onInput={(v) => setAdjustmentParam({ brightness: v / 100 })}
      />
    </>
  );
};


const toHex = (c?: [number, number, number]): string =>
  '#' +
  (c ?? [0, 0, 0])
    .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0'))
    .join('');
const fromHex = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const pctSlider = (label: string, get: () => number, set: (n: number) => void, track?: string) => (
  <Slider
    label={label}
    min={-100}
    max={100}
    value={Math.round(get() * 100)}
    track={track}
    onInput={(v) => set(v / 100)}
  />
);

/** A 0..1 value shown as 0..100. */
const unitSlider = (label: string, get: () => number, set: (n: number) => void) => (
  <Slider label={label} min={0} max={100} value={Math.round(get() * 100)} onInput={(v) => set(v / 100)} />
);

type Histo = { luma: number[]; r: number[]; g: number[]; b: number[] };

/** 256-bin histogram of the current composite (a tonal reference behind the
 *  Curves grid). Sampled once when the panel opens; on big docs we subsample. */
function computeHistogram(): Histo {
  const z = (): number[] => new Array(256).fill(0);
  const out: Histo = { luma: z(), r: z(), g: z(), b: z() };
  const canvas = compositeToCanvas();
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return out;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  const total = width * height;
  const stride = Math.max(1, Math.floor(total / 200000));
  for (let i = 0; i < total; i += stride) {
    const o = i * 4;
    if (data[o + 3] === 0) continue; // skip fully transparent
    const r = data[o], g = data[o + 1], b = data[o + 2];
    out.r[r]++;
    out.g[g]++;
    out.b[b]++;
    out.luma[(0.299 * r + 0.587 * g + 0.114 * b) | 0]++;
  }
  return out;
}

const CURVE_CHANNELS = [
  { key: 'rgb', param: 'curve', label: 'RGB', hist: 'luma', accent: undefined },
  { key: 'r', param: 'curveR', label: 'R', hist: 'r', accent: '#e5484d' },
  { key: 'g', param: 'curveG', label: 'G', hist: 'g', accent: '#46a758' },
  { key: 'b', param: 'curveB', label: 'B', hist: 'b', accent: '#3b82f6' },
] as const;

const LINEAR: CurvePoint[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }];

/** Curves editor with per-channel (RGB/R/G/B) tabs + a composite histogram. */
const CurvesPanel: Component = () => {
  const p = () => adjustmentsState.params;
  const [chan, setChan] = createSignal<(typeof CURVE_CHANNELS)[number]['key']>('rgb');
  const [hist] = createSignal(computeHistogram());
  const active = () => CURVE_CHANNELS.find((c) => c.key === chan())!;
  const points = () => (p() as Record<string, CurvePoint[] | undefined>)[active().param] ?? LINEAR;
  return (
    <div class="adj-curve">
      <div class="adj-curve__chans" role="group" aria-label="Curve channel">
        <For each={CURVE_CHANNELS}>
          {(c) => (
            <button
              type="button"
              class="adj-curve__chan"
              classList={{ 'is-active': chan() === c.key }}
              style={c.accent ? { color: c.accent } : undefined}
              onClick={() => setChan(c.key)}
            >
              {c.label}
            </button>
          )}
        </For>
      </div>
      <CurveEditor
        points={points()}
        mode={p().curveMode ?? 'smooth'}
        onChange={(pts: CurvePoint[]) => setAdjustmentParam({ [active().param]: pts })}
        onModeChange={(m) => setAdjustmentParam({ curveMode: m })}
        histogram={hist()[active().hist]}
        accent={active().accent}
      />
    </div>
  );
};

const Sliders: Component<{ kind: AdjustmentKind }> = (props) => {
  const p = () => adjustmentsState.params;
  // Centre of a radial / twirl / pinch / polar filter, as a % of the canvas.
  const centreSliders = () => (
    <>
      {unitSlider('Centre X', () => p().centerX ?? 0.5, (v) => setAdjustmentParam({ centerX: v }))}
      {unitSlider('Centre Y', () => p().centerY ?? 0.5, (v) => setAdjustmentParam({ centerY: v }))}
    </>
  );
  // Blur Gallery strength: the blur at its deepest, doc px.
  const blurSlider = () => (
    <Slider
      label="Blur"
      min={0}
      max={100}
      value={Math.round(p().radius ?? 20)}
      onInput={(v) => setAdjustmentParam({ radius: v })}
    />
  );
  // The gallery's Effects: bright spots in the blur bloom into lens discs.
  const bokehSliders = () => (
    <>
      {unitSlider('Light bokeh', () => p().bokeh ?? 0, (v) => setAdjustmentParam({ bokeh: v }))}
      {unitSlider('Bokeh range', () => p().bokehRange ?? 0.75, (v) => setAdjustmentParam({ bokehRange: v }))}
    </>
  );
  return (
    <Switch>
      <Match when={props.kind === 'brightness-contrast'}>
        {pctSlider('Brightness', () => p().brightness ?? 0, (v) => setAdjustmentParam({ brightness: v }))}
        {pctSlider('Contrast', () => p().contrast ?? 0, (v) => setAdjustmentParam({ contrast: v }))}
      </Match>

      <Match when={props.kind === 'hue-saturation'}>
        <HueSatPanel />
      </Match>

      <Match when={props.kind === 'invert'}>
        <p class="adj-hint">Inverts the colours. Apply or Cancel.</p>
      </Match>

      <Match when={props.kind === 'threshold'}>
        <Slider
          label="Level"
          min={0}
          max={100}
          value={Math.round((p().threshold ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ threshold: v / 100 })}
        />
      </Match>

      <Match when={props.kind === 'posterize'}>
        <Slider
          label="Levels"
          min={2}
          max={16}
          value={Math.round(p().levels ?? 4)}
          onInput={(v) => setAdjustmentParam({ levels: v })}
        />
      </Match>

      <Match when={props.kind === 'levels'}>
        <Slider
          label="In black"
          min={0}
          max={100}
          value={Math.round((p().inBlack ?? 0) * 100)}
          onInput={(v) => setAdjustmentParam({ inBlack: v / 100 })}
        />
        <Slider
          label="In white"
          min={0}
          max={100}
          value={Math.round((p().inWhite ?? 1) * 100)}
          onInput={(v) => setAdjustmentParam({ inWhite: v / 100 })}
        />
        <Slider
          label="Gamma"
          min={10}
          max={300}
          value={Math.round((p().gamma ?? 1) * 100)}
          onInput={(v) => setAdjustmentParam({ gamma: v / 100 })}
        />
        <Slider
          label="Out black"
          min={0}
          max={100}
          value={Math.round((p().outBlack ?? 0) * 100)}
          onInput={(v) => setAdjustmentParam({ outBlack: v / 100 })}
        />
        <Slider
          label="Out white"
          min={0}
          max={100}
          value={Math.round((p().outWhite ?? 1) * 100)}
          onInput={(v) => setAdjustmentParam({ outWhite: v / 100 })}
        />
      </Match>

      <Match when={props.kind === 'curves'}>
        <CurvesPanel />
      </Match>

      <Match when={props.kind === 'gradient-map'}>
        <GradientStops
          stops={gradientStopsOf(p())}
          onPreview={(stops) => setAdjustmentParam({ gradientStops: stops })}
          onCommit={(stops) => setAdjustmentParam({ gradientStops: stops })}
        />
      </Match>

      <Match when={props.kind === 'color-to-alpha'}>
        <div class="adj-row adj-row--color">
          <span class="adj-row__label">Color</span>
          <input
            type="color"
            value={toHex(p().target ?? [1, 1, 1])}
            onInput={(e) => setAdjustmentParam({ target: fromHex(e.currentTarget.value) })}
          />
          <button
            class="button button--icon adj-eyedropper"
            classList={{ 'is-active': adjustmentsState.sampling }}
            data-tip="Sample the colour to remove — click the canvas"
            aria-label="Sample colour from canvas"
            aria-pressed={adjustmentsState.sampling}
            onClick={() => setAdjustmentSampling(!adjustmentsState.sampling)}
          >
            <Pipette size={16} />
          </button>
        </div>
        <Slider
          label="Threshold"
          min={0}
          max={100}
          value={Math.round((p().threshold ?? 0) * 100)}
          onInput={(v) => setAdjustmentParam({ threshold: v / 100 })}
        />
      </Match>

      <Match when={props.kind === 'replace-color'}>
        <div class="adj-row adj-row--color">
          <span class="adj-row__label">From</span>
          <input
            type="color"
            value={toHex(p().target ?? [1, 1, 1])}
            onInput={(e) => setAdjustmentParam({ target: fromHex(e.currentTarget.value) })}
          />
          <button
            class="button button--icon adj-eyedropper"
            classList={{ 'is-active': adjustmentsState.sampling }}
            data-tip="Sample the colour to replace — click the canvas"
            aria-label="Sample colour from canvas"
            aria-pressed={adjustmentsState.sampling}
            onClick={() => setAdjustmentSampling(!adjustmentsState.sampling)}
          >
            <Pipette size={16} />
          </button>
        </div>
        <div class="adj-row adj-row--color">
          <span class="adj-row__label">To</span>
          <input
            type="color"
            value={toHex(p().replace ?? [0.2, 0.45, 1])}
            onInput={(e) => setAdjustmentParam({ replace: fromHex(e.currentTarget.value) })}
          />
        </div>
        <Slider
          label="Range"
          min={0}
          max={100}
          value={Math.round((p().threshold ?? 0.3) * 100)}
          onInput={(v) => setAdjustmentParam({ threshold: v / 100 })}
        />
      </Match>

      <Match when={props.kind === 'selective-color'}>
        <ColorSampleStack
          samples={p().colorSamples ?? [newColorSample(0)]}
          showRange={!!p().showRange}
          samplingSlot={adjustmentsState.samplingSlot}
          onSample={(i) => setAdjustmentSampling(i !== null, i)}
          onPreview={(samples: ColorSample[]) => setAdjustmentParam({ colorSamples: samples })}
          onCommit={(samples: ColorSample[]) => setAdjustmentParam({ colorSamples: samples })}
          onShowRange={(on) => setAdjustmentParam({ showRange: on })}
        />
      </Match>

      <Match when={props.kind === 'gaussian-blur'}>
        <Slider
          label="Radius"
          min={0}
          max={50}
          value={Math.round(p().radius ?? 0)}
          onInput={(v) => setAdjustmentParam({ radius: v })}
        />
      </Match>

      <Match when={props.kind === 'motion-blur'}>
        <Slider
          label="Angle"
          min={0}
          max={360}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        <Slider
          label="Distance"
          min={0}
          max={50}
          value={Math.round(p().distance ?? 0)}
          onInput={(v) => setAdjustmentParam({ distance: v })}
        />
      </Match>

      <Match when={props.kind === 'sharpen'}>
        {pctSlider('Amount', () => p().amount ?? 0, (v) => setAdjustmentParam({ amount: v }))}
      </Match>

      <Match when={props.kind === 'noise'}>
        {pctSlider('Amount', () => p().amount ?? 0, (v) => setAdjustmentParam({ amount: v }))}
        <label class="adj-check">
          <input
            type="checkbox"
            checked={p().mono ?? true}
            onChange={(e) => setAdjustmentParam({ mono: e.currentTarget.checked })}
          />
          Monochromatic
        </label>
      </Match>

      <Match when={props.kind === 'bloom'}>
        <Slider
          label="Threshold"
          min={0}
          max={100}
          value={Math.round((p().threshold ?? 0.6) * 100)}
          onInput={(v) => setAdjustmentParam({ threshold: v / 100 })}
        />
        <Slider
          label="Intensity"
          min={0}
          max={100}
          value={Math.round((p().amount ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ amount: v / 100 })}
        />
        <Slider
          label="Radius"
          min={1}
          max={50}
          value={Math.round(p().radius ?? 15)}
          onInput={(v) => setAdjustmentParam({ radius: v })}
        />
      </Match>

      <Match when={props.kind === 'chromatic-aberration'}>
        <Slider
          label="Amount"
          min={0}
          max={100}
          value={Math.round((p().amount ?? 0.3) * 100)}
          onInput={(v) => setAdjustmentParam({ amount: v / 100 })}
        />
      </Match>

      <Match when={props.kind === 'halftone'}>
        <Slider
          label="Cell size"
          min={2}
          max={40}
          value={Math.round(p().cellSize ?? 6)}
          onInput={(v) => setAdjustmentParam({ cellSize: v })}
        />
        <Slider
          label="Angle"
          min={0}
          max={360}
          value={Math.round(p().angle ?? 15)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        <label class="adj-check">
          <input
            type="checkbox"
            checked={!(p().mono ?? true)}
            onChange={(e) => setAdjustmentParam({ mono: !e.currentTarget.checked })}
          />
          Keep colour
        </label>
      </Match>

      <Match when={props.kind === 'glitch'}>
        <Slider
          label="Amount"
          min={0}
          max={100}
          value={Math.round((p().amount ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ amount: v / 100 })}
        />
        <div class="adj-row adj-row--type">
          <span class="adj-row__label">Direction</span>
          <select
            aria-label="Glitch direction"
            value={p().glitchDir ?? 'horizontal'}
            onChange={(e) => setAdjustmentParam({ glitchDir: e.currentTarget.value as 'horizontal' | 'vertical' })}
          >
            <option value="horizontal">Horizontal</option>
            <option value="vertical">Vertical</option>
          </select>
        </div>
        <Slider
          label="Bands"
          min={2}
          max={96}
          value={p().glitchBands ?? 24}
          onInput={(v) => setAdjustmentParam({ glitchBands: v })}
        />
        <Slider
          label="Colour split"
          min={0}
          max={100}
          value={Math.round((p().glitchSplit ?? (p().amount ?? 0.5) * 0.4) * 100)}
          onInput={(v) => setAdjustmentParam({ glitchSplit: v / 100 })}
        />
        <button class="button adj-reroll" aria-label="Shuffle glitch pattern"
          onClick={() => setAdjustmentParam({ genSeed: Math.floor(Math.random() * 98) + 1 })}>
          🎲 Shuffle
        </button>
        <p class="adj-hint">Amount tears more bands, further. Shuffle picks a different set of bands.</p>
      </Match>

      <Match when={props.kind === 'radial-blur'}>
        <div class="adj-row adj-row--type">
          <span class="adj-row__label">Mode</span>
          <select
            value={p().radialMode ?? 'zoom'}
            onChange={(e) => setAdjustmentParam({ radialMode: e.currentTarget.value as 'spin' | 'zoom' })}
          >
            <option value="zoom">Zoom</option>
            <option value="spin">Spin</option>
          </select>
        </div>
        {unitSlider('Amount', () => p().amount ?? 0.3, (v) => setAdjustmentParam({ amount: v }))}
        {centreSliders()}
        <p class="adj-hint">Click or drag on the canvas to move the centre.</p>
      </Match>

      <Match when={props.kind === 'twirl'}>
        <Slider
          label="Angle"
          min={-720}
          max={720}
          value={Math.round(p().angle ?? 90)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        <Slider
          label="Radius %"
          min={5}
          max={150}
          value={Math.round((p().extent ?? 0.8) * 100)}
          onInput={(v) => setAdjustmentParam({ extent: v / 100 })}
        />
        {centreSliders()}
        <p class="adj-hint">Drag on the canvas: the centre, or the handle on the ring for the radius.</p>
      </Match>

      <Match when={props.kind === 'pinch'}>
        {pctSlider('Amount', () => p().amount ?? 0.5, (v) => setAdjustmentParam({ amount: v }))}
        <Slider
          label="Radius %"
          min={5}
          max={150}
          value={Math.round((p().extent ?? 0.8) * 100)}
          onInput={(v) => setAdjustmentParam({ extent: v / 100 })}
        />
        {centreSliders()}
        <p class="adj-hint">
          Positive pinches in; negative bulges out, like Spherize. Drag the centre or the ring on the canvas.
        </p>
      </Match>

      <Match when={props.kind === 'ripple'}>
        <Slider
          label="Height"
          min={0}
          max={100}
          value={Math.round(p().amplitude ?? 8)}
          onInput={(v) => setAdjustmentParam({ amplitude: v })}
        />
        <Slider
          label="Wavelength"
          min={4}
          max={400}
          value={Math.round(p().wavelength ?? 60)}
          onInput={(v) => setAdjustmentParam({ wavelength: v })}
        />
        <Slider
          label="Angle"
          min={0}
          max={360}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
      </Match>

      <Match when={props.kind === 'polar-coordinates'}>
        <div class="adj-row adj-row--type">
          <span class="adj-row__label">Direction</span>
          <select
            value={p().polarMode ?? 'to-polar'}
            onChange={(e) => setAdjustmentParam({ polarMode: e.currentTarget.value as 'to-polar' | 'to-rect' })}
          >
            <option value="to-polar">Rectangular to polar</option>
            <option value="to-rect">Polar to rectangular</option>
          </select>
        </div>
        {centreSliders()}
        <p class="adj-hint">Click or drag on the canvas to move the centre.</p>
      </Match>

      <Match when={props.kind === 'mosaic' || props.kind === 'crystallize'}>
        <Slider
          label="Cell size"
          min={2}
          max={200}
          value={Math.round(p().cellSize ?? 16)}
          onInput={(v) => setAdjustmentParam({ cellSize: v })}
        />
      </Match>

      <Match when={props.kind === 'emboss'}>
        <Slider
          label="Light angle"
          min={0}
          max={360}
          value={Math.round(p().angle ?? 135)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        <Slider
          label="Height"
          min={1}
          max={20}
          value={Math.round(p().distance ?? 3)}
          onInput={(v) => setAdjustmentParam({ distance: v })}
        />
        {unitSlider('Amount', () => p().amount ?? 0.5, (v) => setAdjustmentParam({ amount: v }))}
        <label class="adj-check">
          <input
            type="checkbox"
            checked={!(p().mono ?? true)}
            onChange={(e) => setAdjustmentParam({ mono: !e.currentTarget.checked })}
          />
          Keep colour
        </label>
      </Match>

      <Match when={props.kind === 'oil-paint'}>
        <Slider
          label="Brush size"
          min={1}
          max={40}
          value={Math.round(p().radius ?? 8)}
          onInput={(v) => setAdjustmentParam({ radius: v })}
        />
        {unitSlider('Sharpness', () => p().amount ?? 0.5, (v) => setAdjustmentParam({ amount: v }))}
      </Match>

      <Match when={props.kind === 'wind'}>
        <Slider
          label="Direction"
          min={0}
          max={360}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        <Slider
          label="Length"
          min={0}
          max={200}
          value={Math.round(p().distance ?? 40)}
          onInput={(v) => setAdjustmentParam({ distance: v })}
        />
        {unitSlider('Amount', () => p().amount ?? 0.6, (v) => setAdjustmentParam({ amount: v }))}
      </Match>

      <Match when={props.kind === 'tilt-shift'}>
        {blurSlider()}
        <Slider
          label="Focus %"
          min={0}
          max={50}
          value={Math.round((p().focusSize ?? 0.1) * 100)}
          onInput={(v) => setAdjustmentParam({ focusSize: v / 100 })}
        />
        <Slider
          label="Transition %"
          min={0}
          max={100}
          value={Math.round((p().falloffSize ?? 0.2) * 100)}
          onInput={(v) => setAdjustmentParam({ falloffSize: v / 100 })}
        />
        <Slider
          label="Angle"
          min={-180}
          max={180}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        {centreSliders()}
        {bokehSliders()}
        <p class="adj-hint">
          Drag the lines on the canvas: solid = sharp, dashed = fully blurred. The end handle turns the band.
        </p>
      </Match>

      <Match when={props.kind === 'iris-blur'}>
        {blurSlider()}
        <Slider
          label="Size %"
          min={5}
          max={150}
          value={Math.round((p().extent ?? 0.6) * 100)}
          onInput={(v) => setAdjustmentParam({ extent: v / 100 })}
        />
        <Slider
          label="Roundness %"
          min={5}
          max={300}
          value={Math.round((p().aspect ?? 0.7) * 100)}
          onInput={(v) => setAdjustmentParam({ aspect: v / 100 })}
        />
        <Slider
          label="Sharp core %"
          min={0}
          max={95}
          value={Math.round((p().focus ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ focus: v / 100 })}
        />
        <Slider
          label="Angle"
          min={-180}
          max={180}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        {centreSliders()}
        {bokehSliders()}
        <p class="adj-hint">
          Drag on the canvas: the outer handles size and turn the ellipse, the inner one sets the sharp core.
        </p>
      </Match>

      <Match when={props.kind === 'spin-blur'}>
        <Slider
          label="Spin"
          min={0}
          max={360}
          value={Math.round(p().spin ?? 30)}
          onInput={(v) => setAdjustmentParam({ spin: v })}
        />
        <Slider
          label="Size %"
          min={5}
          max={150}
          value={Math.round((p().extent ?? 0.4) * 100)}
          onInput={(v) => setAdjustmentParam({ extent: v / 100 })}
        />
        <Slider
          label="Roundness %"
          min={5}
          max={300}
          value={Math.round((p().aspect ?? 1) * 100)}
          onInput={(v) => setAdjustmentParam({ aspect: v / 100 })}
        />
        <Slider
          label="Feather from %"
          min={0}
          max={95}
          value={Math.round((p().focus ?? 0.8) * 100)}
          onInput={(v) => setAdjustmentParam({ focus: v / 100 })}
        />
        <Slider
          label="Angle"
          min={-180}
          max={180}
          value={Math.round(p().angle ?? 0)}
          onInput={(v) => setAdjustmentParam({ angle: v })}
        />
        {centreSliders()}
        <p class="adj-hint">
          Fit the ellipse to a wheel or fan on the canvas: the outer handles size and turn it, the inner one sets
          where the spin starts to fade.
        </p>
      </Match>

      <Match when={props.kind === 'field-blur'}>
        <BlurPins
          pins={p().pins ?? []}
          onPreview={(pins) => setAdjustmentParam({ pins })}
          onCommit={(pins) => setAdjustmentParam({ pins })}
        />
        {bokehSliders()}
        <p class="adj-hint">
          Click the canvas to add a pin (up to 8), drag a pin to move it, Alt-click one to remove it. Blur blends
          smoothly between pins.
        </p>
      </Match>

      <Match when={props.kind === 'light-rays'}>
        {unitSlider('Threshold', () => p().threshold ?? 0.6, (v) => setAdjustmentParam({ threshold: v }))}
        {unitSlider('Intensity', () => p().amount ?? 0.6, (v) => setAdjustmentParam({ amount: v }))}
        {unitSlider('Length', () => p().extent ?? 0.5, (v) => setAdjustmentParam({ extent: v }))}
        <div class="adj-row adj-row--color">
          <span class="adj-row__label">Colour</span>
          <input
            type="color"
            aria-label="Light colour"
            value={toHex(p().tint ?? [1, 0.96, 0.88])}
            onInput={(e) => setAdjustmentParam({ tint: fromHex(e.currentTarget.value) })}
          />
        </div>
        {centreSliders()}
        <p class="adj-hint">
          Click or drag on the canvas to place the light. Bright areas cast rays away from it.
        </p>
      </Match>

      <Match when={props.kind === 'lens-flare'}>
        {unitSlider('Brightness', () => p().amount ?? 0.8, (v) => setAdjustmentParam({ amount: v }))}
        <Slider
          label="Size %"
          min={5}
          max={150}
          value={Math.round((p().extent ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ extent: v / 100 })}
        />
        <div class="adj-row adj-row--color">
          <span class="adj-row__label">Colour</span>
          <input
            type="color"
            aria-label="Flare colour"
            value={toHex(p().tint ?? [1, 0.9, 0.75])}
            onInput={(e) => setAdjustmentParam({ tint: fromHex(e.currentTarget.value) })}
          />
        </div>
        <label class="adj-check">
          <input
            type="checkbox"
            checked={p().flareStreak ?? true}
            onChange={(e) => setAdjustmentParam({ flareStreak: e.currentTarget.checked })}
          />
          Anamorphic streak
        </label>
        {centreSliders()}
        <p class="adj-hint">
          Click or drag on the canvas to place the light. The flare goes on a new Screen layer.
        </p>
      </Match>

      <Match when={props.kind === 'line-art'}>
        <div class="adj-row adj-row--type">
          <span class="adj-row__label">Method</span>
          <select
            value={p().lineMode ?? 'sobel'}
            onChange={(e) => {
              // Re-seed mode-appropriate defaults so each method starts well tuned
              // (the shared sliders mean different things in Sobel vs XDoG).
              const mode = e.currentTarget.value as 'sobel' | 'xdog';
              setAdjustmentParam(
                mode === 'xdog'
                  ? { lineMode: 'xdog', threshold: 0.5, amount: 0.5, radius: 3 }
                  : { lineMode: 'sobel', threshold: 0.12, amount: 0.5, radius: 1 },
              );
            }}
          >
            <option value="sobel">Edges (Sobel)</option>
            <option value="xdog">Ink (XDoG)</option>
          </select>
        </div>
        <Slider
          label="Threshold"
          min={0}
          max={100}
          value={Math.round((p().threshold ?? 0.12) * 100)}
          onInput={(v) => setAdjustmentParam({ threshold: v / 100 })}
        />
        <Slider
          label="Strength"
          min={0}
          max={100}
          value={Math.round((p().amount ?? 0.5) * 100)}
          onInput={(v) => setAdjustmentParam({ amount: v / 100 })}
        />
        <Slider
          label="Thickness"
          min={1}
          max={6}
          value={Math.round(p().radius ?? 1)}
          onInput={(v) => setAdjustmentParam({ radius: v })}
        />
        <label class="adj-check">
          <input
            type="checkbox"
            checked={p().mono ?? false}
            onChange={(e) => setAdjustmentParam({ mono: e.currentTarget.checked })}
          />
          White lines (for dark backgrounds)
        </label>
      </Match>

      <Match when={props.kind === 'clouds' || props.kind === 'fog' || props.kind === 'smoke' || props.kind === 'nebula' || props.kind === 'starfield'}>
        <Slider label="Scale" min={20} max={600} value={Math.round(p().genScale ?? 220)}
          onInput={(v) => setAdjustmentParam({ genScale: v })} />
        <Slider label="Detail" min={1} max={8} value={Math.round(p().genDetail ?? 5)}
          onInput={(v) => setAdjustmentParam({ genDetail: v })} />
        {pctSlider('Density', () => p().genDensity ?? 0.5, (v) => setAdjustmentParam({ genDensity: v }))}
        {pctSlider('Softness', () => p().genSoftness ?? 0.5, (v) => setAdjustmentParam({ genSoftness: v }))}
        {pctSlider('Swirl', () => p().genWarp ?? 0.25, (v) => setAdjustmentParam({ genWarp: v }))}
        <div class="adj-row">
          <span class="adj-row__label">Colours</span>
          <input type="color" aria-label="Cloud colour low"
            value={rgbToHex(p().genColorA ?? [1, 1, 1])}
            onInput={(e) => setAdjustmentParam({ genColorA: hexToRgb(e.currentTarget.value) })} />
          <input type="color" aria-label="Cloud colour high"
            value={rgbToHex(p().genColorB ?? [1, 1, 1])}
            onInput={(e) => setAdjustmentParam({ genColorB: hexToRgb(e.currentTarget.value) })} />
        </div>
        <button class="button adj-reroll" aria-label="Re-roll clouds"
          onClick={() => setAdjustmentParam({ genSeed: Math.floor(Math.random() * 100000) + 1 })}>
          🎲 Re-roll
        </button>
        <p class="adj-hint">Generates onto a new layer — fills the selection, or the whole canvas. Re-roll for a new pattern.</p>
      </Match>

      <Match when={props.kind === 'lightning'}>
        {pctSlider('Start X', () => p().lgtStartX ?? 0.5, (v) => setAdjustmentParam({ lgtStartX: v }))}
        {pctSlider('End X', () => p().lgtEndX ?? 0.5, (v) => setAdjustmentParam({ lgtEndX: v }))}
        {pctSlider('Jaggedness', () => p().lgtJag ?? 0.5, (v) => setAdjustmentParam({ lgtJag: v }))}
        {pctSlider('Branches', () => p().lgtBranch ?? 0.5, (v) => setAdjustmentParam({ lgtBranch: v }))}
        {pctSlider('Glow', () => p().lgtGlow ?? 0.5, (v) => setAdjustmentParam({ lgtGlow: v }))}
        <Slider label="Width" min={1} max={12} value={Math.round(p().lgtWidth ?? 3)}
          onInput={(v) => setAdjustmentParam({ lgtWidth: v })} />
        <div class="adj-row">
          <span class="adj-row__label">Colour</span>
          <input type="color" aria-label="Bolt colour"
            value={rgbToHex(p().genColorB ?? [0.7, 0.85, 1])}
            onInput={(e) => setAdjustmentParam({ genColorB: hexToRgb(e.currentTarget.value) })} />
        </div>
        <button class="button adj-reroll" aria-label="Re-roll lightning"
          onClick={() => setAdjustmentParam({ genSeed: Math.floor(Math.random() * 100000) + 1 })}>
          🎲 Re-roll
        </button>
        <p class="adj-hint">A branching bolt from top to bottom, onto a new layer. Re-roll for a new shape.</p>
      </Match>

      <Match when={props.kind === 'color-lookup'}>
        <LutPicker value={() => adjustmentsState.params.lut} onLoad={(lut) => setAdjustmentParam({ lut })} />
        <p class="adj-hint">Recolours through a 3D colour table (a film look, a grade from your editor) — .cube or .3dl.</p>
      </Match>

      <Match when={props.kind === 'cmyk-selective-color'}>
        <CmykRanges value={() => adjustmentsState.params.scCmyk} onInput={(v) => setAdjustmentParam({ scCmyk: v })} />
        <FieldsPanel kind="cmyk-selective-color" />
      </Match>

      {/* Kinds whose controls are just their adjustment-layer fields. */}
      <Match when={FIELD_KINDS.has(props.kind)}>
        <FieldsPanel kind={props.kind} />
      </Match>
    </Switch>
  );
};

/** Kinds the session panel draws from their adjustment-layer field list. */
const FIELD_KINDS = new Set<AdjustmentKind>([
  'exposure', 'vibrance', 'photo-filter', 'channel-mixer', 'black-white', 'color-balance',
]);

/** An adjustment's controls from its ADJUSTMENT_LAYERS fields (one definition
 *  for the live panel and the adjustment layer's Properties). */
const FieldsPanel: Component<{ kind: AdjustmentKind }> = (props) => {
  const p = () => adjustmentsState.params;
  const fields = () => ADJUSTMENT_LAYERS.find((s) => s.kind === props.kind)?.fields ?? [];
  return (
    <For each={visibleFields(fields(), p())}>
      {(f) => {
        if (f.type === 'color') {
          return (
            <div class="adj-row">
              <span class="adj-row__label">{f.label}</span>
              <input
                type="color"
                aria-label={f.label}
                value={rgbToHex((p()[f.key] as [number, number, number] | undefined) ?? [0, 0, 0])}
                onInput={(e) => setAdjustmentParam({ [f.key]: hexToRgb(e.currentTarget.value) })}
              />
            </div>
          );
        }
        if (f.type === 'check') {
          return (
            <label class="adj-row">
              <input type="checkbox" checked={!!p()[f.key]} onChange={(e) => setAdjustmentParam({ [f.key]: e.currentTarget.checked })} />
              <span class="adj-row__label">{f.label}</span>
            </label>
          );
        }
        if (f.type === 'select') {
          return (
            <label class="adj-row adj-row--type">
              <span class="adj-row__label">{f.label}</span>
              <select
                value={String(p()[f.key] ?? f.options[0].value)}
                onChange={(e) => setAdjustmentParam({ [f.key]: e.currentTarget.value })}
              >
                <For each={f.options}>{(o) => <option value={o.value}>{o.label}</option>}</For>
              </select>
            </label>
          );
        }
        if (f.type === 'heading') return <div class="adj-heading">{f.label}</div>;
        const raw = () => ((p()[f.key] as number | undefined) ?? 0) / f.scale;
        return f.display === 'value' ? (
          <Slider
            label={f.label}
            min={f.min * f.scale}
            max={f.max * f.scale}
            step={f.scale}
            value={+(Math.round(raw()) * f.scale).toFixed(4)}
            onInput={(v) => setAdjustmentParam({ [f.key]: v })}
          />
        ) : (
          <Slider
            label={f.label}
            min={f.min}
            max={f.max}
            value={Math.round(raw())}
            track={f.track}
            onInput={(v) => setAdjustmentParam({ [f.key]: v * f.scale })}
          />
        );
      }}
    </For>
  );
};

const EFFECT_LINES = [
  { kind: 'focus' as const, label: 'Focus Lines' },
  { kind: 'speed' as const, label: 'Speed Lines' },
];

/**
 * Build a fan of effect lines and commit it as a path layer, using the current
 * brush and colour exactly as the Pen tool does when it commits a path — so the
 * lines are stroked through the real nib rather than as flat vectors.
 *
 * Defaults are chosen to be immediately useful and then adjusted by eye: a
 * burst centred on the page, or a horizontal sweep across it. The result is an
 * ordinary path layer, so it can be moved, transformed and handle-edited after.
 */
function makeEffectLines(kind: 'focus' | 'speed'): void {
  const w = documentState.docWidth;
  const h = documentState.docHeight;
  if (!(w > 0) || !(h > 0)) return;
  const eb = effectiveBrush();
  const rgb = hexToRgb01(currentHex());
  // A copy of the brush, so the lines redraw with it (R5, path-brush.ts).
  const stroke = { brushId: brushState.presetId, size: eb.size, color: rgb, opacity: 1, brush: snapshotBrush(eb) };
  const seed = (Math.random() * 0xffffffff) >>> 0;
  const subpaths =
    kind === 'focus'
      ? focusLines({
          center: { x: w / 2, y: h / 2 },
          count: 90,
          // Leave the middle third clear — that gap is what makes the subject
          // readable inside a burst.
          innerRadius: Math.min(w, h) * 0.18,
          outerRadius: Math.hypot(w, h) / 2,
          jitter: 0.35,
          angleJitter: 0.7,
          seed,
        })
      : speedLines({ angle: 0, count: 60, width: w, height: h, jitter: 0.35, spacingJitter: 0.6, seed });
  if (subpaths.length > 0) createPathLayer({ subpaths, stroke });
}

/**
 * The menu bar's Adjust menu: every adjustment by category, plus Effect lines.
 * `onClose` closes the host menu after a pick.
 *
 * Manga effect lines (docs/manga-spec.md P4) sit beside the generators —
 * "generates onto a new layer" — but they are vector PATHS, not an adjustment
 * kind, so they get their own category and go straight to createPathLayer.
 * Being paths is the point: they stroke through the real brush engine (so a
 * burst inherits the G-pen's taper) and stay editable with the Pen tool.
 */
export function adjustMenuSections(onClose: () => void): MenuSection[] {
  return [
    ...adjustmentSections((kind) => {
      onClose();
      startAdjustment(kind);
    }, onClose),
    {
      title: 'Effect lines',
      items: EFFECT_LINES.map((fx) => ({
        id: `fx:${fx.kind}`,
        label: fx.label,
        run: () => {
          onClose();
          makeEffectLines(fx.kind);
        },
      })),
    },
  ];
}

/** The open adjustment session's panel (Cancel / Smart filter / Apply). The
 *  menu that starts a session lives in the menu bar (`adjustMenuSections`). */
const Adjustments: Component = () => {
  // Draggable panel position (null = default centred-bottom). Kept across
  // sessions while the app is open.
  const [panelPos, setPanelPos] = createSignal<{ x: number; y: number } | null>(null);
  let panelEl: HTMLDivElement | undefined;
  let dragOff = { x: 0, y: 0 };
  let dragging = false;

  // Pointer capture on the handle keeps every move/up coming to it even when the
  // finger/cursor leaves the small title — reliable on touch (iPad) too.
  const onTitleDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('input,select,button')) return;
    e.preventDefault();
    const r = panelEl!.getBoundingClientRect();
    dragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
    setPanelPos({ x: r.left, y: r.top }); // pin current spot, then follow
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onTitleMove = (e: PointerEvent) => {
    if (!dragging) return;
    const w = panelEl?.offsetWidth ?? 0;
    const h = panelEl?.offsetHeight ?? 0;
    setPanelPos({
      x: Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX - dragOff.x)),
      y: Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY - dragOff.y)),
    });
  };
  const onTitleUp = (e: PointerEvent) => {
    dragging = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
  };

  // While a session is open, Enter applies and Esc cancels.
  const onKey = (e: KeyboardEvent) => {
    if (!adjustmentsState.activeKind) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopImmediatePropagation();
      applyAdjustment();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancelAdjustment();
    }
  };
  onMount(() => window.addEventListener('keydown', onKey, true));
  onCleanup(() => window.removeEventListener('keydown', onKey, true));

  // Selecting another layer moves an open adjustment to it (round 43).
  createEffect(
    on(
      () => documentState.activeLayerId,
      (id, prev) => {
        if (prev !== undefined && id !== prev) retargetAdjustment();
      },
      { defer: true },
    ),
  );

  return (
    <>
      <Show when={adjustmentsState.activeKind}>
        {(kind) => (
          <div
            ref={panelEl}
            class="adj-panel"
            classList={{ 'adj-panel--moved': !!panelPos() }}
            style={
              panelPos()
                ? { left: `${panelPos()!.x}px`, top: `${panelPos()!.y}px` }
                : undefined
            }
            role="dialog"
            aria-label={ADJUSTMENT_LABELS[kind()]}
          >
            <div
              class="adj-panel__title"
              onPointerDown={onTitleDown}
              onPointerMove={onTitleMove}
              onPointerUp={onTitleUp}
              onPointerCancel={onTitleUp}
            >
              <GripHorizontal size={15} class="adj-panel__grip" />
              {adjustmentsState.smart ? `Smart filter · ${ADJUSTMENT_LABELS[kind()]}` : ADJUSTMENT_LABELS[kind()]}
            </div>
            <Sliders kind={kind()} />
            <div class="adj-panel__actions">
              <button class="button button--ghost" onClick={() => cancelAdjustment()}>
                Cancel
              </button>
              {/* Keep it live instead of baking it (round 21). */}
              <Show when={!adjustmentsState.smart && isSmartFilterKind(kind())}>
                <button
                  class="button"
                  data-tip="Keep this as a smart filter: it stays editable in the Layers panel and the layer’s pixels are left untouched"
                  onClick={() => applyAsSmartFilter()}
                >
                  Smart Filter
                </button>
              </Show>
              <button class="button button--primary" onClick={() => applyAdjustment()}>
                Apply
              </button>
            </div>
          </div>
        )}
      </Show>
    </>
  );
};

export default Adjustments;
