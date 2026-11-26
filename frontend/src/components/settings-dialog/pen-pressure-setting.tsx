import { type Component, Show, createMemo, createSignal, onMount } from 'solid-js';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import {
  applyPenCurve,
  calibratePenCurve,
  DEFAULT_PEN_CURVE,
  MIN_CALIBRATION_SAMPLES,
  PEN_FULL_MIN,
} from '../../input/pen-pressure-curve';
import { resetPenPressure, setPenPressure, settingsState } from '../../state/settings-store';

// The exponent (1/3..3) is shown on a symmetric 0..100 "firmness" scale where
// 50 = linear — the same scale as a brush's own Pressure slider.
const gammaToFirm = (g: number) => Math.round(50 + (50 * Math.log(g)) / Math.log(3));
const firmToGamma = (f: number) => Math.pow(3, (f - 50) / 50);
const firmLabel = (g: number) => (g < 0.92 ? 'Soft' : g > 1.08 ? 'Firm' : 'Linear');

const GRAPH = 96; // px, square

/**
 * Settings ▸ Brush ▸ Pen pressure (round 40): the app-wide pen curve, a pad to
 * try it on, and a calibration that fits the curve to a few natural strokes.
 */
const PenPressureSetting: Component = () => {
  let pad!: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let last: { x: number; y: number; w: number } | null = null;
  let samples: number[] = [];
  let activePointer: number | null = null;

  const [live, setLive] = createSignal<{ raw: number; out: number } | null>(null);
  const [calibrating, setCalibrating] = createSignal(false);
  const [sampleCount, setSampleCount] = createSignal(0);
  const [hint, setHint] = createSignal('');

  const curve = () => settingsState.penPressure;
  const isDefault = () =>
    curve().gamma === DEFAULT_PEN_CURVE.gamma && curve().full === DEFAULT_PEN_CURVE.full;

  const graphPath = createMemo(() => {
    const c = { ...curve() };
    const pts: string[] = [];
    for (let i = 0; i <= 40; i++) {
      const raw = i / 40;
      const out = applyPenCurve(raw, c);
      pts.push(`${(raw * GRAPH).toFixed(1)},${((1 - out) * GRAPH).toFixed(1)}`);
    }
    return pts.join(' ');
  });

  onMount(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    pad.width = Math.max(1, Math.round((pad.clientWidth || 240) * dpr));
    pad.height = Math.max(1, Math.round((pad.clientHeight || GRAPH) * dpr));
    ctx = pad.getContext('2d');
    ctx?.scale(dpr, dpr);
  });

  const clearPad = () => {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pad.width, pad.height);
    ctx.restore();
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone; the stroke still draws while it stays on the pad */
    }
    activePointer = e.pointerId;
    last = null;
    if (calibrating() && e.pointerType !== 'pen') setHint('Calibration needs a pen; the mouse has no pressure.');
    onMove(e);
  };

  const onMove = (e: PointerEvent) => {
    const down = (e.buttons & 1) !== 0 || (e.pointerType === 'pen' && e.pressure > 0);
    if (!down || activePointer !== e.pointerId) return;
    const rect = pad.getBoundingClientRect();
    const c = { ...curve() };
    const inkColor = getComputedStyle(pad).color;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of evs.length > 0 ? evs : [e]) {
      // Mouse and touch draw at a fixed mid pressure here: this pad is for the pen.
      const raw = e.pointerType === 'pen' ? ev.pressure : 0.5;
      const out = e.pointerType === 'pen' ? applyPenCurve(raw, c) : 0.5;
      if (calibrating() && e.pointerType === 'pen' && raw > 0) {
        samples.push(raw);
      }
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      const w = 0.6 + out * 9;
      if (ctx) {
        ctx.strokeStyle = inkColor;
        ctx.lineCap = 'round';
        ctx.lineWidth = last ? (last.w + w) / 2 : w;
        ctx.beginPath();
        ctx.moveTo(last?.x ?? x, last?.y ?? y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      last = { x, y, w };
      setLive({ raw, out });
    }
    if (calibrating()) setSampleCount(samples.length);
  };

  const onUp = (e: PointerEvent) => {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    last = null;
  };

  const startCalibration = () => {
    samples = [];
    setSampleCount(0);
    setHint('');
    clearPad();
    setCalibrating(true);
  };

  const applyCalibration = () => {
    const fitted = calibratePenCurve(samples);
    if (!fitted) return;
    setPenPressure(fitted);
    setCalibrating(false);
    setHint(`Calibrated: full pressure at ${Math.round(fitted.full * 100)}%.`);
    clearPad();
  };

  const cancelCalibration = () => {
    setCalibrating(false);
    setHint('');
  };

  return (
    <div class="settings__row settings__row--stack">
      <span class="settings__label">
        Pen pressure
        <span class="settings__sublabel">
          How hard you press, for every brush. If you have to press hard to get a full
          line, lower Full pressure at, or press Calibrate and draw a few strokes at your
          normal pressure. Each brush’s own Pressure setting still applies on top.
        </span>
      </span>
      <div class="pen-pressure">
        <svg
          class="pen-pressure__graph"
          width={GRAPH}
          height={GRAPH}
          viewBox={`0 0 ${GRAPH} ${GRAPH}`}
          role="img"
          aria-label="Pen pressure curve: pen pressure across, brush pressure up"
        >
          <rect x="0" y="0" width={GRAPH} height={GRAPH} class="pen-pressure__frame" />
          <line x1="0" y1={GRAPH} x2={GRAPH} y2="0" class="pen-pressure__diag" />
          <polyline points={graphPath()} class="pen-pressure__curve" />
          <Show when={live()}>
            {(l) => (
              <circle
                cx={Math.min(1, l().raw) * GRAPH}
                cy={(1 - l().out) * GRAPH}
                r="3.5"
                class="pen-pressure__dot"
              />
            )}
          </Show>
        </svg>
        <div class="pen-pressure__side">
          <canvas
            ref={pad}
            class="pen-pressure__pad"
            classList={{ 'pen-pressure__pad--calibrating': calibrating() }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            aria-label="Pen pressure test pad"
          />
          <div class="pen-pressure__readout">
            <Show
              when={calibrating()}
              fallback={
                <span>
                  {live()
                    ? `Pen ${Math.round(live()!.raw * 100)}% → brush ${Math.round(live()!.out * 100)}%`
                    : 'Draw on the pad to try it.'}
                </span>
              }
            >
              <span>
                Draw a few strokes at your normal inking pressure ({Math.min(sampleCount(), MIN_CALIBRATION_SAMPLES)}/
                {MIN_CALIBRATION_SAMPLES})
              </span>
            </Show>
          </div>
        </div>
      </div>
      <div class="pen-pressure__controls">
        <label class="pen-pressure__slider">
          <span>Curve</span>
          <input
            type="range"
            min="0"
            max="100"
            value={gammaToFirm(curve().gamma)}
            onInput={(e) => setPenPressure({ gamma: firmToGamma(Number(e.currentTarget.value)) })}
            aria-label="Pen pressure curve, soft to firm"
          />
          <span class="pen-pressure__value">{firmLabel(curve().gamma)}</span>
        </label>
        <label class="pen-pressure__slider">
          <span>Full pressure at</span>
          <input
            type="range"
            min={Math.round(PEN_FULL_MIN * 100)}
            max="100"
            value={Math.round(curve().full * 100)}
            onInput={(e) => setPenPressure({ full: Number(e.currentTarget.value) / 100 })}
            aria-label="Pen pressure that counts as full pressure"
          />
          <span class="pen-pressure__value">{Math.round(curve().full * 100)}%</span>
        </label>
        <div class="pen-pressure__buttons">
          <Show
            when={calibrating()}
            fallback={
              <>
                <button class="settings__btn" onClick={startCalibration}>
                  Calibrate
                </button>
                <button class="settings__btn" onClick={clearPad}>
                  Clear pad
                </button>
              </>
            }
          >
            <button
              class="settings__btn"
              disabled={sampleCount() < MIN_CALIBRATION_SAMPLES}
              onClick={applyCalibration}
            >
              Apply
            </button>
            <button class="settings__btn" onClick={cancelCalibration}>
              Cancel
            </button>
          </Show>
          <button
            class="settings__reset"
            title="Reset to default"
            disabled={isDefault()}
            onClick={() => {
              resetPenPressure();
              setHint('');
            }}
            aria-label="Reset pen pressure"
          >
            <RotateCcw size={13} />
          </button>
        </div>
        <Show when={hint()}>
          <span class="settings__sublabel">{hint()}</span>
        </Show>
      </div>
    </div>
  );
};

export default PenPressureSetting;
