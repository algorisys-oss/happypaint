import { type Component, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import X from 'lucide-solid/icons/x';
import Plus from 'lucide-solid/icons/plus';
import MousePointerClick from 'lucide-solid/icons/mouse-pointer-click';
import Pencil from 'lucide-solid/icons/pencil';
import Trash2 from 'lucide-solid/icons/trash-2';
import { rgbBytesToHex } from '../../engine/color/color';
import { swatchUsage, type GlobalSwatch } from '../../engine/vector/global-swatches';
import type { LayerMeta } from '../../engine/paint-engine';
import { documentState } from '../../state/document-store';
import { globalSwatches, setSwatchesPanelOpen, setSwatchTarget, swatchesPanelOpen, swatchTarget } from '../../state/swatch-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';
import { LockBadge } from '../licence-dialog/lock-badge';
import '../symbols-panel/symbols-panel.css';
import './swatches-panel.css';

/**
 * SwatchesPanel — the drawing's global swatches (v0.245.0; Illustrator's
 * global swatches). Click a swatch to paint the selected shapes' fill or
 * stroke with it and link them; change its colour and every linked shape
 * follows (one undo step). Opened from Select Shape's Path ▾ ▸ Global
 * Swatches… and the command palette.
 */

const ICON = 14;

export const swatchHex = (s: GlobalSwatch): string => rgbBytesToHex(s.color[0] * 255, s.color[1] * 255, s.color[2] * 255);

const docLayers = (): LayerMeta[] => {
  const out: LayerMeta[] = [];
  const walk = (ls: readonly LayerMeta[]) => {
    for (const l of ls) {
      out.push(l);
      if (l.children) walk(l.children);
    }
  };
  walk(documentState.layers);
  return out;
};

const SwatchesPanel: Component = () => (
  <Show when={swatchesPanelOpen()}>
    <Portal>
      <Body />
    </Portal>
  </Show>
);

const Body: Component = () => {
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const close = () => {
    setRenaming(null);
    setSwatchesPanelOpen(false);
  };
  onMount(() => onCleanup(pushEscape(() => close())));
  const usage = createMemo(() => swatchUsage(docLayers(), globalSwatches()));
  const act = () => vectorSelectionActions();
  const commitName = (s: GlobalSwatch, value: string) => {
    setRenaming(null);
    if (value.trim() && value.trim() !== s.name) act()?.renameSwatch(s.id, value);
  };
  return (
    <div class="symbols-panel swatches-panel" role="dialog" aria-label="Global swatches" data-testid="swatches-panel">
      <div class="symbols-panel__head">
        <span class="symbols-panel__title">Global swatches <LockBadge feature="vector-swatches" inline /></span>
        <button class="button button--icon" aria-label="Close Global swatches" onClick={close}>
          <X size={ICON} />
        </button>
      </div>
      <div class="swatches-panel__bar">
        <div class="swatches-panel__target" role="radiogroup" aria-label="Paint">
          <For each={['fill', 'stroke'] as const}>
            {(p) => (
              <button
                class="button"
                classList={{ 'is-active': swatchTarget() === p }}
                role="radio"
                aria-checked={swatchTarget() === p}
                data-testid={`swatch-target-${p}`}
                data-tip={p === 'fill' ? 'A click on a swatch paints the selected shapes’ fill' : 'A click on a swatch paints the selected shapes’ stroke'}
                onClick={() => setSwatchTarget(p)}
              >
                {p === 'fill' ? 'Fill' : 'Stroke'}
              </button>
            )}
          </For>
        </div>
        <button
          class="button"
          data-testid="swatch-new"
          data-tip="New global swatch in the foreground colour; selected shapes are painted with it and linked (Fill or Stroke, as chosen)"
          onClick={() => act()?.newSwatch({ link: swatchTarget() })}
        >
          <Plus size={ICON} /> New
        </button>
      </div>
      <Show
        when={globalSwatches().length}
        fallback={
          <p class="symbols-panel__empty">
            No global swatches yet. New makes one from the foreground colour. Shapes painted with a global swatch follow it: change the swatch, and they all change.
          </p>
        }
      >
        <ul class="symbols-panel__list">
          <For each={globalSwatches()}>
            {(s) => {
              const uses = () => usage().get(s.id) ?? 0;
              return (
                <li class="symbols-panel__item" data-testid={`swatch-${s.id}`}>
                  <button
                    class="swatches-panel__chip"
                    style={{ background: swatchHex(s) }}
                    data-testid="swatch-apply"
                    data-tip={`Paint the selected shapes’ ${swatchTarget()} with ${s.name}, linked`}
                    aria-label={`Apply ${s.name}`}
                    onClick={() => act()?.applySwatch(s.id, swatchTarget())}
                  />
                  <div class="symbols-panel__info">
                    <Show
                      when={renaming() === s.id}
                      fallback={
                        <span class="symbols-panel__name" onDblClick={() => setRenaming(s.id)}>
                          {s.name}
                        </span>
                      }
                    >
                      <input
                        class="symbols-panel__rename"
                        data-testid="swatch-rename-input"
                        value={s.name}
                        maxLength={60}
                        aria-label="Swatch name"
                        ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })}
                        onKeyDown={(ev) => {
                          ev.stopPropagation();
                          if (ev.key === 'Enter') commitName(s, ev.currentTarget.value);
                          else if (ev.key === 'Escape') setRenaming(null);
                        }}
                        onBlur={(ev) => renaming() === s.id && commitName(s, ev.currentTarget.value)}
                      />
                    </Show>
                    <span class="symbols-panel__count" data-testid="swatch-count">
                      {uses() === 0 ? 'not used' : `${uses()} use${uses() === 1 ? '' : 's'}`}
                    </span>
                  </div>
                  <label class="swatches-panel__edit" data-tip="Change the colour — every shape linked to it follows (one undo step)">
                    <input
                      type="color"
                      data-testid="swatch-color"
                      aria-label={`Colour of ${s.name}`}
                      value={swatchHex(s)}
                      onChange={(ev) => act()?.editSwatch(s.id, ev.currentTarget.value)}
                    />
                  </label>
                  <button
                    class="button button--icon"
                    data-testid="swatch-select"
                    data-tip="Select the shapes on this layer that use it"
                    aria-label={`Select shapes using ${s.name}`}
                    disabled={!uses()}
                    onClick={() => act()?.selectSwatchUsers(s.id)}
                  >
                    <MousePointerClick size={ICON} />
                  </button>
                  <button
                    class="button button--icon"
                    data-testid="swatch-rename"
                    data-tip="Rename"
                    aria-label={`Rename ${s.name}`}
                    onClick={() => setRenaming(s.id)}
                  >
                    <Pencil size={ICON} />
                  </button>
                  <button
                    class="button button--icon"
                    data-testid="swatch-delete"
                    data-tip="Delete the swatch — shapes using it keep their colour, unlinked"
                    aria-label={`Delete ${s.name}`}
                    onClick={() => act()?.deleteSwatch(s.id)}
                  >
                    <Trash2 size={ICON} />
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </div>
  );
};

export default SwatchesPanel;
