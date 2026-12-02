import { type Component, createSignal, For, Show } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import Maximize from 'lucide-solid/icons/maximize';
import Download from 'lucide-solid/icons/download';
import { ARTBOARD_PRESETS } from '../../engine/artboards';
import './artboard-options.css';
import {
  artboardActions,
  artboardList,
  artboardMovesArt,
  exportArtboards,
  selectedArtboard,
  setArtboardMovesArt,
} from '../../state/artboard-store';

const ICON = 16;

/**
 * The Artboard tool's options bar: the selected board's name and size (or,
 * with none selected, a preset for a new one), carry-artwork, delete, fit the
 * canvas, and export every board as files.
 */
export const ArtboardOptions: Component = () => {
  const [format, setFormat] = createSignal<'png' | 'jpeg' | 'svg'>('png');
  const sel = selectedArtboard;
  const update = (patch: Parameters<NonNullable<ReturnType<typeof artboardActions>>['update']>[1]) => {
    const b = sel();
    if (b) artboardActions()?.update(b.id, patch);
  };
  const preset = (i: number) => {
    const p = ARTBOARD_PRESETS[i];
    if (!p) return;
    const b = sel();
    if (b) update({ width: p.width, height: p.height });
    else artboardActions()?.add(p.width, p.height);
  };

  return (
    <div class="toolbar__group" role="group" aria-label="Artboards">
      <Show
        when={sel()}
        fallback={
          <span class="toolbar__label" data-testid="artboard-hint">
            {artboardList().length ? 'Click an artboard · drag on empty canvas for a new one' : 'Drag on the canvas to draw an artboard'}
          </span>
        }
      >
        {(b) => (
          <>
            <input
              class="toolbar__value toolbar__value--edit artboard-name"
              data-testid="artboard-name"
              aria-label="Artboard name"
              value={b().name}
              onChange={(e) => update({ name: e.currentTarget.value })}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <label class="toolbar__control" data-tip="Artboard width (px)">
              W
              <input
                class="toolbar__value toolbar__value--edit"
                type="number"
                min="8"
                data-testid="artboard-width"
                aria-label="Artboard width"
                value={b().width}
                onChange={(e) => update({ width: Number(e.currentTarget.value) })}
                onKeyDown={(e) => e.stopPropagation()}
              />
            </label>
            <label class="toolbar__control" data-tip="Artboard height (px)">
              H
              <input
                class="toolbar__value toolbar__value--edit"
                type="number"
                min="8"
                data-testid="artboard-height"
                aria-label="Artboard height"
                value={b().height}
                onChange={(e) => update({ height: Number(e.currentTarget.value) })}
                onKeyDown={(e) => e.stopPropagation()}
              />
            </label>
          </>
        )}
      </Show>
      <select
        class="brush-panel__select"
        data-testid="artboard-preset"
        aria-label={sel() ? 'Resize the artboard to a preset' : 'Add an artboard of a preset size'}
        data-tip={sel() ? 'Resize the selected artboard to a common size' : 'Add an artboard of a common size, beside the others'}
        value=""
        onChange={(e) => {
          preset(Number(e.currentTarget.value));
          e.currentTarget.value = '';
        }}
      >
        <option value="" disabled selected>
          {sel() ? 'Size…' : 'New…'}
        </option>
        <For each={ARTBOARD_PRESETS}>{(p, i) => <option value={i()}>{p.label}</option>}</For>
      </select>
      <button
        class="button button--icon"
        data-testid="artboard-add"
        data-tip="New artboard the size of the selected one (or 1080 × 1080), beside the others"
        aria-label="New artboard"
        onClick={() => {
          const b = sel();
          artboardActions()?.add(b?.width ?? 1080, b?.height ?? 1080);
        }}
      >
        <Plus size={ICON} />
      </button>
      <Show when={sel()}>
        <button
          class="button button--icon"
          data-testid="artboard-delete"
          data-tip="Delete the artboard (Delete). The artwork on it stays"
          aria-label="Delete artboard"
          onClick={() => {
            const b = sel();
            if (b) artboardActions()?.remove(b.id);
          }}
        >
          <Trash2 size={ICON} />
        </button>
      </Show>
      <label class="toolbar__control" data-tip="Moving an artboard moves the vector shapes and text on it (paint stays where it is)">
        <input
          type="checkbox"
          data-testid="artboard-move-art"
          checked={artboardMovesArt()}
          onChange={(e) => setArtboardMovesArt(e.currentTarget.checked)}
        />
        Move artwork
      </label>
      <button
        class="button button--icon"
        data-testid="artboard-fit"
        data-tip="Fit the canvas to the artboards, with a 40 px margin (paint outside it is cropped; undo puts it back)"
        aria-label="Fit canvas to artboards"
        disabled={!artboardList().length}
        onClick={() => artboardActions()?.fitCanvas()}
      >
        <Maximize size={ICON} />
      </button>
      <select
        class="brush-panel__select"
        data-testid="artboard-export-format"
        aria-label="Artboard export format"
        value={format()}
        onChange={(e) => setFormat(e.currentTarget.value as 'png' | 'jpeg' | 'svg')}
      >
        <option value="png">PNG</option>
        <option value="jpeg">JPEG</option>
        <option value="svg">SVG</option>
      </select>
      <button
        class="button button--ghost"
        data-testid="artboard-export"
        data-tip="Export each artboard as its own file (several come as one .zip)"
        disabled={!artboardList().length}
        onClick={() => void exportArtboards(format())}
      >
        <Download size={ICON} /> Export
      </button>
    </div>
  );
};
