import { type Component, createMemo, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import X from 'lucide-solid/icons/x';
import Plus from 'lucide-solid/icons/plus';
import Eye from 'lucide-solid/icons/eye';
import EyeOff from 'lucide-solid/icons/eye-off';
import ArrowUp from 'lucide-solid/icons/arrow-up';
import ArrowDown from 'lucide-solid/icons/arrow-down';
import Trash2 from 'lucide-solid/icons/trash-2';
import Ungroup from 'lucide-solid/icons/ungroup';
import Dices from 'lucide-solid/icons/dices';
import { hexToRgb01, rgbBytesToHex } from '../../engine/color/color';
import { canExpand, stackOf, type AppearanceEntry } from '../../engine/vector/appearance';
import { newSeed, ROUGHEN_DEFAULT, SHADOW_DEFAULT, type ShapeEffect } from '../../engine/vector/effects';
import type { PathSpec, PathStrokeStyle } from '../../engine/stroke/bezier-path';
import { ARROW_HEAD_KINDS, type ArrowHeadKind } from '../../engine/vector/arrowheads';
import { findLayerMeta } from '../../state/document-store';
import { appearancePanelOpen, setAppearancePanelOpen } from '../../state/appearance-store';
import { currentHex } from '../../state/color-store';
import { vectorSelection, vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';
import { LockBadge } from '../licence-dialog/lock-badge';
import '../symbols-panel/symbols-panel.css';
import './appearance-panel.css';

/**
 * AppearancePanel (v0.250.0; Illustrator's Appearance panel): the selected
 * shape's fills and strokes as a stack, front at the top. Add a fill or a
 * stroke, recolour it, change its width or opacity, hide it, move it up or
 * down, delete it; the shape's own fill and stroke are one row that moves
 * like the others. With several shapes selected the first one is listed and
 * every change applies to each shape that has that row. Each change is one
 * undo step. Opened from Select Shape's Path ▾ ▸ Appearance… and the
 * command palette.
 */

const ICON = 14;
type Rgb = [number, number, number];
const hexOf = (c: readonly number[]) => rgbBytesToHex(c[0] * 255, c[1] * 255, c[2] * 255);

/** Change entry `k` when the shape has an entry of that kind there. */
const atIndex =
  (k: number, kind: AppearanceEntry['kind'], f: (e: AppearanceEntry) => AppearanceEntry | null) =>
  (stack: AppearanceEntry[]): AppearanceEntry[] | null => {
    if (stack[k]?.kind !== kind) return null;
    const next = f(stack[k]);
    const out = [...stack];
    if (next) out[k] = next;
    else out.splice(k, 1);
    return out;
  };

const HEAD_NAMES: Record<ArrowHeadKind, string> = { arrow: 'Arrow', triangle: 'Triangle', diamond: 'Diamond', dot: 'Dot', circle: 'Circle', bar: 'Bar' };

/** A stroke row's head at one end set to `kind` ('none' removes it); the
 *  head's size, offset and flip are kept across a change of kind. */
export function withHead(stroke: PathStrokeStyle, end: 'startHead' | 'endHead', kind: ArrowHeadKind | 'none'): PathStrokeStyle {
  const out: PathStrokeStyle = { ...stroke };
  if (kind === 'none') delete out[end];
  else out[end] = { ...(stroke[end] ?? {}), kind };
  return out;
}

const AppearancePanel: Component = () => (
  <Show when={appearancePanelOpen()}>
    <Portal>
      <Body />
    </Portal>
  </Show>
);

const Body: Component = () => {
  const close = () => setAppearancePanelOpen(false);
  onMount(() => onCleanup(pushEscape(() => close())));
  const act = () => vectorSelectionActions();
  /** The first selected shape and how many are selected. */
  const target = createMemo((): { spec: PathSpec; count: number } | null => {
    const sel = vectorSelection();
    if (!sel?.indices.length) return null;
    const spec = findLayerMeta(sel.layerId)?.paths?.[sel.indices[0]];
    return spec ? { spec, count: sel.indices.length } : null;
  });
  /** Rows front first: [stack index, entry]. */
  const rows = createMemo(() => {
    const t = target();
    if (!t) return [];
    return stackOf(t.spec)
      .map((e, i) => [i, e] as const)
      .reverse();
  });
  const edit = (fn: (stack: AppearanceEntry[]) => AppearanceEntry[] | null) => act()?.editAppearance((stack) => fn(stack));
  const move = (k: number, kind: AppearanceEntry['kind'], dir: 1 | -1) =>
    edit((stack) => {
      const j = k + dir;
      if (stack[k]?.kind !== kind || j < 0 || j >= stack.length) return null;
      const out = [...stack];
      [out[k], out[j]] = [out[j], out[k]];
      return out;
    });
  const add = (kind: 'fill' | 'stroke') => {
    const color = hexToRgb01(currentHex()) as Rgb;
    edit((stack) => [
      ...stack,
      kind === 'fill'
        ? { kind: 'fill', fill: { color: [...color] as Rgb, opacity: 1 } }
        : { kind: 'stroke', stroke: { kind: 'plain', brushId: '', size: 4, color: [...color] as Rgb, opacity: 1, cap: 'round', join: 'round' } },
    ]);
  };
  const paint = (e: AppearanceEntry) => (e.kind === 'fill' ? e.fill : e.kind === 'stroke' ? e.stroke : null);
  return (
    <div class="symbols-panel appearance-panel" role="dialog" aria-label="Appearance" data-testid="appearance-panel">
      <div class="symbols-panel__head">
        <span class="symbols-panel__title">Appearance <LockBadge feature="vector-appearance" inline /></span>
        <button class="button button--icon" aria-label="Close Appearance" onClick={close}>
          <X size={ICON} />
        </button>
      </div>
      <Show
        when={target()}
        fallback={<p class="symbols-panel__empty">Select a shape on a vector layer (Select Shape, A) to see and stack its fills and strokes.</p>}
      >
        {(t) => (
          <>
            <div class="appearance-panel__bar">
              <button class="button" data-testid="appearance-add-fill" data-tip="Add a fill in the foreground colour, on top" onClick={() => add('fill')}>
                <Plus size={ICON} /> Fill
              </button>
              <button class="button" data-testid="appearance-add-stroke" data-tip="Add a 4 px stroke in the foreground colour, on top" onClick={() => add('stroke')}>
                <Plus size={ICON} /> Stroke
              </button>
              <button
                class="button"
                data-testid="appearance-expand"
                data-tip="Expand Appearance: one shape per fill and stroke"
                disabled={!canExpand(t().spec)}
                onClick={() => act()?.expandAppearance()}
              >
                <Ungroup size={ICON} /> Expand
              </button>
            </div>
            <Show when={t().count > 1}>
              <p class="appearance-panel__note">{t().count} shapes selected: the first is listed, and each change applies to every shape that has that row.</p>
            </Show>
            <ul class="symbols-panel__list" data-testid="appearance-rows">
              <For each={rows()}>
                {([k, e]) => {
                  const last = () => stackOf(t().spec).length - 1;
                  const p = paint(e);
                  return (
                    <li class="appearance-panel__row" classList={{ 'is-hidden': e.kind !== 'base' && !!e.hidden }} data-testid={`appearance-row-${e.kind}`}>
                      <Show
                        when={e.kind !== 'base' && p}
                        fallback={
                          <>
                            <span class="appearance-panel__eye" />
                            <span class="appearance-panel__chips" aria-hidden="true">
                              <span class="appearance-panel__chip" style={{ background: t().spec.fill ? hexOf(t().spec.fill!.color) : 'transparent' }} />
                              <span class="appearance-panel__chip appearance-panel__chip--ring" style={{ 'border-color': t().spec.stroke ? hexOf(t().spec.stroke!.color) : 'var(--border)' }} />
                            </span>
                            <span class="appearance-panel__label" data-tip="The shape’s own fill and stroke (set in the options bar)">Shape’s fill &amp; stroke</span>
                          </>
                        }
                      >
                        {(paintStyle) => (
                          <>
                            <button
                              class="button button--icon appearance-panel__eye"
                              aria-label={e.kind !== 'base' && e.hidden ? 'Show' : 'Hide'}
                              data-testid="appearance-eye"
                              onClick={() => edit(atIndex(k, e.kind, (x) => (x.kind === 'base' ? x : { ...x, hidden: !x.hidden || undefined })))}
                            >
                              {e.kind !== 'base' && e.hidden ? <EyeOff size={ICON} /> : <Eye size={ICON} />}
                            </button>
                            <input
                              type="color"
                              class="appearance-panel__color"
                              data-testid="appearance-color"
                              aria-label={`${e.kind === 'fill' ? 'Fill' : 'Stroke'} colour`}
                              value={hexOf(paintStyle().color)}
                              onChange={(ev) => {
                                const c = hexToRgb01(ev.currentTarget.value) as Rgb;
                                edit(atIndex(k, e.kind, (x) => (x.kind === 'fill' ? { ...x, fill: { ...x.fill, color: c, gradient: undefined } } : x.kind === 'stroke' ? { ...x, stroke: { ...x.stroke, color: c } } : x)));
                              }}
                            />
                            <span class="appearance-panel__label">{e.kind === 'fill' ? 'Fill' : 'Stroke'}</span>
                            <Show when={e.kind === 'stroke' && e}>
                              {(se) => (
                                <input
                                  type="number"
                                  class="appearance-panel__num"
                                  data-testid="appearance-width"
                                  aria-label="Stroke width (px)"
                                  data-tip="Width, px"
                                  min="0"
                                  step="0.5"
                                  value={Number(se().stroke.size.toFixed(2))}
                                  onChange={(ev) => {
                                    const w = Number(ev.currentTarget.value);
                                    if (!Number.isFinite(w) || w < 0) return;
                                    edit(atIndex(k, 'stroke', (x) => (x.kind === 'stroke' ? { ...x, stroke: { ...x.stroke, size: w } } : x)));
                                  }}
                                />
                              )}
                            </Show>
                            <Show when={e.kind === 'stroke'}>
                              <span class="appearance-panel__unit">px</span>
                            </Show>
                            {/* Arrowheads on this stroke (v0.255.0): plain strokes only. */}
                            <Show when={e.kind === 'stroke' && e.stroke.kind === 'plain' && e}>
                              {(se) => (
                                <For each={['startHead', 'endHead'] as const}>
                                  {(end) => (
                                    <select
                                      class="appearance-panel__head"
                                      data-testid={`appearance-${end === 'startHead' ? 'start' : 'end'}-head`}
                                      aria-label={`${end === 'startHead' ? 'Start' : 'End'} arrowhead`}
                                      data-tip={`${end === 'startHead' ? 'Start' : 'End'} arrowhead of this stroke (open lines only)`}
                                      value={se().stroke[end]?.kind ?? 'none'}
                                      onChange={(ev) => {
                                        const kind = ev.currentTarget.value as ArrowHeadKind | 'none';
                                        edit(atIndex(k, 'stroke', (x) => (x.kind === 'stroke' ? { ...x, stroke: withHead(x.stroke, end, kind) } : x)));
                                      }}
                                    >
                                      <option value="none">{end === 'startHead' ? '◁ None' : 'None ▷'}</option>
                                      <For each={ARROW_HEAD_KINDS}>{(h) => <option value={h}>{end === 'startHead' ? `◁ ${HEAD_NAMES[h]}` : `${HEAD_NAMES[h]} ▷`}</option>}</For>
                                    </select>
                                  )}
                                </For>
                              )}
                            </Show>
                            <input
                              type="number"
                              class="appearance-panel__num"
                              data-testid="appearance-opacity"
                              aria-label="Opacity (%)"
                              data-tip="Opacity, %"
                              min="0"
                              max="100"
                              step="1"
                              value={Math.round(paintStyle().opacity * 100)}
                              onChange={(ev) => {
                                const o = Math.min(100, Math.max(0, Number(ev.currentTarget.value))) / 100;
                                if (!Number.isFinite(o)) return;
                                edit(atIndex(k, e.kind, (x) => (x.kind === 'fill' ? { ...x, fill: { ...x.fill, opacity: o } } : x.kind === 'stroke' ? { ...x, stroke: { ...x.stroke, opacity: o } } : x)));
                              }}
                            />
                            <span class="appearance-panel__unit">%</span>
                          </>
                        )}
                      </Show>
                      <span class="appearance-panel__actions">
                        <button class="button button--icon" aria-label="Move up (toward the front)" data-testid="appearance-up" disabled={k >= last()} onClick={() => move(k, e.kind, 1)}>
                          <ArrowUp size={ICON} />
                        </button>
                        <button class="button button--icon" aria-label="Move down (toward the back)" data-testid="appearance-down" disabled={k <= 0} onClick={() => move(k, e.kind, -1)}>
                          <ArrowDown size={ICON} />
                        </button>
                        <button
                          class="button button--icon"
                          aria-label="Delete"
                          data-testid="appearance-delete"
                          disabled={e.kind === 'base'}
                          onClick={() => edit(atIndex(k, e.kind, () => null))}
                        >
                          <Trash2 size={ICON} />
                        </button>
                      </span>
                    </li>
                  );
                }}
              </For>
            </ul>
            <EffectsSection spec={t().spec} />
          </>
        )}
      </Show>
    </div>
  );
};

/** A number box that commits on change (Enter or leaving it). */
const Num: Component<{ testid: string; label: string; value: number; min?: number; max?: number; step?: number; unit: string; onSet: (v: number) => void }> = (p) => (
  <label class="appearance-panel__field" data-tip={p.label}>
    <span class="appearance-panel__field-name">{p.label}</span>
    <input
      type="number"
      class="appearance-panel__num"
      data-testid={p.testid}
      aria-label={`${p.label} (${p.unit})`}
      min={p.min}
      max={p.max}
      step={p.step ?? 1}
      value={Number(p.value.toFixed(2))}
      onChange={(ev) => {
        let v = Number(ev.currentTarget.value);
        if (!Number.isFinite(v)) return;
        if (p.min !== undefined) v = Math.max(p.min, v);
        if (p.max !== undefined) v = Math.min(p.max, v);
        p.onSet(v);
      }}
    />
    <span class="appearance-panel__unit">{p.unit}</span>
  </label>
);

/**
 * Live effects (v0.251.0): at most one drop shadow and one roughen per shape.
 * Edits go to every selected shape that has that effect (adding: to each
 * that has none yet).
 */
const EffectsSection: Component<{ spec: PathSpec }> = (props) => {
  const act = () => vectorSelectionActions();
  // A repeat's frame (v0.264.0) is part of the repeat, not a look: not listed.
  type Listed = Exclude<ShapeEffect, { kind: 'repeat' }>;
  const list = (): Listed[] => (props.spec.effects ?? []).filter((e): e is Listed => e.kind !== 'repeat');
  const has = (kind: ShapeEffect['kind']) => list().some((e) => e.kind === kind);
  const change = (kind: ShapeEffect['kind'], f: (e: ShapeEffect) => ShapeEffect | null) =>
    act()?.editEffects((l) => {
      const i = l.findIndex((e) => e.kind === kind);
      if (i < 0) return null;
      const next = f(l[i]);
      const out = [...l];
      if (next) out[i] = next;
      else out.splice(i, 1);
      return out;
    });
  const add = (kind: ShapeEffect['kind']) => {
    const seed = newSeed();
    act()?.editEffects((l) =>
      l.some((e) => e.kind === kind)
        ? null
        : // The shadow goes first, the roughen after: the order is not drawn,
          // but a stable one keeps the file tidy.
          kind === 'shadow'
          ? [{ ...SHADOW_DEFAULT, color: [...SHADOW_DEFAULT.color] as Rgb }, ...l]
          : [...l, { ...ROUGHEN_DEFAULT, seed }],
    );
  };
  const eye = (e: Listed) => (
    <button
      class="button button--icon appearance-panel__eye"
      aria-label={e.hidden ? 'Show' : 'Hide'}
      data-testid="effect-eye"
      onClick={() => change(e.kind, (x) => (x.kind === 'repeat' ? x : { ...x, hidden: !x.hidden || undefined }))}
    >
      {e.hidden ? <EyeOff size={ICON} /> : <Eye size={ICON} />}
    </button>
  );
  const del = (e: Listed) => (
    <button class="button button--icon" aria-label="Delete effect" data-testid="effect-delete" onClick={() => change(e.kind, () => null)}>
      <Trash2 size={ICON} />
    </button>
  );
  return (
    <div class="appearance-panel__effects">
      <div class="appearance-panel__effects-head">
        <span class="appearance-panel__section">Effects</span>
        <button class="button" data-testid="effect-add-shadow" disabled={has('shadow')} data-tip="Add a drop shadow under the whole shape" onClick={() => add('shadow')}>
          <Plus size={ICON} /> Shadow
        </button>
        <button class="button" data-testid="effect-add-roughen" disabled={has('roughen')} data-tip="Add Roughen: a jagged or wobbly edge" onClick={() => add('roughen')}>
          <Plus size={ICON} /> Roughen
        </button>
      </div>
      <ul class="symbols-panel__list" data-testid="effect-rows">
        <For each={list()}>
          {(e) => (
            <li class="appearance-panel__effect" classList={{ 'is-hidden': !!e.hidden }} data-testid={`effect-row-${e.kind}`}>
              <div class="appearance-panel__effect-line">
                {eye(e)}
                <Show when={e.kind === 'shadow' && e}>
                  {(s) => (
                    <input
                      type="color"
                      class="appearance-panel__color"
                      data-testid="effect-color"
                      aria-label="Shadow colour"
                      value={hexOf(s().color)}
                      onChange={(ev) => {
                        const c = hexToRgb01(ev.currentTarget.value) as Rgb;
                        change('shadow', (x) => (x.kind === 'shadow' ? { ...x, color: c } : x));
                      }}
                    />
                  )}
                </Show>
                <span class="appearance-panel__label">
                  {e.kind === 'shadow'
                    ? 'Drop shadow'
                    : e.kind === 'roughen'
                      ? 'Roughen'
                      : e.kind === 'puppet'
                        ? `Puppet warp, ${e.pins.length} pin${e.pins.length === 1 ? '' : 's'}`
                        : e.mode === 'perspective'
                        ? 'Perspective distort'
                        : e.mode === 'mesh'
                          ? `Mesh distort ${e.rows}×${e.cols}`
                          : 'Free distort'}
                </span>
                <Show when={e.kind === 'roughen' && e}>
                  {(r) => (
                    <label class="appearance-panel__check" data-tip="Smooth: a wobbly edge instead of a jagged one">
                      <input
                        type="checkbox"
                        data-testid="effect-smooth"
                        checked={!!r().smooth}
                        onChange={(ev) => {
                          const on = ev.currentTarget.checked;
                          change('roughen', (x) => (x.kind === 'roughen' ? { ...x, smooth: on || undefined } : x));
                        }}
                      />
                      Smooth
                    </label>
                  )}
                </Show>
                <Show when={e.kind === 'roughen'}>
                  <button
                    class="button button--icon"
                    aria-label="New random edge"
                    data-tip="New random edge"
                    data-testid="effect-reseed"
                    onClick={() => {
                      const seed = newSeed();
                      change('roughen', (x) => (x.kind === 'roughen' ? { ...x, seed } : x));
                    }}
                  >
                    <Dices size={ICON} />
                  </button>
                </Show>
                {del(e)}
              </div>
              <div class="appearance-panel__effect-line appearance-panel__effect-params">
                <Show when={e.kind === 'shadow' && e}>
                  {(s) => (
                    <>
                      <Num testid="effect-dx" label="X" unit="px" step={0.5} value={s().dx} onSet={(v) => change('shadow', (x) => (x.kind === 'shadow' ? { ...x, dx: v } : x))} />
                      <Num testid="effect-dy" label="Y" unit="px" step={0.5} value={s().dy} onSet={(v) => change('shadow', (x) => (x.kind === 'shadow' ? { ...x, dy: v } : x))} />
                      <Num testid="effect-blur" label="Blur" unit="px" min={0} max={500} step={0.5} value={s().blur} onSet={(v) => change('shadow', (x) => (x.kind === 'shadow' ? { ...x, blur: v } : x))} />
                      <Num
                        testid="effect-opacity"
                        label="Opacity"
                        unit="%"
                        min={0}
                        max={100}
                        value={Math.round(s().opacity * 100)}
                        onSet={(v) => change('shadow', (x) => (x.kind === 'shadow' ? { ...x, opacity: v / 100 } : x))}
                      />
                    </>
                  )}
                </Show>
                <Show when={e.kind === 'roughen' && e}>
                  {(r) => (
                    <>
                      <Num testid="effect-size" label="Size" unit="px" min={0} max={500} step={0.5} value={r().size} onSet={(v) => change('roughen', (x) => (x.kind === 'roughen' ? { ...x, size: v } : x))} />
                      <Num testid="effect-detail" label="Detail" unit="/100px" min={0.5} max={100} step={0.5} value={r().detail} onSet={(v) => change('roughen', (x) => (x.kind === 'roughen' ? { ...x, detail: v } : x))} />
                    </>
                  )}
                </Show>
              </div>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
};

export default AppearancePanel;
