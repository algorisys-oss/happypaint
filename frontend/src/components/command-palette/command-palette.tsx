import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import X from 'lucide-solid/icons/x';
import { toggleCommandPalette } from '../../state/ui-store';
import { pushEscape } from '../../utils/escape-stack';
import { buildAllCommands, type CommandItem, searchCommands } from './command-items';
import type { EditorMenuContext } from '../menu-bar/menu-model';
import './command-palette.css';

interface CommandPaletteProps {
  ctx?: EditorMenuContext;
}

export const CommandPalette: Component<CommandPaletteProps> = (props) => {
  let inputEl: HTMLInputElement | undefined;
  let listEl: HTMLUListElement | undefined;
  const itemEls: Record<number, HTMLElement> = {};

  const [query, setQuery] = createSignal('');
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  // All available commands
  const allCommands = createMemo(() => buildAllCommands(props.ctx));

  // Filtered commands based on live search query
  const filtered = createMemo(() => searchCommands(allCommands(), query()));

  // Reset selected index when search query changes
  createEffect(() => {
    query();
    setSelectedIndex(0);
  });

  // Keep highlighted item visible during arrow navigation
  createEffect(() => {
    const idx = selectedIndex();
    const el = itemEls[idx];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  });

  // Focus input and register Escape stack handler
  onMount(() => {
    inputEl?.focus();
    const unregister = pushEscape(() => toggleCommandPalette(false));
    onCleanup(unregister);
  });

  const runItem = (item: CommandItem) => {
    if (item.disabled) return;
    toggleCommandPalette(false);
    item.run();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const list = filtered();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (list.length > 0) {
        setSelectedIndex((i) => (i + 1) % list.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.length > 0) {
        setSelectedIndex((i) => (i - 1 + list.length) % list.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const current = list[selectedIndex()];
      if (current) runItem(current);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      toggleCommandPalette(false);
    }
  };

  return (
    <div
      class="command-palette-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) toggleCommandPalette(false);
      }}
    >
      <div
        class="command-palette"
        role="dialog"
        aria-label="Command and tool search"
        aria-modal="true"
        onKeyDown={onKeyDown}
      >
        <div class="command-palette__search-wrap">
          <input
            ref={inputEl}
            type="text"
            class="command-palette__input"
            placeholder="Type a command or search..."
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            spellcheck={false}
            autocomplete="off"
            aria-autocomplete="list"
            aria-controls="command-palette-list"
          />
          <Show when={query()}>
            <button
              class="command-palette__clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                inputEl?.focus();
              }}
            >
              <X size={16} />
            </button>
          </Show>
        </div>

        <ul
          id="command-palette-list"
          ref={listEl}
          class="command-palette__list"
          role="listbox"
        >
          <Show
            when={filtered().length > 0}
            fallback={
              <li class="command-palette__empty" role="presentation">
                No matching commands or tools
              </li>
            }
          >
            <For each={filtered()}>
              {(item, index) => {
                const isSelected = () => index() === selectedIndex();
                return (
                  <li
                    ref={(el) => (itemEls[index()] = el)}
                    class="command-palette__item"
                    classList={{ 'is-selected': isSelected() }}
                    role="option"
                    aria-selected={isSelected()}
                    onPointerEnter={() => setSelectedIndex(index())}
                    onClick={() => runItem(item)}
                  >
                    <div class="command-palette__item-main">
                      <span class="command-palette__item-cat">{item.category}</span>
                      <span class="command-palette__item-title">{item.title}</span>
                    </div>
                    <Show when={item.shortcut}>
                      <div class="command-palette__shortcut">
                        <kbd class="command-palette__kbd">{item.shortcut}</kbd>
                      </div>
                    </Show>
                  </li>
                );
              }}
            </For>
          </Show>
        </ul>

        <div class="command-palette__footer">
          <span class="command-palette__hint">
            <kbd class="command-palette__hint-key">↑↓</kbd> to navigate
          </span>
          <span class="command-palette__hint">
            <kbd class="command-palette__hint-key">↵</kbd> to select
          </span>
          <span class="command-palette__hint">
            <kbd class="command-palette__hint-key">esc</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
