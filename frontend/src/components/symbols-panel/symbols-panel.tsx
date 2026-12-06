import { type Component, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import X from 'lucide-solid/icons/x';
import Stamp from 'lucide-solid/icons/stamp';
import Pencil from 'lucide-solid/icons/pencil';
import PenLine from 'lucide-solid/icons/pen-line';
import Trash2 from 'lucide-solid/icons/trash-2';
import { pathSpecsBounds, type PathGradient, type PathSpec } from '../../engine/stroke/bezier-path';
import { symbolEntries, type SymbolEntry } from '../../engine/vector/symbol-library';
import { gradientElement, pathElement } from '../../storage/svg-export';
import type { LayerMeta } from '../../engine/paint-engine';
import { documentState } from '../../state/document-store';
import { setSymbolsPanelOpen, symbolLibrary, symbolsPanelOpen } from '../../state/symbol-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';
import { LockBadge } from '../licence-dialog/lock-badge';
import './symbols-panel.css';

/**
 * SymbolsPanel — the drawing's symbols (v0.228.7): a thumbnail, the name, how
 * many copies are in the drawing, and Place / Rename / Delete. Opened from
 * Select Shape's Path ▾ ▸ Symbols…. Symbols stay listed with no copies left
 * (the library keeps them); Delete is offered only then.
 */

const ICON = 14;

/** A small SVG of a symbol's master, as a data URL. */
export function symbolThumbnail(master: readonly PathSpec[]): string {
  const b = pathSpecsBounds(master as PathSpec[]);
  if (!b) return '';
  const stroke = Math.max(0, ...master.map((p) => (p.stroke ? p.stroke.size : 0)));
  const pad = stroke / 2 + 1;
  const defs: string[] = [];
  let n = 0;
  const defineGradient = (g: PathGradient) => {
    const id = `g${++n}`;
    defs.push(gradientElement(id, g));
    return id;
  };
  const body = master.map((p) => pathElement(p, defineGradient)).join('');
  const vb = `${b.x - pad} ${b.y - pad} ${Math.max(1, b.width + pad * 2)} ${Math.max(1, b.height + pad * 2)}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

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

const SymbolsPanel: Component = () => {
  const entries = createMemo<SymbolEntry[]>(() => symbolEntries(symbolLibrary(), docLayers()));
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const close = () => {
    setRenaming(null);
    setSymbolsPanelOpen(false);
  };
  return (
    <Show when={symbolsPanelOpen()}>
      <Portal>
        <Body entries={entries()} renaming={renaming()} setRenaming={setRenaming} close={close} />
      </Portal>
    </Show>
  );
};

const Body: Component<{
  entries: SymbolEntry[];
  renaming: string | null;
  setRenaming: (id: string | null) => void;
  close: () => void;
}> = (props) => {
  onMount(() => onCleanup(pushEscape(() => props.close())));
  const commitName = (id: string, value: string) => {
    props.setRenaming(null);
    const was = props.entries.find((e) => e.id === id)?.name;
    if (value.trim() && value.trim() !== was) vectorSelectionActions()?.renameSymbol(id, value);
  };
  return (
    <div class="symbols-panel" role="dialog" aria-label="Symbols" data-testid="symbols-panel">
      <div class="symbols-panel__head">
        <span class="symbols-panel__title">Symbols <LockBadge feature="vector-symbols" inline /></span>
        <button class="button button--icon" aria-label="Close Symbols" onClick={() => props.close()}>
          <X size={ICON} />
        </button>
      </div>
      <Show
        when={props.entries.length}
        fallback={<p class="symbols-panel__empty">No symbols yet. Select shapes with Select Shape (A), then Path ▾ ▸ New Symbol.</p>}
      >
        <ul class="symbols-panel__list">
          <For each={props.entries}>
            {(e) => (
              <li class="symbols-panel__item" data-testid={`symbol-${e.id}`}>
                <img class="symbols-panel__thumb" src={symbolThumbnail(e.master)} alt="" />
                <div class="symbols-panel__info">
                  <Show
                    when={props.renaming === e.id}
                    fallback={
                      <span class="symbols-panel__name" onDblClick={() => props.setRenaming(e.id)}>
                        {e.name}
                      </span>
                    }
                  >
                    <input
                      class="symbols-panel__rename"
                      data-testid="symbol-rename-input"
                      value={e.name}
                      maxLength={60}
                      aria-label="Symbol name"
                      ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })}
                      onKeyDown={(ev) => {
                        ev.stopPropagation();
                        if (ev.key === 'Enter') commitName(e.id, ev.currentTarget.value);
                        else if (ev.key === 'Escape') props.setRenaming(null);
                      }}
                      onBlur={(ev) => props.renaming === e.id && commitName(e.id, ev.currentTarget.value)}
                    />
                  </Show>
                  <span class="symbols-panel__count" data-testid="symbol-count">
                    {e.instances === 0 ? 'no copies' : `${e.instances} cop${e.instances === 1 ? 'y' : 'ies'}`}
                  </span>
                </div>
                <button
                  class="button button--icon"
                  data-testid="symbol-place"
                  data-tip="Place a copy in the middle of the view"
                  aria-label={`Place ${e.name}`}
                  onClick={() => vectorSelectionActions()?.placeSymbol(e.id)}
                >
                  <Stamp size={ICON} />
                </button>
                <button
                  class="button button--icon"
                  data-testid="symbol-edit"
                  data-tip={e.instances ? 'Edit the symbol in place through one of its copies — every copy updates when you leave (Esc)' : 'Place a copy to edit the symbol'}
                  aria-label={`Edit ${e.name}`}
                  disabled={!e.instances}
                  onClick={() => {
                    // Out of the way: the copy comes to the middle of the
                    // view, and Esc then leaves the symbol, not the panel.
                    props.close();
                    vectorSelectionActions()?.editSymbol(e.id);
                  }}
                >
                  <PenLine size={ICON} />
                </button>
                <button
                  class="button button--icon"
                  data-testid="symbol-rename"
                  data-tip="Rename (every copy too)"
                  aria-label={`Rename ${e.name}`}
                  onClick={() => props.setRenaming(e.id)}
                >
                  <Pencil size={ICON} />
                </button>
                <button
                  class="button button--icon"
                  data-testid="symbol-delete"
                  data-tip={e.instances ? 'In use: delete its copies (or Break Link) first' : 'Remove from the drawing’s symbols'}
                  aria-label={`Delete ${e.name}`}
                  disabled={e.instances > 0}
                  onClick={() => vectorSelectionActions()?.deleteSymbol(e.id)}
                >
                  <Trash2 size={ICON} />
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
};

export default SymbolsPanel;
