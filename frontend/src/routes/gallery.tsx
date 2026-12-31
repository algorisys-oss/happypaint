import { A, useNavigate } from '@solidjs/router';
import { CURRENT_WET_MODEL } from '../engine/wet/wet-model';
import { CURRENT_PIGMENT_MODEL } from '../engine/color/pigment-model';
import { CURRENT_ADD_MODEL } from '../engine/color/add-model';
import type { Component } from 'solid-js';
import { createEffect, createResource, createSignal, For, lazy, Match, onCleanup, Show, Switch } from 'solid-js';
import Plus from 'lucide-solid/icons/plus';
import FolderOpen from 'lucide-solid/icons/folder-open';
import BookOpen from 'lucide-solid/icons/book-open';
import Cloud from 'lucide-solid/icons/cloud';
import Camera from 'lucide-solid/icons/camera';
import Trash2 from 'lucide-solid/icons/trash-2';
import Copy from 'lucide-solid/icons/copy';
import Pencil from 'lucide-solid/icons/pencil';
import Search from 'lucide-solid/icons/search';
import X from 'lucide-solid/icons/x';
import { matchesQuery } from '../utils/search-match';
import AppLogo from '../components/app-logo/app-logo';
import NewDocumentDialog from '../components/new-document-dialog/new-document-dialog';
import type { NewDocumentSpec } from '../components/new-document-dialog/new-document-dialog';
import type { StoredDocMeta } from '../storage/document-db';
import { deleteDocument, deleteProject, getDocument, listDocuments, onDocumentWritten, putDocument, renameDocument, saveProject, setDocumentProject } from '../storage/document-db';
import { pruneDocumentTabs, tabs, tabsEnabled } from '../state/tabs-store';
import { HAPPYPAINT_EXT } from '../storage/happypaint-file';
import { BOOK_EXT } from '../storage/happypaint-book';
import { importBookBlob, importHappyPaintBlob } from '../storage/import-document';
import { offerSavedPicture } from '../components/saved-picture-dialog/saved-picture-dialog';
import { isCloudStorageAvailable } from '../storage/cloud';
import { PSD_EXT } from '../storage/psd-file';
import { isNetpbmName, netpbmToPngBlob, NETPBM_EXTS } from '../storage/netpbm';
import { resetTextStyle } from '../state/text-store';
import { createDocumentFromImage } from '../storage/image-document';
import { listProjects, type StoredProject } from '../storage/document-db';
import { createBook } from '../storage/project-pages';
import { isCameraAvailable } from '../utils/camera';
import { hasUnseenWhatsNew, openWhatsNew } from '../components/whats-new-dialog/whats-new-dialog';
import { openAbout } from '../components/about-dialog/about-dialog';
import { openLicence } from '../components/licence-dialog/licence-dialog';
import { askConfirm, askText } from '../components/ask-dialog/ask';
import { settingsState } from '../state/settings-store';

const CloudStorageDialog = lazy(() => import('../components/cloud-storage-dialog/cloud-storage-dialog'));
const CameraCapture = lazy(() => import('../components/camera-capture/camera-capture'));

/**
 * Gallery (home) — saved documents from IndexedDB: open, delete, create new.
 */

const Gallery: Component = () => {
  const navigate = useNavigate();
  const [docsRes, { refetch, mutate }] = createResource(listDocuments);
  /**
   * Reading a resource in its error state rethrows the error, and an effect
   * that does so takes the whole app to the error screen (v0.213.1: an
   * IndexedDB that would not open). Read through these instead; the error
   * itself is shown by the `docs.error` branch below.
   */
  const docs = Object.assign(() => (docsRes.error ? undefined : docsRes()), {
    get error() {
      return docsRes.error as unknown;
    },
    get loading() {
      return docsRes.loading;
    },
  });
  // The gallery is the one place that knows which documents still exist, so it
  // is where the tab strip gets cleaned up: a drawing deleted here (or in
  // another browser tab) must not leave a tab pointing at nothing.
  createEffect(() => {
    const list = docs();
    if (list) pruneDocumentTabs(list.map((d) => d.id));
  });
  const [dialogOpen, setDialogOpen] = createSignal(false);
  const [cloudOpen, setCloudOpen] = createSignal(false);
  const [cameraOpen, setCameraOpen] = createSignal(false);
  // "New updates" dot on the footer version — cleared once you open What's New.
  const [hasNews, setHasNews] = createSignal(hasUnseenWhatsNew(__APP_VERSION__));

  // One STABLE object URL per doc, created lazily and cached (never re-created on
  // re-render), revoked on route teardown. Re-creating URLs each render — plus
  // decoding every card's blob at once — is what made iPadOS intermittently drop
  // thumbnails to a broken "?" (its decoded-image memory cap evicts some). The
  // cache + `loading="lazy"` on the <img> keep only on-screen thumbnails decoded.
  // Keyed by id, and remade only when the stored thumbnail itself changed.
  const urlCache = new Map<string, { blob: Blob; url: string }>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    urlCache.forEach((u) => URL.revokeObjectURL(u.url));
  });
  // Thumbnails whose <img> still failed to decode — fall back to the "empty" card
  // rather than the browser's broken-image "?" glyph.
  const [brokenThumb, setBrokenThumb] = createSignal<Set<string>>(new Set());
  const thumbUrl = (doc: StoredDocMeta) => {
    if (!doc.thumbnail || brokenThumb().has(doc.id)) return null;
    const hit = urlCache.get(doc.id);
    if (hit && hit.blob === doc.thumbnail) return hit.url;
    if (hit) URL.revokeObjectURL(hit.url);
    const url = URL.createObjectURL(doc.thumbnail);
    urlCache.set(doc.id, { blob: doc.thumbnail, url });
    return url;
  };
  /**
   * Re-read the list in place (v0.253.7) — `mutate`, not `refetch`: a refetch
   * holds a route transition until it settles (see `create` below), and this
   * runs in the background. Each card then gets the thumbnail as stored now.
   */
  // Cards whose drawing did not change keep their object (and so their card
  // and decoded image); only `fresh` ids and changed drawings are replaced.
  let relistTimer: ReturnType<typeof setTimeout> | null = null;
  const fresh = new Set<string>();
  const relist = (id: string, delay: number) => {
    fresh.add(id);
    if (relistTimer !== null) return;
    relistTimer = setTimeout(() => {
      relistTimer = null;
      const take = new Set(fresh);
      fresh.clear();
      void listDocuments()
        .then((list) => {
          if (disposed) return;
          const prev = new Map((docs() ?? []).map((d) => [d.id, d]));
          mutate(
            list.map((d) => {
              const p = prev.get(d.id);
              return p && !take.has(d.id) && p.updatedAt === d.updatedAt && p.rev === d.rev ? p : d;
            }),
          );
        })
        .catch(() => {});
    }, delay);
  };
  // The drawing just left is still saving when the gallery lists it (its last
  // save runs from the editor's teardown): show the thumbnail it then stores.
  onCleanup(
    onDocumentWritten((id) => {
      setBrokenThumb((s) => {
        if (!s.has(id)) return s;
        const n = new Set(s);
        n.delete(id);
        return n;
      });
      relist(id, 150);
    }),
  );
  onCleanup(() => {
    if (relistTimer !== null) clearTimeout(relistTimer);
  });
  // A thumbnail that will not load is read again from storage twice before
  // its card falls back to "empty": on iPad the one read while that drawing's
  // save was landing failed to load on every other visit (2026-12-22).
  const thumbRetries = new Map<string, number>();
  const thumbFailed = (id: string) => {
    const n = thumbRetries.get(id) ?? 0;
    if (n < 2) {
      thumbRetries.set(id, n + 1);
      relist(id, 400 * (n + 1));
      return;
    }
    setBrokenThumb((s) => new Set(s).add(id));
  };

  const [newBook, setNewBook] = createSignal(false);
  /** A PSD being opened: layers done / total (a big file takes seconds). */
  const [psdProgress, setPsdProgress] = createSignal<{ done: number; total: number } | null>(null);
  const [projectsRes, { refetch: refetchProjects }] = createResource(listProjects);
  const projects = () => (projectsRes.error ? undefined : projectsRes());

  /** Open a book at its first page — the page's own meta carries the book id,
   *  so the editor picks the project up from there. */
  const openBook = (p: StoredProject) => {
    const first = p.pageIds.find((id) => docById().has(id));
    if (first) navigate(`/editor/${first}`);
    else void askConfirm({ title: `"${p.name}" has no pages left`, message: 'Its pages were deleted. Delete the empty book?', confirmLabel: 'Delete book', danger: true }).then((ok) => ok && void deleteProject(p.id).then(() => refetchProjects()));
  };
  /** Pages of a book that still exist (older versions left deleted pages listed). */
  const livePages = (p: StoredProject) => {
    const m = docById();
    return p.pageIds.filter((id) => m.has(id));
  };
  const docById = () => new Map((docs() ?? []).map((d) => [d.id, d]));
  /** Pages that belong to a book: shown inside the book, not as drawings,
   *  unless "Show book pages" is on (a 40-page chapter would fill the grid). */
  const bookPageIds = () => new Set((projects() ?? []).flatMap((p) => p.pageIds));
  const [showPages, setShowPages] = createSignal(localStorage.getItem('happypaint-gallery-show-pages') === '1');
  const toggleShowPages = () => {
    const v = !showPages();
    setShowPages(v);
    localStorage.setItem('happypaint-gallery-show-pages', v ? '1' : '0');
  };
  /** Gallery search (v0.271.2): names of drawings and books. */
  const [query, setQuery] = createSignal('');
  const searching = () => query().trim() !== '';
  /** The book a page belongs to, for its card and for search. */
  const bookNameOf = () => {
    const m = new Map<string, string>();
    for (const p of projects() ?? []) for (const id of p.pageIds) m.set(id, p.name);
    return m;
  };
  const drawings = () => {
    const list = docs() ?? [];
    // A search looks through every drawing, book pages included: the page
    // you are looking for is often one that the grid hides inside its book.
    if (searching()) {
      const books = bookNameOf();
      return list.filter((d) => matchesQuery([d.name, books.get(d.id)], query()));
    }
    if (showPages()) return list;
    const pages = bookPageIds();
    return list.filter((d) => !pages.has(d.id));
  };
  const books = () => (projects() ?? []).filter((p) => matchesQuery(p.name, query()));
  /** A book's cover: its first page that has a thumbnail. */
  const coverUrl = (p: StoredProject) => {
    const m = docById();
    for (const id of p.pageIds) {
      const d = m.get(id);
      if (d) return thumbUrl(d);
    }
    return null;
  };
  const renameBook = async (p: StoredProject) => {
    const next = await askText({ title: 'Rename book', initial: p.name, confirmLabel: 'Rename' });
    if (!next || next === p.name) return;
    await saveProject({ ...p, name: next });
    refetchProjects();
  };
  /** Delete a book. Its pages are kept as drawings unless the second question
   *  is answered "Delete pages too" — Escape there keeps them. */
  const removeBook = async (p: StoredProject) => {
    const n = livePages(p).length;
    if (n === 0) {
      if (await askConfirm({ title: `Delete the empty book "${p.name}"?`, confirmLabel: 'Delete book', danger: true })) {
        await deleteProject(p.id);
        refetchProjects();
      }
      return;
    }
    const ok = await askConfirm({ title: `Delete the book "${p.name}"?`, message: `It has ${n} ${n === 1 ? 'page' : 'pages'}. You choose next whether to keep them.`, confirmLabel: 'Delete book', danger: true });
    if (!ok) return;
    const withPages = await askConfirm({
      title: `Delete its ${n} ${n === 1 ? 'page' : 'pages'} too?`,
      message: "Keep them and they stay in the gallery as ordinary drawings. Deleted pages can't be brought back.",
      confirmLabel: 'Delete pages too',
      cancelLabel: 'Keep as drawings',
      danger: true,
    });
    if (!withPages) for (const id of p.pageIds) await setDocumentProject(id, undefined);
    await deleteProject(p.id, withPages);
    refetchProjects();
    refetch();
  };

  const create = async (spec: NewDocumentSpec) => {
    /**
     * The New-document dialog doubles as the New-book dialog: a book's pages
     * are ordinary documents, so the spec you pick IS the page spec, and every
     * page the book creates later is made from it. One dialog rather than two
     * that would have to be kept in step.
     */
    if (newBook()) {
      setNewBook(false);
      const { firstPageId } = await createBook(spec.name || 'Untitled book', {
        width: spec.width,
        height: spec.height,
        dpi: spec.dpi,
        depth: spec.depth,
        colorSpace: spec.colorSpace,
        paper: spec.paper,
        wetModel: spec.wetModel,
        pigmentModel: spec.pigmentModel,
        addModel: spec.addModel,
        background: spec.background,
      });
      resetTextStyle();
      // No refetchProjects() before leaving: the router's transition to the
      // editor would wait on that fetch, which the gallery's unmount then
      // abandons, so the transition never ended and the gallery stayed on
      // screen (2026-12-12). The gallery reads its lists afresh on return.
      navigate(`/editor/${firstPageId}`);
      return;
    }
    const id = crypto.randomUUID();
    await putDocument(
      {
        id,
        name: spec.name,
        width: spec.width,
        height: spec.height,
        dpi: spec.dpi,
        depth: spec.depth,
        colorSpace: spec.colorSpace,
        paper: spec.paper,
        wetModel: spec.wetModel,
        pigmentModel: spec.pigmentModel,
        addModel: spec.addModel,
        background: spec.background,
        updatedAt: Date.now(),
        thumbnail: null,
      },
      { id, layers: [] },
    );
    // A brand-new canvas starts from a clean slate: drop any text style picked
    // up from a previously-edited document (e.g. a leftover outline/background).
    resetTextStyle();
    navigate(`/editor/${id}`);
  };

  const newFromCamera = async (blob: Blob) => {
    const id = await createDocumentFromImage(blob, 'Camera photo');
    resetTextStyle(); // fresh canvas — drop any leftover text style
    navigate(`/editor/${id}`);
  };

  const remove = async (id: string) => {
    await deleteDocument(id);
    // A deleted page leaves its book too, or the book points at nothing
    // (user report 2026-12-29: a book whose pages were all deleted opened to
    // "no drawings" and could not be removed).
    for (const p of projects() ?? []) if (p.pageIds.includes(id)) await saveProject({ ...p, pageIds: p.pageIds.filter((x) => x !== id) });
    refetchProjects();
    refetch();
  };

  const rename = async (id: string, current: string) => {
    const next = await askText({ title: 'Rename drawing', initial: current, confirmLabel: 'Rename' });
    if (!next || next === current) return;
    await renameDocument(id, next);
    refetch();
  };

  // Duplicate a document: copy its stored meta + layer data under a fresh id.
  const clone = async (id: string) => {
    const stored = await getDocument(id);
    if (!stored) return;
    const newId = crypto.randomUUID();
    await putDocument(
      // A copy is not a new creation: keep the original's version, or unknown.
      { ...stored.meta, id: newId, name: `${stored.meta.name} copy`, createdWith: stored.meta.createdWith ?? null, updatedAt: Date.now() },
      { id: newId, layers: stored.data.layers },
    );
    refetch();
  };

  let fileInput: HTMLInputElement | undefined;

  const importPsd = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const name = file.name.replace(/\.ps[db]$/i, '') || 'Imported';
    // Our own reader (storage/psd/): every colour mode and depth, PSB, and
    // each layer's original record kept so export can write it back.
    const { importPsd: readPsd } = await import('../storage/psd/import');
    setPsdProgress({ done: 0, total: 0 });
    let psd: Awaited<ReturnType<typeof readPsd>>;
    try {
      psd = await readPsd(buffer, name, undefined, (done, total) => setPsdProgress({ done, total }), settingsState.keepPsdData ? 'compact' : 'none');
    } finally {
      setPsdProgress(null);
    }
    const id = crypto.randomUUID();
    await putDocument(
      {
        id,
        name: psd.name,
        width: psd.width,
        height: psd.height,
        dpi: psd.dpi,
        // Photoshop's guides come across as ours (horizontal / vertical lines).
        ...(psd.guides ? { guides: { lines: psd.guides, visible: true } } : {}),
        // A 16 / 32-bit file paints at float precision (its pixels still
        // persist as 8-bit; untouched layers export with their original bits).
        depth: psd.bitDepth > 8 ? '16-bit-float' : '8-bit',
        wetModel: CURRENT_WET_MODEL,
        pigmentModel: CURRENT_PIGMENT_MODEL,
        addModel: CURRENT_ADD_MODEL,
        updatedAt: Date.now(),
        thumbnail: null,
        psd: psd.psd,
      },
      { id, layers: psd.layers },
    );
    if (psd.notices.length) alert(psd.notices.join('\n\n'));
    navigate(`/editor/${id}`);
  };

  // Netpbm (.ppm/.pgm/.pbm/.pnm): browsers can't decode these, so we convert to
  // a PNG ourselves and open it as a fresh photo-style document.
  const importNetpbm = async (file: File) => {
    const png = await netpbmToPngBlob(await file.arrayBuffer());
    const name = file.name.replace(/\.(ppm|pgm|pbm|pnm)$/i, '') || 'Imported';
    navigate(`/editor/${await createDocumentFromImage(png, name)}`);
  };

  const importFile = async (file: File) => {
    try {
      if (/\.ps[db]$/i.test(file.name) || file.type === 'image/vnd.adobe.photoshop') {
        await importPsd(file);
        return;
      }
      if (isNetpbmName(file.name)) {
        await importNetpbm(file);
        return;
      }
      // Checked before `.happypaint`, because ".happypaint-book" also ends in
      // a string that a looser test would match.
      if (file.name.toLowerCase().endsWith(BOOK_EXT)) {
        const { firstPageId } = await importBookBlob(
          file,
          file.name.replace(/\.happypaint-book$/i, '') || 'Imported book',
        );
        // Refetch only when staying here (see create() above).
        if (firstPageId) navigate(`/editor/${firstPageId}`);
        else {
          refetchProjects();
          alert("That book has no pages.");
        }
        return;
      }
      const id = await importHappyPaintBlob(file); // fresh id — never clobbers
      navigate(`/editor/${id}`);
    } catch (e) {
      // A drawing this version can't open may still hold its picture (R4).
      if (await offerSavedPicture(file, file.name, e)) return;
      alert(`Couldn't open file: ${(e as Error).message}`);
    }
  };

  // Open a `.happypaint` Blob downloaded from cloud storage.
  const openCloudBlob = async (blob: Blob, name: string) => {
    try {
      const id = await importHappyPaintBlob(blob, name);
      navigate(`/editor/${id}`);
    } catch (e) {
      if (await offerSavedPicture(blob, name, e)) return;
      alert(`Couldn't open file: ${(e as Error).message}`);
    }
  };

  return (
    <main class="gallery">
      <header class="gallery__header">
        <AppLogo size={56} />
        <div class="gallery__titles">
          <h1>
            HappyPaint <span class="beta-tag">Beta</span>
          </h1>
          <p>A painting app for artists — Procreate &amp; Krita inspired.</p>
        </div>
      </header>

      <section class="gallery__actions">
        <button class="button button--primary" onClick={() => setDialogOpen(true)}>
          <Plus size={16} /> New drawing
        </button>
        <button
          class="button"
          onClick={() => {
            setNewBook(true);
            setDialogOpen(true);
          }}
        >
          <Plus size={16} /> New book
        </button>
        <button class="button" onClick={() => fileInput?.click()}>
          <FolderOpen size={16} /> Open file
        </button>
        <Show when={isCloudStorageAvailable()}>
          <button class="button" onClick={() => setCloudOpen(true)}>
            <Cloud size={16} /> Google Drive
          </button>
        </Show>
        <Show when={isCameraAvailable()}>
          <button class="button" onClick={() => setCameraOpen(true)}>
            <Camera size={16} /> Camera
          </button>
        </Show>
        <A class="button" href="/docs">
          <BookOpen size={16} /> Guide
        </A>
        <input
          ref={fileInput}
          type="file"
          accept={`${HAPPYPAINT_EXT},${BOOK_EXT},${PSD_EXT},.psb,${NETPBM_EXTS.join(',')}`}
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = ''; // allow re-picking the same file
            if (f) void importFile(f);
          }}
        />
      </section>

      <Switch>
        <Match when={docs.error}>
          <section class="gallery__state">
            <p>Couldn't load your drawings.</p>
            <button class="button" onClick={() => refetch()}>Try again</button>
          </section>
        </Match>
        <Match when={docs.loading && docs() === undefined}>
          <section class="gallery__state">
            <p>Loading your drawings…</p>
          </section>
        </Match>
        <Match when={(docs() ?? []).length === 0}>
          <section class="gallery__state gallery__state--empty">
            {/* Mascot: shared single-source art (also the boot splash). */}
            <img class="gallery__mascot" src="/dragon-mascot.svg" alt="" aria-hidden="true" />
            <p>No drawings yet — let's make something.</p>
            <button class="button button--primary" onClick={() => setDialogOpen(true)}>
              <Plus size={16} /> Create your first drawing
            </button>
          </section>
        </Match>
        <Match when={(docs() ?? []).length > 0}>
      <div class="gallery__search" role="search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          data-testid="gallery-search"
          placeholder="Search drawings and books"
          aria-label="Search drawings and books"
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          enterkeyhint="search"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query()) {
              e.preventDefault();
              setQuery('');
            }
          }}
        />
        <Show when={query()}>
          <button class="gallery__search-clear" data-testid="gallery-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
            <X size={16} />
          </button>
        </Show>
      </div>
      <Show when={searching()}>
        <p class="gallery__note" data-testid="gallery-search-count" aria-live="polite">
          {drawings().length === 0 && books().length === 0
            ? `Nothing matches "${query().trim()}".`
            : `${drawings().length} ${drawings().length === 1 ? 'drawing' : 'drawings'}` +
              (books().length ? `, ${books().length} ${books().length === 1 ? 'book' : 'books'}` : '')}
        </p>
      </Show>
      <Show when={books().length > 0}>
        {/* Books first: a chapter is the thing you came back for, and its
            pages also appear below as ordinary drawings — they ARE ordinary
            drawings, which is what makes every per-document feature work
            per-page (docs/manga-spec.md P5). */}
        <section class="gallery__books">
          <div class="gallery__section-head">
            <h2 class="gallery__section-title">Books</h2>
            <label hidden={searching()} class="gallery__show-pages" data-tip="Also list each book page as a drawing below">
              <input type="checkbox" data-testid="gallery-show-pages" checked={showPages()} onChange={toggleShowPages} />
              Show book pages in Drawings
            </label>
          </div>
          <div class="gallery__book-row">
            <For each={books()}>
              {(p) => (
                <div class="book-card" data-testid="book-card" role="button" tabIndex={0} onClick={() => openBook(p)} onKeyDown={(e) => e.key === 'Enter' && openBook(p)}>
                  <div class="book-card__cover">
                    <Show when={coverUrl(p)} fallback={<BookOpen size={28} />}>
                      {(url) => <img src={url()} alt="" loading="lazy" decoding="async" />}
                    </Show>
                  </div>
                  <span class="book-card__name" title={p.name}>{p.name}</span>
                  <span class="book-card__pages">
                    {livePages(p).length} {livePages(p).length === 1 ? 'page' : 'pages'}
                  </span>
                  <div class="doc-card__actions book-card__actions">
                    <button
                      class="doc-card__action"
                      data-tip="Rename book"
                      aria-label={`Rename ${p.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void renameBook(p);
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      class="doc-card__action doc-card__action--danger"
                      data-tip="Delete book"
                      data-testid="book-delete"
                      aria-label={`Delete ${p.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeBook(p);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              )}
            </For>
          </div>
        </section>
      </Show>
      <Show when={(projects() ?? []).length > 0 && !(searching() && drawings().length === 0)}>
        <h2 class="gallery__section-title">Drawings</h2>
        <Show when={drawings().length === 0 && !searching()}>
          <p class="gallery__note" data-testid="gallery-all-pages">
            Every drawing is a page of a book. Open a book above, or tick Show book pages to list them here.
          </p>
        </Show>
      </Show>
      <section class="gallery__grid">
        <For each={drawings()}>
          {(doc) => (
            <div class="doc-card" onClick={() => navigate(`/editor/${doc.id}`)}>
              <div class="doc-card__thumb">
                <Show when={thumbUrl(doc)} fallback={<span class="doc-card__empty">empty</span>}>
                  {(url) => (
                    <img
                      src={url()}
                      alt={doc.name}
                      loading="lazy"
                      decoding="async"
                      onError={() => thumbFailed(doc.id)}
                    />
                  )}
                </Show>
              </div>
              <div class="doc-card__info">
                <Show when={tabsEnabled() && tabs().ids.includes(doc.id)}>
                  <span class="doc-card__open" title="Already open in a tab">
                    Open
                  </span>
                </Show>
                <span class="doc-card__name" title={doc.name}>
                  {doc.name}
                </span>
                <span class="doc-card__meta">
                  {doc.width}×{doc.height} · {new Date(doc.updatedAt).toLocaleDateString()}
                </span>
                <Show when={searching() && bookNameOf().get(doc.id)}>
                  {(b) => <span class="doc-card__meta doc-card__book" data-testid="doc-card-book">In {b()}</span>}
                </Show>
              </div>
              <div class="doc-card__actions">
                <button
                  class="doc-card__action"
                  data-tip="Rename drawing"
                  aria-label={`Rename ${doc.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void rename(doc.id, doc.name);
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  class="doc-card__action"
                  data-tip="Duplicate drawing"
                  aria-label={`Duplicate ${doc.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void clone(doc.id);
                  }}
                >
                  <Copy size={15} />
                </button>
                <button
                  class="doc-card__action doc-card__action--danger"
                  data-tip="Delete drawing"
                  aria-label={`Delete ${doc.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void askConfirm({
                      title: `Delete "${doc.name}"?`,
                      message: "This can't be undone.",
                      confirmLabel: 'Delete',
                      danger: true,
                    }).then((ok) => {
                      if (ok) void remove(doc.id);
                    });
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          )}
        </For>
      </section>
        </Match>
      </Switch>

      <Show when={psdProgress()}>
        {(p) => (
          <div class="gallery__busy" role="status" aria-live="polite">
            <div class="gallery__busy-card">
              Opening Photoshop file…
              <Show when={p().total > 0}>
                <span class="gallery__busy-count">
                  layer {Math.min(p().done + 1, p().total)} of {p().total}
                </span>
                <progress max={p().total} value={p().done} />
              </Show>
            </div>
          </div>
        )}
      </Show>
      <Show when={dialogOpen()}>
        <NewDocumentDialog onCreate={(spec) => void create(spec)} onClose={() => setDialogOpen(false)} />
      </Show>

      <Show when={cloudOpen()}>
        <CloudStorageDialog
          initialMode="load"
          onClose={() => setCloudOpen(false)}
          onOpenBlob={(blob, name) => openCloudBlob(blob, name)}
        />
      </Show>

      <Show when={cameraOpen()}>
        <CameraCapture
          captureLabel="Create"
          onCapture={(blob) => void newFromCamera(blob)}
          onClose={() => setCameraOpen(false)}
        />
      </Show>

      <footer class="gallery__footer">
        © {new Date().getFullYear()} Algorisys Technologies Pvt. Ltd · HappyPaint{' '}
        {/* Tap the version to open "What's new" (recent releases + a check-for-
            updates button inside) — mirrors the editor status bar. */}
        <button
          type="button"
          class="gallery__version"
          data-tip="What’s new"
          aria-label="What’s new"
          onClick={() => {
            openWhatsNew();
            setHasNews(false);
          }}
        >
          v{__APP_VERSION__}
          <Show when={hasNews()}>
            <span class="gallery__news-dot" aria-hidden="true" />
          </Show>
        </button>{' '}
        · Made with ❤️ in India
        <br />
        {/* target="_blank" makes @solidjs/router's global anchor interceptor bail
            (it skips anchors with a target), so these reach the real static files
            instead of being hash-routed to a non-existent /#/privacy.html. These
            are the hash-free static pages (public/privacy.html, public/terms.html)
            registered on the Google OAuth consent screen. Matches yappy's
            status-bar legal links. */}
        {/* `rel="external"` (not target="_blank") is what lets this one leave the
            SPA in the SAME tab: the router's anchor interceptor bails on
            `download`, a `target`, a foreign origin, or rel="external"
            (@solidjs/router handleAnchor). Without it, "/" would be swallowed
            and hash-routed straight back to this gallery. */}
        <a href="/" rel="external">Home page</a> ·{' '}
        {/* The dialog (version, authorship, licence, credits) — the landing
            page above is the marketing site, this is the app's own about box. */}
        <button type="button" class="gallery__about" onClick={() => openAbout()}>
          About HappyPaint
        </button>{' '}
        ·{' '}
        <button type="button" class="gallery__about" onClick={() => openLicence()}>
          Licence
        </button>{' '}
        ·{' '}
        <a href="/privacy.html" target="_blank" rel="noopener noreferrer">Privacy Policy</a> ·{' '}
        <a href="/terms.html" target="_blank" rel="noopener noreferrer">Terms of Service</a>
      </footer>
    </main>
  );
};

export default Gallery;
