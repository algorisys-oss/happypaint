import type { Component } from 'solid-js';
import { createSignal, For, Show } from 'solid-js';
import type { CurveInterp, CurvePoint } from '../../engine/brush/dynamics';
import { evalCurve } from '../../engine/brush/dynamics';

/**
 * CurveEditor — a small draggable response-curve widget (Krita-style). Drag
 * control points; click an empty spot to add one; double-click a middle point
 * to remove it. Endpoints keep x at 0 and 1; y is free 0..1.
 *
 * The displayed line is the actual evaluated curve: in `smooth` mode we sample
 * the engine's monotone-cubic `evalCurve` so the picture is exactly what gets
 * painted; `linear` joins the points directly. A small toggle switches modes.
 */

const W = 204;
const H = 104;
const PAD = 7;
const SAMPLES = 56; // smooth-mode path resolution
const px = (x: number) => PAD + x * (W - 2 * PAD);
const py = (y: number) => PAD + (1 - y) * (H - 2 * PAD);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

const CurveEditor: Component<{
  points: CurvePoint[];
  onChange: (p: CurvePoint[]) => void;
  mode?: CurveInterp;
  onModeChange?: (m: CurveInterp) => void;
  /** Optional 256-bin histogram drawn faintly behind the grid (Curves). */
  histogram?: number[];
  /** Optional accent colour for the line/points/histogram (per-channel Curves). */
  accent?: string;
}> = (props) => {
  let svg!: SVGSVGElement;
  const [drag, setDrag] = createSignal<number | null>(null);

  // Map a client point to 0..1 data coords via the SVG's own transform, so it
  // is correct regardless of how the viewBox is scaled to the element box.
  const dataAt = (clientX: number, clientY: number): CurvePoint => {
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(m.inverse()); // → viewBox units
    return {
      x: clamp01((p.x - PAD) / (W - 2 * PAD)),
      y: clamp01(1 - (p.y - PAD) / (H - 2 * PAD)),
    };
  };

  const startDrag = (i: number, e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setDrag(i);
    const move = (ev: PointerEvent) => {
      const idx = drag();
      if (idx === null) return;
      const pts = props.points.map((p) => ({ ...p }));
      const d = dataAt(ev.clientX, ev.clientY);
      if (idx === 0) pts[idx] = { x: 0, y: d.y };
      else if (idx === pts.length - 1) pts[idx] = { x: 1, y: d.y };
      else {
        const lo = pts[idx - 1].x + 0.02;
        const hi = pts[idx + 1].x - 0.02;
        pts[idx] = { x: Math.min(hi, Math.max(lo, d.x)), y: d.y };
      }
      props.onChange(pts);
    };
    const end = () => {
      setDrag(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };

  const addPoint = (e: PointerEvent) => {
    const d = dataAt(e.clientX, e.clientY);
    if (d.x <= 0.02 || d.x >= 0.98) return; // don't crowd the endpoints
    const pts = [...props.points, d].sort((a, b) => a.x - b.x);
    props.onChange(pts);
  };

  const removePoint = (i: number, e: MouseEvent) => {
    e.stopPropagation();
    if (i === 0 || i === props.points.length - 1) return; // keep endpoints
    props.onChange(props.points.filter((_, k) => k !== i));
  };

  // The drawn line *is* the evaluated curve. In smooth mode we sample the
  // engine's monotone-cubic eval so what you see equals what gets painted; in
  // linear mode the control points join directly.
  const path = () => {
    if (props.mode === 'smooth') {
      const out: string[] = [];
      for (let i = 0; i <= SAMPLES; i++) {
        const x = i / SAMPLES;
        out.push(`${px(x)},${py(evalCurve(props.points, x, 'smooth'))}`);
      }
      return out.join(' ');
    }
    return props.points.map((p) => `${px(p.x)},${py(p.y)}`).join(' ');
  };

  // Faint filled area for the histogram (sqrt-scaled so a few tall bins don't
  // flatten the rest). Drawn behind the grid; the curve line sits on top.
  const histPath = () => {
    const h = props.histogram;
    if (!h || h.length === 0) return '';
    let max = 0;
    for (const v of h) if (v > max) max = v;
    if (max <= 0) return '';
    const n = h.length;
    const pts = [`${px(0)},${py(0)}`];
    for (let i = 0; i < n; i++) pts.push(`${px(i / (n - 1))},${py(Math.sqrt(h[i] / max))}`);
    pts.push(`${px(1)},${py(0)}`);
    return `M${pts.join(' L')} Z`;
  };

  const setMode = (m: CurveInterp, e: MouseEvent) => {
    e.stopPropagation();
    if (m !== (props.mode ?? 'linear')) props.onModeChange?.(m);
  };

  return (
    <div class="curve-editor-wrap">
      <Show when={props.onModeChange}>
        <div class="curve-editor__modes" role="group" aria-label="Curve interpolation">
          <button
            type="button"
            class="curve-editor__mode"
            classList={{ 'is-active': (props.mode ?? 'linear') === 'smooth' }}
            onClick={(e) => setMode('smooth', e)}
          >
            Smooth
          </button>
          <button
            type="button"
            class="curve-editor__mode"
            classList={{ 'is-active': (props.mode ?? 'linear') === 'linear' }}
            onClick={(e) => setMode('linear', e)}
          >
            Linear
          </button>
        </div>
      </Show>
      <svg
        ref={svg}
        class="curve-editor"
        viewBox={`0 0 ${W} ${H}`}
        onPointerDown={(e) => addPoint(e)}
      >
        <rect x="0" y="0" width={W} height={H} class="curve-editor__bg" />
        <Show when={props.histogram}>
          <path d={histPath()} style={{ fill: props.accent ?? 'var(--fg-muted)', opacity: 0.22, stroke: 'none' }} />
        </Show>
        <line x1={PAD} y1={py(0)} x2={W - PAD} y2={py(0)} class="curve-editor__grid" />
        <line x1={PAD} y1={py(0.5)} x2={W - PAD} y2={py(0.5)} class="curve-editor__grid" />
        <line x1={PAD} y1={py(1)} x2={W - PAD} y2={py(1)} class="curve-editor__grid" />
        <polyline points={path()} class="curve-editor__line" style={props.accent ? { stroke: props.accent } : undefined} />
        <For each={props.points}>
          {(p, i) => (
            <circle
              cx={px(p.x)}
              cy={py(p.y)}
              r="5"
              class="curve-editor__pt"
              classList={{ 'is-drag': drag() === i() }}
              style={props.accent ? { fill: props.accent } : undefined}
              onPointerDown={(e) => startDrag(i(), e)}
              onDblClick={(e) => removePoint(i(), e)}
            />
          )}
        </For>
      </svg>
    </div>
  );
};

export default CurveEditor;
