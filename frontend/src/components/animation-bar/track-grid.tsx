import { type Component, For, Show } from 'solid-js';
import {
  addTrack,
  animationState,
  hasMarkRange,
  moveSheet,
  playRange,
  setScrubbing,
  setSlot,
  totalSlots,
} from '../../state/animation-store';
import { flashNotice } from '../../state/ui-store';
import { sheetAtColumn, tracksOf, type Track } from '../../state/animation-tracks';
import { documentState, findLayerMeta, setActiveLayer } from '../../state/document-store';
import './track-grid.css';

/**
 * TrackGrid — the exposure sheet (docs/animation-tracks-spec.md): one row per
 * track, one column per frame of time. A sheet spans its hold, an empty cell
 * is a gap, and the current column is a line down every row.
 *
 * Rows read TOP-FIRST to match the Layers panel — the line track above the
 * colour track appears above it here too — while the model is bottom-first,
 * so the rendering reverses.
 */

const LABEL_W = 92;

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
  // Sheets are CHILDREN of a track, so a top-level lookup finds nothing and
  // falls through to the raw id — search the tree.
  const nameOf = (id: string) => findLayerMeta(id)?.name ?? id;
  const activeId = () => documentState.activeLayerId;
  /** A track is current when the active layer is it or one of its sheets. */
  const isCurrentTrack = (t: Track) => t.id === activeId() || t.sheets.some((s) => s.id === activeId());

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
  const onCellUp = (sheetId: string, start: number) => {
    if (cellDrag && !cellDrag.moved) pickSheet(sheetId, start);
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
        <For each={Array.from({ length: columns() }, (_, i) => i)}>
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
            <button
              class="track-grid__label"
              classList={{ 'is-current': isCurrentTrack(t), 'is-static': t.kind === 'static' }}
              data-tip={t.kind === 'static' ? `${nameOf(t.id)} — shows on every frame` : nameOf(t.id)}
              onClick={() => pickTrack(t)}
            >
              {nameOf(t.id)}
            </button>
            <Show
              when={t.kind === 'sheets'}
              fallback={
                <span class="track-grid__static" style={{ 'grid-column': `2 / span ${columns()}` }}>
                  every frame
                </span>
              }
            >
              {/* Empty cells are the gaps; a sheet spans its hold. */}
              <For each={Array.from({ length: columns() }, (_, i) => i)}>
                {(c) => (
                  <Show when={animationState.slot === c}>
                    <span class="track-grid__playhead" style={{ 'grid-column': `${c + 2} / span 1` }} />
                  </Show>
                )}
              </For>
              <For each={t.sheets}>
                {(s) => (
                  <button
                    class="track-grid__cell"
                    classList={{
                      'is-active': s.id === activeId(),
                      'is-under-playhead':
                        animationState.slot >= s.start && animationState.slot < s.start + s.hold,
                    }}
                    style={{ 'grid-column': `${s.start + 2} / span ${s.hold}` }}
                    data-tip={`${nameOf(s.id)} — frame ${s.start + 1}${s.hold > 1 ? `–${s.start + s.hold}` : ''} · drag to retime`}
                    aria-label={`${nameOf(s.id)} at frame ${s.start + 1}`}
                    onPointerDown={(e) => onCellDown(e, s.id, s.start)}
                    onPointerMove={onCellMove}
                    onPointerUp={() => onCellUp(s.id, s.start)}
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
          </div>
        )}
      </For>

      <div class="track-grid__add-row">
        <button
          class="track-grid__add"
          data-tip="Add an empty track above this one"
          onClick={() => {
            const why = addTrack();
            flashNotice(why ?? 'Track added');
          }}
        >
          + Track
        </button>
      </div>
    </div>
  );
};

export default TrackGrid;
