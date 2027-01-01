/**
 * Motion panel — keyframed movement of the track you are on (animation A1,
 * slice 1). Every value shown is the one at the playhead; changing it keys
 * that property there. Touch first: every action is a button or a slider,
 * no step needs a keyboard (tablet rule).
 */

import { type Component, For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import Diamond from 'lucide-solid/icons/diamond';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Move from 'lucide-solid/icons/move';
import Crosshair from 'lucide-solid/icons/crosshair';
import ListChecks from 'lucide-solid/icons/list-checks';
import Group from 'lucide-solid/icons/group';
import Spline from 'lucide-solid/icons/spline';
import type { Ease } from '../../engine/anim/keyframes';
import { cloneMotion, easeAt, keyTimes, MOTION_PROPS, motionProps, type AnimMotion, type MotionProp } from '../../engine/anim/motion';
import { animationState, inTracksMode, motionOnCanvas, setMotionDrag, setPivotMode, setRouteMode, totalSlots } from '../../state/animation-store';
import { flashNotice } from '../../state/ui-store';
import { documentState } from '../../state/document-store';
import {
  clearKeySelection,
  clearMotion,
  copiedKeyCount,
  gotoKey,
  hasKeyAtPlayhead,
  keyedTrackCount,
  keyRows,
  groupLooseShapes,
  keySelection,
  looseShapesSelected,
  motionLevels,
  motionTarget,
  nudgeKeysAtPlayhead,
  pivotAtDrawing,
  selectAllKeys,
  selectedFrames,
  selectedKeyCount,
  selectedKeySpan,
  selectedKeyTimes,
  selectingKeys,
  setEaseAtPlayhead,
  setMotionPart,
  setPivot,
  setSelectingKeys,
  setValueAtPlayhead,
  shiftSelectedKeys,
  stretchSelectedKeys,
  targetIsPart,
  targetMotion,
  targetPivot,
  toggleKeySelected,
  togglePoseKey,
  togglePropKey,
  valueAtPlayhead,
} from '../../state/animation-motion';

import { easeLabel } from '../../engine/anim/curve';
import { curvesOpen, setCurvesOpen } from '../../state/motion-curves';
import { setRouteShown, targetRoute } from '../../state/animation-route';
import RouteControls from './route-controls';
import { copyKeys, deleteKeys, pasteKeys } from './key-actions';
import CurveEditor from './curve-editor';

const LABEL: Record<MotionProp, string> = {
  x: 'X',
  y: 'Y',
  rot: 'Rotation',
  scale: 'Scale',
  opacity: 'Opacity',
  along: 'Along',
};
const UNIT: Record<MotionProp, string> = { x: 'px', y: 'px', rot: '°', scale: '%', opacity: '%', along: '%' };

const EASES: { value: Ease; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'ease', label: 'Ease in and out' },
  { value: 'easeIn', label: 'Ease in' },
  { value: 'easeOut', label: 'Ease out' },
  { value: 'hold', label: 'Hold (jump at the next key)' },
];

const MotionPanel: Component = () => {
  const range = (p: MotionProp): [number, number, number] => {
    const w = Math.max(1, documentState.docWidth);
    const h = Math.max(1, documentState.docHeight);
    switch (p) {
      case 'x':
        return [-w, w, 1];
      case 'y':
        return [-h, h, 1];
      case 'rot':
        return [-360, 360, 1];
      case 'scale':
        return [1, 400, 1];
      default:
        return [0, 100, 1];
    }
  };
  // The motion when a slider drag began: every live step keys from it, and
  // the release records one undo step back to it. A key-press on a focused
  // slider fires input then change, so it starts lazily on the first input.
  let drag: { prop: MotionProp; before: AnimMotion | undefined } | null = null;
  const onSlide = (p: MotionProp, v: number) => {
    if (!drag || drag.prop !== p) drag = { prop: p, before: cloneMotion(targetMotion()) };
    setValueAtPlayhead(p, v, { live: true, before: drag.before });
  };
  const onSlideEnd = (p: MotionProp, v: number) => {
    const before = drag && drag.prop === p ? drag.before : cloneMotion(targetMotion());
    drag = null;
    setValueAtPlayhead(p, v, { before });
  };
  const round = (p: MotionProp, v: number) => (p === 'x' || p === 'y' ? Math.round(v) : Math.round(v * 10) / 10);
  const keys = createMemo(() => keyTimes(targetMotion()));
  const ease = () => easeAt(targetMotion(), animationState.slot);
  /** A canvas mode is on: the panel shrinks to that mode's strip. */
  const onCanvas = motionOnCanvas;
  /** Tracks, or rows once a part has one of its own. */
  const rowsWord = () => (keyRows().some((r) => r.part) ? 'rows' : 'tracks');
  /** What the target is called in tips and notes. */
  const what = () => (motionTarget()?.shape ? 'shape' : targetIsPart() ? 'part' : inTracksMode() ? 'track' : 'frame');
  /** Curves shows when nothing else has taken the panel over. */
  const curves = () => curvesOpen() && !selectingKeys() && !onCanvas() && !!motionTarget();
  /** The name of an ease picked in Curves, which this short list lacks. */
  const otherEase = () => {
    const e = ease();
    if (!e || e === 'mixed' || EASES.some((o) => o.value === e)) return null;
    const m = targetMotion();
    const k = MOTION_PROPS.flatMap((p) => m?.[p] ?? []).find((x) => x.t === animationState.slot);
    return { value: e, label: k ? easeLabel(k) : 'Custom curve' };
  };
  const sel = createMemo(() => selectedKeyTimes());
  // The buttons act on every track's selection; the chips are this track's.
  const at = createMemo(() => selectedFrames());
  const selTracks = createMemo(() => keySelection().length);
  const stretch = (el: HTMLInputElement) => {
    stretchSelectedKeys(Number(el.value));
    // Held to the timeline and to whole frames: show what it became.
    el.value = String(selectedKeySpan());
  };
  // The panel opens upward from the bar, and the canvas area clips it: hold it
  // to the room above the bar, which shrinks with every track row.
  let panelEl: HTMLDivElement | undefined;
  const [room, setRoom] = createSignal<number | null>(null);
  onMount(() => {
    const bar = panelEl?.offsetParent;
    if (!panelEl || !bar) return;
    let clip = bar.parentElement;
    while (clip && getComputedStyle(clip).overflowY === 'visible') clip = clip.parentElement;
    const fit = () => {
      const top = Math.max(0, clip?.getBoundingClientRect().top ?? 0);
      setRoom(Math.max(120, Math.floor(bar.getBoundingClientRect().top - 8 - top - 8)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(bar);
    if (clip) ro.observe(clip);
    onCleanup(() => ro.disconnect());
  });
  // The mode covers the track rows, so it must not outlive its off switch.
  onCleanup(() => setSelectingKeys(false));
  setRouteShown(true);
  onCleanup(() => {
    setRouteShown(false);
    setRouteMode(null);
    setPivotMode(false);
  });

  return (
    <div
      class="anim-motion"
      classList={{ 'is-curves': curves(), 'is-route': !!animationState.routeMode }}
      ref={panelEl}
      style={room() === null ? undefined : { 'max-height': `min(${curves() ? '75vh, 620px' : '55vh, 460px'}, ${room()}px)` }}
      role="group"
      aria-label="Motion"
      data-testid="anim-motion"
    >
      <Show
        when={motionTarget()}
        fallback={<p class="anim-bar__markers-empty">Pick a track (or frame) to move it over time.</p>}
      >
        {(target) => (
          <>
            {/* A route needs the canvas: its strip is as low as it can be. */}
            <Show when={!animationState.routeMode}>
            <div class="anim-motion__head">
              <span
                class="anim-motion__title"
                data-tip={targetIsPart() ? 'What moves: this part, inside what holds it' : `What moves: the whole ${what()}, with everything on it`}
              >
                Motion · {target().name}
              </span>
              <span class="anim-motion__count">{keys().length} key{keys().length === 1 ? '' : 's'}</span>
            </div>
            </Show>
            {/* The whole track, or a part of it: the way down to the layer you
                are on, and to the shape selected on it. Picking another layer
                or shape changes the parts. */}
            <Show when={!onCanvas() && motionLevels().length > 1}>
              <div class="anim-motion__levels" role="group" aria-label="What moves">
                <For each={motionLevels()}>
                  {(n, i) => (
                    <button
                      class="anim-bar__ops-btn"
                      classList={{ 'is-active': target().id === n.id }}
                      aria-pressed={target().id === n.id}
                      data-testid={`anim-motion-level-${i()}`}
                      data-tip={i() === 0 ? 'Move all of it together' : `Move only ${n.name}, inside what holds it`}
                      onClick={() => setMotionPart(i() === 0 ? 'whole' : n.id)}
                    >
                      {i() === 0 ? `Whole ${inTracksMode() ? 'track' : 'frame'}` : n.name}
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Show when={!onCanvas() && looseShapesSelected()}>
              <p class="anim-motion__readout" data-testid="anim-motion-loose">
                Several shapes are selected. Group them to move them as one, or pick one. Until then, keys here move the whole layer.
              </p>
              <button class="anim-bar__ops-btn" data-testid="anim-motion-group" onClick={groupLooseShapes}>
                <Group size={14} /> Group them
              </button>
            </Show>
            <Show when={!curves() && !animationState.routeMode && !animationState.pivotMode}>
            <div class="anim-motion__keys">
              <button
                class="anim-bar__ops-btn"
                aria-label="Previous key"
                data-tip="Go to the previous key"
                disabled={!keys().some((t) => t < animationState.slot)}
                onClick={() => gotoKey(-1)}
              >
                <ChevronLeft size={14} />
              </button>
              <button
                class="anim-bar__ops-btn anim-motion__key-btn"
                classList={{ 'is-keyed': hasKeyAtPlayhead() }}
                aria-pressed={hasKeyAtPlayhead()}
                data-testid="anim-motion-key"
                data-tip={hasKeyAtPlayhead() ? 'Remove every key at this frame' : 'Pin the pose here: key every property at this frame'}
                onClick={togglePoseKey}
              >
                <Diamond size={14} /> {hasKeyAtPlayhead() ? 'Remove key' : 'Add key'}
              </button>
              <button
                class="anim-bar__ops-btn"
                aria-label="Next key"
                data-tip="Go to the next key"
                disabled={!keys().some((t) => t > animationState.slot)}
                onClick={() => gotoKey(1)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
            </Show>
            <Show when={hasKeyAtPlayhead() && !selectingKeys() && !curves() && !animationState.routeMode && !animationState.pivotMode}>
              <div class="anim-motion__nudge" role="group" aria-label="Retime this key">
                <span class="anim-motion__label">Move this key</span>
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-nudge-earlier"
                  data-tip="One frame earlier (the playhead follows it)"
                  disabled={animationState.slot <= 0 || keys().includes(animationState.slot - 1)}
                  onClick={() => nudgeKeysAtPlayhead(-1)}
                >
                  − 1 frame
                </button>
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-nudge-later"
                  data-tip="One frame later (the playhead follows it)"
                  disabled={animationState.slot >= totalSlots() - 1 || keys().includes(animationState.slot + 1)}
                  onClick={() => nudgeKeysAtPlayhead(1)}
                >
                  + 1 frame
                </button>
              </div>
            </Show>
            <Show when={!selectingKeys() && !curves() && !animationState.routeMode && !animationState.pivotMode}>
            <button
              class="anim-bar__ops-btn anim-motion__drag-btn"
              classList={{ 'is-active': animationState.motionDrag }}
              aria-pressed={animationState.motionDrag}
              data-testid="anim-motion-drag"
              data-tip="Drag on the canvas to move it: keys X and Y at this frame. Nothing paints while this is on."
              onClick={() => setMotionDrag(!animationState.motionDrag)}
            >
              <Move size={14} /> {animationState.motionDrag ? 'Moving on canvas — tap to stop' : 'Move on canvas'}
            </button>
            </Show>
            <Show when={!selectingKeys() && !curves() && !animationState.motionDrag && !animationState.pivotMode}>
              <RouteControls />
            </Show>
            <Show when={animationState.pivotMode}>
              <button
                class="anim-bar__ops-btn anim-motion__drag-btn is-active"
                aria-pressed={true}
                data-testid="anim-motion-pivot-done"
                onClick={() => setPivotMode(false)}
              >
                <Crosshair size={14} /> Placing the pivot — tap to finish
              </button>
              <p class="anim-motion__readout">Tap or drag on the canvas: {target().name} turns and scales about that point.</p>
            </Show>
            {/* While the canvas drag is on, the panel shrinks to a strip so the
                canvas and the timeline stay in view (a tablet has little room). */}
            <Show when={animationState.motionDrag}>
              <p class="anim-motion__readout" data-testid="anim-motion-readout">
                X {Math.round(valueAtPlayhead('x'))} · Y {Math.round(valueAtPlayhead('y'))} px — drag the canvas, scrub the timeline
              </p>
            </Show>
            <Show when={!onCanvas() && !selectingKeys()}>
              <button
                class="anim-bar__ops-btn anim-motion__drag-btn"
                classList={{ 'is-active': curves() }}
                aria-pressed={curves()}
                data-testid="anim-motion-curves"
                data-tip="Shape how each value speeds up and slows down between keys"
                onClick={() => setCurvesOpen(!curvesOpen())}
              >
                <Spline size={14} /> {curves() ? 'Editing curves — tap to go back' : 'Edit curves'}
              </button>
            </Show>
            <Show when={curves()}>
              <CurveEditor labels={LABEL} units={UNIT} />
            </Show>
            <Show when={!onCanvas() && !curves()}>
              <button
                class="anim-bar__ops-btn anim-motion__drag-btn"
                classList={{ 'is-active': selectingKeys() }}
                aria-pressed={selectingKeys()}
                data-testid="anim-motion-select"
                data-tip="Select several keys to move, copy, stretch or delete them together"
                onClick={() => setSelectingKeys(!selectingKeys())}
              >
                <ListChecks size={14} /> {selectingKeys() ? 'Selecting keys — tap to stop' : 'Select keys'}
              </button>
            </Show>
            <Show when={selectingKeys() && !onCanvas()}>
              <Show
                when={keys().length > 0}
                fallback={<p class="anim-motion__readout">No keys on this {what()} yet.</p>}
              >
                <div class="anim-motion__chips" role="group" aria-label="Keys by frame">
                  <For each={keys()}>
                    {(t) => (
                      <button
                        class="anim-bar__ops-btn anim-motion__chip"
                        classList={{ 'is-active': sel().includes(t) }}
                        aria-pressed={sel().includes(t)}
                        aria-label={`Key at frame ${t + 1}`}
                        data-testid={`anim-motion-chip-${t}`}
                        onClick={() => toggleKeySelected(target().id, t)}
                      >
                        {t + 1}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <div class="anim-motion__sel-row">
                <span class="anim-motion__count" data-testid="anim-motion-sel-count">
                  {selectedKeyCount()} selected{selTracks() > 1 ? ` on ${selTracks()} ${rowsWord()}` : ''}
                </span>
                <button class="anim-bar__ops-btn" data-testid="anim-motion-sel-all" disabled={!keys().length} onClick={() => selectAllKeys()}>
                  {keyedTrackCount() > 1 ? `This ${what()}` : 'All'}
                </button>
                <Show when={keyedTrackCount() > 1}>
                  <button class="anim-bar__ops-btn" data-testid="anim-motion-sel-all-tracks" onClick={() => selectAllKeys(true)}>
                    All {rowsWord()}
                  </button>
                </Show>
                <button class="anim-bar__ops-btn" data-testid="anim-motion-sel-none" disabled={!at().length} onClick={clearKeySelection}>
                  None
                </button>
              </div>
              <div class="anim-motion__sel-row">
                <span class="anim-motion__label">Move</span>
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-sel-earlier"
                  data-tip="Move the selected keys one frame earlier"
                  disabled={!at().length || at()[0] <= 0}
                  onClick={() => shiftSelectedKeys(-1)}
                >
                  − 1 frame
                </button>
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-sel-later"
                  data-tip="Move the selected keys one frame later"
                  disabled={!at().length || at()[at().length - 1] >= totalSlots() - 1}
                  onClick={() => shiftSelectedKeys(1)}
                >
                  + 1 frame
                </button>
              </div>
              <label class="anim-motion__sel-row" data-tip="Frames from the first selected key to the last. The first stays, the others keep their spacing in proportion.">
                <span class="anim-motion__label">Stretch to</span>
                <input
                  type="number"
                  class="anim-motion__num"
                  min={Math.max(1, at().length - 1)}
                  step={1}
                  value={selectedKeySpan()}
                  disabled={at().length < 2}
                  aria-label="Frames from the first selected key to the last"
                  data-testid="anim-motion-stretch"
                  onChange={(e) => stretch(e.currentTarget)}
                />
                <span class="anim-motion__unit">frames</span>
              </label>
              <div class="anim-motion__sel-row">
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-copy"
                  data-tip="Copy the selected keys (Ctrl / Cmd + C)"
                  disabled={!at().length}
                  onClick={copyKeys}
                >
                  Copy
                </button>
                <button
                  class="anim-bar__ops-btn"
                  data-testid="anim-motion-paste"
                  data-tip="Paste with the first key at the playhead (Ctrl / Cmd + V): one track on the track you are on, several on their own tracks"
                  disabled={!copiedKeyCount()}
                  onClick={pasteKeys}
                >
                  Paste at frame {animationState.slot + 1}
                </button>
                <button
                  class="anim-bar__ops-btn anim-bar__ops-btn--danger"
                  data-testid="anim-motion-sel-delete"
                  data-tip="Delete the selected keys (Delete)"
                  disabled={!at().length}
                  onClick={deleteKeys}
                >
                  Delete
                </button>
              </div>
            </Show>
            <Show when={!onCanvas() && !selectingKeys() && !curves()}>
            <Show when={targetRoute()}>
              <p class="anim-motion__readout">The pivot follows the route. X and Y shift it off the line.</p>
            </Show>
            <For each={motionProps(targetMotion())}>
              {(p) => (
                <div class="anim-motion__row">
                  <button
                    class="anim-motion__diamond"
                    classList={{ 'is-keyed': hasKeyAtPlayhead(p) }}
                    aria-pressed={hasKeyAtPlayhead(p)}
                    aria-label={`${hasKeyAtPlayhead(p) ? 'Remove' : 'Add'} the ${LABEL[p]} key here`}
                    data-testid={`anim-motion-diamond-${p}`}
                    onClick={() => togglePropKey(p)}
                  >
                    <Diamond size={12} />
                  </button>
                  <span class="anim-motion__label">{LABEL[p]}</span>
                  <input
                    type="range"
                    class="anim-motion__slider"
                    min={range(p)[0]}
                    max={range(p)[1]}
                    step={range(p)[2]}
                    value={valueAtPlayhead(p)}
                    aria-label={`${LABEL[p]} at this frame`}
                    data-testid={`anim-motion-slider-${p}`}
                    onInput={(e) => onSlide(p, Number(e.currentTarget.value))}
                    onChange={(e) => onSlideEnd(p, Number(e.currentTarget.value))}
                  />
                  <input
                    type="number"
                    class="anim-motion__num"
                    step={p === 'x' || p === 'y' ? 1 : 0.1}
                    value={round(p, valueAtPlayhead(p))}
                    aria-label={`${LABEL[p]} value`}
                    data-testid={`anim-motion-num-${p}`}
                    onChange={(e) => setValueAtPlayhead(p, Number(e.currentTarget.value))}
                  />
                  <span class="anim-motion__unit">{UNIT[p]}</span>
                </div>
              )}
            </For>
            <label class="anim-motion__ease">
              Leaving this key
              <select
                aria-label="How the motion leaves this key"
                data-testid="anim-motion-ease"
                disabled={!ease()}
                value={ease() && ease() !== 'mixed' ? (ease() as string) : ''}
                onChange={(e) => {
                  const v = e.currentTarget.value as Ease;
                  if (EASES.some((o) => o.value === v)) setEaseAtPlayhead(v);
                }}
              >
                <Show when={!ease() || ease() === 'mixed'}>
                  <option value="">{ease() === 'mixed' ? 'Mixed' : 'No key here'}</option>
                </Show>
                <Show when={otherEase()}>{(o) => <option value={o().value}>{o().label}</option>}</Show>
                <For each={EASES}>{(o) => <option value={o.value}>{o.label}</option>}</For>
              </select>
            </label>
            <div class="anim-motion__row anim-motion__pivot">
              <span class="anim-motion__label" data-tip="Rotation and scale turn about this point (document pixels)">
                Pivot
              </span>
              <input
                type="number"
                class="anim-motion__num"
                value={targetPivot()[0]}
                aria-label="Pivot X"
                data-testid="anim-motion-pivot-x"
                onChange={(e) => setPivot(Number(e.currentTarget.value), targetPivot()[1])}
              />
              <input
                type="number"
                class="anim-motion__num"
                value={targetPivot()[1]}
                aria-label="Pivot Y"
                data-testid="anim-motion-pivot-y"
                onChange={(e) => setPivot(targetPivot()[0], Number(e.currentTarget.value))}
              />
              <button
                class="anim-bar__ops-btn"
                data-tip="Pivot at the centre of the canvas"
                onClick={() => setPivot(documentState.docWidth / 2, documentState.docHeight / 2)}
              >
                Centre
              </button>
              <button
                class="anim-bar__ops-btn"
                data-testid="anim-motion-pivot-drawing"
                data-tip="Pivot at the centre of what is drawn on it"
                onClick={() => {
                  if (!pivotAtDrawing()) flashNotice(`Nothing is drawn on this ${what()} yet`);
                }}
              >
                Drawing
              </button>
            </div>
            <button
              class="anim-bar__ops-btn anim-motion__drag-btn"
              data-testid="anim-motion-pivot-canvas"
              data-tip="Tap the canvas where it should turn: a shoulder, a hip, the hub of a wheel"
              onClick={() => setPivotMode(true)}
            >
              <Crosshair size={14} /> Set pivot on canvas
            </button>
            <button
              class="anim-bar__ops-btn anim-bar__ops-btn--danger"
              disabled={keys().length === 0 && !targetRoute()}
              data-tip="Remove every key and the route: the drawing goes back to where it was drawn"
              onClick={clearMotion}
            >
              Clear motion
            </button>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
};

export default MotionPanel;
