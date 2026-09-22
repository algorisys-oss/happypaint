import { type Component, For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import type { AdjustmentKind } from '../../engine/adjustments/adjustment-renderer';
import { ADJUSTMENT_LABELS, ADJUSTMENT_SECTIONS } from '../../state/adjustments-store';
import { noteRecentAdjustment, recentAdjustments } from '../../state/recent-adjustments';
import { setTool } from '../../state/tool-store';
import { pushEscape } from '../../utils/escape-stack';
import './adjustment-menu.css';

/** One pickable row. `id` keys the shared Recent list (an adjustment kind, or a
 *  prefixed id such as `tool:liquify` for rows that are not adjustments). */
export interface MenuItem {
  id: string;
  label: string;
  run: () => void;
}

export interface MenuSection {
  title: string;
  items: MenuItem[];
}

/** Hover-intent delay before a category opens or switches under a mouse, so
 *  crossing other rows on the way to an open flyout does not swap it. */
const HOVER_MS = 120;

const TOOL_LABELS = { liquify: 'Liquify (brush tool)' } as const;

/**
 * The Adjustments menu's sections under Photoshop's category names
 * (Color · Blur · … · Render). A section's tools (Liquify) switch tool and then
 * `onClose` the host's menu.
 */
export function adjustmentSections(onPick: (kind: AdjustmentKind) => void, onClose: () => void): MenuSection[] {
  return ADJUSTMENT_SECTIONS.map((s) => ({
    title: s.title,
    items: [
      ...s.kinds.map((kind) => ({ id: kind, label: ADJUSTMENT_LABELS[kind], run: () => onPick(kind) })),
      ...(s.tools ?? []).map((tool) => ({
        id: `tool:${tool}`,
        label: TOOL_LABELS[tool],
        run: () => {
          setTool(tool);
          onClose();
        },
      })),
    ],
  }));
}

/** Focus the next/previous menu row inside `container` (arrow-key navigation). */
function moveFocus(container: HTMLElement, dir: 1 | -1): void {
  const rows = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  if (rows.length === 0) return;
  const i = rows.indexOf(document.activeElement as HTMLElement);
  rows[(i + dir + rows.length) % rows.length]?.focus();
}

/**
 * Build `sections` ONCE per host (a const, not inline in JSX): Solid props are
 * getters, and the open category is matched by identity.
 *
 * A two-level category menu: the host's menu shows a Recent row and one row per
 * category; a category's items open in a flyout beside it.
 *
 * Artist feedback round 19: with every item listed at once (~40 rows under
 * section titles) the effect you wanted was hard to find — they asked for
 * Photoshop's Filter-menu shape instead. Hover opens a category with a mouse
 * (after a short intent delay); a tap or click opens it for touch and pen, and
 * the keyboard gets →/Enter to open, ←/Esc to go back, ↑/↓ to move.
 *
 * Shared by every Adjustments menu (the tool strip's wand, and the Layers
 * panel's apply and add-adjustment-layer menus), so they cannot drift apart.
 * Each host passes its own row classes so the rows match the menu drawing them.
 * The flyout is portalled to <body>: the hosts' menus scroll (`overflow: auto`)
 * and would clip anything placed beside them. It sits beside the menu where
 * there is room, and over it (with a Back row) where there is not, as on a
 * phone.
 */
const CategoryMenu: Component<{
  sections: MenuSection[];
  itemClass: string;
  dividerClass: string;
  headerClass: string;
}> = (props) => {
  const [open, setOpen] = createSignal<{ section: MenuSection; row: HTMLElement } | null>(null);
  let timer: number | undefined;
  /** The pointer behind the next click: a mouse has usually opened the
   *  category by hovering already, so its click must not toggle it shut. */
  let clickPointer = '';
  const clearTimer = () => window.clearTimeout(timer);
  onCleanup(clearTimer);

  const byId = () => new Map(props.sections.flatMap((s) => s.items.map((it) => [it.id, it] as const)));
  const recent = () => recentAdjustments().map((id) => byId().get(id)).filter((it): it is MenuItem => !!it);

  const pick = (item: MenuItem) => {
    noteRecentAdjustment(item.id);
    setOpen(null);
    item.run();
  };

  const openSection = (section: MenuSection, row: HTMLElement, focusFirst = false) => {
    clearTimer();
    setOpen({ section, row });
    if (focusFirst) {
      // After the flyout is placed (it is hidden, so unfocusable, until then).
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>('.category-menu__flyout [role="menuitem"]')?.focus(),
        ),
      );
    }
  };

  const hoverOpen = (e: PointerEvent, section: MenuSection) => {
    if (e.pointerType !== 'mouse') return;
    const row = e.currentTarget as HTMLElement;
    clearTimer();
    if (open()?.section === section) return;
    timer = window.setTimeout(() => setOpen({ section, row }), HOVER_MS);
  };

  const hoverClose = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !open()) return;
    clearTimer();
    timer = window.setTimeout(() => setOpen(null), HOVER_MS);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const menu = (e.currentTarget as HTMLElement).closest<HTMLElement>('[role="menu"]');
    if (!menu) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(menu, e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  return (
    <>
      <Show when={recent().length > 0}>
        <div class={props.headerClass} role="presentation">
          Recent
        </div>
        <For each={recent()}>
          {(item) => (
            <button
              class={props.itemClass}
              role="menuitem"
              onPointerEnter={hoverClose}
              onKeyDown={onKeyDown}
              onClick={() => pick(item)}
            >
              {item.label}
            </button>
          )}
        </For>
        <div class={props.dividerClass} />
      </Show>
      <For each={props.sections}>
        {(section) => (
          <button
            class={`${props.itemClass} category-menu__category`}
            classList={{ 'is-open': open()?.section === section }}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open()?.section === section}
            onPointerEnter={(e) => hoverOpen(e, section)}
            onPointerLeave={clearTimer}
            onPointerDown={(e) => (clickPointer = e.pointerType)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                openSection(section, e.currentTarget, true);
              } else onKeyDown(e);
            }}
            // A tap toggles it (touch / pen); a mouse click only opens — the
            // hover has usually opened it already. A keyboard click (detail 0)
            // also moves focus into the flyout.
            onClick={(e) => {
              const keyboard = e.detail === 0;
              const toggle = !keyboard && clickPointer !== 'mouse';
              clickPointer = '';
              if (toggle && open()?.section === section) setOpen(null);
              else openSection(section, e.currentTarget, keyboard);
            }}
          >
            <span class="category-menu__label">{section.title}</span>
            <span class="category-menu__count">{section.items.length}</span>
            <ChevronRight size={14} class="category-menu__chevron" />
          </button>
        )}
      </For>
      <Show when={open()} keyed>
        {(o) => (
          <Flyout
            section={o.section}
            row={o.row}
            itemClass={props.itemClass}
            onPick={pick}
            onBack={(refocus) => {
              setOpen(null);
              if (refocus) o.row.focus();
            }}
            onEnter={clearTimer}
            onKeyDown={onKeyDown}
          />
        )}
      </Show>
    </>
  );
};

/** A category's items, placed beside the menu row that opened it. */
const Flyout: Component<{
  section: MenuSection;
  row: HTMLElement;
  itemClass: string;
  onPick: (item: MenuItem) => void;
  onBack: (refocus: boolean) => void;
  onEnter: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}> = (props) => {
  let el!: HTMLDivElement;
  // Over the menu instead of beside it (no room either side): show a Back row.
  const [overlay, setOverlay] = createSignal(false);
  // Hidden until measured and placed, so it never flashes at the corner.
  const [placed, setPlaced] = createSignal(false);

  const place = () => {
    const menu = props.row.closest<HTMLElement>('[role="menu"]');
    if (!el || !menu) return;
    const m = menu.getBoundingClientRect();
    const r = props.row.getBoundingClientRect();
    const w = el.offsetWidth;
    const pad = 8;
    let left: number;
    if (m.right - 2 + w <= window.innerWidth - pad) left = m.right - 2;
    else if (m.left + 2 - w >= pad) left = m.left + 2 - w;
    else left = Math.max(pad, Math.min(m.left, window.innerWidth - w - pad));
    setOverlay(left !== m.right - 2 && left !== m.left + 2 - w);
    const h = el.offsetHeight; // after the Back row is (un)rendered
    const top = overlay() ? m.top : r.top - 5;
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(pad, Math.min(top, window.innerHeight - h - pad))}px`;
    setPlaced(true);
  };

  onMount(() => {
    // Next frame: the portalled node must be in the document to be measured.
    const raf = requestAnimationFrame(place);
    onCleanup(() => cancelAnimationFrame(raf));
    window.addEventListener('resize', place);
    onCleanup(() => window.removeEventListener('resize', place));
  });
  // Esc closes the flyout before the host's menu (the escape stack is LIFO).
  createEffect(() => onCleanup(pushEscape(() => props.onBack(true))));

  return (
    <Portal>
      <div
        ref={el}
        class="category-menu__flyout"
        classList={{ 'category-menu__flyout--overlay': overlay() }}
        style={{ visibility: placed() ? 'visible' : 'hidden' }}
        role="menu"
        aria-label={props.section.title}
        onPointerEnter={props.onEnter}
        onClick={(e) => e.stopPropagation()}
      >
        <Show when={overlay()}>
          <button
            class={`${props.itemClass} category-menu__back`}
            role="menuitem"
            onKeyDown={props.onKeyDown}
            onClick={() => props.onBack(false)}
          >
            <ChevronLeft size={14} />
            {props.section.title}
          </button>
        </Show>
        <For each={props.section.items}>
          {(item) => (
            <button
              class={props.itemClass}
              role="menuitem"
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  props.onBack(true);
                } else props.onKeyDown(e);
              }}
              onClick={() => props.onPick(item)}
            >
              {item.label}
            </button>
          )}
        </For>
      </div>
    </Portal>
  );
};

export default CategoryMenu;
