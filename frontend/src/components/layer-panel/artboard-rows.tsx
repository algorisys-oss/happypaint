import { type Component, createSignal, For, Show } from 'solid-js';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Frame from 'lucide-solid/icons/frame';
import Trash2 from 'lucide-solid/icons/trash-2';
import GripVertical from 'lucide-solid/icons/grip-vertical';
import { artboardActions, artboardList, selectedArtboardId } from '../../state/artboard-store';

/**
 * artboard-rows — the drawing's artboards at the top of the Layers panel
 * (v0.241.15), in export order, as Illustrator's Artboards panel lists them.
 * A click selects the board and brings it into view; double-click the name to
 * rename it; drag a row to change the export order; the bin deletes the board
 * (its artwork stays). Each change is one undo step, through the same
 * actions as the Artboard tool's options bar. Shown only when there are
 * boards.
 */

/** The section folded shut (UI state only, not saved). */
const [folded, setFolded] = createSignal(false);

export const ArtboardRows: Component = () => {
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [dragId, setDragId] = createSignal<string | null>(null);
  const [dropAt, setDropAt] = createSignal<{ id: string; where: 'above' | 'below' } | null>(null);
  const whereOn = (e: DragEvent): 'above' | 'below' => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    return e.clientY - r.top < r.height / 2 ? 'above' : 'below';
  };
  const drop = (target: string, where: 'above' | 'below') => {
    const from = dragId();
    setDragId(null);
    setDropAt(null);
    const list = artboardList();
    const i = list.findIndex((b) => b.id === from);
    const t = list.findIndex((b) => b.id === target);
    if (!from || from === target || i < 0 || t < 0) return;
    // The index the board ends up at once it is taken out of the list.
    let to = where === 'above' ? t : t + 1;
    if (i < to) to -= 1;
    if (to !== i) artboardActions()?.moveTo(from, to);
  };
  const rename = (id: string, name: string) => {
    setRenaming(null);
    const b = artboardList().find((x) => x.id === id);
    if (b && name.trim() && name.trim() !== b.name) artboardActions()?.update(id, { name: name.trim() });
  };

  return (
    <Show when={artboardList().length > 0}>
      <section class="artboard-rows" data-testid="artboard-rows" aria-label="Artboards">
        <button
          class="artboard-rows__head"
          data-testid="artboard-rows-toggle"
          aria-expanded={!folded()}
          title="The artboards, in export order"
          onClick={() => setFolded(!folded())}
        >
          {folded() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          Artboards
          <span class="artboard-rows__count">{artboardList().length}</span>
        </button>
        <Show when={!folded()}>
          <For each={artboardList()}>
            {(b, i) => (
              <div
                class="vector-rows__row artboard-rows__row"
                classList={{
                  'is-selected': selectedArtboardId() === b.id,
                  'is-drop-above': dropAt()?.id === b.id && dropAt()?.where === 'above',
                  'is-drop-below': dropAt()?.id === b.id && dropAt()?.where === 'below',
                }}
                data-testid="artboard-row"
                data-artboard-id={b.id}
                draggable={renaming() !== b.id}
                onDragStart={(e) => {
                  setDragId(b.id);
                  e.dataTransfer?.setData('text/plain', b.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!dragId() || dragId() === b.id) return;
                  e.preventDefault();
                  setDropAt({ id: b.id, where: whereOn(e) });
                }}
                onDragLeave={() => setDropAt((d) => (d?.id === b.id ? null : d))}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(b.id, whereOn(e));
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropAt(null);
                }}
              >
                <span class="vector-rows__grip" aria-hidden="true" title="Drag to change the export order">
                  <GripVertical size={12} />
                </span>
                <Show
                  when={renaming() === b.id}
                  fallback={
                    <button
                      class="vector-rows__name"
                      data-testid="artboard-row-name"
                      title="Select the artboard and bring it into view · double-click to rename"
                      onClick={() => artboardActions()?.reveal(b.id)}
                      onDblClick={() => setRenaming(b.id)}
                    >
                      <Frame size={12} />
                      <span class="artboard-rows__index">{i() + 1}.</span>
                      <span class="artboard-rows__label">{b.name}</span>
                      <span class="vector-rows__note">
                        {b.width} × {b.height}
                      </span>
                    </button>
                  }
                >
                  <input
                    class="vector-rows__rename"
                    data-testid="artboard-row-rename"
                    value={b.name}
                    ref={(el) => queueMicrotask(() => (el.focus(), el.select()))}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') rename(b.id, e.currentTarget.value);
                      else if (e.key === 'Escape') setRenaming(null);
                    }}
                    onBlur={(e) => rename(b.id, e.currentTarget.value)}
                  />
                </Show>
                <button
                  class="button button--icon button--bare"
                  data-testid="artboard-row-delete"
                  aria-label={`Delete ${b.name}`}
                  title="Delete the artboard (its artwork stays)"
                  onClick={() => artboardActions()?.remove(b.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </For>
        </Show>
      </section>
    </Show>
  );
};
