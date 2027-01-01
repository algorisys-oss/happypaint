import { type Component, createSignal, For, Show } from 'solid-js';
import ChevronUp from 'lucide-solid/icons/chevron-up';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Trash2 from 'lucide-solid/icons/trash-2';
import {
  addSheetAtColumn,
  activeTrack,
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
import {
  clampKeyShift,
  clearKeySelection,
  keyRows,
  keySelection,
  motionTarget,
  moveKeysOn,
  selectedKeyTimes,
  selectingKeys,
  selectKeysBetween,
  setMotionPart,
  shiftSelectedKeys,
  toggleKeySelected,
} from '../../state/animation-motion';
import { motionNode, pickShapeNode } from '../../state/shape-motion';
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

/** A row that holds motion keys, and how to move to it. */
interface Row {
  id: string;
  pick: () => void;
}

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
  const nameOf = (id: string) => motionNode(id)?.name ?? id;
  const activeId = () => documentState.activeLayerId;
  /** A track is current when the active layer is it or anywhere inside it. */
  const isCurrentTrack = (t: Track) => t.id === activeTrack()?.id;
  /** The drawing the active layer is, or sits in. */
  const isCurrentSheet = (id: string) => id === activeId() || (!!activeId() && !!findLayerMeta(activeId()!, findLayerMeta(id)?.children ?? []));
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

  // ── Drag a motion key (A1) along its row: retimes every key at that frame ──
  // Dragging a selected key carries the whole selection. Under 4 px it's a
  // tap: go to that frame on that track, or, with Select keys on (or Shift /
  // Ctrl / Cmd held), add the key to the selection or take it out.
  const [keyDrag, setKeyDrag] = createSignal<{
    row: Row;
    from: number;
    /** Every key that moves with it, by track (just this one, or the selection). */
    group: Map<string, number[]>;
    /** Whether that is the selection. */
    selected: boolean;
    delta: number;
    startX: number;
    perCol: number;
    moved: boolean;
  } | null>(null);
  const motionOf = (t: Row) => motionNode(t.id)?.animMotion;
  const perColOf = (row: HTMLElement | null) => (row ? (row.scrollWidth - LABEL_W) / Math.max(1, columns()) : 0);
  const onKeyDown = (e: PointerEvent & { currentTarget: HTMLElement }, t: Row, c: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const selected = selectedKeyTimes(t.id).includes(c);
    setKeyDrag({
      row: t,
      from: c,
      group: new Map(selected ? keySelection().map((s) => [s.node.id, s.times]) : [[t.id, [c]]]),
      selected,
      delta: 0,
      startX: e.clientX,
      perCol: perColOf(e.currentTarget.parentElement),
      moved: false,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onKeyMove = (e: PointerEvent) => {
    const d = keyDrag();
    if (!d || d.perCol <= 0) return;
    if (!d.moved && Math.abs(e.clientX - d.startX) < 4) return;
    setKeyDrag({ ...d, delta: clampKeyShift([...d.group.values()].flat(), (e.clientX - d.startX) / d.perCol), moved: true });
  };
  const onKeyUp = (e: PointerEvent) => {
    const d = keyDrag();
    setKeyDrag(null);
    if (!d) return;
    const t = d.row;
    if (!d.moved) {
      tapKey(t, d.from, e.shiftKey || e.ctrlKey || e.metaKey);
      return;
    }
    if (d.delta !== 0) {
      const done = d.selected ? shiftSelectedKeys(d.delta) : moveKeysOn(t.id, d.from, d.from + d.delta);
      const n = [...d.group.values()].flat().length;
      if (done) say(null, n > 1 ? `${n} keys moved` : `Key moved to frame ${d.from + d.delta + 1}`);
    }
    t.pick();
    setSlot(d.from + d.delta);
  };
  const tapKey = (t: Row, c: number, modifier: boolean) => {
    t.pick();
    if (modifier || selectingKeys()) {
      toggleKeySelected(t.id, c);
      return;
    }
    clearKeySelection();
    setSlot(c);
  };
  const keyIsMoving = (t: Row, c: number) => {
    const d = keyDrag();
    return !!d && d.moved && !!d.group.get(t.id)?.includes(c);
  };

  // ── Box-select keys: Select keys mode puts a catcher over each row ──
  // A drag selects the keys it spans (Shift adds to the selection), on every
  // row it reaches the middle of: a finger wobbles into the next one. A tap
  // counts anywhere in a column, since a diamond is a small target for a
  // finger: it toggles the key there, or goes to the frame when there is none.
  const [keyBox, setKeyBox] = createSignal<{ tracks: string[]; a: number; b: number; startX: number; startY: number; moved: boolean } | null>(null);
  const boxSlot = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const c = Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * columns());
    return Math.max(0, Math.min(columns() - 1, c));
  };
  let gridEl: HTMLDivElement | undefined;
  /** The rows between where the drag began (row `from`) and `y`. */
  const boxTracks = (from: string, y0: number, y: number): string[] => {
    const [lo, hi] = y0 <= y ? [y0, y] : [y, y0];
    return [...(gridEl?.querySelectorAll<HTMLElement>('[data-key-row]') ?? [])]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        return el.dataset.keyRow === from || (mid >= lo && mid <= hi);
      })
      .map((el) => el.dataset.keyRow!);
  };
  const onBoxDown = (e: PointerEvent & { currentTarget: HTMLElement }, t: Row) => {
    if (e.button !== 0) return;
    const c = boxSlot(e);
    setKeyBox({ tracks: [t.id], a: c, b: c, startX: e.clientX, startY: e.clientY, moved: false });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onBoxMove = (e: PointerEvent & { currentTarget: HTMLElement }, t: Row) => {
    const d = keyBox();
    if (!d) return;
    const rowsNow = boxTracks(t.id, d.startY, e.clientY);
    if (!d.moved && Math.abs(e.clientX - d.startX) < 4 && rowsNow.length < 2) return;
    setKeyBox({ ...d, tracks: rowsNow, b: boxSlot(e), moved: true });
  };
  const onBoxUp = (e: PointerEvent, t: Row) => {
    const d = keyBox();
    setKeyBox(null);
    if (!d) return;
    if (d.moved) {
      t.pick();
      selectKeysBetween(d.tracks, d.a, d.b, e.shiftKey);
    } else if (keyTimes(motionOf(t)).includes(d.a)) {
      tapKey(t, d.a, true);
    } else {
      t.pick();
      setSlot(d.a);
    }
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

  // ── Rows that hold keys: a track, or a part of it on a row of its own ──
  const trackRow = (t: Track): Row => ({
    id: t.id,
    pick: () => {
      if (!isCurrentTrack(t)) pickTrack(t);
      setMotionPart('whole');
    },
  });
  /** The layer you are on stays when it is inside the part. */
  const partRow = (id: string): Row => ({
    id,
    pick: () => {
      const shape = motionNode(id);
      if (shape?.shape) {
        if (motionTarget()?.id !== id) pickShapeNode(shape);
        setMotionPart(id);
        return;
      }
      const node = findLayerMeta(id);
      if (!node) return;
      if (!activeId() || !findLayerMeta(activeId()!, [node])) setActiveLayer(id);
      setMotionPart(id);
    },
  });
  const partIds = (t: Track): string[] => {
    const rows = keyRows();
    const at = rows.findIndex((r) => r.node.id === t.id);
    const end = rows.findIndex((r, i) => i > at && !r.part);
    return rows.slice(at + 1, end < 0 ? undefined : end).map((r) => r.node.id);
  };

  /** A row's keys: a diamond under each keyed column, drawn over the cells but
   *  never in the way of a tap on them, and the catcher of Select keys mode. */
  const KeyLane: Component<{ row: Row }> = (props) => (
    <>
      <Show when={selectingKeys()}>
        <div
          class="track-grid__key-catcher"
          style={{ 'grid-column': `2 / span ${columns()}` }}
          data-key-row={props.row.id}
          data-testid={`track-key-catcher-${props.row.id}`}
          onPointerDown={(e) => onBoxDown(e, props.row)}
          onPointerMove={(e) => onBoxMove(e, props.row)}
          onPointerUp={(e) => onBoxUp(e, props.row)}
          onPointerCancel={() => setKeyBox(null)}
        />
        <Show when={keyBox()?.moved && keyBox()?.tracks.includes(props.row.id)}>
          <span
            class="track-grid__key-box"
            style={{
              'grid-column': `${Math.min(keyBox()!.a, keyBox()!.b) + 2} / span ${Math.abs(keyBox()!.a - keyBox()!.b) + 1}`,
            }}
          />
        </Show>
      </Show>
      <For each={keyTimes(motionOf(props.row)).filter((c) => c < columns())}>
        {(c) => (
          <button
            class="track-grid__key"
            classList={{
              'is-dragging': keyIsMoving(props.row, c),
              'is-selected': selectedKeyTimes(props.row.id).includes(c),
            }}
            style={{ 'grid-column': `${(keyIsMoving(props.row, c) ? c + keyDrag()!.delta : c) + 2} / span 1` }}
            data-testid={`track-key-${props.row.id}-${c}`}
            aria-label={`Motion key at frame ${c + 1} on ${nameOf(props.row.id)}`}
            aria-pressed={selectedKeyTimes(props.row.id).includes(c)}
            data-tip="Motion key — tap to go to it, drag to retime, Shift/Ctrl-tap to select"
            onPointerDown={(e) => onKeyDown(e, props.row, c)}
            onPointerMove={onKeyMove}
            onPointerUp={onKeyUp}
            onPointerCancel={() => setKeyDrag(null)}
          />
        )}
      </For>
    </>
  );

  const gridCols = () => `${LABEL_W}px repeat(${columns()}, minmax(14px, 1fr))`;
  const outside = (c: number) => hasMarkRange() && (c < playRange().lo || c > playRange().hi);

  return (
    <div class="track-grid" ref={gridEl}>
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
          <>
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
                      'is-active': isCurrentSheet(s.id),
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
            <KeyLane row={trackRow(t)} />
          </div>
          <For each={partIds(t)}>
            {(id) => {
              const row = partRow(id);
              return (
                <div class="track-grid__row track-grid__row--part" data-testid={`track-part-${id}`} style={{ 'grid-template-columns': gridCols() }}>
                  <div class="track-grid__label" classList={{ 'is-current': motionTarget()?.id === id }}>
                    <button class="track-grid__name" data-tip={`${nameOf(id)} — a part of ${nameOf(t.id)}, with keys of its own`} onClick={row.pick}>
                      ↳ {nameOf(id)}
                    </button>
                  </div>
                  <span class="track-grid__static" style={{ 'grid-column': `2 / span ${columns()}` }} />
                  <Show when={animationState.slot < columns()}>
                    <span class="track-grid__playhead" style={{ 'grid-column': `${animationState.slot + 2} / span 1` }} />
                  </Show>
                  <KeyLane row={row} />
                </div>
              );
            }}
          </For>
          </>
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
