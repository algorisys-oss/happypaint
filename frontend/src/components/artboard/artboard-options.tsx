import { type Component, createSignal, For, Show } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import Maximize from 'lucide-solid/icons/maximize';
import Download from 'lucide-solid/icons/download';
import Copy from 'lucide-solid/icons/copy';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import { ARTBOARD_PRESETS } from '../../engine/artboards';
import './artboard-options.css';
import {
  artboardActions,
  artboardList,
  artboardMovesArt,
  exportArtboards,
  ARTBOARD_SCALES,
  type ArtboardFormat,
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
  const [format, setFormat] = createSignal<ArtboardFormat>('png');
  const [scale, setScale] = createSignal(1);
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
      <Show when={artboardList().length > 1}>
        <select
          class="brush-panel__select"
          data-testid="artboard-pick"
          aria-label="Go to artboard"
          data-tip="The artboards, in export order: pick one to select it and bring it into view"
          value={sel()?.id ?? ''}
          onChange={(e) => e.currentTarget.value && artboardActions()?.reveal(e.currentTarget.value)}
        >
          <option value="" disabled selected={!sel()}>
            Artboards…
          </option>
          <For each={artboardList()}>{(b, i) => <option value={b.id} selected={sel()?.id === b.id}>{`${i() + 1}. ${b.name}`}</option>}</For>
        </select>
      </Show>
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
        <button
          class="button button--icon"
          data-testid="artboard-duplicate"
          data-tip="Duplicate the artboard beside the others, with its artwork when Move artwork is on (or Alt+drag a board)"
          aria-label="Duplicate artboard"
          onClick={() => {
            const b = sel();
            if (b) artboardActions()?.duplicate(b.id);
          }}
        >
          <Copy size={ICON} />
        </button>
        <Show when={artboardList().length > 1}>
          <button
            class="button button--icon"
            data-testid="artboard-earlier"
            data-tip="Earlier in the export order"
            aria-label="Move artboard earlier"
            disabled={artboardList()[0]?.id === sel()?.id}
            onClick={() => {
              const b = sel();
              if (b) artboardActions()?.reorder(b.id, -1);
            }}
          >
            <ChevronLeft size={ICON} />
          </button>
          <button
            class="button button--icon"
            data-testid="artboard-later"
            data-tip="Later in the export order"
            aria-label="Move artboard later"
            disabled={artboardList()[artboardList().length - 1]?.id === sel()?.id}
            onClick={() => {
              const b = sel();
              if (b) artboardActions()?.reorder(b.id, 1);
            }}
          >
            <ChevronRight size={ICON} />
          </button>
        </Show>
      </Show>
      <label class="toolbar__control" data-tip="Moving or duplicating an artboard takes the artwork on it: the paint inside it and the vector shapes and text centred on it">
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
        onChange={(e) => setFormat(e.currentTarget.value as ArtboardFormat)}
      >
        <option value="png">PNG</option>
        <option value="jpeg">JPEG</option>
        <option value="svg">SVG</option>
        <option value="pdf">PDF</option>
        <option value="pdf-image">PDF (flattened image)</option>
      </select>
      <Show when={format() !== 'svg' && format() !== 'pdf'}>
        <select
          class="brush-panel__select"
          data-testid="artboard-export-scale"
          aria-label="Artboard export scale"
          data-tip="Export size: 2× and 3× are for high-density screens (files end @2x, @3x). In a PDF it sets the image resolution; the page size stays."
          value={String(scale())}
          onChange={(e) => setScale(Number(e.currentTarget.value))}
        >
          <For each={ARTBOARD_SCALES}>{(k) => <option value={String(k)}>{k}×</option>}</For>
        </select>
      </Show>
      <button
        class="button button--ghost"
        data-testid="artboard-export"
        data-tip="Export each artboard as its own file (several come as one .zip; PDF: one page each)"
        disabled={!artboardList().length}
        onClick={() => void exportArtboards(format(), undefined, scale())}
      >
        <Download size={ICON} /> Export
      </button>
    </div>
  );
};
