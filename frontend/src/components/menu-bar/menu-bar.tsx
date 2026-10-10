import { type Component, createEffect, createSignal, For, type JSX, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import Check from 'lucide-solid/icons/check';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Menu from 'lucide-solid/icons/menu';
import CategoryMenu from '../adjustments/adjustment-menu';
import { adjustMenuSections } from '../adjustments/adjustments';
import { adjustmentsState } from '../../state/adjustments-store';
import { pushEscape } from '../../utils/escape-stack';
import { buildMenus, type EditorMenuContext, type MenuDef, type MenuEntry } from './menu-model';
import './menu-bar.css';

/**
 * MenuBar — the editor's text menu bar (File · Edit · View · Image · Layer ·
 * Select · Adjust · Help), Krita/Photoshop style. `compact` folds it into one
 * ☰ button whose sheet lists the same menus as sections.
 *
 * Desktop behaviour follows desktop menu bars: click a title to open, then
 * hovering another title switches to it; ←/→ move between menus, ↑/↓ between
 * rows; Esc or a click outside closes.
 */

const ADJUST_ID = 'adjust';

/** One row of a menu. Closes the menu after an action runs. */
const Entry: Component<{ entry: MenuEntry; close: () => void }> = (props): JSX.Element => (
  <Switch>
    <Match when={props.entry.kind === 'sep'}>
      <div class="menu-bar__sep" role="separator" />
    </Match>
    <Match when={props.entry.kind === 'header' && props.entry}>
      {(e) => (
        <div class="menu-bar__header" role="presentation">
          {(e() as { label: string }).label}
        </div>
      )}
    </Match>
    <Match when={props.entry.kind === 'item' && (props.entry as Extract<MenuEntry, { kind: 'item' }>)}>
      {(e) => (
        <button
          class="menu-bar__item"
          role={e().checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={e().checked === undefined ? undefined : e().checked}
          disabled={e().disabled}
          onClick={() => {
            props.close();
            e().run();
          }}
        >
          <span class="menu-bar__check">
            <Show when={e().checked}>
              <Check size={14} />
            </Show>
          </span>
          <span class="menu-bar__label">{e().label}</span>
          <Show when={e().shortcut}>
            <span class="menu-bar__key">{e().shortcut}</span>
          </Show>
        </button>
      )}
    </Match>
  </Switch>
);

/** Focus the next/previous enabled row inside `menu`. */
function moveFocus(menu: HTMLElement, dir: 1 | -1): void {
  const rows = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
  if (rows.length === 0) return;
  const i = rows.indexOf(document.activeElement as HTMLElement);
  rows[(i + dir + rows.length) % rows.length]?.focus();
}

const MenuBar: Component<{ ctx: EditorMenuContext; compact: boolean }> = (props) => {
  const menus = buildMenus(props.ctx);
  const order = [...menus.before.map((m) => m.id), ADJUST_ID, ...menus.after.map((m) => m.id)];
  const [open, setOpen] = createSignal<string | null>(null);
  const close = () => setOpen(null);
  const adjustSections = adjustMenuSections(close);
  let root: HTMLDivElement | undefined;

  // A click anywhere outside the bar closes it. The Adjust flyout is portalled
  // to <body>, so it counts as inside.
  onMount(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (root?.contains(t) || t.closest?.('.category-menu__flyout')) return;
      close();
    };
    window.addEventListener('pointerdown', onDown, true);
    onCleanup(() => window.removeEventListener('pointerdown', onDown, true));
  });
  createEffect(() => {
    if (open()) onCleanup(pushEscape(close));
  });
  // Starting an adjustment opens its panel; the menu must be gone by then.
  createEffect(() => {
    if (adjustmentsState.activeKind) close();
  });

  /** ←/→ switch menus, ↑/↓ move between rows (desktop bar only). */
  const onMenuKey = (e: KeyboardEvent) => {
    const cur = open();
    if (!cur) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      // Inside the Adjust menu → and ← open and leave a category.
      if (cur === ADJUST_ID && (e.target as Element).closest?.('.category-menu__flyout, .category-menu__category')) return;
      e.preventDefault();
      const i = order.indexOf(cur);
      const next = order[(i + (e.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length];
      setOpen(next);
      requestAnimationFrame(() => {
        const m = root?.querySelector<HTMLElement>('.menu-bar__menu');
        if (m) moveFocus(m, 1);
      });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const m = root?.querySelector<HTMLElement>('.menu-bar__menu');
      if (!m) return;
      e.preventDefault();
      moveFocus(m, e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  const Title: Component<{ id: string; label: string }> = (t) => (
    <button
      class="menu-bar__title"
      classList={{ 'is-open': open() === t.id }}
      aria-haspopup="menu"
      aria-expanded={open() === t.id}
      onClick={() => setOpen((o) => (o === t.id ? null : t.id))}
      // Desktop menu-bar convention: once one menu is open, pointing at
      // another title opens that one instead.
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse' && open() && open() !== t.id) setOpen(t.id);
      }}
    >
      {t.label}
    </button>
  );

  const Dropdown: Component<{ def: MenuDef }> = (d) => (
    <div class="menu-bar__menu" role="menu" aria-label={d.def.label}>
      <For each={d.def.items()}>{(entry) => <Entry entry={entry} close={close} />}</For>
    </div>
  );

  const AdjustDropdown = () => (
    <div class="menu-bar__menu" role="menu" aria-label="Adjust">
      <CategoryMenu
        sections={adjustSections}
        itemClass="menu-bar__item menu-bar__item--plain"
        dividerClass="menu-bar__sep"
        headerClass="menu-bar__header"
      />
    </div>
  );

  const Slot: Component<{ def: MenuDef }> = (s) => (
    <div class="menu-bar__slot">
      <Title id={s.def.id} label={s.def.label} />
      <Show when={open() === s.def.id}>
        <Dropdown def={s.def} />
      </Show>
    </div>
  );

  return (
    <Show
      when={!props.compact}
      fallback={
        <div class="menu-bar menu-bar--compact" ref={root}>
          <button
            class="button button--icon"
            classList={{ 'is-active': !!open() }}
            aria-label="Menu"
            aria-haspopup="menu"
            aria-expanded={!!open()}
            data-tip="Menu"
            onClick={() => setOpen((o) => (o ? null : 'sheet'))}
          >
            <Menu size={18} />
          </button>
          <Show when={open()}>
            <div class="menu-bar__menu menu-bar__sheet" role="menu" aria-label="Menu">
              <For each={[...menus.before, 'adjust' as const, ...menus.after]}>
                {(m) =>
                  m === 'adjust' ? (
                    <details class="menu-bar__section">
                      <summary>
                        Adjust <ChevronDown size={14} />
                      </summary>
                      <CategoryMenu
                        sections={adjustSections}
                        itemClass="menu-bar__item menu-bar__item--plain"
                        dividerClass="menu-bar__sep"
                        headerClass="menu-bar__header"
                      />
                    </details>
                  ) : (
                    <details class="menu-bar__section">
                      <summary>
                        {m.label} <ChevronDown size={14} />
                      </summary>
                      <For each={m.items()}>{(entry) => <Entry entry={entry} close={close} />}</For>
                    </details>
                  )
                }
              </For>
            </div>
          </Show>
        </div>
      }
    >
      <nav class="menu-bar" ref={root} aria-label="Menu bar" onKeyDown={onMenuKey}>
        <For each={menus.before}>{(m) => <Slot def={m} />}</For>
        <div class="menu-bar__slot">
          <Title id={ADJUST_ID} label="Adjust" />
          <Show when={open() === ADJUST_ID}>
            <AdjustDropdown />
          </Show>
        </div>
        <For each={menus.after}>{(m) => <Slot def={m} />}</For>
      </nav>
    </Show>
  );
};

export default MenuBar;
