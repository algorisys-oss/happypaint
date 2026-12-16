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
import { hexToRgb01, rgbBytesToHex } from '../../engine/color/color';
import { stackOf, type AppearanceEntry } from '../../engine/vector/appearance';
import type { PathSpec } from '../../engine/stroke/bezier-path';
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
                disabled={!t().spec.appearance?.length}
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
          </>
        )}
      </Show>
    </div>
  );
};

export default AppearancePanel;
