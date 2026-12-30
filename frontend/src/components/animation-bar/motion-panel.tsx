/**
 * Motion panel — keyframed movement of the track you are on (animation A1,
 * slice 1). Every value shown is the one at the playhead; changing it keys
 * that property there. Touch first: every action is a button or a slider,
 * no step needs a keyboard (tablet rule).
 */

import { type Component, For, Show, createMemo } from 'solid-js';
import Diamond from 'lucide-solid/icons/diamond';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import type { Ease } from '../../engine/anim/keyframes';
import { cloneMotion, easeAt, keyTimes, MOTION_PROPS, type AnimMotion, type MotionProp } from '../../engine/anim/motion';
import { animationState } from '../../state/animation-store';
import { documentState } from '../../state/document-store';
import {
  clearMotion,
  gotoKey,
  hasKeyAtPlayhead,
  motionTarget,
  setEaseAtPlayhead,
  setPivot,
  setValueAtPlayhead,
  targetMotion,
  togglePoseKey,
  togglePropKey,
  valueAtPlayhead,
} from '../../state/animation-motion';

const LABEL: Record<MotionProp, string> = {
  x: 'X',
  y: 'Y',
  rot: 'Rotation',
  scale: 'Scale',
  opacity: 'Opacity',
};
const UNIT: Record<MotionProp, string> = { x: 'px', y: 'px', rot: '°', scale: '%', opacity: '%' };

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
  const pivot = () => targetMotion()?.pivot ?? [Math.round(documentState.docWidth / 2), Math.round(documentState.docHeight / 2)];

  return (
    <div class="anim-motion" role="group" aria-label="Motion" data-testid="anim-motion">
      <Show
        when={motionTarget()}
        fallback={<p class="anim-bar__markers-empty">Pick a track (or frame) to move it over time.</p>}
      >
        {(target) => (
          <>
            <div class="anim-motion__head">
              <span class="anim-motion__title" data-tip="What moves: the whole track, every drawing on it">
                Motion · {target().name}
              </span>
              <span class="anim-motion__count">{keys().length} key{keys().length === 1 ? '' : 's'}</span>
            </div>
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
            <For each={MOTION_PROPS}>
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
                onChange={(e) => setEaseAtPlayhead(e.currentTarget.value as Ease)}
              >
                <Show when={!ease() || ease() === 'mixed'}>
                  <option value="">{ease() === 'mixed' ? 'Mixed' : 'No key here'}</option>
                </Show>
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
                value={pivot()[0]}
                aria-label="Pivot X"
                data-testid="anim-motion-pivot-x"
                onChange={(e) => setPivot(Number(e.currentTarget.value), pivot()[1])}
              />
              <input
                type="number"
                class="anim-motion__num"
                value={pivot()[1]}
                aria-label="Pivot Y"
                data-testid="anim-motion-pivot-y"
                onChange={(e) => setPivot(pivot()[0], Number(e.currentTarget.value))}
              />
              <button
                class="anim-bar__ops-btn"
                data-tip="Pivot at the centre of the canvas"
                onClick={() => setPivot(documentState.docWidth / 2, documentState.docHeight / 2)}
              >
                Centre
              </button>
            </div>
            <button
              class="anim-bar__ops-btn anim-bar__ops-btn--danger"
              disabled={keys().length === 0}
              data-tip="Remove every key: the drawing goes back to where it was drawn"
              onClick={clearMotion}
            >
              Clear motion
            </button>
          </>
        )}
      </Show>
    </div>
  );
};

export default MotionPanel;
