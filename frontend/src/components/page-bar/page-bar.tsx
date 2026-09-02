import type { Component } from 'solid-js';
import { createMemo, For, onCleanup, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Plus from 'lucide-solid/icons/plus';
import { documentState } from '../../state/document-store';
import {
  addProjectPage,
  currentPageNumber,
  neighbourPage,
  pageCount,
  projectState,
} from '../../state/project-store';
import { beginTabSwitch, switchingTo, turnDocumentTab } from '../../state/tabs-store';
import { flushSaves, transformApply } from '../../state/document-store';
import { createProjectPage } from '../../storage/project-pages';
import './page-bar.css';

/**
 * PageBar — turning the pages of a book (docs/manga-spec.md P5).
 *
 * Shown only while a project is open. A page turn IS a document switch, and
 * goes through exactly the path a tab click does — commit a pending transform,
 * mark the switch so the spinner shows, navigate — with one addition: the tab
 * is *replaced* rather than opened, so a chapter occupies one tab however many
 * pages you flip through.
 *
 * Reading direction only mirrors which arrow means "forward". It does not
 * change the page order, which is why `readingDirection` is applied here at the
 * control and not to `pageIds`.
 */
const PageBar: Component = () => {
  const navigate = useNavigate();
  const docId = () => documentState.documentId;
  const number = createMemo(() => (docId() ? currentPageNumber(docId()!) : null));
  const total = createMemo(() => pageCount());
  const rtl = () => projectState.project.readingDirection === 'rtl';

  const go = async (id: string | null) => {
    if (!id || !docId() || id === docId()) return;
    if (documentState.transformPending) transformApply();
    /*
     * Land the page you are leaving BEFORE turning.
     *
     * Teardown does flush a page's pending save, but it starts that flush as
     * the canvas is disposed and nothing waits for it. That is fine for the
     * screen — come back and the ink is there — but anything that reads the
     * document straight out of storage in the meantime gets the older version.
     * Saving a book does exactly that, and wrote a stale first page because of
     * it: the file was missing a stroke that was plainly on screen. Flushing
     * here makes "left the page" and "the page is written" the same instant.
     */
    beginTabSwitch(id);
    await flushSaves();
    turnDocumentTab(docId()!, id);
    navigate(`/editor/${id}`);
  };

  /** Step in READING order: −1 is always "back a page", whichever way it reads. */
  const step = (dir: 1 | -1) => void go(neighbourPage(docId()!, dir));

  const addPage = async () => {
    if (!projectState.id) return;
    const id = await createProjectPage(
      { id: projectState.id, pageSpec: projectState.pageSpec },
      total() + 1,
    );
    await addProjectPage(id);
    await go(id);
  };

  const busy = () => switchingTo() !== null && switchingTo() !== docId();

  return (
    <Show when={projectState.id && number() !== null}>
      <div
        class="page-bar"
        role="group"
        aria-label="Pages"
        ref={(el) => {
          /*
           * Publish the bar's height, exactly as the tab strip does. The
           * floating tool dock is an overlay anchored to the top of the stage,
           * so a second strip of layout above the stage has to push its origin
           * down or the dock lands on top of this bar — which it did, covering
           * the Previous-page button completely (caught in the browser, not by
           * any test: nothing about the markup is wrong).
           */
          const apply = () => {
            const editor = el.closest('.editor') as HTMLElement | null;
            editor?.style.setProperty('--page-bar-h', `${el.offsetHeight}px`);
          };
          apply();
          const ro = new ResizeObserver(apply);
          ro.observe(el);
          onCleanup(() => {
            ro.disconnect();
            (el.closest('.editor') as HTMLElement | null)?.style.removeProperty('--page-bar-h');
          });
        }}
      >
        <button
          class="button button--icon"
          disabled={!neighbourPage(docId()!, -1) || busy()}
          aria-label="Previous page"
          data-tip="Previous page"
          onClick={() => step(-1)}
        >
          {rtl() ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>

        <div class="page-bar__pages">
          <For each={projectState.project.pageIds}>
            {(id, i) => (
              <button
                class="page-bar__page"
                classList={{ 'is-active': id === docId() }}
                aria-label={`Page ${i() + 1}`}
                aria-current={id === docId() ? 'page' : undefined}
                disabled={busy()}
                onClick={() => void go(id)}
              >
                {i() + 1}
              </button>
            )}
          </For>
        </div>

        <button
          class="button button--icon"
          disabled={!neighbourPage(docId()!, 1) || busy()}
          aria-label="Next page"
          data-tip="Next page"
          onClick={() => step(1)}
        >
          {rtl() ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>

        <span class="page-bar__count">
          {number()} / {total()}
        </span>

        <button
          class="button button--icon"
          aria-label="Add page"
          data-tip="Add a page to the end of the book"
          disabled={busy()}
          onClick={addPage}
        >
          <Plus size={16} />
        </button>
      </div>
    </Show>
  );
};

export default PageBar;
