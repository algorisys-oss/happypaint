import { type Component, createEffect, createSignal, on, onCleanup, Show } from 'solid-js';
import { TRACE_DEFAULTS, type TraceOptions } from '../../engine/vector/image-trace';
import { traceSubpaths } from '../../engine/vector/vector-paths';
import type { PathSpec } from '../../engine/stroke/bezier-path';
import {
  closeImageTrace,
  commitImageTrace,
  imageTraceSession,
  loadTraceOptions,
  PREVIEW_MAX_PIXELS,
  runTrace,
  saveTraceOptions,
  type TraceSession,
} from '../../state/image-trace-action';
import { pushEscape } from '../../utils/escape-stack';
import './image-trace-dialog.css';

/**
 * Image Trace (v0.249.0; Illustrator's Image Trace, Inkscape's Trace Bitmap):
 * the settings, a live preview of the shapes (traced small, in a worker),
 * and Trace, which traces at full size onto a new vector layer.
 */
export const ImageTraceDialog: Component = () => (
  <Show when={imageTraceSession()}>{(s) => <Body session={s()} />}</Show>
);

const PREVIEW_SIDE = 360;

const Body: Component<{ session: TraceSession }> = (props) => {
  const [opts, setOpts] = createSignal<TraceOptions>(loadTraceOptions());
  const [specs, setSpecs] = createSignal<PathSpec[]>([]);
  const [stats, setStats] = createSignal<{ shapes: number; anchors: number } | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [tracing, setTracing] = createSignal(false);
  const [showOriginal, setShowOriginal] = createSignal(false);
  let canvas!: HTMLCanvasElement;
  const k = Math.min(PREVIEW_SIDE / props.session.w, PREVIEW_SIDE / props.session.h);
  const cw = Math.max(1, Math.round(props.session.w * k));
  const ch = Math.max(1, Math.round(props.session.h * k));

  const set = <K extends keyof TraceOptions>(key: K, v: TraceOptions[K]) => setOpts({ ...opts(), [key]: v });
  const close = () => {
    saveTraceOptions(opts());
    closeImageTrace();
  };
  onCleanup(pushEscape(() => !tracing() && close()));

  // Preview: newest settings win; at most one trace in flight.
  let pending = false;
  let timer = 0;
  const preview = async () => {
    if (busy()) {
      pending = true;
      return;
    }
    setBusy(true);
    const r = await runTrace(opts(), PREVIEW_MAX_PIXELS);
    setBusy(false);
    if (!('error' in r)) {
      setSpecs(r.specs);
      setStats({ shapes: r.specs.length, anchors: r.anchors });
    }
    if (pending) {
      pending = false;
      void preview();
    }
  };
  createEffect(
    on(opts, () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void preview(), 80);
    }),
  );
  onCleanup(() => clearTimeout(timer));

  createEffect(() => {
    const list = specs();
    const orig = showOriginal();
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (orig && props.session.original) {
      ctx.drawImage(props.session.original, 0, 0, cw, ch);
      return;
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const css = (c: readonly number[]) => `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
    for (const s of list) {
      const p = new Path2D();
      traceSubpaths(p, s.subpaths);
      if (s.fill) {
        ctx.fillStyle = css(s.fill.color);
        ctx.fill(p, s.fillRule === 'nonzero' ? 'nonzero' : 'evenodd');
      }
      // Centre-line strokes (v0.252.13); the preview draws them even width.
      if (s.stroke) {
        ctx.strokeStyle = css(s.stroke.color);
        ctx.lineWidth = s.stroke.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(p);
      }
    }
  });

  const trace = async () => {
    setTracing(true);
    const ok = await commitImageTrace(opts());
    if (!ok) setTracing(false);
  };

  const range = (
    key: 'colours' | 'threshold' | 'tolerance' | 'corner' | 'noise',
    label: string,
    min: number,
    max: number,
    step: number,
    tip: string,
    fmt: (v: number) => string = String,
  ) => (
    <label class="trace__slider" data-tip={tip}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={opts()[key]}
        data-testid={`trace-${key}`}
        onInput={(e) => set(key, Number(e.currentTarget.value))}
      />
      <output>{fmt(opts()[key])}</output>
    </label>
  );

  return (
    <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !tracing() && close()}>
      <div class="dialog trace" role="dialog" aria-label="Image Trace" data-testid="trace-dialog">
        <h2 class="dialog__title">Image Trace</h2>
        <p class="dialog__hint">
          “{props.session.name}” becomes {opts().mode === 'centerline' ? 'strokes' : 'filled shapes'} on a new vector layer above it. The layer itself is not changed.
        </p>
        <div class="trace__preview" style={{ width: `${cw}px`, height: `${ch}px` }}>
          <canvas ref={canvas} width={cw} height={ch} data-testid="trace-preview" />
        </div>
        <div class="trace__status" data-testid="trace-stats">
          {tracing() ? 'Tracing…' : busy() && !stats() ? 'Previewing…' : stats() ? `${stats()!.shapes} ${opts().mode === 'centerline' ? 'line' : 'shape'}${stats()!.shapes === 1 ? '' : 's'} · ${stats()!.anchors} points` : ''}
          <label class="trace__check">
            <input type="checkbox" checked={showOriginal()} data-testid="trace-original" onChange={(e) => setShowOriginal(e.currentTarget.checked)} />
            Show original
          </label>
        </div>
        <label class="trace__row">
          <span>Mode</span>
          <select
            class="brush-panel__select"
            data-testid="trace-mode"
            value={opts().mode}
            onChange={(e) => {
              const v = e.currentTarget.value;
              set('mode', v === 'bw' || v === 'centerline' ? v : 'colour');
            }}
          >
            <option value="colour">Colour</option>
            <option value="bw">Black and white</option>
            <option value="centerline">Centre line (ink lines to strokes)</option>
          </select>
        </label>
        <Show when={opts().mode === 'centerline'}>
          <p class="trace__hint" data-testid="trace-centerline-hint">
            Each inked line becomes one stroke along its middle, as wide as the ink, tapering where the ink tapers. Best on line art.
          </p>
        </Show>
        <Show
          when={opts().mode === 'colour'}
          fallback={range('threshold', 'Threshold', 1, 254, 1, opts().mode === 'centerline' ? 'Pixels darker than this are ink' : 'Pixels darker than this become black shapes')}
        >
          {range('colours', 'Colours', 2, 16, 1, 'How many colours the picture is reduced to: one shape each')}
          <label class="trace__check trace__row">
            <input type="checkbox" checked={opts().ignoreWhite} data-testid="trace-ignore-white" onChange={(e) => set('ignoreWhite', e.currentTarget.checked)} />
            Ignore white (leave the paper empty)
          </label>
        </Show>
        {range('tolerance', 'Fit', 0.25, 4, 0.25, 'How far a curve may stray from the pixels, in px: higher is smoother, with fewer points', (v) => `${v} px`)}
        {range('corner', 'Corners', 20, 150, 5, 'Turns sharper than this angle stay corners: lower keeps more corners', (v) => `${v}°`)}
        {range('noise', 'Noise', 0, 400, 1, 'Specks and holes smaller than this area (px²) are left out', (v) => `${v} px²`)}
        <div class="dialog__actions">
          <button class="button" data-testid="trace-reset" disabled={tracing()} onClick={() => setOpts({ ...TRACE_DEFAULTS })}>
            Reset
          </button>
          <button class="button" data-testid="trace-cancel" disabled={tracing()} onClick={close}>
            Cancel
          </button>
          <button class="button button--primary" data-testid="trace-ok" disabled={tracing()} onClick={() => void trace()}>
            Trace
          </button>
        </div>
      </div>
    </div>
  );
};
