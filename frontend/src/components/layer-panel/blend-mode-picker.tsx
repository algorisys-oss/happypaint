import type { Component } from 'solid-js';
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import type { BlendMode } from '../../engine/layer';
import { pushEscape } from '../../utils/escape-stack';

/** Photoshop's sections: a divider goes above each of these. */
const SECTION_STARTS = new Set<BlendMode>(['darken', 'lighten', 'overlay', 'difference', 'hue']);

/**
 * The layer blend-mode menu, with a live preview (artist feedback round 30).
 *
 * A native `<select>` can't preview: its option list is drawn by the OS and
 * reports no hover, so finding the right mode meant committing each one in
 * turn. Here, pointing at a mode (mouse or pen hover) or arrowing to it shows
 * it on the artwork through `onPreview`; a click or Enter commits it once
 * (one undo step); leaving the list, Escape, or pressing outside restores the
 * original. Touch has no hover, so a tap simply picks.
 */
export const BlendModePicker: Component<{
  value: BlendMode;
  modes: Array<{ id: BlendMode; label: string }>;
  /** Show `mode` on the artwork without committing (the original, to restore). */
  onPreview: (mode: BlendMode) => void;
  /** Pick `mode`; `original` is what the layer had before any preview (for undo). */
  onCommit: (mode: BlendMode, original: BlendMode) => void;
}> = (props) => {
  let button!: HTMLButtonElement;
  let list: HTMLDivElement | undefined;
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal<BlendMode | null>(null);
  const [pos, setPos] = createSignal({ left: 0, top: 0, width: 180, maxHeight: 320, above: false });
  let popEscape: (() => void) | undefined;
  /** The mode when the list opened: previews change `props.value` under us. */
  let original: BlendMode = props.value;

  const current = () => (open() ? original : props.value);
  const label = () => props.modes.find((m) => m.id === current())?.label ?? current();

  const close = (commit: BlendMode | null) => {
    if (!open()) return;
    setOpen(false);
    setActive(null);
    popEscape?.();
    popEscape = undefined;
    document.removeEventListener('pointerdown', onOutside, true);
    if (commit) props.onCommit(commit, original);
    else props.onPreview(original);
  };
  const onOutside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (list?.contains(t) || button.contains(t)) return;
    close(null);
  };

  const show = () => {
    const r = button.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const aboveSpace = r.top - 8;
    const above = below < 260 && aboveSpace > below;
    const maxHeight = Math.max(120, Math.min(420, above ? aboveSpace : below));
    const width = Math.max(r.width, 180);
    setPos({
      left: Math.max(8, Math.min(window.innerWidth - width - 8, r.left)),
      top: above ? r.top - 4 : r.bottom + 4,
      width,
      maxHeight,
      above,
    });
    original = props.value;
    setActive(original);
    setOpen(true);
    popEscape = pushEscape(() => close(null));
    document.addEventListener('pointerdown', onOutside, true);
    queueMicrotask(() => list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
  };

  const preview = (m: BlendMode) => {
    setActive(m);
    props.onPreview(m);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!open()) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        show();
      }
      return;
    }
    const ids = props.modes.map((m) => m.id);
    const i = ids.indexOf(active() ?? original);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      preview(next);
      list?.querySelector(`[data-mode="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      close(active() ?? original);
    } else if (e.key === 'Tab') {
      close(null);
    }
  };

  onCleanup(() => close(null));

  return (
    <>
      <button
        ref={button}
        type="button"
        class="blend-picker__button"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-label={`Blend mode: ${label()}`}
        onClick={() => (open() ? close(null) : show())}
        onKeyDown={onKey}
      >
        <span class="blend-picker__label">{label()}</span>
        <ChevronDown size={14} />
      </button>
      <Show when={open()}>
        <Portal>
          <div
            ref={list}
            class="blend-picker__list"
            role="listbox"
            aria-label="Blend mode"
            style={{
              left: `${pos().left}px`,
              top: `${pos().top}px`,
              width: `${pos().width}px`,
              'max-height': `${pos().maxHeight}px`,
              transform: pos().above ? 'translateY(-100%)' : undefined,
            }}
            // Off the list: back to what the layer had.
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') {
                setActive(null);
                props.onPreview(original);
              }
            }}
          >
            <For each={props.modes}>
              {(m) => (
                <>
                  <Show when={SECTION_STARTS.has(m.id)}>
                    <div class="blend-picker__divider" role="separator" />
                  </Show>
                  <div
                    class="blend-picker__option"
                    classList={{ 'is-active': active() === m.id, 'is-current': original === m.id }}
                    role="option"
                    data-mode={m.id}
                    aria-selected={original === m.id}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') preview(m.id);
                    }}
                    onClick={() => close(m.id)}
                  >
                    {m.label}
                  </div>
                </>
              )}
            </For>
          </div>
        </Portal>
      </Show>
    </>
  );
};
