import { type Component, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import { type EntryRange, formatEntry, parseEntry } from '../../utils/slider-entry';
import type { StripOrientation } from '../../utils/side-sliders-placement';

/**
 * ValueEntry — type an exact Size or Opacity (artist round 29). Opened from a
 * track's end icon or Enter on the track. A text field with a decimal keypad
 * rather than `type=number`: no spinner, and a comma or a typed unit still
 * parses. Enter, tapping away or leaving the field commits; Esc cancels.
 * Portalled to <body> beside the anchor, toward the middle of the screen,
 * like the drag bubble.
 */

/**
 * Keep one pointer's gesture away from the page until it lifts: the tap that
 * dismisses the field must not also paint a dot (or, dragged, a stroke) on the
 * canvas. Capture-phase on `window`, so it runs before the canvas listeners.
 */
function swallowGesture(pointerId: number): void {
  const stop = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    e.stopPropagation();
    if (e.type !== 'pointermove') {
      for (const t of ['pointermove', 'pointerup', 'pointercancel'] as const) window.removeEventListener(t, stop, true);
    }
  };
  for (const t of ['pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(t, stop, true);
}
const ValueEntry: Component<{
  anchor: HTMLElement;
  orientation: StripOrientation;
  label: string;
  unit: string;
  range: EntryRange;
  value: number;
  commit: (v: number) => void;
  close: () => void;
}> = (props) => {
  let input!: HTMLInputElement;
  let done = false;

  const finish = (save: boolean, refocus: boolean) => {
    if (done) return;
    done = true;
    if (save) {
      const v = parseEntry(input.value, props.range);
      if (v !== null) props.commit(v);
    }
    props.close();
    if (refocus) props.anchor.focus();
  };

  const style = () => {
    const r = props.anchor.getBoundingClientRect();
    if (props.orientation === 'vertical') {
      const right = r.left + r.width / 2 < window.innerWidth / 2;
      return {
        top: `${r.top + r.height / 2}px`,
        left: right ? `${r.right + 10}px` : undefined,
        right: right ? undefined : `${window.innerWidth - r.left + 10}px`,
        transform: 'translateY(-50%)',
      };
    }
    const below = r.top + r.height / 2 < window.innerHeight / 2;
    return {
      left: `${r.left + r.width / 2}px`,
      top: below ? `${r.bottom + 10}px` : undefined,
      bottom: below ? undefined : `${window.innerHeight - r.top + 10}px`,
      transform: 'translateX(-50%)',
    };
  };

  // A press anywhere else commits. Not left to blur alone: the canvas cancels
  // its pointerdown's default, so tapping the canvas never moves focus away.
  // A press on the canvas only dismisses; elsewhere (a button) it also acts.
  let box!: HTMLDivElement;
  const onOutside = (e: PointerEvent) => {
    if (box.contains(e.target as Node)) return;
    if (e.target instanceof HTMLCanvasElement) {
      e.stopPropagation();
      e.preventDefault();
      swallowGesture(e.pointerId);
    }
    finish(true, false);
  };

  onMount(() => {
    input.focus();
    input.select();
    window.addEventListener('pointerdown', onOutside, true);
  });
  onCleanup(() => window.removeEventListener('pointerdown', onOutside, true));

  return (
    <Portal>
      <div ref={box} class="side-sliders__entry" style={style()} role="dialog" aria-label={props.label}>
        <input
          ref={input}
          class="side-sliders__entry-input"
          type="text"
          inputmode="decimal"
          enterkeyhint="done"
          autocomplete="off"
          spellcheck={false}
          aria-label={props.label}
          value={formatEntry(props.value, props.range)}
          onKeyDown={(e) => {
            e.stopPropagation(); // digits and Enter are not canvas shortcuts here
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true, true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(false, true);
            }
          }}
          onBlur={() => finish(true, false)}
        />
        <span class="side-sliders__entry-unit">{props.unit}</span>
      </div>
    </Portal>
  );
};

export default ValueEntry;
