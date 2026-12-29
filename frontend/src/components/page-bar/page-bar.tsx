import type { Component } from 'solid-js';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Plus from 'lucide-solid/icons/plus';
import BookOpen from 'lucide-solid/icons/book-open';
import { spreadIndexOf } from '../../state/project';
import { documentState } from '../../state/document-store';
import {
  addProjectPage,
  persist,
  reorderPageLive,
  setReadingDirection,
  setStartsOn,
  renameProject,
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
/** What the Book menu can export: the layered `.happypaint-book`, or the pages as pictures. */
export type BookExportKind = 'book' | 'pdf' | 'cbz' | 'png';

const PageBar: Component<{ onExport?: (kind: BookExportKind) => void }> = (props) => {
  const navigate = useNavigate();
  const docId = () => documentState.documentId;
  const number = createMemo(() => (docId() ? currentPageNumber(docId()!) : null));
  const total = createMemo(() => pageCount());
  const rtl = () => projectState.project.readingDirection === 'rtl';
  const [menuOpen, setMenuOpen] = createSignal(false);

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

  /** Adding is its own busy state: `busy()` only covers the page *turn* at the
   *  end, so two taps during the write made two pages (artist report,
   *  2026-09-03 — the UI looked frozen, and the taps had all landed). */
  const [adding, setAdding] = createSignal(false);

  const addPage = async () => {
    if (!projectState.id || adding()) return;
    setAdding(true);
    try {
      const id = await createProjectPage(
        { id: projectState.id, pageSpec: projectState.pageSpec },
        total() + 1,
      );
      await addProjectPage(id);
      await go(id);
    } finally {
      setAdding(false);
    }
  };

  /**
   * Drag a page number sideways to reorder it.
   *
   * Same shape as the palette's swatch reorder: press, a 6px threshold so a tap
   * still turns the page, pointer capture so the gesture survives leaving the
   * button, and a live swap as you cross a neighbour — the strip follows your
   * finger rather than showing an insertion caret. The order is moved in memory
   * on each crossing and written once on release.
   */
  let strip: HTMLDivElement | undefined;
  let fromId: string | null = null;
  let startX = 0;
  let dragging = false;
  const [dragId, setDragId] = createSignal<string | null>(null);

  const onPageDown = (id: string, e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (busy()) return;
    fromId = id;
    startX = e.clientX;
    dragging = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPageMove = (e: PointerEvent) => {
    if (!fromId) return;
    if (!dragging) {
      if (Math.abs(e.clientX - startX) <= 6) return;
      dragging = true;
      setDragId(fromId);
    }
    if (!strip) return;
    for (const el of strip.querySelectorAll<HTMLElement>('[data-page-id]')) {
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right) continue;
      const over = el.dataset.pageId;
      if (!over || over === fromId) break;
      const to = projectState.project.pageIds.filter((x) => x !== fromId).indexOf(over);
      if (to >= 0) reorderPageLive(fromId, to);
      break;
    }
  };

  const onPageUp = (id: string) => {
    const wasDragging = dragging;
    fromId = null;
    dragging = false;
    setDragId(null);
    // A press that never became a drag is a tap: turn to that page.
    if (!wasDragging) void go(id);
    else void persist();
  };

  const endPageDrag = () => {
    fromId = null;
    dragging = false;
    setDragId(null);
  };

  /**
   * Where each facing pair begins, so the strip can show the book's spreads.
   *
   * Grouping the numbers is as far as spreads go for now — editing two pages
   * side by side needs two live engines and is deliberately out of scope
   * (docs/manga-spec.md §Deferred). But the pairing is what `startsOn` and
   * `readingDirection` actually control, and those are precisely the two
   * settings that look right page-by-page and are wrong at every scene break,
   * so seeing the grouping change as you toggle them is the point.
   */
  const spreadStarts = createMemo(() => {
    const p = projectState.project;
    const starts = new Set<string>();
    let prev: number | null = null;
    for (const id of p.pageIds) {
      const at = spreadIndexOf(p, id);
      if (at !== null && at !== prev) starts.add(id);
      prev = at;
    }
    return starts;
  });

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

        <div class="page-bar__pages" ref={strip}>
          <For each={projectState.project.pageIds}>
            {(id, i) => (
              <button
                class="page-bar__page"
                classList={{
                  'is-active': id === docId(),
                  'is-dragging': id === dragId(),
                  'is-spread-start': i() > 0 && spreadStarts().has(id),
                }}
                data-page-id={id}
                aria-label={`Page ${i() + 1}`}
                aria-current={id === docId() ? 'page' : undefined}
                data-tip="Tap to turn to this page · drag to reorder"
                disabled={busy()}
                onPointerDown={(e) => onPageDown(id, e)}
                onPointerMove={onPageMove}
                onPointerUp={() => onPageUp(id)}
                onPointerCancel={endPageDrag}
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
          disabled={busy() || adding()}
          onClick={addPage}
        >
          <Plus size={16} />
        </button>

        <div class="page-bar__menu-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': menuOpen() }}
            aria-label="Book settings"
            aria-expanded={menuOpen()}
            data-tip="Book — name, reading direction, spreads and export"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <BookOpen size={16} />
          </button>
          <Show when={menuOpen()}>
            <div class="page-bar__menu" role="menu">
              <label class="page-bar__menu-row">
                <span>Name</span>
                <input
                  type="text"
                  data-testid="book-name"
                  value={projectState.name || ''}
                  placeholder="Untitled book"
                  onChange={(e) => void renameProject(e.currentTarget.value.trim() || 'Untitled book')}
                />
              </label>
              <label class="page-bar__menu-row">
                <span>Reads</span>
                <select
                  value={projectState.project.readingDirection}
                  onChange={(e) => void setReadingDirection(e.currentTarget.value as 'ltr' | 'rtl')}
                >
                  <option value="ltr">Left to right</option>
                  <option value="rtl">Right to left (manga)</option>
                </select>
              </label>
              <label class="page-bar__menu-row">
                <span>Page 1 is</span>
                <select
                  value={projectState.project.startsOn}
                  onChange={(e) => void setStartsOn(e.currentTarget.value as 'left' | 'right')}
                >
                  <option value="right">A right-hand page (stands alone)</option>
                  <option value="left">A left-hand page (pairs from page 1)</option>
                </select>
              </label>
              <p class="page-bar__menu-note">
                The gaps in the strip show which pages face each other.
              </p>
              <Show when={props.onExport}>
                <div class="page-bar__menu-sub">Export every page</div>
                <div class="page-bar__menu-actions">
                  {(
                    [
                      ['pdf', 'PDF', 'One PDF, a page per page — for print and sharing'],
                      ['cbz', 'Comic (CBZ)', 'A comic archive for comic and manga readers (keeps the reading direction)'],
                      ['png', 'PNG images', 'A ZIP of numbered PNGs, one per page'],
                      ['book', 'HappyPaint book', 'Every page with its layers, to open in HappyPaint again'],
                    ] as const
                  ).map(([k, label, tip]) => (
                    <button
                      class="button page-bar__menu-action"
                      data-testid={`book-export-${k}`}
                      data-tip={tip}
                      onClick={() => {
                        setMenuOpen(false);
                        props.onExport?.(k);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Show>
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
};

export default PageBar;
