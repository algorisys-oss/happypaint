import { type Component, createMemo, createSignal, For, type JSX, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { pushEscape } from '../../utils/escape-stack';

/** One tool in a flyout. */
export interface FlyoutItem {
  key: string;
  label: string;
  tip: string;
  icon: () => JSX.Element;
  /** Is this tool the one in use now? */
  active: () => boolean;
  /** Pick it. */
  choose: () => void;
}

const LONG_PRESS_MS = 450;
const lastKey = (id: string) => `happypaint-flyout-${id}`;

function loadLast(id: string): string | null {
  try {
    return localStorage.getItem(lastKey(id));
  } catch {
    return null;
  }
}

/**
 * A tool button that holds a group of tools (vector toolbar, v0.259.0), like
 * Illustrator's toolbox: the button shows the tool in use, or the group's
 * last one, and a small corner mark says there are more. A click picks it;
 * a click while it is already in use opens the group, and so do a long press
 * (touch and pen) and a right-click. The open group lists every tool by name.
 */
export const ToolFlyout: Component<{
  id: string;
  group: string;
  items: FlyoutItem[];
  /** data-testid on the button (v0.259.1). */
  testid?: string;
  /** Drawn inside the button after the icon, e.g. a licence lock badge. */
  badge?: JSX.Element;
  /** Customise toolbar (v0.259.1): items it says to hide are left out; with
   *  none left the button goes too. Asked with `<id>:<item key>`. */
  hide?: (key: string) => boolean;
}> = (props) => {
  const items = createMemo(() => props.items.filter((i) => !props.hide?.(`${props.id}:${i.key}`)));
  const [last, setLast] = createSignal(loadLast(props.id));
  const [open, setOpen] = createSignal(false);
  const [at, setAt] = createSignal({ x: 0, y: 0, side: 'right' as 'right' | 'left' | 'below' });
  let btn: HTMLButtonElement | undefined;
  let pop: HTMLDivElement | undefined;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let longPressed = false;

  const activeItem = createMemo(() => items().find((i) => i.active()) ?? null);
  const face = createMemo(() => activeItem() ?? items().find((i) => i.key === last()) ?? items()[0]);

  const remember = (key: string) => {
    setLast(key);
    try {
      localStorage.setItem(lastKey(props.id), key);
    } catch {
      /* non-fatal */
    }
  };

  let popEscape: (() => void) | null = null;
  const close = () => {
    setOpen(false);
    popEscape?.();
    popEscape = null;
    document.removeEventListener('pointerdown', onOutside, true);
  };
  const onOutside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (pop?.contains(t) || btn?.contains(t)) return;
    close();
  };
  const show = () => {
    if (open() || !btn) return;
    const r = btn.getBoundingClientRect();
    const horizontal = !!btn.closest('.toolbar--horizontal, .toolbar--compact');
    if (horizontal) setAt({ x: r.left, y: r.bottom + 6, side: 'below' });
    else if (r.right + 240 > window.innerWidth) setAt({ x: window.innerWidth - r.left + 6, y: r.top, side: 'left' });
    else setAt({ x: r.right + 6, y: r.top, side: 'right' });
    setOpen(true);
    popEscape = pushEscape(close);
    document.addEventListener('pointerdown', onOutside, true);
  };
  onCleanup(() => {
    clearTimeout(pressTimer);
    close();
  });

  const pick = (item: FlyoutItem) => {
    remember(item.key);
    item.choose();
    close();
  };

  return (
    <Show when={items().length}>
      <button
        ref={btn}
        class="button button--icon has-flyout"
        classList={{ 'is-active': !!activeItem(), 'is-open': open(), 'has-lock': !!props.badge }}
        data-flyout={props.id}
        data-testid={props.testid}
        data-tip={open() ? undefined : `${face().tip} · click again, long-press or right-click for the ${props.group} tools`}
        aria-label={face().label}
        aria-haspopup="true"
        aria-expanded={open()}
        onPointerDown={(e) => {
          longPressed = false;
          if (e.pointerType === 'mouse') return;
          clearTimeout(pressTimer);
          pressTimer = setTimeout(() => {
            longPressed = true;
            show();
          }, LONG_PRESS_MS);
        }}
        onPointerUp={() => clearTimeout(pressTimer)}
        onPointerCancel={() => clearTimeout(pressTimer)}
        onPointerLeave={() => clearTimeout(pressTimer)}
        onContextMenu={(e) => {
          e.preventDefault();
          clearTimeout(pressTimer);
          longPressed = true;
          show();
        }}
        onClick={() => {
          // The click that ends a long press leaves the group open.
          if (longPressed) {
            longPressed = false;
            return;
          }
          if (open()) close();
          else if (activeItem()) show();
          else pick(face());
        }}
      >
        {face().icon()}
        {props.badge}
      </button>
      <Show when={open()}>
        <Portal>
          <div
            ref={pop}
            class="tool-flyout"
            classList={{ 'tool-flyout--coarse': matchMedia('(pointer: coarse)').matches }}
            role="group"
            aria-label={`${props.group} tools`}
            style={
              at().side === 'left'
                ? { right: `${at().x}px`, top: `${at().y}px` }
                : { left: `${at().x}px`, top: `${at().y}px` }
            }
          >
            <div class="tool-flyout__title">{props.group}</div>
            <For each={items()}>
              {(item) => (
                <button
                  type="button"
                  class="tool-flyout__item"
                  classList={{ 'is-active': item.active() }}
                  aria-label={item.label}
                  data-tip={item.tip}
                  onClick={() => pick(item)}
                >
                  {item.icon()}
                  <span>{item.label}</span>
                </button>
              )}
            </For>
          </div>
        </Portal>
      </Show>
    </Show>
  );
};
