import { type Component, createMemo, For, Show } from 'solid-js';
import { documentState, findLayerMeta } from '../../state/document-store';
import { liveVectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import { toggleTransformUniform, toolState } from '../../state/tool-store';
import { transformRef } from '../../state/transform-ref-store';
import { activeDpi, guidesState } from '../../state/guides-store';
import { UNIT_SPOKEN, unitDecimals, unitFactor, unitSize } from '../../state/guide-lines';
import { setAmountDialog, setOffsetDialogOpen, setShapeMenuAt } from '../../state/shape-ops-store';
import { setAppearancePanelOpen } from '../../state/appearance-store';
import { geometryBox } from '../../engine/vector/selection-transform';
import { readShapeFields, shapeFieldMap, type ShapeFieldKey } from '../../engine/vector/shape-fields';
import { fillKindOf, type FillKind } from '../../engine/vector/gradient';
import { PatternFillControls } from '../vector-style/pattern-fill-controls';
import { FieldFillControls } from '../vector-style/field-fill-controls';
import { WIDTH_PROFILES, type WidthProfile } from '../../engine/vector/stroke-width';
import { SHAPE_BLENDS, type PathSpec, type ShapeBlend } from '../../engine/stroke/bezier-path';
import { BLEND_MODES } from '../layer-panel/blend-modes';
import { evaluateNumericExpression } from '../../utils/eval-expr';
import { RefPointPicker } from '../transform-fields/transform-fields';
import VectorStyleBar from '../vector-style/vector-style-bar';
import { openTransformEach } from '../vector-style/transform-each-dialog';
import { openRecolorArtwork } from '../../state/shape-ops-store';
import { LockBadge } from '../licence-dialog/lock-badge';

/**
 * The Properties panel's vector section (Phase 2a of the vector toolbar plan,
 * v0.260.0): it follows the shapes picked with Select Shape on the active
 * vector layer. Transform (typed X / Y / W / H / angle about the reference
 * point), Opacity and blend of the whole shape (Phase 2b), Fill, Stroke (the
 * options bar's own controls), Corners, the
 * connector and symbol details, and the Path ▾ operations that the task bar
 * has no room for. Every edit goes through the same actions as the options
 * bar and the canvas, one undo step each.
 */

interface VectorSel {
  id: string;
  indices: number[];
  specs: PathSpec[];
}

/** The active vector layer and its selected shapes, or null off a vector layer. */
export function activeVectorSel(): VectorSel | null {
  const id = documentState.activeLayerId;
  const m = id ? findLayerMeta(id) : null;
  if (!m || !m.paths) return null;
  const indices = liveVectorSelection(m.id, m.paths.length);
  return { id: m.id, indices, specs: indices.map((i) => m.paths![i]).filter(Boolean) };
}

const FIELDS: { key: ShapeFieldKey; label: string; tip: string }[] = [
  { key: 'x', label: 'X', tip: 'Horizontal position of the reference point' },
  { key: 'y', label: 'Y', tip: 'Vertical position of the reference point' },
  { key: 'w', label: 'W', tip: 'Width of the selection' },
  { key: 'h', label: 'H', tip: 'Height of the selection' },
  { key: 'angle', label: '∠', tip: 'Turn the selection by this many degrees (clockwise) about the reference point; it reads 0 again after' },
];

const pxPer = () => unitSize(guidesState.units, activeDpi());
const fmt = (px: number) => String(Number((px / pxPer()).toFixed(Math.max(2, unitDecimals(guidesState.units) + 1))));

const FILL_LABEL: Record<FillKind, string> = { none: 'None', solid: 'Solid', linear: 'Linear gradient', radial: 'Radial gradient', pattern: 'Pattern', freeform: 'Freeform gradient', mesh: 'Gradient mesh' };

export const VectorProperties: Component<{ sel: VectorSel }> = (props) => {
  const n = () => props.sel.indices.length;
  const box = createMemo(() => geometryBox(props.sel.specs));
  const fields = () => {
    const b = box();
    return b ? readShapeFields(b, transformRef()) : null;
  };
  const shownValue = (key: ShapeFieldKey): string => {
    if (key === 'angle') return fields() ? '0' : '';
    const f = fields();
    return f ? fmt(f[key]) : '';
  };
  const commit = (key: ShapeFieldKey, input: HTMLInputElement) => {
    const b = box();
    if (!b) return;
    let px: number | null;
    if (key === 'angle') px = evaluateNumericExpression(input.value, 0);
    else {
      const k = pxPer();
      const units = guidesState.units;
      const cur = readShapeFields(b, transformRef())[key] / k;
      const v = evaluateNumericExpression(input.value, cur, (u) => unitFactor(u, units, activeDpi()));
      px = v === null ? null : v * k;
    }
    const map = px === null ? null : shapeFieldMap(b, transformRef(), key, px, toolState.transformUniform);
    if (map) vectorSelectionActions()?.transformShapes(map);
    input.value = shownValue(key);
  };

  const fillKind = (): FillKind | 'mixed' => {
    const kinds = new Set(props.sel.specs.map((s) => fillKindOf(s)));
    return kinds.size === 1 ? [...kinds][0] : 'mixed';
  };
  const corner = () => (n() ? vectorSelectionActions()?.cornerRadius() ?? null : null);
  const connector = () => props.sel.specs.find((s) => s.connector);
  const symbol = () => props.sel.specs.find((s) => s.symbol)?.symbol;
  // The shape's own opacity and blend (Phase 2b): one value, or null when
  // the selected shapes differ.
  const shapeOpacity = (): number | null => {
    const vals = new Set(props.sel.specs.map((s) => Math.round((s.opacity ?? 1) * 100)));
    return vals.size === 1 ? [...vals][0] : null;
  };
  const shapeBlend = (): ShapeBlend | 'mixed' => {
    const vals = new Set(props.sel.specs.map((s) => s.blend ?? 'normal'));
    return vals.size === 1 ? [...vals][0] : 'mixed';
  };
  const commitOpacity = (input: HTMLInputElement) => {
    const v = evaluateNumericExpression(input.value.replace(/%$/, ''), shapeOpacity() ?? 100);
    if (v !== null) vectorSelectionActions()?.setShapeLook({ opacity: Math.max(0, Math.min(100, v)) / 100 });
    input.value = shapeOpacity() === null ? '' : `${shapeOpacity()}`;
  };
  const hasPlainStroke = () => props.sel.specs.some((s) => s.stroke?.kind === 'plain');

  const act = (fn: (a: NonNullable<ReturnType<typeof vectorSelectionActions>>) => void) => () => {
    const a = vectorSelectionActions();
    if (a) fn(a);
  };

  return (
    <div class="vprops" data-testid="vector-properties">
      <div class="vprops__head" data-testid="vprops-count">
        {n() === 0 ? 'No shapes selected' : n() === 1 ? '1 shape selected' : `${n()} shapes selected`}
      </div>
      <Show
        when={n() > 0}
        fallback={<p class="properties-panel__empty">Pick shapes with Select Shape (V) to edit them here: position and size, fill, stroke, corners.</p>}
      >
        <section class="vprops__section" aria-label="Transform">
          <h3 class="vprops__title">Transform</h3>
          <div class="vprops__transform">
            <RefPointPicker testId="ref-point-props" />
            <div class="vprops__fields">
              <For each={FIELDS}>
                {(f) => (
                  <label
                    class="vprops__field"
                    data-tip={`${f.tip}${f.key === 'angle' ? '' : `, in ${guidesState.units} (View ▸ Units) · type 10mm, 2in, 12pt to use another`} · arithmetic works: *2, 50%, 120+16`}
                  >
                    <span class="vprops__field-name">{f.label}</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      spellcheck={false}
                      data-testid={`props-${f.key}`}
                      value={shownValue(f.key)}
                      aria-label={f.key === 'angle' ? 'Turn by, in degrees' : `${f.label}, in ${UNIT_SPOKEN[guidesState.units]}`}
                      onKeyDown={(e) => {
                        e.stopPropagation(); // digits are tool shortcuts on the canvas
                        if (e.key === 'Enter') commit(f.key, e.currentTarget);
                        else if (e.key === 'Escape') {
                          e.currentTarget.value = shownValue(f.key);
                          e.currentTarget.blur();
                        }
                      }}
                      onChange={(e) => commit(f.key, e.currentTarget)}
                    />
                    <span class="vprops__unit">{f.key === 'angle' ? '°' : guidesState.units}</span>
                  </label>
                )}
              </For>
            </div>
          </div>
          <label class="vprops__check" data-tip="Keep proportions: a typed W changes H by the same factor, and the other way round (shared with the Move tool)">
            <input type="checkbox" data-testid="props-uniform" checked={toolState.transformUniform} onChange={(e) => toggleTransformUniform(e.currentTarget.checked)} />
            Keep proportions
          </label>
        </section>

        <section class="vprops__section" aria-label="Opacity and blend">
          <h3 class="vprops__title">Opacity &amp; blend</h3>
          <div class="vprops__row">
            <input
              type="range"
              class="vprops__slider"
              min="0"
              max="100"
              step="1"
              data-testid="props-opacity-slider"
              aria-label="Shape opacity, in percent"
              value={shapeOpacity() ?? 100}
              onChange={(e) => vectorSelectionActions()?.setShapeLook({ opacity: Number(e.currentTarget.value) / 100 })}
            />
            <label class="vprops__field vprops__field--pct" data-tip="Opacity of the whole shape: fill, strokes and arrowheads fade together (no darker overlap) · arithmetic works">
              <input
                type="text"
                inputmode="decimal"
                autocomplete="off"
                spellcheck={false}
                data-testid="props-opacity"
                aria-label="Shape opacity, in percent"
                placeholder={shapeOpacity() === null ? 'mixed' : ''}
                value={shapeOpacity() === null ? '' : String(shapeOpacity())}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitOpacity(e.currentTarget);
                  else if (e.key === 'Escape') e.currentTarget.blur();
                }}
                onChange={(e) => commitOpacity(e.currentTarget)}
              />
              <span class="vprops__unit">%</span>
            </label>
          </div>
          <select
            class="brush-panel__select"
            data-testid="props-blend"
            aria-label="Shape blend mode"
            title="How the shape blends with the shapes below it on this layer (the layer's own blend mode blends with the layers below)"
            value={shapeBlend()}
            onChange={(e) => {
              const v = e.currentTarget.value as ShapeBlend | 'mixed';
              if (v !== 'mixed') vectorSelectionActions()?.setShapeLook({ blend: v });
            }}
          >
            <Show when={shapeBlend() === 'mixed'}>
              <option value="mixed">Mixed</option>
            </Show>
            <For each={BLEND_MODES.filter((m) => (SHAPE_BLENDS as readonly string[]).includes(m.id))}>{(m) => <option value={m.id}>{m.label}</option>}</For>
          </select>
        </section>

        <section class="vprops__section" aria-label="Fill">
          <h3 class="vprops__title">Fill</h3>
          <div class="vprops__row">
            <select
              class="brush-panel__select"
              data-testid="props-fill-kind"
              aria-label="Fill kind"
              value={fillKind()}
              onChange={(e) => {
                const k = e.currentTarget.value as FillKind | 'mixed';
                if (k !== 'mixed') vectorSelectionActions()?.setFillKind(k);
              }}
            >
              <Show when={fillKind() === 'mixed'}>
                <option value="mixed">Mixed</option>
              </Show>
              <For each={['none', 'solid', 'linear', 'radial', 'freeform', 'mesh', 'pattern'] as FillKind[]}>{(k) => <option value={k}>{FILL_LABEL[k]}</option>}</For>
            </select>
            <Show when={fillKind() === 'pattern'}>
              <PatternFillControls testPrefix="props-fill" />
            </Show>
            <Show when={fillKind() === 'freeform' || fillKind() === 'mesh'}>
              <FieldFillControls testPrefix="props-fill" />
            </Show>
            <button
              class="button"
              data-testid="props-recolor"
              data-tip="Recolour — stroke in the foreground colour; a filled shape's fill in the Fill FG / BG swatch"
              onClick={act((a) => a.recolor())}
            >
              Recolour
            </button>
          </div>
        </section>

        <section class="vprops__section" aria-label="Stroke">
          <h3 class="vprops__title">Stroke</h3>
          <div class="vprops__stroke">
            <VectorStyleBar stroke fill={false} />
          </div>
          <Show when={hasPlainStroke()}>
            <div class="vprops__row">
              <select
                class="brush-panel__select"
                value=""
                data-testid="props-width-profile"
                aria-label="Width profile"
                title="Width profile — give the selected plain strokes a ready-made width (Uniform resets it)"
                onChange={(e) => {
                  const p = e.currentTarget.value as WidthProfile;
                  e.currentTarget.value = '';
                  if (p) vectorSelectionActions()?.applyWidthProfile(p);
                }}
              >
                <option value="">Width profile…</option>
                <For each={Object.entries(WIDTH_PROFILES)}>{([id, p]) => <option value={id}>{p.label}</option>}</For>
              </select>
            </div>
          </Show>
        </section>

        <Show when={corner()}>
          {(c) => (
            <section class="vprops__section" aria-label="Corners">
              <h3 class="vprops__title">Corners</h3>
              <label class="vprops__field vprops__field--wide" data-tip="Round every corner of the selection: a radius in pixels (0 = sharp)">
                <span class="vprops__field-name">Radius</span>
                <input
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  spellcheck={false}
                  data-testid="props-corner"
                  placeholder={c().value === null ? 'mixed' : ''}
                  value={c().value === null ? '' : String(Number(c().value!.toFixed(2)))}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  onChange={(e) => {
                    const v = evaluateNumericExpression(e.currentTarget.value, c().value ?? 0);
                    if (v !== null) vectorSelectionActions()?.setCornerRadius(Math.max(0, v));
                  }}
                />
                <span class="vprops__unit">px · {c().count}</span>
              </label>
            </section>
          )}
        </Show>

        <Show when={connector()}>
          {(s) => (
            <section class="vprops__section" aria-label="Connector">
              <h3 class="vprops__title">Connector</h3>
              <div class="vprops__row">
                <select
                  class="brush-panel__select"
                  data-testid="props-connector-route"
                  aria-label="Connector route"
                  value={s().connector!.route}
                  onChange={(e) => vectorSelectionActions()?.setConnectorRoute(e.currentTarget.value as 'straight' | 'elbow' | 'curved')}
                >
                  <option value="straight">Straight</option>
                  <option value="elbow">Elbow</option>
                  <option value="curved">Curved</option>
                </select>
                <Show when={s().connector!.route !== 'curved'}>
                  <label class="vprops__check">
                    <input
                      type="checkbox"
                      data-testid="props-connector-jumps"
                      checked={!!s().connector!.jumps}
                      onChange={(e) => vectorSelectionActions()?.setConnectorJumps(e.currentTarget.checked)}
                    />
                    Jumps
                  </label>
                </Show>
              </div>
            </section>
          )}
        </Show>

        <Show when={symbol()}>
          {(sym) => (
            <section class="vprops__section" aria-label="Symbol">
              <h3 class="vprops__title">Symbol</h3>
              <div class="vprops__row">
                <span class="vprops__label" data-testid="props-symbol-name">{sym().name}</span>
                <button class="button" data-testid="props-symbol-edit" onClick={act((a) => a.editSymbol(sym().id))}>
                  Edit
                </button>
                <button class="button" data-testid="props-symbol-break" onClick={act((a) => a.breakSymbolLink())}>
                  Break link
                </button>
              </div>
            </section>
          )}
        </Show>

        <section class="vprops__section" aria-label="Operations">
          <h3 class="vprops__title">Operations</h3>
          <div class="vprops__ops">
            <button class="button" data-testid="props-op-offset" onClick={() => setOffsetDialogOpen(true)}>
              Offset… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="button" data-testid="props-op-outline" onClick={act((a) => a.outlineStroke())}>
              Outline stroke <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="button" data-testid="props-op-simplify" onClick={() => setAmountDialog('simplify')}>
              Simplify… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="button" data-testid="props-op-round" onClick={() => setAmountDialog('round')}>
              Round corners… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="button" data-testid="props-op-release-clip" onClick={act((a) => a.releaseClip())}>
              Release clip
            </button>
            <button class="button" data-testid="props-op-release-compound" onClick={act((a) => a.releaseCompound())}>
              Release compound
            </button>
            <button class="button" data-testid="props-op-transform-each" onClick={() => openTransformEach()}>
              Transform each…
            </button>
            <button class="button" data-testid="props-op-transform-again" onClick={act((a) => a.transformAgain())}>
              Transform again
            </button>
            <button class="button" data-testid="props-op-recolor-artwork" onClick={() => openRecolorArtwork()}>
              Recolour artwork… <LockBadge feature="vector-swatches" inline />
            </button>
            <button class="button" data-testid="props-op-appearance" onClick={() => setAppearancePanelOpen(true)}>
              Appearance… <LockBadge feature="vector-appearance" inline />
            </button>
            <button
              class="button"
              data-testid="props-op-path-menu"
              data-tip="Every path operation: groups, clipping, compound paths, symbols, Select Same…"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setShapeMenuAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              Path ▾
            </button>
          </div>
        </section>
      </Show>
    </div>
  );
};
