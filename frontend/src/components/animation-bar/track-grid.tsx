import { type Component, For, Show } from 'solid-js';
import ChevronUp from 'lucide-solid/icons/chevron-up';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Trash2 from 'lucide-solid/icons/trash-2';
import {
  addSheetAtColumn,
  addTrack,
  animationState,
  clearFrameSelection,
  deleteTrack,
  hasMarkRange,
  isFrameSelected,
  moveSheet,
  moveTrack,
  playRange,
  setScrubbing,
  setSelectMode,
  setSlot,
  tapFrame,
  toggleFrameSelected,
  totalSlots,
} from '../../state/animation-store';
import { flashNotice } from '../../state/ui-store';
import { sheetAtColumn, tracksOf, type Track } from '../../state/animation-tracks';
import { documentState, findLayerMeta, setActiveLayer } from '../../state/document-store';
import { keyTimes } from '../../engine/anim/motion';
import './track-grid.css';

/**
 * TrackGrid — the exposure sheet (docs/animation-tracks-spec.md): one row per
 * track, one column per frame of time. A sheet spans its hold, an empty cell
 * is a gap, and the current column is a line down every row.
 *
 * Rows read TOP-FIRST to match the Layers panel — the line track above the
 * colour track appears above it here too — while the model is bottom-first,
 * so the rendering reverses.
 *
 * Three kinds of tap, which is the whole interaction model:
 *   · a cell  — pick that drawing AND that moment (or Shift/Ctrl-tap to batch)
 *   · a gap   — go to that column on that row; double-tap to draw a new sheet
 *   · a label — switch rows, staying on the column you were on
 */

const LABEL_W = 136;

/** Which slot an x lands on inside a grid row (label gutter excluded). */
function slotAtX(el: HTMLElement, clientX: number, columns: number): number {
  const r = el.getBoundingClientRect();
  const per = (el.scrollWidth - LABEL_W) / Math.max(1, columns);
  return Math.max(0, Math.min(columns - 1, Math.floor((clientX - r.left + el.scrollLeft - LABEL_W) / Math.max(1, per))));
}

const TrackGrid: Component = () => {
  const tracks = (): Track[] => tracksOf(documentState.layers);
  /** Top-first, the way the Layers panel reads. */
  const rows = (): Track[] => [...tracks()].reverse();
  const columns = () => Math.max(1, totalSlots());
  const columnList = () => Array.from({ length: columns() }, (_, i) => i);
  // Sheets are CHILDREN of a track, so a top-level lookup finds nothing and
  // falls through to the raw id — search the tree.
  const nameOf = (id: string) => findLayerMeta(id)?.name ?? id;
  const activeId = () => documentState.activeLayerId;
  /** A track is current when the active layer is it or one of its sheets. */
  const isCurrentTrack = (t: Track) => t.id === activeId() || t.sheets.some((s) => s.id === activeId());
  /** Rows you can delete/reorder — a static layer isn't a track you can drop. */
  const trackCount = () => tracks().filter((t) => t.kind === 'sheets').length;

  const say = (why: string | null, ok: string) => flashNotice(why ?? ok);

  let rulerEl: HTMLDivElement | undefined;
  let scrubbing = false;
  const onRulerDown = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    e.preventDefault();
    scrubbing = true;
    setScrubbing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    setSlot(slotAtX(e.currentTarget, e.clientX, columns()));
  };
  const onRulerMove = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (scrubbing) setSlot(slotAtX(e.currentTarget, e.clientX, columns()));
  };
  const endScrub = () => {
    scrubbing = false;
    setScrubbing(false);
  };

  /** Tapping a cell picks that drawing AND that moment — both, like Callipeg. */
  const pickSheet = (sheetId: string, column: number) => {
    setActiveLayer(sheetId);
    setSlot(column);
  };

  /**
   * A batch selection is per-row: the timing ops read the ACTIVE track's
   * sheets, so an id from another row would be filtered straight back out.
   * Modifier-tapping a cell on another row therefore lands on that row first
   * and starts a fresh batch there, rather than appearing to do nothing.
   */
  const tapCell = (t: Track, sheetId: string, start: number, e: MouseEvent) => {
    const mods = { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
    const batching = mods.shiftKey || mods.ctrlKey || mods.metaKey || animationState.selectMode;
    if (batching && !isCurrentTrack(t)) {
      clearFrameSelection();
      pickSheet(sheetId, start);
      setSelectMode(true);
      toggleFrameSelected(sheetId);
      return;
    }
    if (!tapFrame(sheetId, mods)) pickSheet(sheetId, start);
  };

  /** Tapping a gap goes there; double-tapping draws a new sheet into it. */
  const tapGap = (t: Track, column: number) => {
    setSlot(column);
    if (!isCurrentTrack(t)) pickTrack(t);
  };
  const addSheetOn = (t: Track, column: number) => {
    if (!isCurrentTrack(t)) pickTrack(t);
    say(addSheetAtColumn(column), 'Drawing added');
  };

  // ── Drag a cell along its row: retiming, not reordering ──
  // A cell carries its drawing to another column (opening a gap, or holding it
  // back). Under the 4px threshold it's a tap, so selecting still works.
  let cellDrag: { id: string; startCol: number; startX: number; perCol: number; moved: boolean } | null = null;
  const onCellDown = (e: PointerEvent & { currentTarget: HTMLElement }, sheetId: string, start: number) => {
    const row = e.currentTarget.parentElement as HTMLElement | null;
    const perCol = row ? (row.scrollWidth - LABEL_W) / Math.max(1, columns()) : 0;
    cellDrag = { id: sheetId, startCol: start, startX: e.clientX, perCol, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onCellMove = (e: PointerEvent) => {
    if (!cellDrag || cellDrag.perCol <= 0) return;
    const delta = Math.round((e.clientX - cellDrag.startX) / cellDrag.perCol);
    if (!cellDrag.moved && Math.abs(e.clientX - cellDrag.startX) < 4) return;
    cellDrag.moved = true;
    moveSheet(cellDrag.id, cellDrag.startCol + delta);
  };
  const onCellUp = (t: Track, sheetId: string, start: number, e: MouseEvent) => {
    if (cellDrag && !cellDrag.moved) tapCell(t, sheetId, start, e);
    cellDrag = null;
  };
  /** Tapping a row label moves you to that track without changing the column. */
  const pickTrack = (t: Track) => {
    if (t.kind === 'static') {
      setActiveLayer(t.id);
      return;
    }
    const at = sheetAtColumn(t, animationState.slot);
    setActiveLayer(at ? at.id : (t.sheets[0]?.id ?? t.id));
  };

  const gridCols = () => `${LABEL_W}px repeat(${columns()}, minmax(14px, 1fr))`;
  const outside = (c: number) => hasMarkRange() && (c < playRange().lo || c > playRange().hi);

  return (
    <div class="track-grid">
      <div
        class="track-grid__row track-grid__row--ruler"
        ref={rulerEl}
        style={{ 'grid-template-columns': gridCols() }}
        role="slider"
        aria-label="Timeline"
        aria-valuemin={1}
        aria-valuemax={columns()}
        aria-valuenow={animationState.slot + 1}
        onPointerDown={onRulerDown}
        onPointerMove={onRulerMove}
        onPointerUp={endScrub}
        onPointerCancel={endScrub}
      >
        <span class="track-grid__label track-grid__label--head">Tracks</span>
        <For each={columnList()}>
          {(c) => (
            <span
              class="track-grid__tick"
              classList={{ 'is-current': animationState.slot === c, 'is-outside': outside(c) }}
            >
              <Show when={c % 5 === 0 || columns() <= 12}>{c + 1}</Show>
              <Show when={animationState.markers.some((m) => m.slot === c)}>
                <span
                  class="track-grid__marker"
                  style={{ background: animationState.markers.find((m) => m.slot === c)!.color }}
                />
              </Show>
            </span>
          )}
        </For>
      </div>

      <For each={rows()}>
        {(t) => (
          <div class="track-grid__row" style={{ 'grid-template-columns': gridCols() }}>
            {/* The label is a row of controls, not one button — a name button
                nested inside another button isn't valid, and the reorder/delete
                controls have to be reachable by keyboard too. */}
            <div class="track-grid__label" classList={{ 'is-current': isCurrentTrack(t) }}>
              <button
                class="track-grid__name"
                classList={{ 'is-static': t.kind === 'static' }}
                data-tip={t.kind === 'static' ? `${nameOf(t.id)} — shows on every frame` : nameOf(t.id)}
                onClick={() => pickTrack(t)}
              >
                {nameOf(t.id)}
              </button>
              <Show when={t.kind === 'sheets'}>
                <span class="track-grid__row-ops">
                  {/* Rows ARE the compositing order, so moving one up puts that
                      track in front — the line over the colour. */}
                  <button
                    class="track-grid__row-op"
                    aria-label={`Move ${nameOf(t.id)} up`}
                    data-tip="Move this track in front"
                    onClick={() => say(moveTrack(t.id, 1), 'Track moved up')}
                  >
                    <ChevronUp size={11} />
                  </button>
                  <button
                    class="track-grid__row-op"
                    aria-label={`Move ${nameOf(t.id)} down`}
                    data-tip="Move this track behind"
                    onClick={() => say(moveTrack(t.id, -1), 'Track moved down')}
                  >
                    <ChevronDown size={11} />
                  </button>
                  <button
                    class="track-grid__row-op track-grid__row-op--danger"
                    aria-label={`Delete track ${nameOf(t.id)}`}
                    data-tip="Delete this track and every drawing on it"
                    disabled={trackCount() <= 1}
                    onClick={() => say(deleteTrack(t.id), 'Track deleted')}
                  >
                    <Trash2 size={11} />
                  </button>
                </span>
              </Show>
            </div>
            <Show
              when={t.kind === 'sheets'}
              fallback={
                <span class="track-grid__static" style={{ 'grid-column': `2 / span ${columns()}` }}>
                  every frame
                </span>
              }
            >
              {/* Gaps first, so the sheets and the playhead paint over them.
                  They're real buttons: an empty column is where a new drawing
                  goes, and it needs somewhere to tap. */}
              <For each={columnList()}>
                {(c) => (
                  <Show when={!sheetAtColumn(t, c)}>
                    <button
                      class="track-grid__gap"
                      style={{ 'grid-column': `${c + 2} / span 1` }}
                      aria-label={`Empty frame ${c + 1} on ${nameOf(t.id)}`}
                      data-tip="Empty — double-tap to add a drawing here"
                      onClick={() => tapGap(t, c)}
                      onDblClick={() => addSheetOn(t, c)}
                    />
                  </Show>
                )}
              </For>
              <Show when={animationState.slot < columns()}>
                <span
                  class="track-grid__playhead"
                  style={{ 'grid-column': `${animationState.slot + 2} / span 1` }}
                />
              </Show>
              <For each={t.sheets}>
                {(s) => (
                  <button
                    class="track-grid__cell"
                    classList={{
                      'is-active': s.id === activeId(),
                      'is-selected': isFrameSelected(s.id),
                      'is-under-playhead':
                        animationState.slot >= s.start && animationState.slot < s.start + s.hold,
                    }}
                    style={{ 'grid-column': `${s.start + 2} / span ${s.hold}` }}
                    data-tip={`${nameOf(s.id)} — frame ${s.start + 1}${s.hold > 1 ? `–${s.start + s.hold}` : ''} · drag to retime, Shift/Ctrl-tap to select`}
                    aria-label={`${nameOf(s.id)} at frame ${s.start + 1}`}
                    aria-pressed={isFrameSelected(s.id)}
                    onPointerDown={(e) => onCellDown(e, s.id, s.start)}
                    onPointerMove={onCellMove}
                    onPointerUp={(e) => onCellUp(t, s.id, s.start, e)}
                    onPointerCancel={() => { cellDrag = null; }}
                  >
                    {/* An x-sheet reads as numbered exposures; the name is in
                        the tooltip, where a long layer name can't crowd out
                        the timing. */}
                    <span class="track-grid__cell-name">{t.sheets.indexOf(s) + 1}</span>
                  </button>
                )}
              </For>
            </Show>
            {/* Motion keys (A1): a diamond under each keyed column, drawn over
                the cells but never in the way of a tap on them. */}
            <For each={keyTimes(documentState.layers.find((n) => n.id === t.id)?.animMotion).filter((c) => c < columns())}>
              {(c) => (
                <span
                  class="track-grid__key"
                  style={{ 'grid-column': `${c + 2} / span 1` }}
                  data-testid={`track-key-${t.id}-${c}`}
                  aria-label={`Motion key at frame ${c + 1}`}
                />
              )}
            </For>
          </div>
        )}
      </For>

      <div class="track-grid__add-row">
        <button
          class="track-grid__add"
          data-tip="Add an empty track above this one"
          onClick={() => say(addTrack(), 'Track added')}
        >
          + Track
        </button>
        <button
          class="track-grid__add"
          data-tip="Add a drawing to this track at the playhead"
          onClick={() => say(addSheetAtColumn(), 'Drawing added')}
        >
          + Drawing
        </button>
      </div>
    </div>
  );
};

export default TrackGrid;
