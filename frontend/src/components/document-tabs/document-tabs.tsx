import type { Component } from 'solid-js';
import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import X from 'lucide-solid/icons/x';
import Plus from 'lucide-solid/icons/plus';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import { documentState, transformApply } from '../../state/document-store';
import { isCompact } from '../../state/ui-store';
import { actionForEvent } from '../../state/settings-store';
import {
  beginTabSwitch,
  closeDocumentTab,
  neighbourTab,
  switchingTo,
  tabName,
  tabs,
  tabsEnabled,
} from '../../state/tabs-store';

/**
 * DocumentTabs — the strip of open documents above the canvas.
 *
 * Only one document is live at a time (see docs/multi-document-spec.md), so a
 * tab click is just `navigate('/editor/<id>')`: the editor keys its canvas on
 * the document id, tears the current engine down and builds the next one. That
 * keying is also the fix for a data-loss bug (v0.168.2) — without it this strip
 * would have been a very efficient way to overwrite your own drawings.
 *
 * Compact viewports get the switcher in the header instead; a horizontal strip
 * is the wrong shape for a tablet that already carries a toolbar.
 */
const DocumentTabs: Component = () => {
  const navigate = useNavigate();
  const open = createMemo(() => tabs().ids);
  const activeId = () => documentState.documentId;

  /**
   * A tab is "loading" from the moment it is clicked until the canvas reports
   * that document as open — derived, not tracked with a flag that something has
   * to remember to clear. Two earlier attempts cleared it on the wrong signal
   * (when the record came back from storage, ~40 ms) and the spinner vanished
   * while the app still had ~550 ms of engine building left to do. Deriving it
   * from the two facts that matter cannot go stale.
   */
  const isLoading = (id: string) => switchingTo() === id && activeId() !== id;

  const go = (id: string) => {
    if (id === activeId()) return;
    // The Move tool arms a transform session as soon as it's picked, so a
    // half-finished move is a normal state to be in when you reach for a tab.
    // Commit it rather than leaving the drawing mid-gesture — the same thing
    // the layer menu does before any op that would otherwise silently no-op.
    if (documentState.transformPending) transformApply();
    beginTabSwitch(id);
    navigate(`/editor/${id}`);
  };

  // Ctrl+Alt+← / → cycle the open drawings. Bound here rather than in the
  // canvas's registry dispatcher because switching is a routing action and the
  // canvas has no navigator — and because these should not fire when the strip
  // is switched off.
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!tabsEnabled() || open().length < 2) return;
      const action = actionForEvent(e);
      if (action !== 'doc-next-tab' && action !== 'doc-prev-tab') return;
      const next = neighbourTab(action === 'doc-next-tab' ? 1 : -1);
      if (!next) return;
      e.preventDefault();
      go(next);
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  // ── Compact: a switcher, not a strip ──
  // A horizontal row of tabs is the wrong shape for a tablet that already
  // carries a toolbar and a docked panel. Same list, one button plus a sheet.
  const [sheet, setSheet] = createSignal(false);

  return (
    <>
    <Show when={tabsEnabled() && isCompact() && open().length > 0}>
      <div class="doc-switch">
        <button
          class="doc-switch__btn"
          aria-haspopup="listbox"
          aria-expanded={sheet()}
          onClick={() => setSheet((v) => !v)}
        >
          <span class="doc-switch__name">{tabName(activeId() ?? '')}</span>
          <span class="doc-switch__count">{open().length}</span>
          <ChevronDown size={14} />
        </button>
        <Show when={sheet()}>
          <ul class="doc-switch__list" role="listbox" aria-label="Open drawings">
            <For each={open()}>
              {(id) => (
                // The close button is a SIBLING of the row button, never nested:
                // a button inside a button is invalid HTML, and the parser
                // hoists it out — which silently broke this list first time.
                <li class="doc-switch__row" classList={{ 'is-active': id === activeId() }}>
                  <button
                    class="doc-switch__item"
                    role="option"
                    aria-selected={id === activeId()}
                    onClick={() => {
                      setSheet(false);
                      go(id);
                    }}
                  >
                    <span class="doc-switch__item-name">{tabName(id)}</span>
                  </button>
                  <button
                    class="doc-tab__close"
                    aria-label={`Close ${tabName(id)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const wasActive = id === activeId();
                      closeDocumentTab(id);
                      if (wasActive) {
                        const next = tabs().activeId;
                        setSheet(false);
                        navigate(next ? `/editor/${next}` : '/');
                      }
                    }}
                  >
                    <X size={12} />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
    </Show>

    <Show when={tabsEnabled() && !isCompact() && open().length > 0}>
      <div
        class="doc-tabs"
        role="tablist"
        aria-label="Open drawings"
        ref={(el) => {
          // Publish the strip's height so top-anchored overlays (the floating
          // tool dock, the docked rail) start below it instead of on top of the
          // first tab. Measured rather than hardcoded — the row's height comes
          // from its font and padding.
          const apply = () => {
            const editor = el.closest('.editor') as HTMLElement | null;
            editor?.style.setProperty('--doc-tabs-h', `${el.offsetHeight}px`);
          };
          apply();
          const ro = new ResizeObserver(apply);
          ro.observe(el);
          onCleanup(() => {
            ro.disconnect();
            (el.closest('.editor') as HTMLElement | null)?.style.removeProperty('--doc-tabs-h');
          });
        }}
      >
        <For each={open()}>
          {(id) => (
            <div
              class="doc-tab"
              classList={{
                'is-active': id === activeId(),
                'is-loading': isLoading(id),
              }}
              role="tab"
              aria-selected={id === activeId()}
              tabIndex={0}
              title={tabName(id)}
              onClick={() => go(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  go(id);
                }
              }}
            >
              <span class="doc-tab__name">{tabName(id)}</span>
              <Show when={id === activeId() && documentState.saveStatus !== 'saved'}>
                <span class="doc-tab__dirty" title="Unsaved changes" aria-hidden="true" />
              </Show>
              <button
                class="doc-tab__close"
                aria-label={`Close ${tabName(id)}`}
                title="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  const wasActive = id === activeId();
                  closeDocumentTab(id);
                  // Closing the active tab hands over to a neighbour; with none
                  // left there is nothing to show, so fall back to the gallery.
                  if (wasActive) {
                    const next = tabs().activeId;
                    navigate(next ? `/editor/${next}` : '/');
                  }
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </For>
        <button
          class="doc-tab__new"
          aria-label="Open another drawing"
          title="Open another drawing (gallery)"
          onClick={() => navigate('/')}
        >
          <Plus size={14} />
        </button>
      </div>
    </Show>
    </>
  );
};

export default DocumentTabs;
