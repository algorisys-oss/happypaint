import { type Component, createSignal, For, onCleanup, onMount } from 'solid-js';
import { A } from '@solidjs/router';
import AppLogo from '../components/app-logo/app-logo';
import { mountDocsSearch } from '../utils/docs-search';
import './docs.css';

/**
 * Docs — in-app reference manual. Single page with a sticky sidebar table of
 * contents and anchored sections. Screenshots live in public/docs/ and are
 * (re)captured by `bun run capture:docs`. Keep this in sync with features (see
 * CLAUDE.md working agreement) — it should let a new user try every feature
 * without any external help.
 */

interface Row {
  k: string;
  v: string;
}
const PropTable: Component<{ rows: Row[] }> = (props) => (
  <table class="docs__table">
    <tbody>
      <For each={props.rows}>
        {(r) => (
          <tr>
            <td class="docs__k">{r.k}</td>
            <td>{r.v}</td>
          </tr>
        )}
      </For>
    </tbody>
  </table>
);

/** A manual screenshot. The images live at the site root's `/docs/`; this
 *  route runs at `/app/`, so the path climbs one level (`./docs/` resolved to
 *  `/app/docs/`, a 404: every in-app screenshot was broken until v0.224.3). */
const Shot: Component<{ src: string; alt: string; caption?: string }> = (props) => (
  <figure class="docs__figure">
    <img class="docs__img" src={`../docs/${props.src}`} alt={props.alt} loading="lazy" />
    {props.caption && <figcaption>{props.caption}</figcaption>}
  </figure>
);

const TOC = [
  ['overview', 'Overview'],
  ['workspace', 'Workspace'],
  ['canvas', 'Canvas & navigation'],
  ['tools', 'Tools'],
  ['brushes', 'Brush engine'],
  ['color', 'Color'],
  ['multi-docs', 'Several drawings at once'],
  ['layers', 'Layers'],
  ['align', 'Transform & align'],
  ['masks', 'Masks & clipping'],
  ['adjustment-layers', 'Adjustment layers'],
  ['fill-layers', 'Fill layers'],
  ['properties', 'Properties panel'],
  ['smart-filters', 'Smart filters'],
  ['layer-styles', 'Layer styles (Blending Options)'],
  ['selections', 'Selections & transform'],
  ['adjustments', 'Adjustments & filters'],
  ['generate', 'Procedural FX (Render)'],
  ['text', 'Text'],
  ['shapes', 'Shapes: the Shape tool & QuickShape'],
  ['vector', 'Vector shapes'],
  ['guides', 'Rulers, guides & symmetry'],
  ['images', 'Images, camera & reference'],
  ['recording', 'Recording & time-lapse'],
  ['animation', 'Animation (flipbook)'],
  ['documents', 'Documents, save & export'],
  ['settings', 'Settings & customization'],
  ['licence', 'Licence'],
  ['scripting', 'Scripting API'],
  ['shortcuts', 'Shortcuts & gestures'],
] as const;

const Docs: Component = () => {
  let scroller: HTMLElement | undefined;
  // Scrollspy: highlight the TOC link for the section currently in view.
  const [activeId, setActiveId] = createSignal<string>(TOC[0][0]);
  onMount(() => {
    const ids = TOC.map(([id]) => id);
    const update = () => {
      let current = ids[0];
      for (const id of ids) {
        const top = document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
        if (top <= 130) current = id; // last heading past the top edge wins
      }
      // At the very bottom, the short final sections can't reach the top edge —
      // activate the last one so the highlight reaches the end.
      if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 4) {
        current = ids[ids.length - 1];
      }
      setActiveId(current);
    };
    update();
    if (scroller) onCleanup(mountDocsSearch(scroller));
    const el = scroller ?? window;
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    onCleanup(() => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    });
  });

  return (
    <main class="docs" ref={scroller}>
      <aside class="docs__nav">
        <A class="docs__home" href="/">
          <AppLogo size={24} /> HappyPaint
        </A>
        <nav>
          <For each={TOC}>
            {([id, label]) => (
              <a
                class="docs__navlink"
                classList={{ 'docs__navlink--active': activeId() === id }}
                href={`#${id}`}
                onClick={(e) => {
                  // Scroll in-page without touching the hash (the app uses a HashRouter).
                  e.preventDefault();
                  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  setActiveId(id);
                }}
              >
                {label}
              </a>
            )}
          </For>
        </nav>
        <A class="docs__back" href="/">
          ← Back to gallery
        </A>
      </aside>

      <article class="docs__body">
        {/* Wired by utils/docs-search.ts, here and in the static /docs/ page. */}
        <div class="docs__search" role="search">
          <div class="docs__search-field">
            <input
              type="text"
              inputmode="search"
              enterkeyhint="go"
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              placeholder="Search the manual"
              aria-label="Search the manual"
              role="combobox"
              aria-expanded="false"
              aria-autocomplete="list"
              aria-controls="docs-hits"
            />
            <kbd class="docs__search-key" aria-hidden="true">/</kbd>
            <button type="button" class="docs__search-clear" aria-label="Clear the search" hidden>
              ✕
            </button>
          </div>
          <div class="docs__results" hidden>
            <p class="docs__results-count" role="status" />
            <ul id="docs-hits" role="listbox" aria-label="Search results" />
          </div>
        </div>
        <header class="docs__hero">
          <h1>HappyPaint — User Guide</h1>
          <p>
            A browser-based raster painting app inspired by Procreate &amp; Krita:
            natural-media brushes, layers with blend modes, pressure/tilt input,
            and multi-touch gestures. This guide documents every tool and setting
            so you can get going without looking anything up elsewhere.
          </p>
          <p class="docs__note">
            New here? Jump to <a href="#overview">Overview</a> for the 60-second
            mental model, then <a href="#tools">Tools</a> and{' '}
            <a href="#shortcuts">Shortcuts &amp; gestures</a>.
          </p>
        </header>

        <section id="overview">
          <h2>Overview</h2>
          <p>
            Paint on a stack of <strong>layers</strong> with a chosen{' '}
            <strong>tool</strong> (brush, eraser, fill, …). Each layer is a GPU
            texture; the engine composites them through the viewport every frame.
            Documents autosave to your browser (IndexedDB) and can be saved as a
            portable <code>.happypaint</code> file, exported to PNG/JPEG, or
            interchanged as PSD.
          </p>
          <p>
            <strong>First drawing in 4 steps:</strong> (1) open the{' '}
            <em>gallery</em> and click <em>New drawing</em>; (2) pick a size
            (plus paper, colour depth and a background colour — or a transparent
            canvas) and press <em>Create</em>; (3) choose a brush and color in the tool options row and
            paint with mouse, pen, or finger; (4) it autosaves — find it again in
            the gallery anytime.
          </p>
          <p>
            <strong>Managing drawings:</strong> each gallery card has quick
            actions — <em>Rename</em> (pencil), <em>Duplicate</em> (copy), and{' '}
            <em>Delete</em> (trash) — so you can tidy up your library without
            opening a document.
          </p>
          <p>
            <strong>Search this manual:</strong> type in the box at the top of
            this page; it stays there as you scroll. The best matches are
            listed as you type, each with the part of the manual it is in.
            Tap one, or press <kbd>↑</kbd> / <kbd>↓</kbd> and{' '}
            <kbd>Enter</kbd>, to go to that passage, which lights up for a
            moment. Every word has to match, in any order; capitals, accents
            and the spaces in “Ctrl + Z” don’t matter. <kbd>/</kbd> or{' '}
            <kbd>Ctrl/⌘ + K</kbd> jumps to the box from anywhere on the page, and{' '}
            <kbd>Esc</kbd> closes the list, then clears the box.
          </p>
          <p>
            <strong>Search your drawings:</strong> the box above your drawings finds them by
            name. Every word you type has to appear, in any order, and capitals
            and accents don’t matter (“cafe sketch” finds “Café Dragon
            sketch”). Books are found by their name, and book pages, normally
            kept inside their book, are listed too, each labelled with its
            book. The line under the box counts the matches. Press{' '}
            <kbd>Esc</kbd> or tap ✕ to clear it.
          </p>
          <p>
            <strong>Guided tour &amp; What’s new:</strong> a short{' '}
            <em>guided tour</em> spotlights the toolbar, canvas, layers and
            status bar. It never interrupts you — start it (and re-run it) from
            the <em>?</em> Help dialog, with “Take the tour”. Tapping the{' '}
            <em>version number</em> in the status bar (or the gallery footer)
            opens <em>What’s new</em> — a list of recent features and fixes with a
            button to check for the latest build. A small dot on the version
            appears when there are new changes you haven’t read yet.
          </p>
          <p>
            <strong>“Still opening — reloading…”:</strong> HappyPaint updates
            itself whenever a new build ships, and a tab you left open for days
            can end up asking for app files that no longer exist. Rather than
            sitting there looking frozen, it now <em>reloads itself once</em> to
            pick up the new version, and lands on the screen you were heading
            for. Nothing is lost — your drawings live in this browser and are
            saved as you work. If the message comes back a second time,
            reloading the tab by hand is the fix.
          </p>
          <p>
            <strong>About HappyPaint:</strong> the <em>About HappyPaint</em> link
            in the gallery footer — or <em>Help ▸ About HappyPaint</em> in the
            editor, or the <em>About</em> button in the{' '}
            <em>?</em> Help dialog — opens a small panel with the running
            version (tap it to jump to <em>What’s new</em>), who built
            HappyPaint and who supports it, and
            credits for the artists whose paintings field-test the app. It also
            restates the privacy position: your paintings live in this browser
            and are never uploaded.
          </p>
          <p>
            Coordinate spaces are explicit: <em>screen</em> pixels (what you
            touch) convert to <em>document</em> pixels (the canvas) through the
            viewport transform — so painting stays accurate at any zoom/rotation.
          </p>
        </section>

        <section id="workspace">
          <h2>Workspace</h2>
          <Shot src="editor.png" alt="The HappyPaint editor" caption="The editor: menu bar, tool options, floating tool dock, canvas, and layers panel." />
          <ul>
            <li>
              <strong>Menu bar</strong> (top row) — the logo (back to the
              gallery), then the menus:{' '}
              <em>File</em> (gallery, save, Google Drive, export, insert image,
              paste image, camera), <em>Edit</em> (undo/redo, cut/copy/paste,
              copy or cut to a new layer, fill, clear, Settings, Command palette),{' '}
              <em>View</em> (zoom and rotate, grayscale, print preview, fill
              mode, guides, rulers, symmetry, scrollbars, every panel, recording
              and replays, Zen mode, toolbar orientation, panel layout reset,
              theme), <em>Image</em> (canvas size, merge visible, flatten),{' '}
              <em>Layer</em> (new, duplicate, delete, group, merge down, clipping
              mask, alpha lock, lock, layer style, masks, fill layers, convert
              to paint), <em>Select</em> (all, deselect, invert, expand,
              contract, smooth), <em>Adjust</em> (every filter by category) and{' '}
              <em>Help</em> (shortcuts, tour, this manual, what's new, about).
              Each item shows its shortcut. Click a title to open it; while one
              is open, pointing at another title switches to it, and ← / →
              move between menus. The drawing’s name sits in the middle of the
              row; click it to rename. At the right: a red <em>● REC</em> chip
              while recording (click it to stop), then the panel buttons{' '}
              <em>Brushes</em> (the brush library), with Dip ink on an{' '}
              <em>Ink</em> bottle that shows the ink left and dips the pen,{' '}
              <em>Brush settings</em>,{' '}
              <em>Guides</em> and <em>Layers</em> — words on a wide window,
              icons on a narrower one. The save state is in the status bar. On a
              narrow screen the menus fold into one <em>☰</em> button. In the
              desktop app on Linux and Windows this row is also the window’s
              title bar: drag any empty part of it to move the window,
              double-click it to maximise, and minimise / maximise / close sit
              at its right end. Other pages (the gallery, this manual) get a
              slim bar with the same buttons. On macOS the usual title bar
              stays.
            </li>
            <li>
              <strong>Tool options</strong> (second row) — the colour swatches
              first, then the brush (for painting tools: brush, angle,
              stabilizer, pressure), then whatever the active tool offers — selection
              mode and refine, fill tolerance and wash, transform buttons,
              shape kinds, pen modes, gradient type, mixer and liquify
              settings. <em>Stabilizer</em> is a switch (the slider keeps its
              strength), and <em>Pressure</em> has two: pen pressure drives{' '}
              <em>Size</em>, <em>Opacity</em>, both or neither for every brush.
              At its right end, the zoom: it shows the current zoom, and opens
              to Zoom in, Zoom out, Fit to screen and Actual size. It stays one line for every tool and scrolls
              sideways (swipe, or the mouse wheel) when it runs out of room.
            </li>
            <li>
              <strong>Command palette</strong> (<em>Ctrl/⌘ + K</em>) — a quick-access
              search modal to find and trigger any tool, menu action, adjustment filter,
              layer operation or setting without hunting through menus. Type to search,
              use ↑ / ↓ arrow keys to navigate, Enter to select, and Esc to close.
              Ctrl/⌘ + K is the default — rebind it under Settings ▸ Keyboard shortcuts. It
              doesn't fire while you are typing in a text field.
            </li>
            <li>
              <strong>Tool dock</strong> — the drawing tools, pinned to the left
              edge as a rail by default (their settings are in the tool options
              row). Drag its top handle away from the edge to float it; double-click it (or the
              toggle) to flip vertical/horizontal; drag the dotted right-edge grip
              to change how many icon columns it shows. Drag it to the{' '}
              <strong>left or right screen edge to pin it as a rail</strong>{' '}
              (the canvas reflows around it); drag the handle away to float it
              again. Layout is remembered. With a mouse or pen the icons are
              small and plain, two columns wide, so every tool fits without
              scrolling; the chosen tool sits in a tinted square. Tools come in
              short groups with a small gap between them: painting (Brush,
              Eraser, Smudge, Mixer, Fill, Gradient, Eyedropper), Move and
              Liquify, vector and text (Text, Pen, Shape, Select Shape), layout
              (Artboard, Panel), the selection tools, then Pan, Clear layer and
              Zen mode. On a touch
              screen the buttons stay finger-sized and the column count you set
              still holds. Double-click the grip to go back to the default
              columns. On a <strong>vector layer</strong> the dock shows the
              vector tools instead, under a small VECTOR heading (see Vector
              shapes ▸ The vector toolbox).
            </li>
            <li>
              <strong>Side sliders</strong> — Procreate's sidebar beside the
              canvas: brush <em>Size</em> on top (marked with a small and a big
              dot), the eyedropper square, <em>Opacity</em> below it (marked with
              two overlapping circles), then undo and redo. Hover a slider for its
              name. Drag a slider (a
              bubble shows the value); Size runs on a curve, so the small sizes
              get most of the travel. For an exact value, tap the icon at a
              slider's end (the dots for Size, the circles for Opacity), or
              press Enter on a focused slider, and type it: Size in pixels,
              Opacity in percent. Enter or tapping away sets it, Esc cancels,
              and tapping the canvas to close the box doesn't paint. The square picks one colour and goes back
              to your tool. It stays put when you pan, zoom or rotate the
              canvas. Put it where you like (<em>View ▸ Sliders: …</em> or
              Settings ▸ Placement): on the <em>left</em> or <em>right</em> edge
              (right suits left-handed painting), across the <em>top</em> or{' '}
              <em>bottom</em> edge as a horizontal bar, <em>floating</em>{' '}
              anywhere over the canvas, or <em>with the tools</em>, inside the
              tool panel so it moves with it. On an edge, drag the grip to slide
              it along the edge (double-click the grip to centre it); pull the
              grip away from the edge and it comes loose and floats. A floating
              strip goes wherever you drag it, and double-clicking its grip turns
              it between vertical and horizontal. Placement is remembered.{' '}
              <em>View ▸ Size &amp; opacity sliders</em> (or Settings) hides it.
              The Brush settings panel has typed Size and Opacity fields too.
            </li>
            <li>
              <strong>Status bar</strong> — save state, active tool/brush, color,
              cursor position, document size + DPI + bit-depth (+ a “P3” badge on
              wide-gamut docs), layer count, rotation dial, zoom, and undo/redo.
              Click the size/DPI area to open <em>Document properties</em>.
            </li>
            <li>
              <strong>Layers panel</strong> — the layer stack with opacity, blend
              mode, masks, and per-layer actions. The layer menu's{' '}
              <strong>Metallic paint</strong> toggle turns a layer's paint into
              metal: flake glints and the paint's own colour tinting the
              reflection (gold paint glints gold) — and the shimmer{' '}
              <strong>moves as you rotate the canvas</strong>, like tilting a
              gilded page. Pairs beautifully with the thick Impasto/Oil
              brushes, whose ridges catch the light. A{' '}
              <strong>Metallic</strong> strength slider appears in the panel
              footer while it's on, and the color picker's{' '}
              <strong>Metals</strong> row has ready-made gold, silver, copper,
              bronze, rose gold, emerald and gunmetal base colours.
            </li>
            <li>
              <strong>Dockable panels</strong> — drag the <em>Layers</em>,{' '}
              <em>Brush</em>, <em>Brushes &amp; presets</em>, <em>Reference</em>,{' '}
              <em>Color</em> or <em>Properties</em> panel by its title bar to tear it off into a
              floating window, or drop it at the{' '}
              <strong>left or right edge</strong> to dock it there
              (Photoshop/Krita style). A docked color palette stays open while
              you paint — no reopening the popover per pick.
              Panels docked to the same edge <strong>stack vertically</strong>{' '}
              — e.g. Layers on top with the brush library below, both visible
              at once. While you drag, the edge lights up and an{' '}
              <strong>insertion line</strong> shows the exact slot the panel
              will land in. The divider between sections drags to rebalance
              their heights, and a dock's inner edge drags to resize its
              width. A <strong>floating</strong> panel resizes from any{' '}
              <strong>edge or corner</strong>, and remembers its size the next
              time it floats. The Color panel resizes in width only, and its
              picker grows with it. A wider brush library shows more columns, and a narrower one smaller tiles (see Brush tile size below). Sections work like an{' '}
              <strong>accordion</strong>: the chevron in a docked panel's
              title collapses it to a slim strip (click the strip to expand),
              and its space flows to the other panels. A{' '}
              <strong>floating</strong> panel folds the same way: its chevron
              (or a double-click on its title bar) shrinks it to a small{' '}
              <strong>chip</strong> with its icon and name, where you left it.
              Tap the chip to open the panel again at its old size, or drag the
              chip to move it; on a tablet the chip is a full-size touch target.{' '}
              A folded group of panels shows one icon for each open panel, with
              the one you were using marked: tap an icon to open the group on
              that panel, or drag any of them to move it. A panel you closed has
              no icon.{' '}
              <strong>A panel's button always finds it:</strong> press{' '}
              <em>Layers</em>, <em>Brushes</em> or <em>Brush settings</em> at the
              top, the foreground swatch for Color, its line in{' '}
              <em>View → Panels</em>, or its shortcut. If the panel is closed,
              folded, behind another tab or under another floating panel, it
              comes into view. Press again, with all of it in view, to close it.{' '}
              <strong>The panel you touch comes to the front:</strong> a tap or
              click anywhere on a floating panel (its title, a button, a slider)
              puts it above the other floating panels and the tool dock, the way
              Photoshop and Krita do. Menus, flyouts and dialogs still open above
              every panel, and the order is remembered next time. A docked brush library
              stays open
              while you paint — pick brushes without reopening it. Layout
              persists across sessions;{' '}
              <em>View → Reset panel layout</em> restores the current
              workspace's defaults.
              (Compact/phone layouts keep their slide-in drawers instead.)
            </li>
            <li>
              <strong>Workspaces: Paint and Pro</strong> — switch with the{' '}
              <em>Paint / Pro</em> picker at the right of the status bar, or{' '}
              <em>View → Workspace</em>, or the command palette.{' '}
              <em>Paint</em> is the everyday, Procreate-style layout described
              above. <em>Pro</em> is laid out like Krita: the tools are docked on
              the left; Colour, Brushes and Layers are stacked in a right dock
              that stays open; and brush <em>Size</em> and <em>Opacity</em> move
              from the side sliders into the options bar as slider-boxes. Drag
              across one to set the value, or click it to type an exact number.
              The panels and title bars are a little more compact. Each
              workspace remembers its own arrangement: rearrange Pro, switch to
              Paint and back, and your Pro layout is still there.{' '}
              <em>Reset panel layout</em> resets only the workspace you are in.
              Pro needs a window at least 1024px wide; in a narrower window it is
              greyed out, and if the window shrinks while you are in Pro the app
              switches to Paint, then back to Pro when there is room again.
              Pro also docks two Krita panels, folded to their titles until you
              open them: <em>Navigator</em> above Colour and{' '}
              <em>Undo History</em> under Layers. Docked, the Brushes panel
              folds its Save / Export / Capture / Import row behind the{' '}
              <em>⋯</em> button beside its search, so the brushes come first.
            </li>
            <li>
              <strong>Navigator</strong> (<em>View → Panels → Navigator</em>, in
              any workspace) — the whole drawing small, with the part on screen
              outlined (a rotated view shows as a rotated outline). Press or
              drag on it to move the view there. The row below zooms out, shows
              the zoom (click it for 100%), zooms in, and fits the drawing to
              the screen.
            </li>
            <li>
              <strong>Undo History</strong> (<em>View → Panels → Undo
              history</em>) — every undo step the app still keeps, by name
              (Brush stroke, Fill, New layer, Transform…), oldest at the top.
              Click a step to go back to just after it; the steps after it dim,
              and clicking a dimmed step goes forward again. <em>Start</em> is
              the state before every kept step. Each step passed is one ordinary
              undo, so Ctrl+Z and Ctrl+Y walk the same list. Drawing anything
              after going back drops the dimmed steps, as redo always did. The
              list is off while an adjustment is open: close it first.
            </li>
            <li>
              <strong>Tabbed panels</strong> — drag a panel and drop it{' '}
              <strong>on another docked panel's header</strong> (its title row,
              or the tab strip if that side already has one) and the two join
              as tabs, the way Photoshop does it: the dock outlines itself and
              its headers light up while you hover, and the panel you dropped
              is the tab left showing. The same thing without a drag: with two
              or more panels docked to one side, a <strong>Tabs</strong> button
              sits at the foot of that dock. Either way they stop stacking and
              share a single{' '}
              <strong>tab strip</strong>, Photoshop style: one panel
              showing, the rest one click away. The open panel's tab has its
              icon and name; the others show only their icon, so more fit
              (point at one to read its name). That gives the whole height of
              the side to whichever panel you are actually using — worth it for
              a long layer stack on a laptop. The icon at the end of the strip
              puts them back into stacked sections. Each side remembers its own
              mode and its own open tab. Stacked is still the better choice
              when you want to watch two panels at once, which is why it stayed
              the default.
              <br />
              In tab mode the <strong>strip is the title bar</strong>: the tab
              carries the panel's name and its ✕, and{' '}
              <strong>dragging a tab</strong> tears that panel off — or docks it
              at another edge — exactly as dragging its title bar does. The
              panel's own title row then drops whatever the tab already says and
              keeps only its real controls, so the Layers panel still has its
              search, ⋯ and add-layer buttons while a row that held nothing but
              a name disappears. Close panels down to one a side and the strip
              stands back down to a plain section.
            </li>
            <li>
              <strong>Floating panels into each other</strong> — the same tab
              arrangement without a dock. Drag a floating panel and drop it{' '}
              <strong>on another floating panel's title bar</strong>: the title
              bar lights up while you hover, and on release the two become one
              floating window with a tab each, the panel you dropped showing.
              Drop more panels on that window's tab strip to add them. Drag a tab
              out to float that panel on its own again; when only one panel is
              left the group dissolves and that panel stays where the group
              was. A panel's own dock button (◫ on Brush and Brushes) also
              takes it out of the group, back to the toolbar. Drag the strip's empty space to move the whole window; its
              chevron (or a double-click on the strip) folds it to one chip
              showing the open panel's name and +N for the others,
              and its ✕ closes every panel in it. A closed tab keeps its place:
              open that panel again and it comes back in the group. Groups are
              remembered between sessions. Only real floating windows join —
              the colour picker once dragged off the toolbar, Brush once
              floated, Layers once torn off its dock; on a phone each panel
              keeps its usual phone form.
            </li>
            <li>
              <strong>Docking a group as one unit</strong> — drag a floating
              group by its strip's empty space and drop it{' '}
              <strong>at the left or right edge</strong>: every panel in it docks
              there together, in tab order, with the same tab showing. On a side
              with nothing else docked they arrive as tabs, as the group showed
              them; beside panels already docked they slot in together and the
              side keeps its own stacked or tabbed mode. Drop the group on a
              docked panel's header instead and they join that side's tab strip.
              The way back is one move too: drag a dock's{' '}
              <strong>tab strip by its empty space</strong>, or press{' '}
              <strong>Float</strong> (the picture-in-picture icon in the tab
              strip, or the button at the foot of a stacked dock), and every open panel on that side
              leaves together as one floating group. A closed panel stays docked
              until you open it again.
            </li>
            <li>
              <strong>Pick up where you left off</strong> — each document
              remembers its working state: zoom/pan/rotation, active tool and
              layer, the brush (with your tweaks) and color. Reopen the
              document and the canvas looks exactly as you left it. Open
              docked panels come back too. <strong>New documents</strong> start
              with your last-used tool, brush and color (instead of factory
              defaults) — new canvas, same brush in hand.
            </li>
            <li>
              <strong>Zen mode</strong> — <kbd>Tab</kbd> (or a four-finger tap)
              hides all chrome for a full-screen canvas; a floating button or the
              same gesture brings it back.
            </li>
          </ul>
        </section>

        <section id="canvas">
          <h2>Canvas &amp; navigation</h2>
          <p>Pan, zoom, and rotate at any time; painting always maps to document space.</p>
          <PropTable
            rows={[
              { k: 'Zoom', v: 'The Zoom tool (with Pan in the dock’s Navigate group), pinch, Ctrl/⌘+wheel, +/− keys (with or without Ctrl/⌘; Ctrl/⌘+0 fits), or the status-bar buttons (5%–6400%). These always zoom the canvas, never the browser page, so a tablet’s zoom buttons or ring (which send Ctrl+= / Ctrl+− or Ctrl+wheel) work as you expect. Vector shapes and text stay sharp at any zoom, on any canvas size: zoomed in, the app draws the part on screen at your screen’s resolution, straight from the shapes. They sharpen a moment after a zoom or pan comes to rest. (A drawing with an adjustment layer that moves pixels from anywhere in the image (twirl, pinch, ripple, polar coordinates, radial or spin blur, light rays, glitch), or Sobel line art, uses the previous rendering for now, which is sharp up to about 300%. Fill layers, clouds, fog, smoke, nebula, starfield, lens flare, chromatic aberration, emboss, oil paint, wind, XDoG line art and the tilt-shift, iris and field blurs keep the sharp rendering. Layer styles keep the sharp rendering, on layers, masked layers and groups alike; their edges sharpen to the screen pixel once the view comes to rest. Blurs, sharpen and bloom keep the sharp rendering. Noise, halftone, screentone, mosaic and crystallize keep the sharp rendering; the dots of a soft screentone look a little fuller there than in the older rendering, which is closer to what you export.) A vector mask’s edge sharpens with them, drawn for the screen once the view comes to rest.' },
              { k: 'Pan', v: 'Two-finger drag, scroll wheel, the Pan tool (H), holding Space with any tool, or a middle-mouse drag.' },
              { k: 'Scrollbars', v: 'On a desktop, thin bars run along the bottom and right of the canvas, zoomed in or out. The thumb shows where you are over the document: drag it to pan, or click the track to jump most of a screen that way. You can scroll a little past each edge, so any edge can be brought toward the middle. That margin is why they stay when you zoom out below the window: you can still slide the canvas around. They work at any rotation, stay put while you drag a thumb, and hide only when the canvas is a speck in the middle with nothing to scroll. View ▸ Scrollbars turns them off (remembered).' },
              { k: 'Rotate', v: 'Two-finger twist, Shift+wheel, Ctrl+[ / Ctrl+] (15° steps), or the status-bar dial. Snaps near 0/90/180/270°.' },
              { k: 'Fit / 100%', v: 'Quick pinch-in, or 0 (fit) and 1 (100%).' },
              { k: 'Reset rotation', v: '5, click the rotation dial, or double-click its degree label.' },
              { k: 'Mirror canvas', v: 'Shift+H flips the view left\u2194right, Shift+V top\u2194bottom (also View \u25b8 Flip canvas, the Navigator panel\u2019s flip buttons, or the command palette). A fresh look at your drawing shows proportion errors your eye has stopped seeing. Only the view is mirrored \u2014 your layers, saves and exports are not; painting, selecting and transforming all work while mirrored. The status bar shows Mirrored until you flip back (click it to unmirror).' },
              { k: 'Grayscale view', v: 'Ctrl+Y (or the status-bar contrast toggle) shows the artwork in grayscale to check values — non-destructive: your layers and exports stay in colour.' },
              { k: 'Outline view', v: 'Ctrl+Shift+Y (or View ▸ Outline) draws every vector shape as a thin line, without its fill, stroke or effects, as Illustrator’s Outline mode does. Paint layers show as usual. Use it to find shapes hidden under others, thin or invisible paths, and stray points. Select Shape still picks shapes, and the selection shows in blue. On screen only: exports, saves and thumbnails are unchanged, and it is not saved with the drawing.' },
              { k: 'Print preview', v: 'View → Print preview (CMYK proof) shows your artwork as the press prints it: separated into C/M/Y/K inks with realistic (impure) ink colours and dot gain, then printed back. Colours the press can reach are left alone — a muted sky or a skin tone should barely move — and only genuinely unprintable ones shift, which is what makes the preview worth trusting. Saturated screen greens and blues are the ones that dull. Non-destructive: toggle it off and the screen is back to normal.' },
              { k: 'Proof options', v: 'Under Print preview, once it is on. Press names the press being simulated — the built-in generic coated model, or click to load your own .icc. Simulate paper white tints the whole preview with the stock’s own colour, and Simulate black ink shows ink black as the dark grey it really is instead of screen black. Both are off by default (as in other proofing apps): they make the preview look washed out, which reads as a broken preview rather than as information. Turn them on when you want the absolute rendering — what the printed sheet will look like next to your monitor.' },
              { k: 'Non-printable colours', v: 'View → Non-printable colours paints every pixel the press cannot reproduce in flat red — the gamut warning proofing apps show. Click again to tighten the threshold from ΔE 5 (visibly different) to ΔE 2 (strict), and once more to turn it off. It works with or without Print preview: the preview shows what a colour becomes, this shows where the press had to move it.' },
              { k: 'View menu', v: 'The menu bar\'s View menu holds everything that changes how you see the work, not the pixels: zoom and canvas rotation, Grayscale, Print preview (with its press and proof options), Non-printable colours and Fill mode; a Guides section (show guides, rulers, edit guides, measure, symmetry mirrors and their axis, scrollbars); a Panels section (Layers, Properties, Brush settings, Reference, Transform & align, Animation); Capture (record, screen capture, replays); and Workspace (Zen mode, toolbar orientation, reset panel layout, theme). Pixel-changing filters are in Adjust.' },
              { k: 'Transparency', v: 'Transparent areas show a checkerboard so you can see the canvas bounds.' },
            ]}
          />
        </section>

        <section id="tools">
          <h2>Tools</h2>
          <Shot src="toolbar.png" alt="Tool dock" caption="The floating tool dock (resize the width to reflow icons)." />
          <p>
            A tool decides what a stroke <em>does</em> on the active layer. The
            brush, eraser, smudge and mixer tools all paint through the brush engine,
            but each keeps its <em>own</em> brush — preset, size, opacity and all
            — so choosing a proper eraser never disturbs the brush you were
            drawing with. The other tools have their own options, described below.
            Hover any tool or control with a mouse or pen to see its name and
            shortcut.
          </p>
          <PropTable
            rows={[
              { k: 'Brush (B)', v: 'Lays down the current color with the active brush preset. Pressure and speed drive size/opacity so lines taper naturally. Shift+click draws a straight line from where your last stroke ended to the click, as in Photoshop: Shift+click again to chain the next line on from there, or keep the button down and drag to aim the end before letting go. The line is even (no taper or smoothing) and one undo. The Eraser does the same.' },
              { k: 'Hold E', v: 'Temporary eraser. Hold E, erase the stray line, let go and you are back on the pencil — no round trip through two keypresses. Tapping E still latches the eraser as before; the difference is whether you held the key (or drew while it was down).' },
              { k: 'Eraser (E)', v: 'Same brush mechanics, but removes pixels (paints transparency) instead of colour — soft brushes erase softly. It keeps its own brush, size and opacity: pick a different eraser, size it up, take it to 100% to wipe an area, and the brush tool is left exactly as you had it (brush, eraser and smudge each remember their own, saved with the document and carried into new drawings).' },
              { k: 'Brush tile size', v: 'The brush library\u2019s tiles follow the width of the panel, wherever it sits (a popup, a floating window or a dock). Wide: more columns. A little narrower: the stroke preview gets shorter and long names end in “…”. Narrower still: the previews only, and the name shows as a tooltip when you point at a tile; Save, Export, Capture and Import then move behind the … button beside the search box. A floating library drags down to 200 px wide. A docked one stops at the widest panel sharing its dock (Layers needs 264 px, so with Layers beside it the tiles stop at the shorter stage; float the library, or give it a dock of its own, to go narrower). Choose how big the tiles are with View at the top of the library (behind its … button when the library is docked): Large (the default), Compact (small tiles: three columns in a docked panel, four in the usual floating one; a name takes up to three lines, so the brushes of an imported set whose names all start alike can still be told apart, and the whole name is the tooltip) or List (one row per brush, a small preview beside the name, which never hides the name). Your choice is kept. On a touch screen the names stay much longer, since a finger has no hover to show a tooltip; if the panel is narrow enough to show previews only, tapping a brush picks it and shows its name for a moment at the top of the screen. Press and hold still drags a tile into a group.' },
              { k: 'Choosing an eraser', v: 'Open the brush library with the eraser active and it shows the Eraser brushes only — one panel that changes with the tool, so you never scroll past ninety painting brushes hunting for an eraser. Six of them: Hard (flat, grainless, full flow — one pass clears completely), Soft (feathered, for blending an edge back), Square Hard (clears into a corner with no scalloped edge — the classic block eraser), Square Soft, Spatter (breaks an edge into flecks, for distressing rather than clearing) and Textured (grainy and short of full flow — a kneaded-eraser feel for lifting tone off charcoal). Tap “All brushes” for the full library: any brush works as an eraser if you want its exact texture, and that choice sticks to the eraser alone. Why the default matters: erasing with a textured painting brush like the Pencil removes only part of the alpha per dab and leaves speckle in the grain, so a mark takes three or four passes to clear.' },
              { k: 'Fill (G)', v: 'Flood-fills a connected region with the current color. Tolerance controls how different a neighbouring pixel can be and still be filled; “Grow” expands the fill a few px to tuck under anti-aliased outlines (no 1px halo). Two modes ride the same tap: Tone (a screentone, see Manga) and Wash. Method in the options row picks Bucket (all of this), Lasso Fill or Lasso Erase (below).' },
              { k: 'Fill → Lasso Fill', v: 'Set Method to Lasso Fill in the Fill options row (or search “Lasso Fill” in the command palette), then draw a freehand shape on the canvas: when you lift the pen, the inside fills with the current colour. One undo for the whole shape. It is the quickest way to lay in flats and block-in shapes. Opacity sets how strongly it fills, and overlapping fills build up. Anti-alias smooths the edge; untick it for a hard pixel edge (flats you will bucket into later, pixel art). The shape stays inside an active selection, alpha lock keeps the layer’s silhouette (it recolours what is there), and a shape that crosses itself fills its pockets. To cancel before lifting: Esc on a keyboard; on a tablet drawing with a finger, put a second finger down. With an Apple Pencil or stylus a finger does not cancel (palm rejection keeps a resting palm from spoiling the shape), so lift and two-finger tap to undo. Mirror and mandala symmetry copy the shape. Works on paint layers, not on vector or text layers. Tolerance, Close gaps, Tone and Wash belong to Bucket and are hidden for the lasso methods.' },
              { k: 'Fill → Lasso Erase', v: 'Method ▸ Lasso Erase works the same way but erases everything inside the shape you draw, at the Opacity you set (50% halves what is there). One undo. It respects the selection. On an alpha-locked layer it does nothing and says so, as the eraser does.' },
              { k: 'Close gaps', v: 'The Close gaps slider in the Fill options row (Gaps in the status bar) stops a fill leaking out of a shape that is not quite closed: an opening in the line up to that many pixels counts as closed, 0–32 px, Off by default. The fill still reaches the line all round, and in the opening it stops halfway across. It applies to Fill, Tone, Wash and ColorDrop. Set it a little above the widest opening you leave. A tapered stroke end counts as open where it fades, so a line drawn with a taper needs a bigger setting, or a lower Tolerance. A part of the shape narrower than the setting (a thin spike) fills only partway in; lower the setting for those. Where you tap in an area narrower than the setting, the fill works as it does with Close gaps off.' },
              { k: 'Fill → Wash', v: 'Tick Wash on the Fill tool and a tap floods the area with a live watercolour wash instead of flat colour. It spreads out from where you tapped, around anything in the way, then blooms, granulates into the paper and dries like a brushed wash, as one undo step. It stays inside the area: the wash will not bleed past the line art you filled, while it is wet or after. Tick Water only to wet the area with clear water instead, then paint into it with a Live watercolour brush: the colour blooms out softly across the wet area (damp paper gives wide blooms, soaked paper soft glows) and stops at the area’s edge — wet-in-wet. Water sets how wet it is (wetter spreads and blooms more), Pigment how strong the colour is, Graded fades it out towards the far side of the area (a classic graded wash), Soft feathers it inside the edge and Speed sets how fast it spreads. All layers (on by default) finds the area in everything you can see, so you can tap an empty layer above your line art. Wash paints in the current colour on the active layer; brush strokes can join it while it is still wet.' },
              { k: 'ColorDrop', v: 'Drag the status-bar colour swatch onto the canvas to flood-fill; pause to lock the seed, then slide to set the threshold live, release to commit. Close gaps applies to it too.' },
              { k: 'Fill mode (F)', v: 'A brush modifier (brush panel / status bar / press F): the stroke fills its closed silhouette with flat colour — draw a loop, get a filled shape. It fills at the brush Opacity, so a translucent fill stays translucent and overlapping shapes build up; edges are anti-aliased. Live preview at that same opacity; commits on release; self-crossing scribbles fill their pockets (even-odd); honours Symmetry and alpha lock.' },
              { k: 'Move / Transform (V)', v: 'Repositions, scales, rotates and flips the whole layer — or just the selected pixels if there’s a selection. Corner handles scale uniformly, the side bars stretch one axis (Shift keeps the aspect ratio, Alt scales from the centre), the top handle rotates, and dragging a side handle past the far side mirrors. Shift while dragging the layer itself snaps the move to horizontal / vertical / 45°. A tap does not move the layer: a drag counts only once the pointer has travelled a few pixels (more for a pen or a finger), so the small wobble of a pen tap leaves it where it is. Moving art past the edge of the canvas never deletes it: the part outside is kept (hidden) and comes back when you move the layer back, or when you make the canvas bigger. The transform box reaches out over it, so you can always see how big the layer really is. On a tablet, the Uniform and From centre buttons in the options row are the sticky, keyboard-free versions of Shift and Alt. The toolbar adds Flip H, Flip V, rotate ±15° and scale ±10% buttons, plus Distort & Warp modes (see Selections & transform). Enter applies, Esc reverts. Ctrl/⌘+T selects the tool in the installed app; in a browser tab that shortcut belongs to New Tab and cannot be intercepted, so use V. On a vector layer V picks Select Shape instead (see Vector shapes); the Move button and Ctrl/⌘+T still transform the whole layer.' },
              { k: 'Zoom', v: 'In the Navigate group with Pan (click again, right-click or press and hold the Pan button). Click to zoom in a step about the click, Alt+click to zoom out; drag right to zoom in smoothly and left to zoom out, about where you pressed (200 px doubles or halves it). Like Pan, it touches no pixels and works on any layer.' },
              { k: 'Pan (H)', v: 'Drags the canvas around — no pixels are touched, so it works on any layer (including text and path layers, where painting is blocked). Hold Space with any tool for a temporary pan, or drag with the middle mouse button; the wheel and a two-finger drag pan too.' },
              { k: 'Smudge (S)', v: 'Picks up paint under the brush and drags it, smearing colors into each other (blending, soft shading, hair/fur). Strength sets how much it pulls. It smears with its own brush, the way Procreate’s Smudge does: pick a brush while Smudge is active and your painting brush is untouched. A soft brush blends softly, a hard brush drags a crisp edge, and a textured brush (Bristle, Chalk, Spatter…) leaves its texture in the smear. Pen pressure changes its size and strength as the brush’s pressure settings say.' },
              { k: 'Mixer brush (Shift+B)', v: 'Photoshop’s Mixer Brush: it paints your colour AND picks up the colour already on the canvas, mixing the two as you drag (pigment-style, so blue into yellow goes green). Its options sit in the tool options row. The preset menu at the top holds Photoshop’s combinations — Dry, Moist, Wet and Very Wet, each with a light and heavy variant — and sets the three sliders in one pick; move a slider and it reads Custom. Wet is how much canvas colour it picks up and drags. Load is how much paint is on the brush; it runs out along the stroke. Mix is canvas colour vs your colour in what goes down (100 = all canvas). They belong to the tool, not the brush, so any brush can mix: its tip, size, opacity, hardness and pressure still apply, and a textured brush mixes with its texture. Its shape dynamics come along too: a scatter brush scatters, random size stays random, and the tip keeps its own angle (or turns with the stroke if the brush does), so blending greens with Foliage Sprig mixes them as leaves rather than one smooth smear. Keep colour (the pin) makes the brush hold the colour it picked up from one stroke to the next, like a dirty real brush. Picking a new colour, or Clean (the brush icon), loads fresh paint. With Keep colour off, every stroke starts clean. Load from the canvas: Alt-click (or press the swatch in the strip, then tap the canvas — the tablet way) and the brush loads the whole brush-sized area under it, not one colour, like Photoshop’s multi-colour load. Sample a gradient with a 100 px brush and the stroke paints that gradient back across its width. The swatch shows what the brush holds. It loads what you see (all layers), keeps the orientation it was taken in, and reloads at the start of every stroke — Photoshop’s “Load the brush after each stroke” — unless Keep colour is on. Picking a colour or Clean unloads it. Like Smudge, it keeps its own brush.' },
              { k: 'Gradient', v: 'Drag a line to lay a gradient; the drag sets its direction and length, and anything past the end is solid. The tool options row has two dropdowns: what the drag makes, Pixels (painted into the layer) or Fill layer (an editable gradient layer, see Fill layers), and the shape: Linear ramps along the drag; Radial makes circles around where you started; Angle sweeps around the start point, beginning along the drag; Reflected mirrors the linear ramp behind the start point; Diamond makes a square on its corner, a corner pointing where you let go. Its colours are in the Colour panel, which shows a Gradient section while the tool is active (the sliders button in the tool options row opens it, wherever the panel is docked or floating). The stop bar: click it to add a stop, drag a stop to move it, double-click it or use the bin to delete it (a gradient keeps at least two). The diamonds above the bar are midpoints: drag one to move where its two colours are half and half, double-click it to centre it. Each stop takes its colour from the foreground (Fg, marked F on the handle), the background (Bg, marked B) or its own colour, and has its own opacity, so a stop at 0% fades out. To recolour a stop, select it and pick a colour with the picker below (square, wheel, sliders, hex or a swatch): on an F stop that changes the foreground, on a B stop the background, and on a Colour stop just that stop — the picker says “Editing: stop N” while it is on one. Fg and Bg stops follow the header swatches, so X, which swaps them, flips the ramp. Presets: Foreground → Transparent and Foreground → Background are built in (the same two Photoshop puts first); + saves the current stops as a preset of your own, and × on one of yours deletes it. Presets and the current gradient are remembered between sessions. Reverse paints it the other way round without re-dragging. With a Gradient fill layer selected, the section and the tool options row edit that layer instead. Confined to the selection if one exists.' },
              { k: 'Liquify', v: 'Warps existing pixels like wet paint — Push shoves them along the drag, Twirl swirls, Pinch/Expand pull in or push out, Reconstruct eases them back. Size sets the radius; Strength the intensity.' },
              { k: 'Text (T)', v: 'Editable, resolution-independent text layers (see the Text section).' },
              { k: 'Pen (P)', v: 'Draws editable vector paths (a path layer, re-strokeable with any brush; a brush path keeps the brush it was drawn with — your tweaks included — and the drawing carries that brush’s own tip and grain, so it looks the same after edits, on another device, or after the brush is deleted). Two modes (the Anchor | Curve pill in the options row): Anchor — click to drop corner points, click-drag for smooth Bézier curves (if a curve is heading the wrong way, click — or Alt+click, as in Photoshop — the point you just placed to cut its outgoing handle, so the next segment starts fresh; drag from that point to aim a new handle on its own, and hold Alt mid-drag to move only the outgoing handle); Curvature — just tap a series of points and a smooth curve is fitted through them. Finish the path the same way in both modes: click back on the first point to close it, double-tap (or press Enter) to finish it open, Backspace removes the last point, Esc cancels. Options: Fill the closed path, Snap anchors to the grid/guides, Constrain handles to 45° (the keyboard-free stand-in for Shift), and a tablet edit mode (move / add / delete / corner⇄smooth points). Convert to paint layer to bake it to pixels.' },
              { k: 'Shape, Path or Pixels', v: 'The dropdown at the start of the Pen options, as in Photoshop. Shape (the default) makes a path layer drawn with the current brush, plus Fill if it is on. Path makes a bare “Work path”: an editable outline with no stroke and no fill, shown as a thin blue line while its layer is active, and there to be used by the path operations below. Pixels paints the finished path straight onto the active paint layer, like a perfectly steady hand-drawn stroke (and fills it, with Fill on) — no path is kept.' },
              { k: 'Stroke: Brush or Plain', v: 'For Shape output, the next dropdown picks how the outline is drawn. Brush (the default) draws it with the current brush, so it has that brush’s texture and grain. Plain draws an exact vector line, the way Illustrator and Inkscape do: W sets the width in pixels (type a sum like *2 if you like), Ends sets butt, round or square line ends, Corners sets miter (sharp), round or bevel corners, and Solid / Dashed / Dotted sets dashes, which keep in proportion to the width. Start and End put an arrowhead on each end of an open line (Arrow, Triangle, Diamond, Dot, Circle or Bar; ⇄ swaps the two ends, and Head sets their size, where 100% is four times the line width long). The ··· button beside Head opens each end’s own settings: Size, Offset (in pixels: plus moves the head out past the end of the line, leaving a gap; minus pulls it back over the line) and Flip, which turns an Arrow or Triangle round so it points back into the line. In the Appearance panel, each plain stroke has its own Start and End arrowheads. An SVG opened or placed with markers on its lines gets the nearest arrowhead. A plain line stays sharp however far you zoom in, and a path layer drawn only with plain lines and fills is redrawn crisp at every zoom. Moving or scaling the path scales the width and the dashes with it.' },
              { k: 'Fill colour', v: 'With Fill on, Fill: FG / BG picks the fill colour: the foreground (the same colour as the stroke, as before) or the background swatch, so a shape can have a black outline and a coloured fill. X swaps the two swatches. The choice and the Plain stroke settings are remembered.' },
              { k: 'Path operations', v: 'Right-click the canvas with the Pen (or the Path ▾ button in its options, or a path layer’s ⋯ ▸ Path operations…): Make Selection turns the path’s area into the selection. Fill Path fills that area with the current colour. Stroke Path… traces the path with the Brush, Eraser, Smudge or Mixer Brush, using the current brush with no smoothing; wet and live brushes paint wet, as they do by hand — tick Simulate Pressure to taper both ends like a pen stroke (the brush’s own pressure settings decide whether that thins it, fades it or both). Create Vector Mask masks the layer with the path’s shape as a vector mask — kept as paths, so it stays crisp at any zoom and follows the layer’s transforms; it replaces a vector mask the layer already has, and a pixel mask stays alongside (see Layers ▸ Masks). The path itself stays, so you can adjust it and make the mask again. Free Transform Path switches to the Move tool, which moves, scales, rotates and flips the path itself — it stays an editable path. Delete Path removes it. An open path is closed with a straight line for the area operations, as in Photoshop.' },
              { k: 'Which layer gets the pixels', v: 'Fill, Stroke and Vector Mask act on the paint layer directly below the path layer — the menu says which one. With no paint layer there, Fill and Stroke (Brush) make a new layer; the Eraser, Smudge, Mixer and the mask need one to act on. The path stays active afterwards, so you can fill and then stroke in a row.' },
              { k: 'Artboard (Shift+C)', v: 'Draw named rectangles inside one drawing — a set of social posts, screen sizes or icons side by side — and export each as its own file. See Artboards under Vector shapes.' },
              { k: 'Select Shape (V on a vector layer)', v: 'The arrow in the tool strip, for vector layers (A is Direct Select): pick, move, scale, rotate, restyle and delete shapes; edit their points; combine them with Pathfinder; offset, outline, align, copy and paste them. See Vector shapes below for all of it.' },
              { k: 'Shape (U)', v: 'Drags out a clean line, ellipse, rectangle, regular polygon (3–12 sides) or star, stroked with your current brush — so the shape keeps the nib’s texture. Shift constrains (45° line, circle, square, 15° polygon steps), Alt draws from the centre, and the bucket toggle fills the shape underneath the outline. The shape stays editable after you lift — resize, rotate or drag a vertex — until Enter or a tap off it commits. See Shapes for the full rundown, and for QuickShape, the freehand gesture that does the same job.' },
              { k: 'Selections', v: 'Rectangle (M), ellipse, lasso (L), polygon, and magic wand (W). Everything outside the selection is protected.' },
              { k: 'Eyedropper (I)', v: 'Samples the colour under the cursor exactly as you see it \u2014 impasto relief and paper tooth included \u2014 with a Procreate-style loupe showing old/new. Three ways in: the toolbar pipette (or I) latches it as a tool, so a press-and-drag on the canvas samples with no modifier at all (the tablet-friendly route); Alt+drag (mouse/pen) or touch-and-hold (finger) samples without leaving the tool you\u2019re painting with. Drag to hunt for the exact pixel \u2014 the colour updates live and lands in Recents when you lift. <em>Sample</em> in the toolbar (shown while the Eyedropper is active) sets how much it reads: Point (one pixel) or the 3\u00d73, 5\u00d75 or 11\u00d711 average around it. The default, 5\u00d75, keeps a textured paper\u2019s dark flecks (khadi, kraft) from tinting the pick; it applies to every way of picking.' },
            ]}
          />
        </section>

        <section id="brushes">
          <h2>Brush engine</h2>
          <p>
            A stroke is drawn by <strong>stamping</strong> the brush tip
            repeatedly along its path; <strong>dynamics</strong> (pressure, speed,
            tilt) modulate each stamp’s size, flow and shape. Brushes are just
            <strong> data presets</strong>, so every preset is a starting point you
            can tune and save as your own. Open the brush panel with <em>Brush settings</em> in the top row to
            adjust the active brush; the <strong>Library</strong> button holds all
            presets and your saved brushes.
          </p>
          <p>
            <strong>The top strip</strong> keeps the everyday controls in reach
            while a brush, eraser, smudge or shape tool is active. The library
            button shows a <strong>sample stroke and the name of the current
            brush</strong>, so you can tell which one is loaded without opening a
            panel. It shows the brush as saved; tweaks you make in the brush panel
            are not drawn into it. Next to it sit <strong>Size</strong>,{' '}
            <strong>Opacity</strong>, <strong>Angle</strong> and the{' '}
            <strong>Stabilizer</strong>, each a slider with a number you can click
            and type into. Angle turns the brush tip, the same setting as Angle in
            the brush panel; Shift+[ and Shift+] turn it 15° while you paint. It
            is dimmed on a Mixer-style wet brush (Wet above 0), whose mixer ignores
            it; Live watercolor and oil brushes use it. The Stabilizer
            slider is its own on/off switch: drag it above 0 to turn it on at that
            strength, or to 0 to turn it off. The curve button beside it toggles
            it and remembers the last strength.
          </p>
          <Shot src="brush-panel.png" alt="Brush settings" caption="The brush panel — a live preview, a scratch ‘Try’ area, and every dynamic." />

          <h3>Brush groups</h3>
          <p>
            The library opens with <strong>your own groups</strong> above the
            built-in categories. <em>Favourites</em> is there to start with. Use
            groups as a shelf for the brushes you actually reach for, such as
            an ink, a pencil and a texture from three different categories.
          </p>
          <ul>
            <li>
              <strong>Add a brush</strong>: drag it from any category (or from
              your saved brushes) onto a group. On a tablet,{' '}
              <strong>press and hold</strong> the brush first; a plain swipe
              still scrolls the list. Or tap <strong>⋯</strong> on the brush
              and pick <em>Add to …</em>, which puts a tick next to every group
              it is already in.
            </li>
            <li>
              <strong>Order and move</strong>: drag a brush within its group to
              reorder it (an accent bar marks where it will land), or onto
              another group to move it there. The brush's ⋯ menu offers
              <em> Move earlier</em>, <em>Move later</em>, <em>Move to …</em>{' '}
              and <em>Remove from …</em> for the same jobs without a drag.
            </li>
            <li>
              <strong>Manage groups</strong>: <em>New brush group</em> sits under
              the groups. The ⋯ beside a group's name renames it (or
              double-click the name), moves it up or down, or deletes it.
              Deleting a group never deletes a brush.
            </li>
          </ul>
          <p>
            A group holds <em>references</em>, not copies. One brush can sit in
            several groups, and a saved brush you delete leaves every group it
            was in. Groups are stored in this browser.
          </p>
          <p>
            <strong>Recent</strong> sits above your groups: the last eight
            brushes you picked from the library, newest first. The brush and
            the eraser keep separate lists, so the eraser's Recent shows the
            erasers you used. <strong>Fold any section</strong> (Recent, a
            group, a category, My brushes) by tapping its name or the arrow
            beside it; folded sections stay folded next time. A search still
            shows matches inside folded sections. The <em>Export</em>,{' '}
            <em>Save current</em>, <em>Capture brush</em> and <em>Import</em>{' '}
            buttons sit at the top of the library, under the search box.
          </p>

          <h3>Creating, saving &amp; importing brushes</h3>
          <ol>
            <li>
              Open the <strong>Library</strong> and pick the preset closest to
              what you want — it loads as the live brush.
            </li>
            <li>
              Tune it with the controls below. The <em>preview</em> shows a sample
              stroke, and it stays pinned at the top of the panel while the
              settings scroll under it, so you see each change without scrolling
              back up. The <em>Try</em> scratch area lets you scribble to test the
              feel without touching your artwork.
            </li>
            <li>
              Reopen the Library, type a name in the box at the top, and click <strong>Save current</strong>{' '}
              — it captures every setting as a new brush under <strong>My brushes</strong>{' '}
              (built-ins can’t be overwritten). Custom brushes persist in your
              browser. To remove one, open the <strong>⋯</strong> menu on its
              tile (point at the tile, or right-click it; on a tablet the
              button is always there) and pick <strong>Delete</strong>. It
              asks first, because a deleted brush cannot be brought back; it
              also leaves every group it was in. Drawings made with it do not
              change. Built-in brushes have no Delete.
            </li>
            <li>
              <strong>Capture a tip</strong> from what you drew (define a custom
              stamp from the active layer / selection), or <strong>Import</strong>{' '}
              a file — a PNG/JPEG image becomes a single brush tip, while a
              Photoshop <strong>.abr</strong> or Procreate{' '}
              <strong>.brush</strong>/<strong>.brushset</strong> imports the
              whole pack: every sampled tip lands under{' '}
              <strong>My brushes</strong> with its original name, and texture
              patterns / Procreate grains join your custom grain library
              (a Procreate brush keeps its own grain attached). Imported
              brushes keep their <strong>parameters</strong>, not just their
              tips: size, spacing, tip angle &amp; roundness, pressure
              controls with their minimum floors, size/opacity jitter,
              scatter, rotation dynamics, wet edges, airbrush build-up and
              even dual-brush textures map onto the equivalent HappyPaint
              settings (the full source→target table lives in the project's
              brush-import spec).
            </li>
            <li>
              <strong>Share your brushes</strong> — every saved or imported
              brush has <strong>Export</strong> in its <strong>⋯</strong> menu,
              beside <em>Add to Favourites</em> and <em>New group with this
              brush</em>, also when the brush sits inside a group (and the
              library has an <em>Export</em> button for the current brush).
              Either saves a{' '}
              <strong>.happybrush</strong> file: an open, documented format
              (a plain zip with the settings as JSON plus the tip/grain as
              PNGs — inspectable with any unzip tool). Import them back on
              any HappyPaint install with full fidelity.
            </li>
          </ol>
          <p class="docs__note">
            Imported and captured brushes persist in your browser (tip bitmaps
            are stored in IndexedDB, so even multi-hundred-brush packs
            survive reloads). If storage is unavailable — some private
            browsing modes — the import still works for the current session
            and the notice will say so.
          </p>
          <p class="docs__note">
            Presets are organised into categories — Sketching, Ink, Manga, Marker,
            Paint, Watercolor, Airbrush, Charcoal &amp; Chalk, Texture &amp; FX,
            Effects — each tuned for a different natural-media feel. In{' '}
            <strong>Ink</strong>, the <strong>Crowquill</strong> is a fine,
            very flexible dip nib: it stays a hairline under a light hand and
            swells only when you press hard, thins a little on fast strokes,
            and lifts off to a sharp point — good for hatching, hair and
            lively contour lines. With a mouse, draw slowly for a thicker line.
            If it draws almost the same width however hard you press (seen
            with an Apple Pencil, whose hardest press often reads well under
            full), open Settings ▸ Brush ▸ Pen pressure and press Calibrate:
            draw a few strokes at your usual pressure and HappyPaint sets
            your hard press as full, for every brush. To draw with it as a
            real dip pen that runs dry and needs dipping, turn on Dip ink
            (below).
            The <strong>Brush Pen</strong>, also in Ink, is a pocket brush
            pen: a soft pointed tip full of black ink. The ink stays black at
            every pressure, and one stroke runs from a hairline (about 2 px)
            under a light hand to a wedge (28 px) under a full press, so a
            line can swell and thin as you draw it. A tap leaves a dot, small
            for a light tap and larger for a firm one, and a quick flick keeps
            its ink, so it suits stippling, hatching and leaves. Lean the pen
            well over and the tip lies down into a stroke about twice as
            broad. Fast strokes thin a little. It has no Taper: its points
            come from lifting your hand. (The <strong>Sumi-e Brush</strong> is
            the ink wash: it pales under a light hand. The Brush Pen does
            not.) With a mouse, draw slowly for a thicker line.
            In <strong>Paint</strong>, <strong>Lost &amp; Found Edge</strong>{' '}
            paints a crisp edge with a soft shadow fading off one side in a
            single stroke — the “lost and found” edge of portrait painting: a
            jaw against the neck, the rim of a cast shadow, a fold in cloth.
            Its tip is a wedge, hard on one side and soft on the other, and it
            turns with your stroke: drawing left to right puts the soft side
            below the line, drawing right to left puts it above, and on a curve
            the soft side stays on the same side of your path (inside a
            clockwise arc, outside an anticlockwise one). One pass is a
            middle tone; go over it again to build it darker, and press harder
            for a darker pass. Size sets how wide the fade is (60 by default).
            Its tip is listed as <strong>Hard/Soft Wedge</strong> under Tip.
            The{' '}
            <strong>Manga</strong> category is the Clip Studio nib lineup:{' '}
            <strong>G-pen</strong> (the workhorse — whips from hairline to bold,
            and opens up under a light touch), <strong>Maru Pen</strong> (the
            finest nib, for hair and hatching; firm, so you must press for
            width), <strong>Kabura Pen</strong> (an even, dependable contour),{' '}
            <strong>School Pen</strong> (fine and firm, for backgrounds and
            effect lines) and <strong>Millipen</strong> (a technical fineliner:
            dead uniform, no taper, stabilised for ruling long straight edges).
            What separates them is pressure <em>behaviour</em> rather than size,
            so try them at the same size to feel the difference. None of the pens
            build up on themselves — crossing your own line stays solid black,
            the way ink does. <strong>Tone Scraper</strong> and{' '}
            <strong>Tone Fade</strong> are for working screentone back out again:
            a scrape is all-or-nothing, a fade is felt out over several passes.
            <strong>Screentone</strong> is an adjustment <em>layer</em> (Layers
            panel → Add adjustment layer), because a tone is a recipe rather
            than pixels: it re-screens at whatever resolution you output, so it
            never goes mushy when you resize or export. Set it by{' '}
            <strong>LPI</strong> — lines per inch, the way tone sheets are sold —
            with <strong>Density</strong> for how dark, <strong>Angle</strong>{' '}
            to stop two tones interfering, and a shape of Dot, Line, Cross or{' '}
            <strong>Sand</strong> (random rather than a grid, so it never
            moirés). <strong>Density from</strong> can take the level from the
            art underneath instead of a fixed number, which turns a grey
            painting into tone. Zoomed out, tone is shown as flat grey rather
            than a shimmering grid — that is a preview convenience only, and
            exports always contain real dots. Add a mask to the tone layer and
            erase on it to scrape highlights back out, using the{' '}
            <strong>Tone Scraper</strong> and <strong>Tone Fade</strong> brushes —
            a new tone arrives with its mask already active, so you can scrape
            straight away. Successive tones are given different angles
            automatically so they don't interfere.
            <br />
            <strong>The fastest way to tone a panel</strong> is the{' '}
            <strong>Tone</strong> checkbox on the Fill tool: click inside a
            closed shape in your line art and it drops a screentone layer masked
            to exactly that region, in one undo step. It uses Fill's own
            Tolerance, and expands slightly so the tone tucks under your
            anti-aliased lines instead of leaving a pale halo along them.
            <br />
            Set <strong>Density from</strong> to <strong>Gradient</strong> to
            fade a tone off across the page — Density is the near end, Gradient
            to is the far end, and Gradient angle points the ramp.
            <strong>Speech balloons</strong> live in Properties ▸ Text: pick a
            shape from the <strong>Balloon</strong> row — Speech, Rounded,{' '}
            <strong>Shout</strong> (the spiky one) or <strong>Thought</strong>{' '}
            (the cloud) — set its fill and outline colours, and point the{' '}
            <strong>Tail</strong> at whoever is speaking. The balloon travels
            with the text: retype it, restyle it or rotate it and the balloon
            reflows and turns with it, because it is part of the text object
            rather than a shape drawn behind it. A balloon and the plain{' '}
            <strong>BG</strong> colour block are alternatives: choosing one turns
            the other off.
            <br />
            <strong>Focus Lines</strong> and <strong>Speed Lines</strong> live at
            the bottom of the same menu — the manga effect lines. Focus lines
            burst from the middle of the page for impact; speed lines sweep
            across it for motion. Both are drawn with your <em>current brush</em>,
            so a burst made with the G-pen tapers like one, and both arrive as
            editable path layers — move, scale or rotate them into place, or
            adjust individual lines with the Pen tool. Run them again for a new
            random arrangement.
            <br />
            <strong>Books.</strong> A manga chapter is more than one page, so
            the gallery has <strong>New book</strong> beside New drawing: pick a
            size the way you would for a drawing and you get a multi-page
            project with its first page ready. A <strong>page bar</strong>
            appears under the tabs — arrows to turn, numbered pages to jump
            straight to one, and <strong>+</strong> to add a page at the end.
            Every page you add is made from the book's own spec, so a page added
            in chapter three matches page one in size, resolution, depth and
            paper. A book keeps <strong>one tab</strong> however far you flip,
            so opening a chapter never pushes your other drawings out of the
            strip. <strong>File → Save book</strong> writes the whole thing as a{' '}
            <strong>.happypaint-book</strong>, and Open file takes it back —
            that file is an ordinary zip, so you can unzip it anywhere and find
            one <em>.happypaint</em> per page, numbered in reading order. <strong>Drag a page
            number</strong> sideways to reorder the book — a tap still turns to
            that page — and the wider gaps in the strip show where each facing
            pair begins, so you can see how the book will be bound. The{' '}
            <strong>book icon</strong> beside the strip opens the book menu: the
            book's <strong>name</strong>, and the two settings that decide that
            pairing: whether the book{' '}
            <strong>reads left-to-right or right-to-left</strong> (manga), and
            whether <strong>page 1 stands alone</strong> as a right-hand page —
            the book default, so pages two and three are the first pair that
            actually face each other. Both look right page-by-page and wrong at
            every scene break if you get them backwards, which is why the gaps
            move as you change them. The same menu (and the File menu) has{' '}
            <strong>Export every page</strong>: <strong>PDF</strong> writes one
            PDF with a page for each page, in reading order, sized from the
            book's DPI so it prints at the size you drew; <strong>Comic
            (CBZ)</strong> writes a comic archive that comic and manga reader
            apps open, numbered 001, 002… and marked right-to-left when the book
            reads that way; <strong>PNG images</strong> writes a ZIP of numbered
            PNGs, one per page; and <strong>HappyPaint book</strong> is the
            layered .happypaint-book. Pictures are made one page at a time, so
            even a long chapter at print resolution fits in memory; a page that
            can't be rendered is left out and you are told how many. In the{' '}
            <strong>gallery</strong> a book is one card, with its first page as
            the cover and the page count; the pencil renames it and the bin
            deletes it — you are then asked whether to{' '}
            <strong>keep its pages as ordinary drawings</strong> (the safe
            answer, and what Escape picks) or delete them too. A book's pages
            are kept out of the Drawings list so a chapter doesn't fill the
            gallery; tick <strong>Show book pages in Drawings</strong> to list
            them. Pages are ordinary drawings, which is what makes every other
            feature in this manual work on them. One thing
            to know: <strong>undo does not carry across a page turn</strong> —
            each page is its own canvas with its own history, exactly as tabs
            already work. Your artwork is never at risk, because the page you
            are leaving is saved before the turn.
            <br />
            <strong>Panels.</strong> The <strong>Panel</strong> tool in the tool
            dock draws them: drag anywhere on the page for a new frame, and drag{' '}
            <em>across an existing frame</em> to cut it in two — where the drag
            starts is what decides which of the two you get, so there is no
            modifier to remember. While you drag, a new frame previews as a
            rectangle and a cut previews as a line straight across the panel. The
            frame's <strong>corner handles</strong> show the whole time the tool
            is active: drag one to reshape that corner, or grab the{' '}
            <strong>frame line itself</strong> to slide the whole panel. Moving a
            frame <em>doesn't move the art</em> — the panel is a window onto
            layers that stay where they were, so sliding it is how you re-crop
            something you have already drawn, and a whole drag is one undo step. A
            new panel arrives as a <strong>group</strong> named Panel 1, Panel
            2 and so on, holding two layers: an empty <strong>Art</strong> layer,
            ready to draw on, and its own <strong>Border</strong> layer — the
            frame line, stroked with the Millipen. A split hands the original its
            artwork and one half while a fresh panel, with its own Border, takes
            the other, and <strong>one Undo</strong> puts back the single panel
            you cut. Anything you paint on a panel's layers is{' '}
            <strong>clipped to its frame</strong> — draw straight past the edge
            and the overspill simply doesn't show, so you can be loose inside a
            panel without cleaning up afterwards. The Border is the one layer
            that is not clipped: its line sits on the frame's edge, half over the
            art and half over the gutter, as a frame drawn on paper does. It is
            redrawn from the frame whenever the frame changes — a moved corner, a
            split, the undo of either — and it is <strong>locked</strong>, so a
            stray stroke cannot land on it. Hide a panel's Border to drop that
            one frame line, or lower its opacity to soften it.
            <br />
            <strong>Drawing in another panel.</strong> You do not have to pick a
            panel's layer in the Layers panel before you draw in it: start a
            stroke inside any panel and it draws there. It goes on the layer you
            last drew on in that panel, or on its top paint layer the first
            time, and a short chip says which (<em>Drawing in Panel 3 ▸
            Art</em>). The brush, eraser, smudge, mixer, fill and gradient all
            follow it; the Shape tool keeps the layer you picked. A stroke stays
            in the panel it started in, clipped at that frame, even if it runs
            on into the next one. Two cases keep the picked layer on purpose: a
            stroke that starts in a gutter or the margin, and any stroke while
            the picked layer sits outside every panel, such as speed lines
            across the whole page. Hidden or locked panels are left alone. To
            draw only on the layer you pick, turn off{' '}
            <em>Settings ▸ Brush ▸ Draw in the panel under the pen</em>.
            <br />
            <strong>Moving panels with the Move tool.</strong> Tap a panel's
            group in the Layers panel, press V and drag: that panel's frame,
            Border and art move together, and the other panels stay where they
            are. Select several panel groups to move them as one; one Undo puts
            them back. Tap a panel's <strong>Border</strong> layer instead and
            drag to move the frame alone — the art stays, so this re-crops it,
            like dragging the frame line with the Panel tool. Grouping panels
            (to keep a page's tier together) keeps every frame, and ungrouping a
            panel turns it back into plain layers with no frame.
            <br />
            Pages made before v0.256.4 had one shared <strong>Panel
            borders</strong> layer for every frame. Opening one turns it into a
            Border per panel when that changes nothing you can see; when it
            would (a layer between the panels covers part of a frame, the shared
            layer was hidden, dimmed or blended, a panel had styles), the page
            keeps its shared layer and works as before.
            Artwork on a layer above the panels covers the frame lines — that is
            how a character breaks out of a panel. If you would rather not draw them, the{' '}
            <strong>Grid</strong> presets in the Panel tool's own options drop a
            ready-made layout, 1×2 up to 4×2 — they appear in the tool options
            whenever the Panel tool is picked.
            <br />
            The Effects category
            includes Glow, Fire, Sparkle, Embers, plus Clouds, Fog, Smoke, Nebula,
            Starfield and Lightning. Watercolor washes (Watercolor Wash, Dry
            Brush) <strong>dry with a darker edge</strong> — as each stroke
            settles, pigment gathers at the rim and granulates into the paper
            grain, like a real wash drying on paper. The <strong>Live</strong>{' '}
            watercolors (Watercolor Live, Wet-on-Wet Live, Water) go further:
            the paint <strong>stays wet after you lift the pen</strong> —
            washes keep spreading, bloom into other wet strokes, and settle
            into the layer as they dry over a few seconds. Paint behaves like it
            does on real paper: on <strong>dry paper</strong> a stroke stays where
            you put it and dries with a crisp, slightly darker edge, while on{' '}
            <strong>wet paper</strong> (a wet stroke, or a water wash) colour
            flows and blooms softly. Tip the canvas and a very wet stroke still
            runs downhill. Wet paper looks a
            shade <strong>darker while it&rsquo;s damp</strong> and lightens as
            it dries, so you can see what is still workable. Like a real brush,
            a Live brush <strong>runs out</strong> on a long stroke: the wash
            narrows as the water goes, then turns into a{' '}
            <strong>dry brush</strong> that catches only the ridges of a
            textured paper (press harder to reach into the valleys). Lift and
            start a new stroke to reload. A Live brush paints with{' '}
            <strong>its own tip</strong>: give one a Bristle or Chalk tip, a
            flattened Roundness or an Angle in the brush editor and the wet
            marks take that shape, turning with the stroke when the brush&rsquo;s
            rotation follows its direction. A <strong>💧 Dry</strong>{' '}
            chip appears at the bottom of the canvas while paint is wet; tap it
            to settle everything at once. Next to it, the round{' '}
            <strong>tilt pad</strong> tips the canvas: drag the dot and wet
            paint <strong>runs downhill</strong> in that direction (drips and
            gravity washes); double-click the pad to level the canvas again.
            Wet paint has <strong>momentum</strong>: runs ramp up as gravity
            takes hold, coast a little further after you level the canvas, and
            deep puddles spread toward their shallow edges on their own — so
            fresh water pushed into a drying wash blooms back into it.
            The <strong>Water</strong> brush lays pure water (no pigment): it
            pushes still-wet paint around, and it{' '}
            <strong>re-wets dried paint</strong> — scrub a dried wash and the
            pigment lifts back into the water to bloom, run and edge-darken
            again (firm pressure dissolves faster, like scrubbing with a wet
            brush). The <strong>Blow</strong> brush is a directed air stream —
            it carries no paint or water and simply shoves whatever is
            currently wet along your stroke, like blowing through a straw on
            wet ink (it does nothing on a dry canvas). Every Live brush also
            has <strong>Water</strong> and <strong>Pigment</strong> sliders in
            the brush panel's Fluid section (how wet a stroke leaves the paper vs paint load;
            pigment 0 turns any Live brush into a water brush), plus{' '}
            <strong>Halo</strong>: how far the stroke's water reaches past its
            colour. At 1× a stroke on dry paper keeps a crisp edge; higher, it
            wets the paper around itself and the colour feathers out into it —
            Wet-on-Wet Live uses 1.5×. The document's{' '}
            <strong>paper</strong> (chosen in the New-drawing dialog) shapes
            all of it: rough tooth drinks water so washes dry unevenly, slows
            the spreading front into ragged fingers, and granulates — pigment
            lodges in the paper's valleys as it settles. Wet paint dries automatically before undo, layer
            switches, transforms and exports. In the Paint category,{' '}
            <strong>Oil Paint Live</strong> is paint that <strong>stays wet on
            the canvas</strong>: unlike watercolor it doesn't spread or dry on
            its own — come back a minute later with a knife, the Fan Blender
            or Blow and it still moves; dry it deliberately with 💧 Dry (undo,
            layer switches and exports dry it automatically).{' '}
            <strong>Impasto</strong> and <strong>Oil Paint</strong> lay{' '}
            <strong>thick paint</strong>: strokes build up real height and
            catch the light along their ridges, like oil straight from the
            tube — and the relief is baked into PNG and JPEG exports along with
            the paper's tooth, so the file looks the way the canvas does.
            Erasing and undo take the relief with the paint, so an area you
            clear goes properly flat before you paint it again. A drawing made
            before v0.204.8 drops any leftover relief where the layer is empty
            when it opens. Paint laid over thick paint covers it: a brush in
            Normal mode flattens the relief under it as it covers, fully at
            full opacity, while a thin glaze keeps some of the texture. That
            includes the wet brushes — Acrylic, Gouache, Block-in, Flat Brush,
            Watercolor and the Mixer — which flatten the relief by as much
            colour as they lay: opaque body paint covers the ridges, a
            watercolour wash keeps more of them. (They still blend into the
            colour under them; that is what makes them wet.) Thick
            brushes still pile up on each other, and other blend modes tint
            the paint without flattening it. To flatten a whole layer at once,
            use Layer ⋯ ▸ Remove relief.
          </p>

          <h3>Output &amp; coverage</h3>
          <p class="docs__note">
            <strong>Size vs Opacity vs Flow</strong> are the three that trip people
            up. <em>Size</em> is how big. <em>Opacity</em> caps the whole stroke —
            overlapping passes within one stroke never get darker than this.
            <em> Flow</em> is how much paint each stamp drops: low flow builds up
            gradually as stamps overlap (soft shading), high flow goes solid at once.
          </p>
          <PropTable
            rows={[
              { k: 'Size', v: 'Stamp diameter at full pressure (1–500 doc px) — the maximum width of the mark; pressure scales it down. [ and ] nudge it.' },
              { k: 'Brush size follows', v: 'What zooming does to your brush — a global setting (it applies to every brush), in the brush panel and Settings. Canvas: the size is a fixed width in the drawing, so zooming in makes the mark look thicker on screen — Krita/Photoshop behaviour, and the default. Screen: the size is in screen pixels, so the mark keeps the same on-screen thickness however far you zoom — Procreate behaviour, handy for detail work where you want the same visual line weight while zoomed right in. To see the difference, zoom to 400% and draw one line in each mode. The choice is baked in when a stroke starts, so zooming mid-stroke never changes its width.' },
              { k: 'Opacity', v: 'The stroke’s maximum strength (1–100%): a ceiling one pass won’t exceed — predictable, even coverage.' },
              { k: 'Flow', v: 'Paint laid per stamp (1–100%). Low + overlap = gradual build-up; high = opaque immediately.' },
              { k: 'Blend', v: 'How the stroke combines with the layer (Normal, Multiply, Screen, …). A Multiply brush deepens shadows; Screen/Add paints glow — without a separate layer.' },
              { k: 'Wash', v: 'Non-buildup mode: coverage tops out at the opacity instead of darkening with every overlap — a flat marker rather than layered ink.' },
              { k: 'Even build', v: 'Smooths build-up so overlapping stamps accumulate evenly regardless of spacing — removes darker “seams” where dabs overlap.' },
            ]}
          />

          <h3>Tip shape &amp; smoothing</h3>
          <PropTable
            rows={[
              { k: 'Tip', v: 'The stamp’s shape: Round, Soft and Square are procedural (Hardness shapes their edge); the rest (Chalk, Spatter, Bristle, Leaf, Oil Daub, Hard/Soft Wedge, …) are image tips with their own texture. Hard/Soft Wedge is hard along one side and fades across the rest. It is made for Lost & Found Edge, which turns it with your stroke; on most other brushes a tip turns with the pen’s lean or stays put, so the hard side will not follow your line. Picking a tip keeps the rest of the brush.' },
              { k: 'Angle', v: 'Turns the tip, 0–360°, counter-clockwise like Photoshop (45° lays a flat nib along “/”). It adds to whatever the brush already follows, so on a brush with Tilt above 0 a tilted pen swings the nib with its lean. Set Tilt to 0 for a nib that stays put. Also in the top strip, and Shift+[ / Shift+] turn it 15° at a time.' },
              { k: 'Roundness', v: 'Flattens the tip into an ellipse or flat nib, 5–100%. The long side stays at the brush Size and only the short side thins, so Round becomes a calligraphy nib and Square a chisel. Works with image tips too. With Angle it gives thick-and-thin strokes from a mouse. Spacing follows the nib’s width along the stroke, so hairlines stay solid. No effect while Wet is above 0.' },
              { k: 'Spacing', v: 'Gap between stamps as a fraction of size (2–200%). Tight = a smooth solid line; wide = a dotted/stamped trail.' },
              { k: 'Hardness', v: 'Edge falloff (0–100). 0 is a soft airbrushed edge that fades to nothing; 100 is crisp.' },
              { k: 'Smooth', v: 'Stabilizes shaky input (0–100%). Higher irons jitter into clean curves but adds a little lag.' },
              { k: 'Stabilizer', v: 'Optional pulled-string smoothing (per brush): the brush trails the cursor on a leash whose length scales with Amount — great for long, confident inking curves. The leash is measured on screen, so it pulls the same at any zoom. Also in the top strip as a 0–100 slider, where 0 means off.' },
              { k: 'Dual brush', v: 'A second image tip carved into each dab (rotates/scales with the stamp) for textured, masked tips. Needs a dry brush — it has no effect while Wet is above 0.' },
              { k: 'Paper', v: 'How hard the document paper’s tooth bites this brush, 0–100%. Dry media (pencil, charcoal, pastel, Dry Ink) ship at 100% — that is what makes paper mean anything. Ink, gel pens and screentone ship at 0 and markers at 20%: they are wet or solvent media that flood the tooth, and a high-contrast ink line should not break up into pencil speckle. Turn it up on an ink brush if you want a dry-pen look.' },
            ]}
          />

          <h3>Pressure &amp; tilt</h3>
          <p>
            How a pen’s pressure and tilt drive the brush. (No pressure hardware?
            Speed stands in, so fast strokes still taper.)
          </p>
          <PropTable
            rows={[
              { k: 'Pressure', v: 'Overall pressure response — soft (eases in) to firm (reaches full quickly). The curve editor gives point-by-point control of pressure → size.' },
              { k: 'Drawing sounds (Settings)', v: 'Settings ▸ Brush ▸ Drawing sounds: pencils, charcoal and chalks, ink nibs, markers and airbrushes play the sound of the real tool as you draw. Off by default; see Drawing sounds below.' },
              { k: 'Pen pressure (Settings)', v: 'How your pen’s pressure is read, for every brush: Settings ▸ Brush ▸ Pen pressure. If you have to press hard to get a full line (common with XP-Pen, Huion and other tablets), lower Full pressure at — 50% means half your pen’s range already counts as full pressure. Curve makes the whole response softer or firmer. Or press Calibrate, draw a few strokes on the pad at your normal pressure and press Apply: the app measures your pen and sets both. The pad shows what your pen sends and what the brush gets. Each brush’s own Pressure setting still applies on top. Reset restores the default.' },
              { k: 'Size·P', v: 'How much pressure controls size: 0 = constant width, 100 = press-to-taper.' },
              { k: 'Flow·P', v: 'How much pressure controls flow/opacity.' },
              { k: 'Tilt', v: 'How far tilting a pen broadens/elongates the stamp, so you can shade with the side of the “pencil”. Drives chisel/calligraphy nibs (e.g. Chisel Marker, Chisel Inker) — pen only. Some dry-media brushes also shade with the side of the lead — see Side-of-lead shading below.' },
              { k: 'Side-of-lead shading', v: 'Pencil, 6B Pencil, Graphite, Charcoal, Chalk, Soft Pastel and Pastel C shade the way a real lead or stick does when you lay it on its side. Hold the pen as usual and they draw exactly as before; lean it further than about 45° from upright and the mark starts to grow broader and lighter, reaching 3× the width at under half the darkness when the pen is almost flat. The change is gradual, so you can feather from a line into tone in one stroke by lowering the pen as you go, and lifting it back brings the line back. It needs a pen that reports tilt (Apple Pencil and most drawing-tablet pens); a mouse or a finger draws as before. Pressure still works on top: press harder for a darker tone. Coloured Pencil, Compressed Charcoal and Oil Pastel do not do this (yet). A brush you save from one of these presets keeps the behaviour.' },
              { k: 'Speed→Size', v: 'Velocity sensitivity: faster strokes draw thinner (0 = constant, 100 = strong taper). Unlike pressure this works with a mouse, so it’s how you get a speed taper on hardware with no pen pressure. Multiplies on top of any pressure response.' },
              { k: 'Speed→Opacity', v: 'Faster strokes paint lighter — the opacity counterpart to Speed→Size, again mouse-friendly.' },
              { k: 'Squash', v: 'Faster strokes flatten each stamp into an ellipse; slow strokes stay round. For a flat nib at every speed, use Roundness under Tip.' },
              { k: 'Spin', v: 'Faster strokes rotate each stamp, up to a full turn. Only visible with a non-round tip (an image tip, or a flattened one).' },
            ]}
          />

          <h3>Jitter (randomness)</h3>
          <PropTable
            rows={[
              { k: 'Scatter', v: 'Throws each stamp off the stroke path — spray, stipple, foliage.' },
              { k: 'Size·J', v: 'Varies each stamp’s size for uneven, hand-made line weight.' },
              { k: 'Angle·J', v: 'Randomly rotates each stamp — breaks up the repeat in textured tips.' },
              { k: 'Space·J', v: 'Varies the gap between stamps so the cadence isn’t perfectly even.' },
              { k: 'Hue·J / Sat·J / Val·J', v: 'Independently jitter each dab’s hue, saturation, and value for lively, painterly colour. Seeded from the brush, so they show (and let you tune) the preset’s own colour dynamics.' },
              { k: 'Press→Dark', v: 'Pressure darkens the dab colour — a harder press lays down a deeper, richer colour (deterministic, not random). Great for pencils/pastels.' },
              { k: 'Hue→Shift', v: 'Sweeps the colour along a single stroke (± half the wheel, deterministic) — one stroke gradates hue, e.g. the Marigold brush’s yellow→orange→red petals. Negative shifts one way round the wheel, positive the other.' },
              { k: 'Tip col', v: 'Two-colour load: blends from your current colour (base) toward this colour along the stroke — a literal “yellow base → red tips” paint load. Toggle Off for single colour.' },
            ]}
          />

          <h3>Taper</h3>
          <PropTable
            rows={[
              { k: 'Taper In', v: 'Thins the first N px so the stroke starts from a point — the clean entry of an inking pen. 0 to 300 px, in picture pixels (it does not change with the brush size or the zoom).' },
              { k: 'Taper Out', v: 'Thins the last N px so the stroke ends in a point. 0 to 300 px.' },
              { k: 'Short strokes', v: 'A stroke shorter than Taper In + Taper Out gets both shrunk to fit it, in the same proportion, so it is a small pointed mark that reaches the full width at one point. Example: G-pen has 18 in and 34 out (52 px); a 13 px flick is drawn with 4.5 px in and 8.5 px out. Before v0.276.4 the two tapers were applied whole, and a flick of about 4 to 16 px left no mark at all.' },
              { k: 'Dots', v: 'A tap that does not move is a full dot at the pressure of the tap. A tap that slides a few pixels is a short pointed mark.' },
              { k: 'Which pens have Taper', v: 'G-pen (18 / 34), Kabura Pen (10 / 16), School Pen (8 / 12), Maru Pen (6 / 10), Comic Inker (16 / 26), Crowquill (5 / 22), Chisel Inker (12 / 20) and Studio Pen (10 / 12). Any brush gets it when you raise the sliders.' },
              { k: 'Pen, finger and mouse', v: 'The same on all three. A finger or a mouse has no pressure, so the taper is what gives their strokes a point.' },
              { k: 'Limits', v: 'Taper In alone (Taper Out at 0) is not shrunk: a short stroke starts thin and ends where it has got to. A closed shape or closed Pen path has no ends, so it is drawn without Taper.' },
              { k: 'Vector lines drawn before', v: 'A Brush line on a vector layer keeps the brush it was drawn with, so lines drawn before v0.276.4 keep the old taper and look as they did. There is no switch for an old line: draw it again to get the new taper.' },
            ]}
          />

          <h3>Dip ink (dip-pen mode)</h3>
          <p>
            A real dip pen holds only a little ink: you draw a few lines, the
            line pales and starts to scratch, and you dip the nib again.{' '}
            <strong>Dip ink</strong> brings that to the ink nibs. It is off by
            default, and while it is off every brush has endless ink as before.
          </p>
          <ul>
            <li>
              <strong>Which brushes:</strong> every brush in the Ink category
              (Ink, Studio Pen, Fineliner, Dynamic Liner, Gel Pen, Lettering
              Pen, Sumi-e
              Brush, Brush Pen, Dry Ink, Crowquill, Comic Inker, Chisel Inker) and the
              manga dip pens (G-pen, Maru Pen, Kabura Pen, School Pen). Other
              brushes never run out, even with the mode on.
            </li>
            <li>
              <strong>Turn it on:</strong> with one of those brushes, open
              Brush settings and switch on <strong>Dip ink</strong> under
              Stroke. The switch shows only for those brushes. It is one
              setting for all of them, kept on this device, and the nib starts
              full when you turn it on.
            </li>
            <li>
              <strong>Ink per dip</strong> (1 to 20, default 2.5): how much
              one dip holds, counted in full-width strokes about 1000 px long
              on the drawing. Pressing harder widens the nib and uses ink
              faster; a light hairline uses far less, so fine hatching lasts
              many strokes.
            </li>
            <li>
              <strong>Running dry:</strong> the line stays full strength until
              less than 40% of the ink is left, then pales. Under 15% it breaks
              up into a narrower, broken dry scratch. It never stops
              completely: an empty nib still leaves a faint trace.
            </li>
            <li>
              <strong>Dip the pen</strong> any of three ways: press the{' '}
              <strong>ink bottle</strong> in the toolbar (its ink level is the
              gauge, and it shows the percentage left), press{' '}
              <kbd>Q</kbd> (for quill; change it in Settings ▸
              Keyboard shortcuts), or touch the <strong>ink well</strong> on
              the canvas.
            </li>
            <li>
              <strong>The ink well:</strong> switch on{' '}
              <strong>Ink well on canvas</strong> under Dip ink. A round ink
              bottle appears over the canvas; touch it with the pen (or tap it)
              to dip, and drag it to move it out of your way. It remembers
              where you put it, and touching it never paints. On a phone the
              toolbar has no room for the bottle, so the ink well is always
              shown there while dip ink is on.
            </li>
            <li>
              <strong>What it affects:</strong> strokes on paint layers only.
              The eraser and lines on a vector layer keep endless ink, so a
              vector path never redraws differently. Undo takes the stroke
              back but not its ink, as with a real pen; a stroke cancelled by
              a two-finger gesture gives its ink back.
            </li>
            <li>
              <strong>Nothing is saved:</strong> the ink level is for this
              session only (reopening the app starts with a full nib), and dip
              ink is never written into a drawing or a brush file.
            </li>
          </ul>

          <h3>Drawing sounds</h3>
          <p>
            Brushes whose real tool makes a sound can play it while you draw:
            the scratch of a pencil on rough paper, the drag of charcoal, the
            fine tick of a metal nib. It follows your hand as you move and
            never repeats. The pencils play a real recording of a pencil on
            paper, cut into short slices that are mixed live from your speed
            and pressure; the other tools are made live in code. It is off by
            default.
          </p>
          <ul>
            <li>
              <strong>Turn it on:</strong> Settings ▸ Brush ▸{' '}
              <strong>Drawing sounds</strong> ▸ Play sounds. A{' '}
              <strong>Sound volume</strong> slider appears under it (default
              60%). Both are kept on this device, for every drawing.
            </li>
            <li>
              <strong>Which brushes:</strong> the pencils (Pencil, Graphite, 6B
              Pencil, Mechanical Pencil, Colored Pencil) scratch like graphite
              on paper, from a recording of a real pencil (by Sahand11 on
              Freesound, in the public domain). It loads the first time a
              pencil plays, about 300 KB, and then works offline too; until it
              has loaded, the first stroke uses a made-up scratch. Charcoal and the chalks and pastels (Chalk,
              Charcoal, Soft Pastel, Pastel C, Compressed Charcoal, Charcoal
              Rock Soft, Oil Pastel) give a coarser, deeper drag. The ink pens
              and nibs (Ink, Studio Pen, Fineliner, Dynamic Liner, Gel Pen, Lettering
              Pen, Dry
              Ink, Crowquill, Comic Inker, Chisel Inker and the manga G-pen,
              Maru, Kabura, School pen and Millipen) give short, thin, high
              ticks. Marker, Chisel Marker and Twist Calligraphy squeak like
              felt, and the airbrushes hiss. Every other brush is silent:
              digital brushes such as Hard Round, paint, watercolour, effects
              and fills.
            </li>
            <li>
              <strong>It follows your stroke:</strong> drawing faster makes the
              sound louder and denser, a slow line gives separate catches on
              the paper, and pressing harder makes it louder. Hold the pen
              still and it goes quiet (the airbrush keeps hissing while you
              hold it); lift the pen and it stops.
            </li>
            <li>
              <strong>With Dip ink:</strong> a nib that is running dry
              scratches louder and harsher, the way a dry metal nib does.
            </li>
            <li>
              <strong>What it covers:</strong> Brush strokes on a paint layer.
              The eraser, smudge and other tools make no sound, and a stroke
              that snaps to a QuickShape goes quiet as it snaps.
            </li>
            <li>
              <strong>No sound?</strong> A browser plays sound only after you
              first touch the page, which drawing does. On an iPad or iPhone,
              turn off silent mode: Safari mutes this kind of sound while the
              device is set to silent. Headphones bring out the paper
              texture best.
            </li>
          </ul>

          <h3>Wet mixing (Mixer Brush) &amp; pigment</h3>
          <p>
            Turns the brush into wet paint that smears and blends with what’s
            already on the canvas, like an oil/acrylic mixer.
          </p>
          <PropTable
            rows={[
              { k: 'Wet', v: 'Dilution: how much of the colour already on the canvas the brush drags along (0 = dry, no pickup). It does not set how opaque the mark is — Load and Opacity do that. Turning Wet up used to thin the mark as a side effect, which made a fully loaded brush paint a ghost.' },
              { k: 'Load', v: 'How much paint is on the brush. This is what drives the mark’s opacity and contrast, and it depletes along the stroke — run it out and you are left with a pure smear.' },
              { k: 'Mix', v: 'Canvas-pickup vs reservoir ratio (0 = your brush color, 100 = all picked-up canvas color). At 100 the brush carries no paint of its own, so Load has nothing to lay down.' },
              { k: 'Pigment', v: 'Subtractive (Kubelka–Munk) mixing on wet brushes: yellow over blue makes green like real paint, not RGB averaging. Which pigment model a drawing mixes with is set in Document properties ▸ Pigment mixing (see below).' },
              { k: 'Blender', v: 'Turns the brush you already have into a blender — the same brush, blending instead of painting. It keeps its own tip texture (so the brush marks survive the blend, unlike the Smudge tool, which wipes them smooth), takes its colour from the canvas, and softens the impasto it crosses instead of piling more on. While it is on, Wet is labelled Oil (how much paint it drags, and how much impasto it levels) and Load is labelled Pigment (how much of your own colour still goes down — 20% is a thin glaze); Mix follows from Pigment, so it steps aside. Press harder for a stronger blend. Ready-made: the Oil Blender preset in Paint.' },
            ]}
          />

          <h3>Oil &amp; Pigment — mixing your own paint</h3>
          <p>
            On a <strong>body-paint brush</strong> (one that builds impasto —
            Thick Paint, RGBA Oil, Impasto, Oil Paint, Oil Blender) the same two
            sliders are labelled <strong>Oil</strong> and{' '}
            <strong>Pigment</strong>, and they behave like the real thing whether
            or not the Blender is on. They are properties of the{' '}
            <em>paint</em>, not settings of the mixer.
          </p>
          <PropTable
            rows={[
              { k: 'Pigment', v: 'How much colour is suspended in the medium. It drives the opacity of the mark AND how much impasto it stands up: thin it down and you get a transparent glaze that leaves no ridge for the light to catch; at 100% you get full body colour standing off the canvas. A low-Pigment pass is a real glaze — it will not build past its own limit inside one stroke, but repeated passes stack, exactly like thin oil.' },
              { k: 'Oil', v: 'How much vehicle is in the paint. It is how much of the canvas colour the brush drags along, and — with the Blender on — how much of the impasto it knocks down as it passes. An oily blender is fluid and levels the ridges it crosses; a lean one drags the paint while leaving the texture standing.' },
            ]}
          />
          <p>
            The document paper’s tooth follows the paint: it only bites a{' '}
            <em>surface it can still reach</em>. Thick paint fills the weave as
            you lay it, so a loaded daub goes down solid while the thin, dragged
            edge of the same stroke still breaks up on the tooth — which is why a
            low-Pigment glaze shows the paper through it and a full-Pigment one
            does not.
          </p>

          <p>
            A wet brush keeps your pressure dynamics — a brush pen still tapers
            with pressure when you wet it. But it paints through the mixer rather
            than stamping a tip, so Grain, Dual brush and the document paper have
            nothing to act on and are greyed out while Wet is above 0. Set Wet to
            0 to get them back. (The tip texture is the exception: turn Blend on
            and the mixer shapes its dab with the brush's own tip.)
          </p>

          <h3>Grain (texture)</h3>
          <PropTable
            rows={[
              { k: 'Pattern', v: 'The paper/canvas/grain/halftone texture multiplied into the mark (or none) — gives the brush its tooth. Pencil Tooth (Pencil’s own) has Paper’s fine pores on a tile four times larger, so a big pencil does not show the same patch side by side.' },
              { k: 'Scale', v: 'Texture tile size in doc px: small = fine tooth, large = coarse grain.' },
              { k: 'Amount', v: 'How strongly the texture shows through (0 = smooth, 100 = full tooth).' },
              { k: 'Fill', v: 'How much of each pass still reaches the texture’s valleys. Low (12, the default for most grainy brushes) keeps the paper white in its pores for many passes; higher fills them sooner. Pencil is set to 35, so two or three passes work the graphite into the tooth. Brushes and Brush paths saved before Fill existed keep the look they had.' },
              { k: 'Move', v: 'How far the texture travels with the brush: 0 = fixed to the canvas like a paper tooth, 100 = the texture rolls along with the stroke.' },
              { k: 'Random per stroke', v: 'Off, the tile stays in the same place on the canvas every stroke — a paper tooth that builds up where you go over it. On, it is shifted and turned at random for each stroke, so overlapping strokes stop lining up the texture’s repeat. For a bigger, less repetitive texture raise Scale; to turn the tip itself at random, use Angle jitter.' },
            ]}
          />

          <p class="docs__note">
            Under the hood, dynamics map sensors (pressure, speed, tilt, drawing
            angle, distance, fade, random) through editable curves onto
            size/flow/rotation/scatter — the foundation behind every slider above.
            The brush editor has a lot of controls, so there's a{' '}
            <strong>search box</strong> at the top — type “grain”, “tilt”,
            “velocity”… to filter the panel down to the matching sections.
          </p>
          <p>
            <strong>Fold the sections you are not using.</strong> Each heading
            in Brush settings (General, Stroke, Shape, Pressure curves,
            Jitter, Wet, Grain, Dual brush) is a button: click or tap it and
            that section closes to its heading, and again to open it. The
            sections fold one by one, so you can keep, say, only General and
            Jitter open and reach both without scrolling; with all of them
            folded the whole list fits in the panel. The folds are remembered
            on this device, for every brush. A search opens any folded section
            that matches, and the folds come back when you clear the search
            box.
          </p>
          <p>
            <strong>The panel follows its width.</strong> Drag a floating
            Brush settings panel as narrow as 240 px and every slider keeps
            its number beside it; the slider itself gets shorter. The Tip,
            Grain and Dual brush pickers show as many columns as fit: two at
            the narrowest, three at the usual width, more in a wide panel. A
            texture you imported keeps its file name, and a long one wraps
            inside its cell, so names that differ only at the end (“tile01”,
            “tile02”) stay readable. Textures from a Photoshop brush file now
            take their plain name (“Bubbles”) when imported; one imported
            before this version keeps the name it got.
          </p>

          <h3>Lettering speech bubbles by hand</h3>
          <p>
            To write the words yourself, draw the bubble with the Ellipse shape
            (or any pen), then write on a layer above it with the{' '}
            <strong>Lettering Pen</strong> in the Ink category. It gives an even
            line with clean ends, however short the stroke. (For typed words,
            use the Text tool and its Balloon row.)
          </p>
          <ul>
            <li>
              <strong>Size:</strong> the pen starts at 6 px, which suits
              capitals about 45 px tall (a common size on a 300 DPI page).
              Raise it for shouting, lower it for whispers.
            </li>
            <li>
              <strong>Level lines:</strong> pull two straight guides from the
              rulers, one for the tops of the letters and one for their feet.
            </li>
            <li>
              <strong>Also good:</strong> Gel Pen, Ink and Dynamic Liner, whose
              line follows your pressure more, and Fineliner once you raise its
              size to about 6 px.
            </li>
            <li>
              <strong>Turn Taper off for even letters:</strong> Comic Inker,
              Chisel Inker, Crowquill, G-pen, Maru Pen, Kabura Pen and School
              Pen draw every stroke to a point. Since v0.276.4 a short stroke
              is a small pointed mark (before, it nearly vanished), which suits
              a brush-lettering look. For strokes of an even width, set both
              Taper sliders to 0.
            </li>
            <li>
              <strong>Turn the Stabilizer off first:</strong> Millipen and
              Studio Pen straighten small curves such as O, U and S. Studio Pen
              has Taper as well.
            </li>
          </ul>

          <h3>Choosing a brush for the job</h3>
          <PropTable
            rows={[
              { k: 'Silhouettes / solid blocking-in', v: 'Ink — fully opaque (Opacity 100, Flow 100, hard edge) with Size·P at 100%, so the width is driven entirely by pressure while the fill stays solid black. Sumi-e Brush is the expressive alternative (bigger, tilt + taper), though its light touches read lighter as well as thinner. For instant shapes, turn on Fill mode (press F) and draw a closed loop to fill its silhouette with flat colour.' },
              { k: 'Knife-edge blending', v: 'Palette Knife — a hard square tip that rakes along the stroke direction and smears existing paint with almost no deposit of its own (the “blender knife”).' },
              { k: 'Soft smear / edge softening', v: 'Blender (soft round, pure smear) pushes colour around; Fan Blender (bristle fan) feathers and softens edges. Both pick up the canvas rather than laying new paint.' },
              { k: 'Thick oil / impasto daubs', v: 'Thick Paint and RGBA Oil use colour (RGBA) tips — each dab is a loaded flat-brush daub with paint value + hue-break, Krita’s RGBA thick-paint feel. Both paint in your picked colour, keeping the daub’s streaks of light and dark; RGBA Oil has the chunkier daub and deeper ridges. The Tip colour toggle (shown for these brushes) switches to the tip’s own baked oil colours: On = the tip’s baked colours, Off (the default) = your picked colour. Tip hue / sat / bright recolour the baked paint, so you can take the same daub into any colour family.' },
            ]}
          />
        </section>

        <section id="color">
          <h2>Color</h2>
          <Shot src="color-picker.png" alt="Color picker" caption="Square / wheel / triangle / sliders color picker (draggable)." />
          <p>
            The current color is what the brush, fill, gradient and text paint
            with. Open the picker from the swatch in the tool options row; it floats and can be
            dragged out of the way (it then stays open while you paint). Several
            ways to choose, all editing the same color:
          </p>
          <h3>Foreground &amp; background</h3>
          <p>
            The tool options row shows two swatches, Photoshop-style: the{' '}
            <strong>foreground</strong> in front — the colour you actually paint
            with — and a <strong>background</strong> parked behind it. The
            background never paints; it is a place to keep the second colour you
            keep coming back to, so flipping between (say) a skin tone and its
            shadow is one keystroke instead of a trip to the picker.
          </p>
          <PropTable
            rows={[
              { k: 'Swap (X)', v: 'Exchange the two colours. Clicking the background swatch does the same thing — that is how it comes to the front where the picker can edit it.' },
              { k: 'Reset (D)', v: 'Back to the default pair: black foreground, white background. The mini black-and-white square next to the swatches is the same action.' },
              { k: 'Which one the picker edits', v: 'Always the foreground. Swap first if you want to change the background.' },
              { k: 'Where the background is used', v: 'Ctrl/\u2318+Backspace fills with it, the Gradient tool\u2019s "Foreground \u2192 Background" preset and any stop set to Bg ramp to it, and the canvas-resize "New area" picker can fill a grown canvas with it. Everywhere else, the foreground is the colour that paints.' },
              { k: 'Fill with a colour', v: 'Alt+Backspace fills with the foreground, Ctrl/\u2318+Backspace with the background (Photoshop\u2019s Edit \u25b8 Fill shortcuts). With a selection they fill inside it; without one they flood the whole layer. Full opacity, one undo step, and they respect Alpha lock \u2014 so a locked-alpha layer recolours its existing pixels instead of filling the empty space around them.' },
            ]}
          />
          <PropTable
            rows={[
              { k: 'Square + hue', v: 'Hue on the strip, then drag inside the square for saturation (left→right) and brightness (top→bottom).' },
              { k: 'Wheel', v: 'Hue around the ring, saturation/value inside — handy for complementary/analogous hues.' },
              { k: 'Triangle', v: 'Hue ring + inscribed value/saturation triangle (classic painter’s picker).' },
              { k: 'H / S / V sliders', v: 'Type or drag exact Hue, Saturation, Value (and a hex value) for precise, repeatable colors.' },
              { k: 'Harmony', v: 'The hue ring with companion dots for the chosen relationship — complementary, split-complementary, analogous, triadic or tetradic. Tap a companion swatch to paint with it; + saves the whole scheme into the active palette.' },
              { k: 'Mix (intermediate colours)', v: 'A grid that blends between 2 and 6 colours, like Clip Studio Paint’s Intermediate Color palette (which always uses four). Colours sets how many: 2 is a ramp from left to right, 3 adds one below the middle, 4 is the four corners, 5 adds one at the top middle, 6 one at the bottom middle too. The grid ramps along the top and bottom edges through every colour and blends between them, and each colour you set shows exactly in a cell. Tap a colour above or below the grid to set it to your current colour, then tap any cell to paint with it. Rows and Cols set the grid size (up to 15 × 15); one row is a ramp along the top, the quickest way to find the steps from a shadow to a highlight. Perceptual mixing (the default) keeps the steps even in lightness and the blends clean; RGB mixes the way Clip Studio does, with darker, greyer midpoints; Pigment mixes the colours like real paint, the same spectral model the wet brushes use, so blue and yellow make a green, black and yellow an olive, and red and white a warm pink. + saves the whole grid as a new palette. The colours, count and size are remembered, including colours you have switched off.' },
              { k: 'Recent', v: 'Colors you’ve just used, kept so you can jump back without re-mixing.' },
              { k: 'Eyedropper', v: 'Sample a colour on the canvas: the Eyedropper tool (toolbar pipette / I) drags to sample with no modifier, or Alt+drag (mouse/pen) / touch-and-hold (finger) from any tool. A split-circle loupe shows old/new, and the picked colour joins Recents on release.' },
            ]}
          />
          <h3>Palettes</h3>
          <p>
            Swatches live in <strong>named palettes</strong> (Procreate-style):
            keep one palette per project or per artwork. The picker stays
            lightweight — a dropdown to switch palettes and the swatch grid —
            while the <strong>Palettes panel</strong> (the ⚙ Manage button, or
            dock it beside Layers) holds everything else. The <strong>+</strong>{' '}
            next to the hex field saves the current colour into the active
            palette; everything persists in the browser across sessions.
          </p>
          <PropTable
            rows={[
              { k: 'In the picker', v: 'Switch palettes with the dropdown; tap a swatch to paint with it, drag to reorder, hover for ✕ to remove.' },
              { k: 'Palettes panel', v: 'One card per palette (tap to activate, preview strip, colour count) with rename, duplicate, export and delete; a roomy grid for the active palette below. Drag its title bar to float or dock it.' },
              { k: 'Import', v: 'Panel header → Import — opens Procreate .swatches, Photoshop .aco, Adobe .ase and GIMP .gpl files; each palette in the file arrives as its own named palette.' },
              { k: 'Export', v: 'On each card → writes that palette as a Procreate-compatible .swatches file (first 30 colours).' },
              { k: 'From image', v: 'Panel header → New from image — extracts up to 30 representative colours from a photo (median-cut) into a new palette named after the file.' },
            ]}
          />
        </section>

        <section id="multi-docs">
          <h2>Working on several drawings</h2>
          <p>
            The strip above the canvas lists everything you have open. Click a
            tab to switch, ✕ to close, + to go back to the gallery. On a tablet
            the strip becomes a switcher button, because a row of tabs is the
            wrong shape next to a toolbar. If you would rather not have it,
            <strong>Settings → Documents → Open documents in tabs</strong> turns
            it off.
          </p>
          <PropTable
            rows={[
              { k: 'Only one is loaded', v: 'The drawing you are looking at is the only one in memory — which is why keeping several open costs nothing. Switching reloads, and takes about half a second.' },
              { k: 'What comes back', v: 'Zoom, rotation and pan, the active tool, brush and colour, and the active layer are all saved per drawing, so a switch lands you where you left off.' },
              { k: 'What does not', v: 'The undo history of the drawing you leave. Finish an edit before switching if you might want to take it back.' },
              { k: 'Most tabs at once', v: 'Six by default (2–12 in Settings). Opening one past the cap closes whichever you looked at longest ago, saving it first.' },
              { k: 'Between drawings', v: 'Copy (Ctrl/⌘+C) in one, switch, paste (Ctrl/⌘+V) in another — it arrives as a new layer. A copy bigger than the drawing you paste into is cropped to fit. To take a whole layer or folder across with its settings, use the layer menu’s Copy layer / Copy group instead.' },
              { k: 'Saving on the way out', v: 'Switching saves the drawing you are leaving before the next one loads, wet paint included (it is dried first), so work from the last couple of seconds is kept. The spinner on the tab you picked stays until that save is written; the canvas ignores drawing meanwhile. If that save fails (for example, browser storage is full), you stay on the drawing with your changes, and it saves again as soon as it can.' },
              { k: 'Switching', v: 'Ctrl+Alt+← / → cycle the open drawings; both are rebindable in Settings → Shortcuts.' },
            ]}
          />
        </section>

        <section id="layers">
          <h2>Layers</h2>
          <Shot src="layer-panel.png" alt="Layers panel" caption="The layer stack." />
          <p>
            Layers stack bottom-to-top; each is composited onto the ones below via
            its <em>opacity</em> and <em>blend mode</em>. Keeping line art, color
            and shading on separate layers lets you change one without disturbing
            the others. Open a layer’s <strong>⋯ menu</strong> (or right-click /
            long-press a row) for all its actions; swipe a row for quick actions.
          </p>
          <PropTable
            rows={[
              { k: 'Vector layers', v: 'The curve button beside + in the Layers panel (or Layer ▸ New vector layer, or the command palette) adds an empty vector layer: a layer of editable shapes rather than pixels, as a text layer is a layer of editable text. The Pen and the Shape tool draw on it; brushes, the eraser and fills do not. A shape on it keeps its anchors, stroke and fill, so it can be reshaped and stays sharp. Deleting its last shape leaves it an empty vector layer, ready for more; ⋯ ▸ Convert to paint layer turns it into ordinary pixels. There is no separate vector mode: the tools work this way whenever a vector layer is selected, in either workspace.' },
              { k: 'Opacity', v: 'How strongly the whole layer shows over those below (0–100%) — fade a layer back without altering its pixels.' },
              { k: 'Visibility / Lock', v: 'The eye hides a layer from the composite (and export); the lock blocks any pixel edits.' },
              { k: 'Alpha lock', v: 'Paint only recolours the layer’s existing pixels — its silhouette/transparency never changes (great for shading inside a shape). The brush’s blend mode still applies, so you can glaze with Multiply or Color Dodge strictly inside the silhouette; smudge and blender brushes stay inside it too.' },
              { k: 'Inherit alpha', v: 'Clip the layer to the composited alpha of everything below it in its container (a whole-stack clipping mask).' },
              { k: 'Groups', v: 'Bundle layers under one folder with its own opacity/blend, applied to the group as a whole. Select several rows (below) and hit Group, or use ⋯ ▸ Group on a single row. The chevron at the left of a group row collapses it — see below.' },
              { k: 'Groups inside groups', v: 'Groups nest, as deep as the work needs: ⋯ ▸ Group on a group row wraps it in a new group, and dragging one group onto another drops it inside. A character folder holding a Head folder holding Line art / Flats / Shading is the point — the whole branch moves, hides, and takes an opacity as one thing. The one move that is refused is dropping a group into itself or into something already inside it, which would take that branch out of the drawing.' },
              { k: 'Duplicate a group', v: '⋯ ▸ Duplicate group (or a left swipe on the row) copies the folder whole — every layer, mask, nested group, blend mode and colour label inside it — as one undo step. Only the folder itself is renamed “copy”; the layers inside keep their names, so a duplicated arm is still Line art / Flats / Shading.' },
              { k: 'Collapse a group', v: 'The ▸ / ⌄ chevron at the left of a group row folds its contents away, so a stack of eighty layers can be read as a handful of folders. A collapsed group stays collapsed when you reopen the drawing (it is saved with the document), and folding is not an undo step — Ctrl/⌘+Z steps back through your painting, never through your folders. Searching or filtering opens folded groups for as long as the filter is on, so a match is never hidden behind a twirl.' },
              { k: 'Colour labels', v: 'Right-click any row (or its ⋯ menu) and pick one of seven colours from the swatch strip at the top: the row gets a coloured bar down its leading edge. Groups take a label as well as layers, ⊘ clears it, and the strip stays open so a mis-pick is one more click rather than a re-open. With several rows multi-selected, the same swatches in the multi-select bar colour the whole set in one undo step — labelling every face in an expression sheet is one action. Labels are saved with the document and are purely organisational: they never touch a pixel or affect export.' },
              { k: 'Search & filter', v: 'The magnifier in the panel header opens a search box: type to narrow the list by layer name. The funnel beside it filters by kind (paint, text, vector path, adjustment, group, has-a-mask) and by attribute (locked, hidden, clipped, alpha-locked, masked, blend ≠ Normal, selected). Kinds and attributes are OR-ed within each list and AND-ed across them, so "text or adjustment, locked" is one filter. A group comes through whenever it matches or any layer inside it does. Reordering is off while a filter is on — a drop position means nothing when the row above isn\'t the layer above.' },
              { k: 'Select several layers', v: 'Ctrl/⌘-click a row to add or remove it, Shift-click to take everything between — or swipe a row right on touch. The bar above the list then acts on the whole set: Group, Merge, Duplicate, Lock, Hide, Colour, Delete. Merge takes any selected paint layers, next to each other or not: the lower ones are gathered under the topmost and merged into it there, and layers in between keep their place. Dragging any selected row’s grip reorders them all together, and each action is a single undo step. The Move tool works on the whole set too: pick several layers, press V, and they move, scale, rotate, flip, distort or warp as one — each layer stays its own layer, nothing is flattened. Hidden and locked layers sit it out; selecting a group transforms what is inside it, and so does a group that is just the active layer (tapped, or just made with Group).' },
              { k: 'Actions', v: 'Add, duplicate, merge down, clear, delete, reorder (drag the grip), rename (double-click), and “Select pixels” (selection from the layer’s opaque pixels). Most of these also work on several layers at once.' },
              { k: 'Merge down', v: 'Merges the layer into the one below, as it looks. Two vector layers merge into one vector layer: the upper layer’s shapes go on top of the lower layer’s, groups and clipping masks included, and every shape stays editable. That needs both layers plain — visible, 100% opacity, Normal, not clipped, no mask, Blend If, style or smart filter; otherwise, and whenever a text or paint layer is involved, the result is pixels, and a notice says which layer was rasterized. Undo brings both layers back.' },
              { k: 'Select pixels, combined', v: 'Ctrl/⌘-click a layer’s thumbnail selects it by its opacity — a solid pixel fully, a 30% brush edge 30% (a soft selection, as in Photoshop and Krita), so a copy or a fill keeps the soft edge instead of growing a hard halo. Hold Shift to add them to the selection, Alt to subtract them, Shift+Alt to keep only the overlap — Photoshop’s own modifiers, and the quickest way to refine a selection against artwork you have already painted. With a selection live, the same four sit in the layer’s right-click menu as Add / Subtract / Intersect, which is how you reach them on a tablet with no keyboard.' },
              { k: 'Merge visible', v: 'Combine all visible layers into a new “Merged” layer on top, leaving the originals intact (Photoshop “Stamp Visible”). The panel header’s ⋯ menu → Merge visible, or Ctrl/⌘+Shift+Alt+E.' },
              { k: 'Flatten image', v: 'Collapse the whole document into one layer, discarding the rest (hidden layers included). In any layer’s ⋯ menu. One undo step.' },
            ]}
          />
          <h3>Blend modes &amp; what they do</h3>
          <p>
            A blend mode changes how the layer’s colors combine with the layers
            beneath — the heart of shading and lighting effects. Open{' '}
            <em>Blend</em> at the foot of the Layers panel and point at a mode
            (mouse or pen) to see it on the artwork; ↑ / ↓ do the same from the
            keyboard. Click to apply it, as one undo step. Moving off the list or
            pressing Esc puts the original back. On touch, tap to pick.
          </p>
          <PropTable
            rows={[
              { k: 'Normal', v: 'Plain stacking — the layer covers what’s below (subject to opacity). Dissolve is Normal with its transparency turned into a random speckle.' },
              { k: 'Darken group', v: 'multiply, darken, color-burn, linear-burn, darker color — only darken. Multiply is the go-to for shadows, glazes and ink (white disappears). Darker Color picks whichever whole colour is darker.' },
              { k: 'Lighten group', v: 'screen, lighten, color-dodge, add, lighter color — only lighten. Screen/Add are for glows, highlights, fire (black disappears).' },
              { k: 'Contrast group', v: 'overlay, soft-light, hard-light, vivid light, linear light, pin light, hard mix — darken darks and lighten lights for contrast/pop. Hard Mix posterises to pure primaries.' },
              { k: 'Comparative', v: 'difference, exclusion, subtract, divide — invert/compare colors for high-contrast or alignment-checking effects.' },
              { k: 'Pass Through (groups)', v: 'The group’s layers blend with everything below as if they weren’t in a group, instead of being merged into one picture first — Photoshop’s and Procreate’s default for groups, and ours: a new group starts as Pass Through, so putting layers in a group never changes their colours. Set it to Normal to make the group one picture first. A group with a layer style, a panel frame or layers clipped to it still works as one picture.' },
              { k: 'Component', v: 'hue, saturation, color, luminosity — borrow one attribute. “Color” recolors art below while keeping its shading.' },
            ]}
          />
        </section>

        <section id="align">
          <h2>Transform &amp; align</h2>
          <p>
            Type an exact position, size or angle, and line several layers up
            with each other or with the page. Open it from{' '}
            <em>View ▸ Transform &amp; align</em>; it docks and tears off like
            any other panel.
          </p>
          <h3>Transform: exact numbers</h3>
          <p>
            For precise design work that is hard to hit with a pen or mouse, the
            Transform section types numbers straight into the Move tool’s box.
            Clicking a field arms the Move tool, so the box appears around the
            layer (or the selected pixels). Typing changes it the same way a
            handle drag does. <strong>Enter</strong> in a field sets that value;
            the box stays pending until you press <strong>✓ / Enter</strong> on
            the canvas, or cancel with <strong>✕ / Esc</strong>. Dragging the
            handles updates the numbers as you go.
          </p>
          <PropTable
            rows={[
              { k: 'X · Y', v: 'Where the box sits, in pixels: by default its top-left corner on the canvas. On a rotated box it is the top-left of the area the box covers.' },
              { k: 'Reference point (3×3 grid)', v: 'Which point X and Y measure: a corner, the middle of an edge, or the centre. Changing W or H keeps that point where it is, so the centre grows the box evenly on every side and the bottom-right grows it up and to the left. One choice, shared with the Pro workspace’s options bar, and remembered.' },
              { k: 'W · H', v: 'Its size in pixels — the layer’s own width and height, before rotation. Changing either keeps the reference point where it is.' },
              { k: 'Arithmetic', v: 'Every field takes a sum: type *2 to double, /3 for a third, 50% for half, 120+16 or (4+1)*8, then Enter. % and a leading * or / work on the current value.' },
              { k: 'Link', v: 'The chain button between them keeps the aspect ratio: change W and H follows, and the other way round. It is the same switch as the Move tool’s Uniform button, so the side handles honour it too.' },
              { k: 'Angle (∠)', v: 'Rotation in degrees, about the box centre — the same turn as the rotate handle.' },
              { k: 'Text and paths', v: 'Stay editable through a uniform resize or a turn, like a drag. A stretch (W and H changed separately) bakes text to pixels.' },
              { k: 'Distort / Warp', v: 'Have no such numbers; the fields grey out until you apply them.' },
            ]}
          />
          <p>
            In the <strong>Pro workspace</strong> the same reference grid and X ·
            Y · W · H · ∠ fields also sit in the options bar whenever the Move
            tool is active, so the panel does not need to be open.
          </p>
          <h3>Align &amp; distribute</h3>
          <p>
            It acts on the layers you have <strong>multi-selected</strong> in the
            Layers panel (swipe rows right on a touch screen, or Ctrl/⌘-click or
            Shift-click them), and on the <strong>current layer</strong> when none
            are — so tapping one layer and pressing <em>Centre horizontally</em>{' '}
            with <em>Align to: Canvas</em> centres it on the page. That is the
            same set the Move tool transforms, so “selected” means one thing
            throughout the app. Hidden and locked layers sit it out, and selecting a group means
            the layers inside it. Each layer is measured by{' '}
            <strong>its artwork</strong>, not by the canvas: the tight bounding
            box of its non-transparent pixels. Layers move by whole pixels only,
            so nothing is resampled, and however many move, it is{' '}
            <strong>one undo step</strong>.
          </p>
          <PropTable
            rows={[
              { k: 'Align', v: 'Six buttons: left, centre, right — then top, middle, bottom. A horizontal alignment never moves anything vertically, and vice versa.' },
              { k: 'Distribute centres', v: 'Spaces the layers’ centres evenly, leaving the two outermost where they are. Needs three layers or more.' },
              { k: 'Even gaps', v: 'Equalises the space between neighbours instead. Identical to distribute when the layers are the same size, and the one you want when they are not — even centres leave a wide layer crowding its neighbours. Needs three layers or more.' },
              { k: 'Align to: Canvas', v: 'The page edges.' },
              { k: 'Align to: Selection', v: 'The live selection’s bounding box. With no selection made, it means the chosen layers themselves — so “centre these eight expression sketches on each other” is a single click, with no marquee to draw first.' },
              { k: 'Empty layers', v: 'Skipped. There is no artwork to align, and moving them would drag empty layers around behind your back.' },
            ]}
          />
          <p class="docs__note">
            Text and vector-path layers align like any other, and stay editable
            — the move goes through the same transform path the Move tool uses,
            so text is re-rendered at its new position rather than baked.
          </p>
        </section>

        <section id="masks">
          <h2>Masks &amp; clipping</h2>
          <p>
            Two non-destructive ways to control where a layer shows, without
            erasing its pixels:
          </p>
          <PropTable
            rows={[
              { k: 'Layer mask', v: 'A grayscale companion to the layer (⋯ → Add mask). White reveals, black hides. With the mask active, painting/erasing edits the mask (black to hide, white to reveal) — the layer’s own pixels stay intact.' },
              { k: 'Edit mask / Edit layer', v: 'Toggle whether your strokes target the mask or the colour. A masked layer shows two thumbnails, the layer’s content then its mask. Click either one to paint into it; the one you’re painting into has an accent frame. Ctrl/⌘-click the mask thumbnail to load it as a selection — soft, so grey areas come out partly selected — with the same Shift / Alt / Shift+Alt modifiers as the layer thumbnail. A disabled mask shows a red cross.' },
              { k: 'Density & Feather', v: 'In the Properties panel (View ▸ Properties) with a masked layer selected: Density weakens the mask (at 50% the hidden part shows at half strength), Feather softens its edges by a blur — neither changes the mask itself, so both can be undone or retuned any time. Photoshop files keep both.' },
              { k: 'Vector mask', v: 'Paths that hide everything outside them, kept as paths — crisp at any zoom and after any move, scale or rotate. Make one with the Pen: draw a path, then Create Vector Mask (right-click, or Path ▾); it masks the paint layer directly below. Properties ▸ Vector mask: Apply (keep the paths but stop hiding with them), Invert (show outside instead), Delete. A pixel mask and a vector mask can share a layer, and both apply. Photoshop files open with theirs live and save them back; one Photoshop marked “unlinked” stays put when the layer moves. To change the shape, edit the path and make the mask again.' },
              { k: 'Knockout', v: 'Properties ▸ Knockout punches the layer’s shape through the layers under it, as in Photoshop’s Blending Options: Shallow reveals what is under the layer’s group, Deep reveals the Background (the bottom layer when it is locked, as a Photoshop file’s is — otherwise transparency). At full Fill the layer covers its own hole, so lower the Fill in Layer Styles to see through it — cut-out text and windows are the classic uses. Photoshop files keep the setting both ways.' },
              { k: 'Blend If', v: 'Properties ▸ Blend If shows a layer only where tones allow, as in Photoshop’s Blending Options. This Layer: drag its black slider right to drop the layer’s darks, the white slider left to drop its lights. Underlying Layer: the same for what is under the layer — e.g. let a texture show only over the lights below. Alt-drag a slider (or tick Split) to pull its halves apart for a soft fade instead of a hard cut. Gray uses brightness; Red, Green and Blue each test one channel. Reset lets every tone through again.' },
              { k: 'Mask ops', v: 'Invert, Disable (keep but stop applying), Delete, Mask from selection (pack the current selection into the mask), and Selection from mask.' },
              { k: 'Clipping mask', v: 'Confines a layer to the opaque pixels of the one directly below — paint shading or colour “inside” existing artwork without spilling past its edges. Releases just as easily.' },
              { k: 'Clipping mask over a group', v: 'The layer below can be a GROUP, not just a single layer: put the layer directly above a group, turn on its Clipping mask, and it is confined to everything that group draws combined. That is how you glaze or shade a whole character built from a folder of parts without first merging it. (Photoshop cannot do this; Krita and Clip Studio can.) Hiding the group hides what is clipped to it.' },
            ]}
          />
          <p class="docs__note">
            Use a <strong>clipping mask</strong> to add shading on top of a base
            shape; use a <strong>layer mask</strong> to hide/reveal parts of a
            finished layer (e.g. fade an edge) you might want back later.
          </p>
        </section>

        <section id="adjustment-layers">
          <h2>Adjustment layers</h2>
          <p>
            A <strong>non-destructive filter</strong> that lives in the layer
            stack and re-colours <em>everything below it</em> at composite
            time — so you can tune the look forever without baking pixels
            (Photoshop adjustment layers / Krita filter layers).
          </p>
          <PropTable
            rows={[
              { k: 'Add', v: 'Layers panel ⋯ → Add adjustment layer… opens the kinds under the same categories as the Adjust menu (Color, Blur, Distort, Pixelate, Stylize…) — open a category, then pick one to drop an adjustment layer above the active layer.' },
              { k: 'Edit', v: 'Select the adjustment layer; its settings appear in the Properties panel (it opens when you add one; otherwise Edit settings… in the Layers panel footer, or double-click the layer\u2019s thumbnail). Drag to re-tune live (one undo step per drag).' },
              { k: 'Scope', v: 'By default it affects the whole stack below. Turn on its Clipping mask to scope the effect to just the layer beneath (and whatever else is clipped to it below the adjustment) — right out to its soft edges, and a blur or generator stays inside that layer.' },
              { k: 'Mask it', v: 'Add a mask to the adjustment layer and paint it to limit where the effect applies (e.g. brighten only a face).' },
              { k: 'Opacity', v: 'Acts as effect strength — dial the adjustment back without changing its parameters.' },
              { k: 'Bake', v: '“Merge down (bake)” applies the adjustment into the layer below and removes the adjustment layer.' },
            ]}
          />
          <h3>Colour a greyscale drawing with Gradient Map</h3>
          <p>
            Gradient Map looks at how light each pixel is and swaps it for the
            colour at that place on the gradient: the left end colours the
            darkest tones, the right end the lightest. Your shading becomes
            colour, so a figure shaded well in grey is most of the work done.
          </p>
          <ol>
            <li>
              <strong>Shade in grey first.</strong> Put the figure on its own
              layer with nothing behind it. Decide where the light comes from and
              keep the full range, from deep shadow to a small bright highlight:
              the map can only colour the tones that are there. If it looks flat,
              fix it with Levels or Curves before colouring.
            </li>
            <li>
              <strong>Add the map.</strong> With the figure’s layer active, Layers
              panel ⋯ ▸ Add adjustment layer… ▸ Color ▸ Gradient Map. Turn on its{' '}
              <em>Clipping mask</em>, so it colours the figure and not the
              background.
            </li>
            <li>
              <strong>Set the stops.</strong> In Properties, click the bar to add a
              stop, drag it into place, and use the <em>Stop</em> colour box under
              the bar to recolour the selected one (double-click a stop to delete
              it). For light skin, from dark to light: #1D0F1C at the left end,
              #5A2430 about a fifth along, #A8553F just before the middle, #DC9A72
              at two thirds, #F6D2AE near the end and #FFF6E6 at the right end.
              Place them by eye. Two things make it look real: never pure black in
              the shadows, and the strongest colour in the middle tones, where
              light turns to shadow. Darker skin wants deeper, redder middle stops
              with a cooler highlight.
            </li>
            <li>
              <strong>Give each material its own map.</strong> Hair, cloth and metal
              need different gradients. Put each on its own layer with its own
              clipped map, or paint the map’s mask so it covers one area. For metal,
              use hard jumps between dark and light stops; for cloth, a soft, narrow
              range.
            </li>
            <li>
              <strong>Break up the evenness.</strong> One map gives every area of the
              same grey the same colour, which looks like plastic. Clip a new layer
              set to <em>Color</em> at 20–45% and brush soft red into cheeks, nose,
              ears and knuckles, and a little blue or green near the jaw.
            </li>
            <li>
              <strong>Light it.</strong> Clip more layers above, each with a soft
              airbrush: <em>Multiply</em> with a muted violet for deeper shadows and
              where forms touch; <em>Soft Light</em> or <em>Overlay</em> with warm
              yellow on the side facing the light; <em>Screen</em> or <em>Add</em>{' '}
              with a cool blue for a thin rim of light on the far edge, and for small
              highlights. Warm light with cool shadows, or the reverse, reads as real.
            </li>
          </ol>
          <p>
            Everything stays editable: change a stop, or repaint the grey layer, and
            the colours follow. Lower the map’s opacity to let some of the grey back.
          </p>
          <p class="docs__note">
            Kinds available as adjustment layers: Brightness/Contrast, Hue/
            Saturation, Black &amp; White, Color Balance, Exposure, Vibrance, Photo
            Filter, Channel Mixer, Selective Color, Color Lookup, Levels, Curves, Gradient
            Map, Posterize, Threshold, Invert, Replace Color, Selective Color+,
            Gaussian/Motion/Radial Blur, Tilt-Shift, Iris Blur, Field Blur, Spin Blur,
            Light Rays, Sharpen, Noise, Twirl, Pinch/Bulge,
            Ripple, Polar Coordinates, Mosaic, Crystallize, Halftone,
            Screentone, Emboss, Oil Paint, Wind, Chromatic Aberration, Bloom,
            Glitch. The generators (Lens Flare, Clouds…) and Line Art make a new layer instead,
            so they are in the Adjust menu only. You can’t paint on an
            adjustment layer (only on its mask).
          </p>
        </section>

        <section id="fill-layers">
          <h2>Fill layers</h2>
          <p>
            A layer that <strong>is</strong> a picture rather than a filter, and
            stays editable: Photoshop’s New Fill Layer. Three kinds, all from
            Layers panel ⋯ → New fill layer: <strong>Solid Color</strong> (one
            colour), <strong>Gradient</strong> (a gradient you can re-drag,
            re-colour or reshape long after you made it) and{' '}
            <strong>Pattern</strong> (a tile repeated across the canvas).
          </p>
          <PropTable
            rows={[
              { k: 'Solid Color', v: 'Starts in your foreground colour; Properties opens on it with a colour swatch and Use foreground colour. Double-click its thumbnail to get back there.' },
              { k: 'Pattern', v: 'Properties shows eight built-in patterns — Checker, Stripes, Dots, Grid, Brick, Crosshatch, Halftone, Canvas weave — drawn in two colours you choose (they start as your foreground and background). Import image… uses your own picture as the tile instead: it is scaled down to fit 512 px and kept inside the document, so the file carries it. Scale (10–1000%) and Angle turn and size the tiles; the round handle on the canvas is where the tiling starts — drag it to slide the pattern. An imported pattern takes a moment to appear after a document opens; merging, flattening or exporting waits until it has.' },
              { k: 'Make a gradient one', v: 'Gradient tool with the tool options row’s output set to Fill layer: drag on the canvas, and the drag becomes a Gradient fill layer above the active layer. Or Layers panel ⋯ → New fill layer: Gradient, which spans the canvas. Either way it starts from the Gradient tool’s current shape, stops and Reverse, and the colours are copied in: a fill layer keeps its colours, it does not follow the swatches later.' },
              { k: 'Selection', v: 'With a selection active, the new fill layer gets it as a mask (and the selection is used up), as in Photoshop.' },
              { k: 'Move its ends', v: 'Select the fill layer: its start and end show as handles on the canvas. Drag either one. With the Gradient tool active, a drag on empty canvas redraws the whole ramp. Each drag is one undo step.' },
              { k: 'Edit its colours', v: 'With the fill layer selected, the Colour panel’s Gradient section edits it: shape, stops, midpoints, opacity per stop, Reverse, presets. Double-click its thumbnail (or Edit gradient… in the Layers panel) to open the Colour panel on it. Fg / Bg on a stop copy the swatch colour once.' },
              { k: 'Opacity, blend, mask, clipping', v: 'All behave as for a paint layer: clipped, it only covers the pixels of the layer beneath, and its transparent stops show that layer through.' },
              { k: 'Bake', v: '“Merge down (bake)” paints it into the layer below.' },
              { k: 'PSD', v: 'Solid Color and Gradient fills go to Photoshop as live fill layers (with their pixels too, for apps that don’t draw fills) and come back live; a Pattern fill is written as pixels.' },
            ]}
          />
          <p class="docs__note">
            You can’t paint on a fill layer (only on its mask). Solid Color and
            Pattern are edited in the Properties panel; Gradient in the Colour
            panel.
          </p>
        </section>

        <section id="properties">
          <h2>Properties panel</h2>
          <p>
            The selected adjustment layer’s settings, in a panel of their own
            (Photoshop’s Properties panel). They used to sit at the bottom of the
            Layers panel, where a curve or a column of sliders pushed the layer
            list into a corner.
          </p>
          <PropTable
            rows={[
              { k: 'Open it', v: 'View menu → Properties; Edit settings… in the Layers panel footer; double-click an adjustment layer’s thumbnail. It also opens by itself when you add an adjustment layer.' },
              { k: 'Where it lives', v: 'Docked on the right, under Layers. Like every panel, drag its title to float it, dock it to either side, or drop it on another docked panel’s header to share a tab strip; fold it to its title with its chevron.' },
              { k: 'What it shows', v: 'The settings of whichever adjustment layer is selected — select another and it follows. For a vector layer it shows the selected shapes (below); for a paint or text layer, the layer’s own look. A Gradient fill layer’s colours and shape are edited in the Colour panel (its Edit gradient… button takes you there).' },
              { k: 'Editing', v: 'Changes show live; each slider drag, keyboard change or curve edit is one undo step.' },
            ]}
          />
          <h3>Shapes on a vector layer</h3>
          <p>
            On a vector layer the panel shows the shapes picked with Select Shape (V) first, then the layer's
            own settings below. Open it from the Properties button on the task bar under the selection (the
            sliders icon), or from View → Properties. Every change is one undo step, the same as the options
            bar and the canvas.
          </p>
          <PropTable
            rows={[
              { k: 'Transform', v: 'X and Y are the position of the reference point (the 3×3 grid: a corner, a side middle or the centre of the selection’s box); W and H its size. Type a value and press Enter: X / Y move the selection there, W / H resize it about the reference point, which stays put. Keep proportions makes a W change H by the same factor (and the other way round); it is the same setting as the Move tool’s. ∠ turns the selection by that many degrees, clockwise, about the reference point, then reads 0 again (shapes keep no angle of their own). Lengths are in the ruler units (View ▸ Units); type 10mm, 2in or 12pt for another, and arithmetic works: *2, 50%, 120+16. Transform Again (Ctrl+D) repeats the last typed change.' },
              { k: 'Opacity & blend', v: 'The whole shape’s opacity (slider, or type a percentage) and blend mode. Opacity fades fill, strokes, arrowheads and shadow together, so where the stroke covers the fill it is not darker (Appearance’s per-paint opacity fades each part on its own). The blend mode — Multiply, Screen, Overlay, Darken, Lighten, Color Dodge, Color Burn, Hard Light, Soft Light, Difference, Exclusion, Hue, Saturation, Color, Luminosity — mixes the shape with the shapes below it on the same layer; the layer’s own blend mode (Layers panel) mixes the whole layer with the layers below. Mixed when the selected shapes differ. SVG and PDF export keep both.' },
              { k: 'Fill', v: 'None, Solid, Linear or Radial gradient for every selected shape; Mixed when they differ. Recolour puts the current colours on them (stroke: foreground; fill: the Fill FG / BG swatch).' },
              { k: 'Stroke', v: 'The options bar’s stroke controls, wrapped to the panel: Brush or Plain, and for Plain the width, ends, corners, dashes and arrowheads, plus a Width profile. They show the first selected shape’s stroke and change every selected shape.' },
              { k: 'Corners', v: 'The radius of every corner of the selection, in pixels (0 = sharp); blank when they differ. The number after px is how many corners it acts on.' },
              { k: 'Connector · Symbol', v: 'Only when the selection holds one. Connector: the route (Straight, Elbow, Curved) and line jumps. Symbol: its name, Edit (opens the symbol for editing) and Break link.' },
              { k: 'Operations', v: 'Offset…, Outline stroke, Simplify…, Round corners…, Release clip, Release compound, Transform each…, Transform again, Recolour artwork… and Appearance…, plus Path ▾ for the whole Path menu (groups, clipping, compound paths, symbols, Select Same).' },
              { k: 'On a tablet', v: 'Fields, lists and buttons are finger-sized on a touch screen. Dock the panel on either side or float it, as any panel.' },
            ]}
          />
        </section>

        <section id="smart-filters">
          <h2>Smart filters</h2>
          <p>
            A filter you can change your mind about. Instead of baking a blur,
            noise or distortion into a layer’s pixels, keep it as a smart filter:
            it stays listed under the layer, where you can hide it, re-open its
            settings, reorder it or delete it at any time. The layer’s own
            pixels are never touched — hide every filter and the layer is exactly
            as you painted it. Photoshop does this with Smart Objects; here any
            paint, text or path layer can carry them.
          </p>
          <PropTable
            rows={[
              { k: 'Add one', v: 'Pick a filter from the Adjust menu as usual, set it up with the live preview, then press Smart Filter instead of Apply. Several can stack on one layer.' },
              { k: 'Edit', v: 'Click the filter’s name under the layer: its settings open again with a live preview. Apply keeps the change (one undo step), Cancel puts it back.' },
              { k: 'Hide / show', v: 'The eye beside each filter. Undoable.' },
              { k: 'Order', v: 'The list reads like Photoshop’s: the top filter runs last. The arrows move a filter up (later) or down (earlier) — a blur before noise is not the same as noise before a blur.' },
              { k: 'Delete', v: 'The ✕ beside the filter. The layer’s pixels come back unfiltered.' },
              { k: 'Painting on it', v: 'Allowed. While you draw, the stroke shows as painted; when it lands the filters run over it too, so a blurred layer stays blurred wherever you paint.' },
              { k: 'Bake', v: 'Layer ⋯ ▸ Bake smart filters makes the filtered look the layer’s real pixels and removes the list (on a text or path layer this also turns it into pixels). Merge down bakes automatically; a PSD export writes the filtered pixels.' },
              { k: 'What can be one', v: 'Every colour adjustment, blur, sharpen/noise, distort, pixelate and stylize filter. Not the Render generators (clouds, fog, lens flare…) or Line Art — they create new content on a layer of their own.' },
              { k: 'Saving', v: 'The list saves with the drawing and in .happypaint files.' },
            ]}
          />
        </section>

        <section id="layer-styles">
          <h2>Layer styles (Blending Options)</h2>
          <p>
            Photoshop’s layer effects: an outline, shadows, glows and colour
            overlays drawn from a layer’s own shape. They are settings, not
            pixels, so they follow the art: paint, erase, move or transform the
            layer and its stroke and shadow move with it, and you can change or
            remove them at any time. Any paint, text or path layer can have them.
          </p>
          <PropTable
            rows={[
              { k: 'Open', v: 'Layer ⋯ ▸ Blending options…, or click the fx badge on a styled layer. The list on the left switches effects on and off; click a name to see its settings. Every change shows on the canvas as you make it. OK keeps them (one undo step), Cancel or Esc puts the layer back.' },
              { k: 'Bevel & Emboss', v: 'Turns the edge into a lit slope: a highlight on the side facing the light, a shadow on the other. Style: Inner Bevel (the slope inside the shape), Outer Bevel (a ramp around it), Emboss (half each) or Pillow Emboss (pressed into the canvas). Depth is how steep it reads, Up / Down raises or sinks it, Size is how wide the slope is, Soften rounds it. Angle and Altitude place the light; Highlight and Shadow set each side’s colour and strength.' },
              { k: 'Contour', v: 'Under Bevel & Emboss in the list: the slope’s profile, picked from little curves (Linear, Half Round, Gaussian, Cone, Cone – Inverted, Ring, Rolling Slope). Ring gives a double ridge, Cone a sharp crest. Off, the slope is smoothly rounded.' },
              { k: 'Texture', v: 'Under Bevel & Emboss: presses a pattern (brick, weave, dots…) into the surface so it catches the same light. Scale and Depth size it; Invert pushes it out instead of in.' },
              { k: 'Stroke', v: 'An outline of any width and colour, Outside, Inside or Center on the edge.' },
              { k: 'Drop Shadow', v: 'The layer’s shape offset away from the light and softened. Angle is where the light comes from (120° = upper left, shadow down-right), Distance how far, Size how soft, Spread how much of the size stays solid.' },
              { k: 'Inner Shadow', v: 'The same, cast inside the shape from its edge. Choke is its Spread.' },
              { k: 'Outer / Inner Glow', v: 'A soft band of colour around the outside, or along the inside of the edge. Size is how far it reaches; Spread / Choke keeps more of it solid.' },
              { k: 'Satin', v: 'A silky sheen inside the shape: its softened outline shifted both ways along Angle by Distance, and lit where the two copies disagree. Size softens it, the Contour curves shape the bands, Invert swaps light and dark (on by default, as in Photoshop).' },
              { k: 'Color Overlay', v: 'Paints the whole shape one colour, keeping its soft edges and transparency.' },
              { k: 'Gradient Overlay', v: 'Paints the shape with a gradient: edit the stops on the bar, pick the style (Linear, Radial, Angle, Reflected, Diamond), angle and scale, or Reverse it. It spans the whole canvas.' },
              { k: 'Pattern Overlay', v: 'Fills the shape with one of the fill patterns (dots, brick, weave…) in two colours of your choice, at any scale. The pattern is fixed to the canvas, so it stays put when the layer moves.' },
              { k: 'Styles (presets)', v: 'The Styles page at the top of the list holds whole looks: click one to apply it (it replaces the layer’s style, as in Photoshop). Built in: Sticker, Ink Outline, Soft Shadow, Neon, Embossed and Gold. Type a name and press New Style to save the current style; your styles are kept for every drawing, and × deletes one. Import Photoshop styles (.asl)… brings a Photoshop style library in: each of its styles is added to yours, by name (patterns and pattern textures stay behind, as in PSD files).' },
              { k: 'More than one', v: 'Stroke, Drop Shadow, Inner Shadow, Color Overlay and Gradient Overlay have a + beside them: add up to four of each, e.g. a thin white stroke inside a thick dark one for a sticker outline, or two shadows at different distances. The first in the list is drawn on top; − removes an extra one.' },
              { k: 'Global Light', v: 'Shadows and Bevel & Emboss have Use Global Light (on for new ones, as in Photoshop): every effect that uses it shares one light, so turning the Angle (or a bevel’s Altitude) of one turns them all, on every layer, when you press OK, in one undo. Untick it to give an effect its own angle. New shadows start at the document’s light.' },
              { k: 'Blend', v: 'Every effect has its own blend mode, against the layers below (and, for the inside effects, the layer itself): a Multiply shadow darkens a coloured background instead of laying grey over it, a Screen glow brightens. Hue, Saturation, Color and Luminosity are there too, so a Color Overlay in Color mode recolours art and keeps its shading. New effects start with Photoshop’s choices: shadows and Satin Multiply, glows and the bevel’s highlight Screen, everything else Normal. Styles made before v0.196.3 keep Normal, so they look as they did.' },
              { k: 'Fill opacity', v: 'Under Blending Options. Fades the layer’s own pixels but not its effects: at 0% only the stroke, glow and shadow show, which turns line art into an outline.' },
              { k: 'Opacity and blend mode', v: 'The layer’s own Opacity and blend mode (Layers panel) apply to the layer and its effects together, so a Multiply layer multiplies its shadow too. A layer clipped to a styled layer is clipped to its styled shape, outline included.' },
              { k: 'Groups', v: 'A group can have a style too (⋯ on the group ▸ Blending options…). It is applied to the group as one picture, so a Stroke outlines everything in the group together, with no lines where its layers overlap, and a Drop Shadow falls under the whole group. Layers clipped to the group clip to its styled shape. A group’s style can’t be baked (it has no pixels of its own); flattening keeps the look, and a PSD export writes it as the group’s live Photoshop effects.' },
              { k: 'Inherit alpha', v: 'A layer with Inherit alpha is styled first and then clipped to the layers below, as a styled layer inside a Photoshop clipping mask: its outline shows only where the layers below are.' },
              { k: 'Painting on it', v: 'Allowed. Overlays colour new paint right away; the outline, glows and shadows catch up the moment the stroke lands.' },
              { k: 'Copy / paste', v: 'Layer ⋯ ▸ Copy layer style, then Paste layer style on other layers: the quick way to give a whole expression sheet the same outline.' },
              { k: 'Bake / clear', v: 'Layer ⋯ ▸ Bake layer style makes the effects the layer’s real pixels; Clear layer style removes them. Merge down bakes automatically, and PNG/JPEG exports show them as you see them.' },
              { k: 'Photoshop files', v: 'Styles travel as live Photoshop layer effects, both ways: a PSD export writes each layer’s and group’s effects (and its Fill opacity) for Photoshop to draw and edit, and opening a PSD brings its effects in editable. Effects set to Use Global Light take the file’s light angle. Several copies of an effect cross too (up to four), and Use Global Light keeps its link to the file’s light. Not carried: Pattern Overlay and the bevel’s Texture (Photoshop’s patterns are its own), copies beyond four, noise gradients, and Chisel bevels (read as Smooth). An app that can’t draw layer effects will show the layers without them.' },
              { k: 'Relief from before', v: 'The Bevel slider that used to sit under the Layers panel is now Bevel & Emboss here. Drawings that used it keep their relief; Layer ⋯ ▸ Remove relief clears it (it also clears painted impasto relief).' },
              { k: 'Not yet', v: 'Imported images as Pattern Overlay patterns. Baking draws every effect Normal (there is nothing below a layer’s own pixels to blend with), so a coloured Multiply shadow bakes as its plain colour; black and white effects bake unchanged. Effects draw with their own soft falloff (Photoshop’s “Precise” technique) rather than a blur.' },
              { k: 'Saving', v: 'Styles save with the drawing and in .happypaint files.' },
            ]}
          />
        </section>

        <section id="selections">
          <h2>Selections &amp; transform</h2>
          <p>
            A selection masks the canvas so painting, fills, adjustments and
            transforms only affect the chosen area. Marching-ants show the
            boundary; deselect to paint freely again.
          </p>
          <p>
            Selections can be <strong>soft</strong>: a pixel can be partly
            selected, the way it is in Photoshop and Krita. Selecting a layer by
            its opacity or loading a layer mask gives one, and so does Feather.
            Everything then happens in proportion — a stroke, fill, clear, copy
            or adjustment over a 40%-selected pixel does 40% of its work. The
            marching ants trace the half-way line, so a very faint selection
            (nothing above 50%) can be live with no ants showing. The ellipse,
            lasso and polygon tools anti-alias their edge (see below); the
            rectangle and the magic wand make hard selections.
          </p>
          <PropTable
            rows={[
              { k: 'Make', v: 'Rect (M) / ellipse / lasso (L) / polygon / magic wand (W, tap a colour). Hold Shift while dragging a rect/ellipse to constrain to a square/circle; with the polygon lasso, Shift constrains a segment to 45°.' },
              { k: 'Selection modes', v: 'Four buttons in the options row — New, Add, Subtract, Intersect — shared by every selection tool. The mode sticks until you change it, so building a selection out of several pieces needs no keyboard at all (the reason it exists: a pen-only tablet has no modifier keys). Shift = add, Alt = subtract, Shift+Alt = intersect still work and override the button for that one gesture. Subtracting everything away simply clears the selection.' },
              { k: 'Anti-alias', v: 'A checkbox in the options row of the Ellipse, Lasso and Polygon tools, on by default as in Photoshop. On, pixels along a curved edge are partly selected, so a filled circle has a smooth rim instead of stair steps when you zoom in. Turn it off for a hard, pixel-exact edge (pixel art). The rectangle has no such option: its edges run along the pixel grid, so there is nothing to smooth.' },
              { k: 'Feather', v: 'Type a radius in pixels (0–1000) in the selection strip, and the selection edge fades out over that distance — the same scale as Photoshop, so a 50 px feather here looks like one there. It applies to everything done inside the selection: brushes, fills, Fill mode, washes, copy, cut and transform. It stays live, so you can change it after selecting, and you can set it before drawing a selection too. On a big canvas, a large radius takes a moment to compute.' },
              { k: 'Magic wand', v: 'Selects a colour region — Contiguous (connected) or global (all matching), with a Tolerance slider. The layers icon is Sample all layers: off, it looks at the active layer only; on, it selects by the picture as you see it (all visible layers together), as in Photoshop.' },
              { k: 'Save / load selection', v: 'The bookmark-plus button in the selection strip saves the current selection under a name (Photoshop’s Select › Save Selection). The bookmark button lists the saved ones: click a name to load it using the current mode — New replaces the selection, Add / Subtract / Intersect combine with it. The bin deletes one. They are kept with the document (saved, reopened, exported as .happypaint), and follow Canvas Size, crop, Trim and Image Size. A soft selection saves with its softness. Loading, saving and deleting are each one undo step.' },
              { k: 'Refine', v: 'Expand / Contract / Smooth the selection by a set Amount in pixels — type it in the toolbar field (1–200) and click, so trimming 20px off a lasso is one click rather than ten. Expand and Contract keep a soft edge soft; Smooth tidies the outline and gives a hard edge.' },
              { k: 'Commands', v: 'Select all (Ctrl+A), invert (Ctrl+Shift+I), deselect (Ctrl+D).' },
              { k: 'Selection ↔ mask', v: 'Turn a selection into a layer mask, or load a mask back as a selection (layer ⋯ menu, or Ctrl/⌘-click the mask thumbnail — +Shift add, +Alt subtract, +Shift+Alt intersect). Both ways keep every shade of grey, so selection → mask → selection comes back exactly.' },
              { k: 'Transform (Move tool)', v: 'Move/scale/rotate the layer or just the selected pixels. Enter commits, Esc cancels. For exact numbers (X, Y, width, height, angle) use the Transform & align panel.' },
              { k: 'Transform handles', v: 'Corner handles scale uniformly; the bars on each side stretch that one axis. The pinned point is always the handle opposite the one you drag, so the far edge stays where it is. The stem above the box rotates.' },
              { k: 'Shift / Alt while scaling', v: 'Shift on a side handle keeps the aspect ratio, so a middle handle scales the layer proportionally instead of stretching it (corners already do). Alt scales from the centre — the box grows or shrinks on all sides at once — and Shift+Alt combines the two. Either modifier can be pressed or let go mid-drag and the box updates on the spot.' },
              { k: 'Shift while moving', v: 'Dragging the layer with Shift held snaps the move to horizontal, vertical or 45°, measured from where the drag started.' },
              { k: 'Without a keyboard', v: 'Two sticky buttons in the Move options row do the same job on a tablet: Uniform (side handles keep the aspect ratio) and From centre. They stay on until you turn them off, and Shift / Alt then INVERT them for a single gesture — with Uniform on, Shift is how you get a free stretch back. Resting a second finger on the canvas while a pen drags also counts as Shift, the same way it does for the marquee and shape tools.' },
              { k: 'Distort', v: 'Free 4-corner / perspective transform — drag each corner independently.' },
              { k: 'Warp', v: 'Mesh warp — drag a control lattice to bend the pixels smoothly.' },
            ]}
          />
        </section>

        <section id="adjustments">
          <h2>Adjustments &amp; filters</h2>
          <Shot src="adjustments.png" alt="Adjustments menu" caption="Adjustments menu: pick a category, then the effect (live preview, Apply/Cancel, selection-masked)." />
          <p>
            Adjustments re-process the active layer’s existing pixels (they don’t
            paint new color). Each opens a live preview — drag sliders, then{' '}
            <strong>Apply</strong> or <strong>Cancel</strong>. With a selection,
            only those pixels change. While the panel is open,{' '}
            <strong>Ctrl/⌘+Z</strong> steps back your last change to its
            settings (one slider drag is one step) and Ctrl/⌘+Shift+Z puts it
            back; with nothing left to step back, Ctrl/⌘+Z closes the panel
            and undoes as usual. Selecting another layer moves the preview to
            that layer with the same settings, and the first layer goes back as
            it was. Want it non-destructive and re-editable
            forever? Use an <a href="#adjustment-layers">adjustment layer</a> instead, or press
            Smart Filter to keep it live on the layer (<a href="#smart-filters">smart filters</a>).
          </p>
          <p>
            <strong>Two ways in:</strong> <em>Adjust</em> in the menu bar, or
            the Layers panel’s <em>⋯ → Adjustments</em> — the same menu, put
            where you are already working. Its twin in that ⋯ menu,{' '}
            <em>Add adjustment layer</em>, is the non-destructive version: the
            first bakes into this layer, the second adds an{' '}
            <a href="#adjustment-layers">adjustment layer</a> above it.
          </p>
          <p>
            The menu opens on Photoshop’s category names —{' '}
            <strong>Color</strong>, <strong>Blur</strong>,{' '}
            <strong>Sharpen &amp; Noise</strong>, <strong>Distort</strong>,{' '}
            <strong>Pixelate</strong>, <strong>Stylize</strong> and{' '}
            <strong>Render</strong> (the menu bar's Adjust adds <strong>Effect lines</strong>)
            — so a filter is where you would look for it in Photoshop. Each
            category opens its effects in a side menu: hover with a mouse, tap
            with a finger or pen. The number beside a category is how many
            effects it holds. On a phone the list covers the menu, with a Back
            row at the top. The last few effects you picked sit under{' '}
            <strong>Recent</strong> at the top, one click away. Keyboard: ↑/↓
            move, → opens a category, ← or Esc goes back. Enter applies the open
            filter, Esc cancels it. While a filter’s panel is open you can still
            zoom and pan to judge it up close: <kbd>Ctrl</kbd>/<kbd>⌘</kbd>{' '}
            <kbd>+</kbd> / <kbd>−</kbd> / <kbd>0</kbd> (and the plain{' '}
            <kbd>=</kbd> / <kbd>-</kbd> keys, or a tablet’s express keys set to
            them), <kbd>Ctrl</kbd>+wheel, and <kbd>Space</kbd>-drag; other
            shortcuts wait until you apply or cancel.
          </p>
          <PropTable
            rows={[
              { k: 'Brightness & Contrast', v: 'Brightness shifts lighter/darker; contrast pushes lights and darks apart or together (±100 each).' },
              { k: 'Hue / Saturation / Brightness', v: 'Rotate all hues (±180°), make colours more vivid or muted, lighter or darker. For recolouring and mood. Brightness works like Photoshop’s Lightness: to the right it blends every colour toward white (+100 is white), to the left toward black (−100 is black), so even pure colours and white respond. A Hue/Saturation layer made before this version keeps the older Brightness (so your drawing looks as it did); tick New Brightness in its Properties, or press Use new Brightness in the panel, to switch it.' },
              { k: 'Curves', v: 'Reshape the tonal response by bending a curve — lift shadows, drop highlights, add an S-curve for contrast.' },
              { k: 'Levels', v: 'Set input black/white points + gamma and the output range — quick contrast and tonal mapping.' },
              { k: 'Color Balance', v: 'Push Shadows, Midtones and Highlights separately along Cyan–Red, Magenta–Green and Yellow–Blue — warm the highlights and cool the shadows for a classic grade, or correct a cast in one range only. Preserve luminosity (on by default) moves only the colour, not the brightness.' },
              { k: 'Exposure', v: 'Photoshop’s Exposure, worked in linear light like a camera: Exposure in stops (+1 doubles the light), Offset lifts or sinks the shadows, Gamma bends the midtones.' },
              { k: 'Vibrance', v: 'Saturation that boosts muted colours more than ones already vivid (so skin and skies don’t go garish); Saturation beside it is the plain, even kind.' },
              { k: 'Photo Filter', v: 'Look through a coloured lens filter (warming orange by default): pick the Colour and the Density; Preserve luminosity keeps the brightness, so only the colour shifts.' },
              { k: 'Channel Mixer', v: 'Build each of Red, Green and Blue from all three (percent, −200…200) plus a constant. Monochrome builds one grey from your mix — the classic way to make a black-and-white with the look of a coloured filter.' },
              { k: 'Gradient Map', v: 'Map tones by brightness onto a multi-stop gradient — drag the bar to add colour stops, drag them to reorder, double-click to delete, click to recolour. Two stops = a duotone; more = rich stylized grades. To colour a greyscale figure with it, see Adjustment layers ▸ Colour a greyscale drawing with Gradient Map.' },
              { k: 'Black & White', v: 'Photoshop’s: choose how light each colour turns — Reds, Yellows, Greens, Cyans, Blues, Magentas (40 / 60 / 40 / 60 / 20 / 80% is Photoshop’s Default) — so a red dress and a green field that would be the same grey come out different. Tint colours the result (sepia by default); Amount fades it.' },
              { k: 'Invert / Threshold / Posterize', v: 'Invert colours; 1-bit luminance stencil; reduce to N tone steps.' },
              { k: 'Replace Color / Color to Alpha', v: 'Recolour pixels near a target colour (preserving shading); or knock a colour out to transparency.' },
              { k: 'Color Lookup', v: 'Recolour through a 3D colour table (a LUT): a film look, or a grade made in your photo or video editor. Load LUT… takes a .cube or .3dl file (up to 129³); the panel shows which one is applied. Photoshop’s Color Lookup layers open live with their table, and save back to PSD as Color Lookup layers. Photoshop’s profile-based lookups (Abstract and Device Link) and its .look files are not read yet — those layers come in as before, and still save back unchanged.' },
              { k: 'Selective Color', v: 'Photoshop’s: pick a colour range — Reds, Yellows, Greens, Cyans, Blues, Magentas, Whites, Neutrals or Blacks — and add or take away Cyan, Magenta, Yellow and Black in it, as a printer thinks of colour. Taking Magenta out of Reds turns them toward yellow; adding Black to Neutrals deepens the midtones only. Relative changes each ink by a share of what is there; Absolute adds the full amount. A dot marks the ranges you have changed. Selective Color+ (below) is our own, sampled-colour version.' },
              { k: 'Selective Color+', v: 'Grade by sampled colour range: eyedropper a colour off the canvas, set how far the selection Reaches and how soft its edge is, then shift that range\u2019s Hue / Sat / Val. Stack up to 8 samples \u2014 skin, sky and foliage each graded separately in one adjustment, and overlapping ranges blend instead of fighting. Tick Show range to see exactly which pixels are selected (red) and which aren\u2019t (dimmed).' },
              { k: 'Blur', v: 'Gaussian (uniform), Motion (angle + distance) and Radial. Radial has two modes: Zoom streaks everything toward a centre (pull the eye to a focal point, or make a light beam burst), Spin rotates around it. Click or drag on the canvas to place the centre.' },
              { k: 'Blur Gallery', v: 'Depth of field, as in Photoshop. Tilt-Shift keeps a band sharp and blurs away from it: drag the solid lines to set the sharp zone, the dashed lines to set where the blur is complete, and the end handle to turn the band. Iris Blur keeps an ellipse sharp: the outer handles size and turn it, the inner one sets the sharp core. Field Blur blends between pins: click the canvas to add one (up to 8), drag to move it, Alt-click to remove it, and set each pin’s blur in the panel. Pin 0 on the foreground and 20 on the distance is the classic environment set-up. Spin Blur spins what is inside an ellipse — fit it to a wheel or fan, even one drawn in perspective, and the spin follows its rim. Light bokeh (Tilt-Shift, Iris, Field) turns bright spots in the blurred areas into lens discs; Bokeh range sets how bright a spot has to be.' },
              { k: 'Sharpen & Noise', v: 'Sharpen edges; add noise (Monochromatic or colour) to fight banding or give a print-grain finish. The noise is random per pixel with no repeating pattern, at any canvas size.' },
              { k: 'On-canvas handles', v: 'Filters with a place on the picture (Radial Blur, Twirl, Pinch / Bulge, Polar Coordinates, the Blur Gallery, Light Rays, Lens Flare) draw handles over the canvas while their panel is open. A click away from the handles moves the centre there (Field Blur: adds a pin). The same handles appear when you select an adjustment layer of these kinds, and each drag is one undo step.' },
              { k: 'Distort', v: 'Twirl (swirl around a centre, strongest in the middle, fading to nothing at the Radius), Pinch / Bulge (positive pulls the image in toward the centre, negative swells it out like Spherize), Ripple (water-like waves: Height, Wavelength and the Angle they travel), Polar Coordinates (rectangular to polar wraps the picture into a disc, with its top edge at the centre; polar to rectangular unwraps it). Liquify sits here too: it is a brush, so picking it switches to the Liquify tool.' },
              { k: 'Pixelate', v: 'Mosaic (square tiles, each the average of its area), Crystallize (irregular facets, each one colour), Halftone (dot screen).' },
              { k: 'Stylize', v: 'Emboss (lights the picture as if it were carved: Light angle, Height, Amount; grey relief by default, or tick Keep colour to add the relief to your colours for a texture pass), Oil Paint (smooths flat areas into strokes while keeping edges; Brush size and Sharpness), Wind (bright edges blow into streaks: Direction, Length, Amount), Bloom (bright areas glow: Threshold sets how bright a pixel must be to glow, Intensity how strong, Radius how far; on a layer of highlights over transparency the glow spreads into the empty pixels around them), Chromatic Aberration, Glitch (band tears + RGB split: Amount sets how many bands tear and how far, from a subtle flicker to a wrecked signal; Direction horizontal or vertical; Bands; Colour split; Shuffle for a different set of bands), and Line Art (edges onto a new layer).' },
              { k: 'Line Art', v: 'One-click photo → line art (Sobel edges or inky XDoG) onto a new layer above the source — a base to ink over.' },
            ]}
          />
        </section>

        <section id="text">
          <h2>Text</h2>
          <p>
            The Text tool (<strong>T</strong>) creates <strong>text layers</strong>
            — a dedicated, non-raster layer kind. Text stays{' '}
            <strong>editable and resolution-independent</strong> until you
            rasterize it. Set font, size, colour, alignment, bold/italic, outline,
            background, line height and letter spacing in the{' '}
            <strong>Text</strong> section of the <strong>Properties</strong>{' '}
            panel, which opens when you pick the Text tool (tap Text again to
            show or hide it); size, line height and letter spacing take a typed
            number as well as the slider. On a tablet held upright, Properties
            opens at the bottom right so the canvas stays clear; drag it
            anywhere. With a text object selected, every change applies to it
            straight away. <strong>Esc</strong>, ✓, ⌘/Ctrl+Enter or clicking
            away keeps what you typed; ✕ on the bar above the text throws the
            edit away. Press <strong>Esc again</strong> to leave the Text tool
            for the tool you used before (on touch, pick another tool). A hint
            at the bottom of the canvas says this while the tool is on; its ×
            hides it for good. Text options used to be a floating window of
            their own; since v0.267.0 they are part of Properties.
          </p>
          <PropTable
            rows={[
              { k: 'Add text', v: 'Click empty canvas to type. If a text layer is active the new text is added to it (multiple text objects per layer); otherwise a new text layer is created.' },
              { k: 'Edit', v: 'Tap an existing text with the Text tool to edit wording/style: the caret goes where you tapped (double-click selects a word, Ctrl/⌘+A all of it). Clearing all its text deletes that object. Undo steps back every text change — wording, style, size, a move — and Convert to paint layer can be undone too.' },
              { k: 'Delete', v: 'With the Text tool, select a text (tap it, then Done ✓) and press Delete, or tap the trash button in the toolbar. The button also works while you type: it removes that text without saving the edit. The layer goes with its last text. Undo brings it back.' },
              { k: 'Style characters', v: 'Select any characters while editing and use the bar above the text: bold, italic, underline, strikethrough, smaller/larger, apply the current colour, or a different font — per selection, like Photoshop (Procreate can only style whole objects). Styling stays editable and survives save/reload.' },
              { k: 'Move / box', v: 'Drag a text object with the Text tool; a per-object box gives corner-scale (font size), a rotate knob, and move — all staying editable vector.' },
              { k: 'Wrap width', v: 'Drag the box’s right-edge handle to set a wrap column — words reflow to that width. Drag it wide to fit the text again. Stays editable vector.' },
              { k: 'Type on a path', v: 'Select a shape on a vector layer with Select Shape (V), then Path ▾ ▸ Type on Path. The letters sit on the shape’s outline, turned to follow it, and the text stays editable. The text stays linked to the shape: move, scale or reshape the shape (points, handles, Undo) and the text follows it. A copy of the shape has no link, and if the shape is deleted the text keeps its last path. Unlink, in the Path row of Properties ▸ Text, keeps a copy of the path so the two can be edited apart. While linked, dragging the text with the Text tool moves its shape with it (one undo for both), as in Illustrator. Drag the round marker on the path to slide the text along it, and the square marker (the end bracket) to set where it stops; on a closed path the square starts under the round one, so pull it apart with the End slider first. The Path row of Properties ▸ Text has the start slider, Flip (the other way round, on the other side of the path), Release (back to a plain line of text) and Unlink; the End row has the end slider and Align to path: Baseline (the default), Ascender (the tops of the letters on the path, so the text hangs below it), Descender (the text stands on the path) or Center. Alignment places the text between the two markers; text past the end marker is hidden. You edit the words on the path itself: tap the text to put the caret there, tap again to move it, drag along the letters to select, Shift-tap to extend; B / I / U and Properties ▸ Text work as usual, and Enter adds nothing (a path has one line). Unlinked, moving, rotating and corner-scaling work as for any text. Line breaks become spaces; the background block, balloon and underline do not apply on a path.' },
              { k: 'Scale / rotate', v: 'The Move tool (V) also scales/rotates a text layer crisply (it re-renders at the new size).' },
              { k: 'Create outlines', v: 'Ctrl/⌘+Shift+O, Layer ▸ Create outlines, the layer ⋯ menu, or the Create outlines button in Properties ▸ Text: the text becomes vector shapes on a vector layer, so you can reshape letters with Select Shape, recolour them, use them in Pathfinder, or export them as paths for print or a logo. The selected text object converts on its own (its shapes go on a new vector layer above); the whole layer converts in place, keeping its name, opacity and blend. Each text object becomes a group with one shape per letter (a ligature, two letters the font draws as one, is one shape); double-click into the group, or open it in the Layers panel, to reach a single letter. An outline becomes a stroked shape underneath, a background a rectangle, underlines rectangles. Pathfinder, Shape Builder and Offset Path treat letters by their winding, so overlapping strokes inside a letter stay filled. Where the font’s file can be read — fonts you added from a file, URL or Google Fonts, the bundled Cursive font, and (in Chrome, once you allow it) installed fonts — the shapes are the font’s own outlines; for a variable font (one file for all weights, as Google Fonts often serves them) at the weight and optical size the text was drawn at. Otherwise the drawn text is traced into curves, which is very close but not exact; a notice says when that happened. Text in a manga balloon stays text. One undo brings the text back.' },
              { k: 'Convert to paint layer', v: 'Layer menu → bakes the text to pixels so you can paint on it. Painting is otherwise disabled on a text layer.' },
              { k: 'Auto-rasterize', v: 'Liquify/Warp, an adjustment, a non-uniform stretch, or merging a text layer down rasterizes it automatically, then proceeds.' },
            ]}
          />
          <p>
            <strong>Fonts:</strong> built-in system/web-safe families, plus your
            own. The <em>Fonts</em> fold at the bottom of Properties ▸ Text has two ways to add a custom font —
            both add it to the Font dropdown, select it, and persist it in the
            browser (each shows in the removable list below, with a trash icon).
            Text stays editable across save/reload.
          </p>
          <p>
            <strong>Load a Google Font (by URL — no download needed).</strong> On{' '}
            <a href="https://fonts.google.com" target="_blank" rel="noreferrer">
              fonts.google.com
            </a>{' '}
            pick a font and copy its embed link (e.g.{' '}
            <code>https://fonts.googleapis.com/css2?family=Pacifico&amp;display=swap</code>).
            In the panel, type the <strong>exact family name</strong> in{' '}
            <em>Font name</em> (e.g. <code>Pacifico</code> — it must match the{' '}
            <code>family=</code> in the URL, or the text falls back to a default),
            paste the link into <em>Font / Google Fonts URL</em>, and click{' '}
            <strong>Add</strong>. Adding the font needs an internet connection,
            but once loaded it is cached by the app and keeps rendering offline.
          </p>
          <p>
            <strong>Upload a font file (from your computer — works offline).</strong>{' '}
            Use the <em>Upload font file</em> button to pick a local{' '}
            <code>.ttf/.otf/.woff/.woff2</code> file — for a font you bought or
            downloaded, or that isn’t on Google Fonts. The file is stored with the
            app, so it keeps working with no connection. (You can also paste a
            direct link to a font file in the URL field; there the name is just a
            friendly label — the file is downloaded and stored the same way.)
          </p>
          <p>
            <strong>Fonts go with the drawing.</strong> The fonts in the list
            (Sans, Serif, Mono, Condensed, Slab, Rounded, Cursive) come with the app, so
            text set in them looks the same on every device. A font you added
            yourself is stored inside each drawing that uses it, so the drawing
            opens with it anywhere — on another computer, after a reinstall, or
            sent to a friend; there it shows in the Font list as{' '}
            <em>(in this drawing)</em> without being added to their fonts. A
            Google Font travels as its link and loads from Google when opened.
            To leave the fonts out (smaller files, or a font whose licence does
            not allow passing it on), untick <em>Document properties ▸ Fonts ▸
            Keep added fonts in this drawing</em>.
          </p>
          <p>
            <strong>A missing font.</strong> If a drawing’s text uses a font
            this device does not have, the text keeps exactly the look it was
            saved with, but it cannot be edited or moved — that would redraw it
            in a different font. Its layer shows a small warning sign: click it
            for <em>Add font “…”…</em> (pick the font file, whatever it is
            called — it is used for that text) or <em>Convert to paint
            layer</em>. The older built-in fonts —
            listed as <em>System sans</em>, <em>System serif</em> and so on — use
            whatever the device has, as before; text set in them keeps them.
          </p>
        </section>

        <section id="shapes">
          <h2>Shapes: the Shape tool &amp; QuickShape</h2>
          <p>
            Two ways to get a clean shape, and they produce the same thing. The{' '}
            <strong>Shape tool</strong> (<kbd>U</kbd>) is the deliberate one: pick
            the shape, then drag it out. <strong>QuickShape</strong> is the
            gesture: draw it freehand and hold still, and the stroke snaps.
          </p>

          <h3>The Shape tool (U)</h3>
          <p>
            Pick <strong>Line</strong>, <strong>Ellipse</strong>,{' '}
            <strong>Rectangle</strong>, <strong>Polygon</strong> or <strong>Star</strong> in the toolbar
            and drag on the canvas (the <strong>Pencil</strong>, the last button, draws freehand paths on a vector layer — see below). The shape previews live from the first pixel
            and is stroked with your <strong>current brush, colour and size</strong>,
            so a textured nib stays textured — this is a real brush stroke, not a
            flat vector line.
          </p>
          <PropTable
            rows={[
              { k: 'Line', v: 'Drags end to end. Shift snaps to the nearest 45°, keeping the length you dragged. Alt grows the line both ways from the press point, so the press is the midpoint.' },
              { k: 'Ellipse / Rectangle', v: 'Drags out a bounding box, corner to corner. Shift gives a perfect circle or square; Alt draws from the centre instead of a corner.' },
              { k: 'Polygon', v: 'A regular polygon of 3–12 sides — set the count in the toolbar. It draws from the centre out: the drag length is the radius and the drag angle spins it, so you can place a rotated hexagon in one gesture. Shift snaps that angle to 15° steps.' },
              { k: 'Star', v: 'A star of 3–12 points (Points in the toolbar) whose valleys sit at Inner % of the tip radius (10–95; 50 is a classic star, 80 a soft badge, 20 a spiky burst). Like the polygon it draws from the centre out: the drag reaches a tip, the drag angle spins it, Shift snaps that angle to 15°. Afterwards each tip and valley is a point you can drag.' },
              { k: 'Pencil (Shift+N)', v: 'Vector layers only. Draw freehand; when you let go the stroke becomes a smooth path of a few points you can edit, like a Pen path — Illustrator’s and Inkscape’s Pencil. Sharp turns in what you drew stay corners. If you end within about 10 screen pixels of where you started, the path closes (and Fill applies). Smooth, beside the buttons, is how far in screen pixels the path may stray from your stroke: 0.5 follows every wobble, 2.5 (the default) is a steady hand, 8 or more gives long, clean curves with few points. While you draw you see the raw stroke; the fitted path replaces it on release. One undo step. On a paint layer it draws nothing and says so — use the Brush there.' },
              { k: 'Pen pressure', v: 'With Pressure on (the pen-line button beside the Pencil and Blob Brush; on by default), a pen’s pressure sets the width along the line: a light touch is thin, medium is the stroke’s own width, pressing hard is up to twice it. On a Plain stroke (Stroke: Plain) and on blobs it is stored as a width profile, so the Width tool can change it afterwards. On a Brush stroke the path keeps the pressure itself and the brush draws with it, as when you paint: a brush whose size, opacity or flow follows pressure tapers the path the same way, and it still does after you edit the path’s points or reopen the drawing. A mouse or a finger always draws an even line, and paths drawn before v0.253.0 draw at full pressure as they always did.' },
              { k: 'Blob Brush', v: 'The button after the Pencil (or Blob Brush in the command palette), as Illustrator’s. Vector layers only. Paint, and each stroke becomes a FILLED shape — the outline of the stroke at the brush size (the Size slider), in the current colour, with round ends and no stroke. Paint over a shape of the same colour and the two merge into one shape, so you can build a shape up stroke by stroke; another colour stays its own shape. It merges only with shapes painted the same way (a flat fill of that colour and opacity, no stroke, no effects, not in a group), and it stops at a shape of another colour lying over the stroke, so nothing below that is pulled on top. With a pen, pressure tapers it. One undo step per stroke, merge included. The Fill button is hidden: a blob is always filled.' },
              { k: 'Connector', v: 'The last button (or Connector in the command palette). Vector layers only. Drag from one shape to another and a line joins them that stays attached: move, scale or turn either shape and the line follows, in the same undo step. While you drag, the shapes under the start and the pointer show diamonds at their corners and side middles; start or end on a diamond to attach there. Anywhere else on a shape attaches at the side middles nearest the other shape. An end on empty canvas stays free. The dropdown beside the button picks the route: Straight (one line), Elbow (across and down, leaving and entering each shape square to its side and going round the other shapes in the way; Radius rounds its corners) or Curved (one smooth curve leaving each shape square to its edge). A connector takes the stroke bar’s style, arrowheads included. With Select Shape, a selected connector shows its route and radius in the bar to change. Drag a connector on its own and it lets go of its shapes (move it together with them and it stays attached). Delete a shape and its connectors stay where they are; undo the delete and they follow it again. To move one end to another shape, double-click the connector to edit its points and drag that end onto the shape: it attaches there and the other end stays attached; drop it on empty canvas and that end is free. Alt-click a shape’s outline with the Connector to add a glue point, an extra place ends can attach (an amber diamond while you drag); Alt-click it again to remove it. Glue points move with the shape. An elbow connector runs beside the connectors below it rather than on top of them, 12 px apart.' },
              { k: 'Connector labels and jumps', v: 'With Select Shape on a connector, type in Label and press Enter: the text appears beside the line at its middle, in the line’s colour, and follows the connector wherever it is routed. Drag the label to slide it along the line. Size sets the text size; clear the text to remove the label. The label is drawn as outlines, so it exports to SVG and PDF as shapes. Jumps draws a small arc where the connector crosses a connector below it on the layer, so a crossing does not read as a join; crossings close together share one arc. Jumps work on straight and elbow connectors.' },
              { k: 'Fill', v: 'The bucket toggle fills the shape with the current colour, at the brush’s opacity, underneath the outline. A line encloses nothing, so it ignores the setting. Fill and outline undo together, in one step.' },
              { k: 'Rotating', v: 'Rectangles drag out square-on: turn one with the rotate knob before you commit. Polygons can be spun by the drag angle as you draw and re-angled from the knob afterwards.' },
              { k: 'On a tablet', v: 'Hold a second finger down while dragging instead of Shift — same constrain, no keyboard.' },
              { k: 'On a vector layer', v: 'With a vector layer selected (Layers ▸ the curve button beside +, or Layer ▸ New vector layer), the Shape tool makes an editable vector shape instead of painting. The options bar says Vector layer rather than Paint layer, and adds the stroke and fill controls: Stroke Brush (your brush’s textured line) or Plain (an exact line with a set width, line ends, corners and dashes, sharp at any zoom), and Fill FG / BG. The ellipse is four smooth curves and the rectangle and polygon are corner points, so any of them can be reshaped later (Select Shape’s point editing, or the Pen). Each shape is its own undo step. See Vector shapes.' },
            ]}
          />

          <h3>QuickShape (draw &amp; hold)</h3>
          <p>
            Draw a freehand stroke with the brush or eraser and <strong>hold
            still</strong> at the end (~0.6s): the stroke snaps to a clean{' '}
            <strong>line, ellipse, rectangle or polygon</strong> (it detects
            corners). Hold <kbd>Shift</kbd> while you draw and hold to lock to 45°, a
            perfect circle, or a square. The clean shape keeps the pressure you
            drew with: a light stroke snaps to a light line, a firm one to a
            bold one, and a taper at the end stays at the end.
          </p>
          <p>
            <strong>Keep the pen down and you can keep going.</strong> Once it
            has snapped, drag on without lifting: a line’s end follows the pen,
            so you can lengthen it or swing it to a new angle in the same
            gesture, and a closed shape grows, shrinks and turns about its
            centre as you pull away from it or around it. <kbd>Shift</kbd> (or
            a second finger resting on the canvas) locks the line to 45° and
            the turn to 15° steps. A small wobble right after the snap is
            ignored, so holding still and lifting leaves the shape exactly as
            it snapped. Lift when it looks right; the handles are still there
            afterwards.
          </p>
          <p>
            It has to recognise what you drew, so it has limits the Shape tool
            doesn’t: anything but a line must be <strong>closed</strong> (end near
            where you started) and a line must be near-straight, or nothing
            happens at all. The polygon it gives you traces the corners you
            actually drew — for an exact hexagon, use the Shape tool. QuickShape
            also stays out of the way of wet and fluid brushes, and of hard
            perspective snapping, where the hold means something else.
          </p>
          <p>
            <strong>Strokes turning into shapes by themselves?</strong> If you
            pause or draw slowly in the middle of a stroke, QuickShape can take
            the pause for a hold. Under <strong>Settings ▸ Brush ▸
            QuickShape</strong> you can give it a longer hold (0.4 to 2 s; 0.6 s
            is the default) or turn it off. On a laptop trackpad, moving your
            finger to a new spot while dragging also stops the pointer: untick{' '}
            <strong>Also with a mouse or trackpad</strong> to keep QuickShape
            for the pen only. Undo turns a snapped shape back into nothing, so
            redraw the stroke if a snap was not wanted.
          </p>

          <h3>Editing, either way</h3>
          <PropTable
            rows={[
              { k: 'Line weight', v: 'Set by the brush: the Size and Opacity sliders in the top strip apply to shapes exactly as they do to a stroke, and [ / ] resize while the tool is active. The brush library button beside them picks which brush the shape is drawn with.' },
              { k: 'Move it', v: 'Drag the shape itself — anywhere inside it, or on the line for a line — and it slides, handles and all. The cursor turns into the move arrows when you are over it. A tap without a drag commits instead, so tapping anywhere still finishes the shape.' },
              { k: 'Handles', v: 'The shape stays editable after you lift: drag a bbox corner to resize, the round knob to rotate, or a polygon vertex to move just that one corner. A line has a handle at each end; hold Shift while dragging one to lock the line to 45°. Polygons rotate from the knob as well — it sits just past the first vertex and points the way the shape faces. Hold Shift while rotating to snap to 15°.' },
              { k: 'Commit', v: 'Enter, or tap anywhere off the shape. Switching tools commits it too.' },
              { k: 'Drawing the next one', v: 'You do not have to commit first. With the Shape tool, starting a drag anywhere off the current shape commits it and draws the new one in the same gesture. After a QuickShape just go on drawing: a stroke (brush, eraser, smudge or mixer) that starts off the shape keeps the shape and paints, each with its own undo step. A plain tap off the shape only keeps it and leaves no dot. Starting ON the shape or on one of its handles moves or reshapes it instead, so to draw there straight away, tap off the shape first.' },
              { k: 'Cancel', v: 'Esc throws it away.' },
              { k: 'With guides', v: 'Combine with Perspective/Symmetry for on-grid straight edges and mirrored shapes; grid snapping pulls the drag to grid nodes.' },
            ]}
          />
        </section>

        <section id="vector">
          <h2>Vector shapes</h2>
          <p>
            HappyPaint paints, and it also draws clean vector artwork in the same
            file. Vector shapes live on a <strong>vector layer</strong> — a layer
            of editable shapes, the way a text layer holds editable text. Each
            shape keeps its points, stroke and fill, stays sharp at any zoom, and
            can be reshaped, restyled, combined and exported as real SVG paths.
            There is no separate vector mode: the tools follow the layer.
          </p>

          <h3>Getting started</h3>
          <PropTable
            rows={[
              { k: 'Make a vector layer', v: 'The curve button beside + in the Layers panel, Layer ▸ New vector layer, or the command palette. Pasting shapes or importing an SVG makes one too.' },
              { k: 'Draw', v: 'The Shape tool (U) on a vector layer makes a line, ellipse, rectangle, polygon or star shape; the Pen (P) draws any path from anchors and curves. The options bar says Vector layer when the tool is making shapes.' },
              { k: 'Select', v: 'Select Shape (A, the arrow in the tool strip). Click a shape: a filled one anywhere inside, an unfilled one on its line (a few pixels either side count). Shift-click adds or removes shapes. Drag on empty canvas for a marquee that selects every shape it touches. Esc, or a click on empty canvas, clears the selection.' },
              { k: 'Turn it into pixels', v: 'Layer ⋯ ▸ Convert to paint layer. Brushes, the eraser and fills do not paint on a vector layer; pixel-only operations (filters, Liquify, merging with a paint layer) convert it first.' },
            ]}
          />

          <h3>The vector toolbox</h3>
          <PropTable
            rows={[
              { k: 'It follows the layer', v: 'Pick a vector layer and the tool dock swaps to the vector tools, under a small VECTOR heading; pick a paint layer and the painting tools come back. Brush, Eraser, Smudge, Mixer, Fill, Gradient and Liquify are hidden on a vector layer because they only paint pixels. Move, Text, the Eyedropper, the selection tools and Pan are in both docks. Settings ▸ Interface ▸ Tool dock follows the layer turns this off, for one dock on every layer.' },
              { k: 'Which tool you land on', v: 'A tool that works on both kinds of layer (the Pen, the Shape tools, Text, Move, the selection tools) stays picked when you change layers. A painting tool cannot work on a vector layer, so moving there with the Brush gives you Select Shape, or the vector tool you used there last. Go back to a paint layer without picking another tool and the Brush is still there; pick one, and it stays.' },
              { k: 'The groups', v: 'Select: Select Shape, Direct Select, Group Select and Lasso, then Move. Draw: Pen, Curvature, Pencil, Blob Brush. Shapes: Rectangle, Ellipse, Polygon, Star, Line, Arc, Spiral, Rectangular Grid. Connector. Modify: Scissors and Knife, Width, Shape Builder, Rotate, Reflect, Scale. Type: Text and Type on a Path. Then the Eyedropper and Artboard, the selection tools, and Pan, Clear layer and Zen mode.' },
              { k: 'Customise the toolbar', v: 'Click the VECTOR heading at the top of the dock (or Settings ▸ Interface ▸ Vector toolbar tools, or Customise the vector toolbar in the command palette) and untick the tools you do not use. A group whose tools are all unticked leaves the dock. Reset shows every tool again. It is kept on this device. Navigation, the selection tools, undo and redo are shared with the paint dock and always show.' },
              { k: 'Buttons with a corner mark', v: 'A small triangle in a button’s corner means it holds a group of tools, as in Illustrator. Click it to use the tool it shows (the last one you picked from the group). Click it again while it is in use, right-click it, or press and hold it (finger or pen) to open the group: every tool is listed by name, and the one you pick becomes the button’s face. Esc or a click elsewhere closes it.' },
              { k: 'A painting tool on a vector layer', v: 'Press B, E, G or another painting shortcut, or pick a painting tool from the command palette, while a vector layer is selected, and a notice offers New paint layer above (adds one and picks the tool) or Convert to paint (turns this layer into pixels and picks the tool). The current tool stays until you choose. The same notice appears if you touch a vector layer with a painting tool picked.' },
              { k: 'V and A on a vector layer', v: 'As in Illustrator, Affinity and Figma: V is Select Shape (click a shape to pick it, drag to move it) and A is Direct Select. Pressing A again switches back to Select Shape. On a paint layer V is still Move / Transform. To move or transform a whole vector layer, use the Move button in the Select group, Ctrl/⌘+T in the installed app, or pick several layers in the Layers panel and press V: they move as one.' },
              { k: 'Direct Select', v: 'In the Select group (or press A on a vector layer; A again goes back to Select Shape). One click on a shape shows its points straight away, ready to drag a point or a handle, where plain Select Shape needs a double-click. A drag that starts on a shape still moves it. On a touch screen, a double-tap works in plain Select Shape too, even when the two taps land a little apart.' },
              { k: 'Group Select', v: 'In the Select group. A click picks one shape even when it is inside a group (plain Select Shape picks the whole group). Click the same shape again and the selection grows to its group; again, to the group around that. A drag on the selection moves it, as in Select Shape.' },
              { k: 'Lasso', v: 'In the Select group. Draw a loop round shapes to select them: any shape the loop touches or goes round is picked, as a marquee picks what it touches, and a loop drawn inside a big shape picks it too. Shift adds to the selection.' },
              { k: 'Smooth', v: 'In the Draw group. Drag along a path’s outline: the part under the drag is redrawn with fewer points and gentler curves, and its ends stay where they were and still join the rest smoothly. Drag again to smooth more. It works on the selected shapes, or on any shape when nothing is selected. A circle or a clean curve is left as it is.' },
              { k: 'Path Eraser', v: 'In the Draw group. Drag across a path’s outline to erase that part: a closed shape opens there, a line splits into two shapes. The erased band follows the drag (about 6 screen px wide each side, 12 with a finger). Works on the selection, or on any shape when nothing is selected. A width profile on the stroke is dropped from the pieces.' },
              { k: 'Join', v: 'In the Draw group. Drag from one open end of a path to an open end of another: they become one path (ends that touch merge into one point; a gap gets a straight segment). Drag from a path’s end to its own other end to close it. The joined path keeps the style of the shape in front. For two picked points while editing points, use Join in the task bar or the Object menu instead.' },
              { k: 'Free Transform', v: 'In the Modify group. Works like Select Shape, with one addition: a side handle also slants. Drag a side handle across the side to stretch, along it to shear (slant), or both at once; Shift keeps only the larger of the two, Alt works from the centre. Corners resize and the knob or the area just beyond a corner turns, as with Select. Free Distort and Perspective (moving one corner on its own) are planned for later.' },
              { k: 'Distort', v: 'In the Modify group. Select shapes, pick Distort, then drag a point of the blue grid over them: everything inside bends with it. The options bar picks the kind — Free distort (four corners; lines bend unless parallel to a side), Perspective (four corners; straight lines stay straight and the far side shrinks, for signs and floors seen at an angle) or Mesh (a grid of Rows × Cols cells, 1–8 each; the outline bends smoothly through every point). It is a live effect: the shape keeps its own points (Direct Select still edits them, and the distortion follows), moving, turning or resizing the shape takes its distortion along, and several shapes distorted together bend as one piece. Change the kind or the Rows / Cols later and the grid changes while keeping the look as far as the new grid can. Reset takes the distortion off; Expand makes the distorted outline the shape’s own points. One undo step per drag. On a touch screen a finger may land a little off a point. The Appearance panel lists it under Effects, where the eye hides it and the bin removes it. SVG and PDF export write the distorted outline.' },
              { k: 'Blend', v: 'In the Modify group (Illustrator’s Object › Blend). In-between shapes from one shape to another: the outline, the fill and stroke colours, opacity and stroke width change step by step — a square that turns into a circle, a colour that fades into another, a row of shapes that grows. Tap one shape with the Blend tool, then the shape to blend it to; or select two or more shapes and press Ctrl/⌘+Alt+B (also Make Blend in the task bar’s ⋯ menu and the command palette). Three or more ends make a chain, with steps in each gap. The blend is a group: Select Shape picks and moves it whole, Group Select moves one end — and the steps follow, because they are made again from the ends after every change (they are not edited one by one; Expand them for that). While a blend is selected, the options bar shows its Spacing — Specified steps (1–256 per gap), Specified distance (a step every so many px) or Smooth colour (as many steps as the colour change needs, so no band shows) — and Align to page / Align to path. Spine: select the blend and a path, then Spine, and the steps follow that path instead of a straight line (the path loses its paint; with Align to path each step turns with it); Straight goes back to a line and removes the spine path. A dashed line shows the path the steps follow. Reverse swaps the ends’ stacking order. Release (Ctrl/⌘+Alt+Shift+B) takes the steps away and leaves the ends grouped; Expand turns the steps into plain shapes. The outlines are matched point to point and turned so the in-betweens do not twist. Saved drawings open with their steps exactly as saved, and an older version of the app shows them as plain shapes.' },
              { k: 'Puppet Warp', v: 'In the Modify group (Illustrator’s Puppet Warp). Bend shapes by pins, like a sheet of rubber: an arm raised at the elbow, a tail curled, a stem swayed — the tool to pose a drawing for the next frame. Select the shapes, pick Puppet Warp, then tap on them to put pins: a pin left where it is holds that part still. Drag a pin and the shape follows it, the part near it most and the rest smoothly less; a press on the shape where there is no pin puts one there and drags it in the same move. Alt-click a pin to remove it, or pick it (tap it) and press Delete or Remove pin. With one pin a drag only moves the shape; put at least two or three to hold the parts that should stay. Stretch lets pins pulled apart stretch the shape; off (the default), it bends and keeps its size. A faint grid shows how the space bends. It is a live effect: the shape keeps its own points (Direct Select still edits them, and the warp follows), moving, turning or resizing the shape takes the pins and the bend along, and several shapes warped together share one set of pins. Reset puts every pin back where it was put (the shape unbent, the pins kept); Remove takes the warp and its pins off; Expand makes the warped outline the shape’s own points (also in the task bar’s ⋯ menu). One undo step per pin put or dragged. On a touch screen a finger may land a little off a pin. The Appearance panel lists it under Effects, where the eye hides it and the bin removes it. SVG and PDF export write the warped outline. The warp works on the space around the pins, not on the shape’s parts: two arms close together move together, so pin the one that should stay.' },
              { k: 'Art, scatter and pattern brushes', v: 'In the stroke bar, once Stroke is Plain (Illustrator’s art, scatter and pattern brushes): the Brush list makes a vector line draw artwork instead of a plain stroke. Art brushes stretch one piece of artwork along the whole line and bend it to every curve (Taper: thin at both ends; Comet: wide at the start). Scatter brushes place copies along the line (Dots, Leaves, Confetti). Pattern brushes repeat a tile along the line a whole number of times, each tile stretched a little to fit, and wrap a closed shape with no gap (Chain, Zigzag, Stitch). The Width sets the brush’s size (the artwork’s height becomes the line’s width), and a Width tool profile shapes art and pattern brushes too. With a line selected (Select Shape), pick a brush to change it; with a drawing tool, the next lines use it. The ··· button beside the list opens Brush options: Colours — Own keeps the artwork’s colours, Tints colours it from the stroke colour (black becomes the stroke colour, white stays white, greys in between; the built-ins use Tints, so the colour picker recolours them); Flip mirrors it across the line; and for a scatter brush Spacing (from one copy to the next, 100% touching), Scatter (copies move off the line at random), Size ± and Turn ± (random size and turn per copy, the same every time the line is drawn) and Keep copies upright. Make your own: select shapes (any fills and plain strokes, gradients too), then the shape menu’s New Art Brush, New Scatter Brush or New Pattern Brush, or the command palette. The brush is saved with the drawing, listed under This drawing, and picked for the next lines; Brush options renames it or deletes it. Every line keeps its own copy of its brush, so it looks the same pasted into another drawing, and lines drawn with a deleted brush stay as they are. The artwork exports to SVG and PDF as shapes; Expand Appearance makes it plain shapes and Outline Stroke outlines each piece. An older version of the app draws such a line as a plain stroke.' },
              { k: 'Freeform gradients', v: 'Colours at points that blend into each other, the way paint blends (Illustrator’s freeform gradient). Select one shape with Select Shape and set the Fill picker to Freeform, in the options bar or the Properties panel: the shape fills from four colour points, the foreground colour, the background colour, a light tint and a deep one, and the points show on the canvas (the Points button is on). Drag a point to move it. Tap a point to pick it (a yellow ring): the Colour panel shows its colour, and any colour you choose there recolours that point; a run of colour changes is one undo step. Tap the shape anywhere else to add a point in the current colour, and press Delete to remove the picked point (the last one stays). Spread, beside the picker, sets how far the picked point’s colour reaches, from 0.25 to 4 (1 is even with the others). Each pixel mixes every point’s colour, more of the nearer ones, so a pixel on a point is exactly its colour. Esc or the Points button finishes. On a tablet the points are drawn larger and are easier to grab with a finger.' },
              { k: 'Gradient meshes', v: 'A grid of colour points you can bend (Illustrator’s gradient mesh), for soft round shading: a cheek, a fruit, a drop of water. Set the Fill picker to Mesh: the shape fills from a 3×3 grid over its box, the inner points lighter than the fill colour, and the grid shows on the canvas. Drag a point to bend the grid lines through it, and its colour goes with it. Tap a point and choose a colour to recolour it, as with a freeform gradient. Rows and Columns (1 to 12 each) make the grid finer or coarser; the colours are resampled, so the look stays. The grid is a smooth surface through every point, and each patch blends its colours across it. A point dragged inward leaves the rest of the shape in its fill colour. Moving, turning or resizing a shape with a freeform gradient or a mesh takes the colours along. SVG and PDF export write the field as an image cut to the shape (SVG has no mesh that browsers draw); Recolour Artwork reaches every point, and a swatch picked for the fill makes it solid. Brush artwork and drop shadows leave the field out. An older version of the app fills such a shape with its fill colour.' },
              { k: 'Pattern fills', v: 'Fill a shape with artwork tiled across it (Illustrator’s pattern swatches): dots, stripes, checks, a grid, crosshatching, waves, bricks — or your own. Select shapes with Select Shape and set the Fill picker to Pattern (in the options bar or the Properties panel); the shape fills with Dots, and the Pattern list beside the picker changes it. The tiles sit on one grid for the whole drawing, so two shapes with the same pattern line up where they meet, and each tile is cut to its cell. The built-ins draw in tints of the fill colour (black becomes the fill colour, white stays white), so Recolour re-tints them (picking a swatch for the fill makes it solid, as it does a gradient). The ··· button beside the list opens Pattern options: Scale (the tile size, 5–2000%), Angle (turns the pattern inside the shape), Move X / Move Y (slide the tiles, in px) and Colours — Own keeps the artwork’s colours, Tints of the fill colours it. Moving, turning or resizing the shape takes its pattern along, as Illustrator does with Transform patterns on; the options set the pattern on its own. Make your own: draw a motif (any fills and plain strokes, gradients too), select it, then the shape menu’s New Pattern (or the command palette): its box becomes the tile, so leave space around it in the shapes or nudge the pattern with Move X / Y. It is saved with the drawing under This drawing in the Pattern list; Pattern options renames or deletes it. Every shape keeps its own copy of its pattern, so it looks the same pasted into another drawing, and shapes filled with a deleted pattern stay as they are. SVG export writes a <pattern> (Illustrator and Inkscape open it as one); PDF writes the tiles as paths cut to the shape; Expand Appearance makes the tiles plain shapes cut to the shape (the tiles’ lines outlined), one shape per tile. A very fine pattern on a big shape (thousands of tiles) draws in its fill colour until you scale it up. An older version of the app fills such a shape with its colour.' },
              { k: '3D Extrude & Revolve', v: 'Turn flat shapes into shaded solids (Illustrator’s 3D Extrude & Bevel and Revolve, drawn as vector faces). Pick 3D in the Modify group (the block icon). Tap a flat shape, or a group, and it becomes a solid: Extrude pushes it back into a block as deep as Depth; Revolve turns it round an upright axis at its left edge, like a pot on a wheel — draw the right half of a vase and revolve it. Pick Extrude or Revolve in the options bar before tapping, or switch a selected solid between them. Drag the solid to turn it in space: sideways turns it about the upright axis (Y), up and down about the across axis (X); a preview follows the pen and the turn is one undo step. With a solid selected the options bar has Depth (Extrude), Sweep (how far Revolve turns, up to 360°) and Offset (the axis further left, for a ring or a bowl), X / Y / Z turn in degrees, the light (its direction on the page, Strength, and Ambient for how bright the far side stays), Plastic (a shiny highlight; off is matte), Reset view (back to the standard three-quarter view), Release (the flat shapes come back) and Expand (the faces become plain shapes and the flat shape goes). The solid is shaded from the shape’s fill colour (an unfilled line extrudes into a ribbon in its stroke colour); holes in a shape become inner walls. It stays live: the flat shape is kept, not drawn, and every edit to it — Direct Select on its points, a move, a new colour — makes the solid again. Each face is a real shape, so SVG and PDF export write the solid as you see it, and an older version of the app opens the faces as plain shapes (with the flat shape drawn on top). Very detailed revolves are simplified to at most 1500 faces so editing stays quick.' },
              { k: 'Perspective Grid', v: 'Draw shapes on walls and a floor in perspective, and slide them along (Illustrator’s Perspective Grid and Perspective Selection tools). Pick Perspective Grid in the Modify group (the corner-of-a-room icon). The grid uses the drawing’s perspective guide: Grid in the options bar picks 1P (one vanishing point; the front plane faces you and the side and floor run back to the point), 2P (two points on the horizon; verticals stay upright) or 3P (a third point above or below for the verticals). The same points drive the Guides panel’s perspective snapping for brushes, so the painted sketch and the vector shapes agree. The grid shows three planes: the left and right walls (Side and Front in 1P) and the floor, the active one stronger, with the horizon dashed. Plane in the options bar picks the active plane. Drag on empty canvas to draw a rectangle on it: its corners land under the press and the release, in the current fill and stroke. Tap a flat shape (or a group) to put it on the active plane where it shows: its middle stays put and it keeps its size there; drag it and it slides along its plane, getting smaller toward the horizon. A shape already on a plane slides on that plane whichever plane is active. Drag the round dots to move the vanishing points (zoom out to reach points off the page) and the square dot to move the origin, where the walls meet the floor. Moving the grid does not move shapes already on it: each keeps the plane it was put on. With shapes selected the bar also offers Put on plane (for a finger), Depth (moves the plane the selection is on along its normal: a wall further back, a floor lower or higher) and Release (takes it off the grid, keeping how it looks, as plain points). A shape on a plane is a live perspective distortion: its own points stay flat, so Direct Select edits them and the perspective follows, moving it with Select keeps it on its plane, and dragging a corner with Distort takes it off the grid. Moving the vanishing points and the origin is not an undo step (as in the Guides panel); everything done to shapes is. The grid origin is saved with the drawing; SVG and PDF export write the shapes as they look, and an older version of the app opens them with their perspective (as a plain distortion).' },
              { k: 'Live Paint', v: 'Colour the areas that lines close in, as if each area were a shape, while the lines stay ordinary lines you can edit (Illustrator’s Live Paint) — ink a drawing, then colour it like a colouring book. Pick the Live Paint Bucket in the Modify group (paint-bucket icon). The area under the pointer is tinted in the current colour; tap to fill it. The first tap makes a Live Paint group: of the selected lines, or with nothing selected of the layer’s ungrouped shapes (a notice says how many). Tap another area to colour it, or the same one again in another colour. Alt-tap, or turn on Clear in the options bar (for a finger), to take the colour out. Lines that cross, a line ending on another (a T), loops and a line crossing itself all close areas; a shape drawn inside an area leaves a hole in it. Hand-drawn lines rarely meet exactly, so Gap in the options bar closes openings narrower than its value (2 px at first, up to 20): a line end that stops short of another line within Gap still closes the area. It stays live: move a line, drag its points or delete it, and the colours follow — an area a new line cuts in two keeps its colour on both sides, two areas joined by deleting the line between them take one colour, and moving the whole group keeps every colour. Each coloured area is a real shape behind the lines, so Select Shape picks it to give it a gradient, a pattern or an opacity, and that paint follows too. The options bar shows how many areas are coloured, Release (the colours go, the lines stay grouped) and Expand (the areas become plain shapes, no longer live). Everything is one undo step, and the colours export to SVG and PDF and open in an older version of the app as plain filled shapes.' },
              { k: 'Repeat', v: 'In the Modify group (Illustrator’s Object ▸ Repeat), also in the task bar’s ⋯ shape menu and the command palette. Live copies of the selected shapes, laid out three ways: Radial (round a circle below the shapes, the original at the top: petals, a clock face, a wheel), Grid (rows and columns: tiles, a crowd, a pattern) or Mirror (one mirrored copy beside them: the other half of a face or a butterfly). Select the shapes, pick Repeat, then tap Radial, Grid or Mirror. The options bar then changes the layout and its numbers: Instances (2–64) and Radius for Radial; Columns, Rows (1–32 each) and Gap X / Gap Y for Grid (below 0 the copies overlap); Offset and Angle (the mirror line’s tilt) for Mirror. It stays live: the copies are made again from the shapes after every change, so edit a shape — its points (Direct Select), colour, stroke or effects — and every copy follows. Tap a copy with Group Select and drag it: its shape moves and the copies with it. Select moves, turns or resizes the whole repeat as one. Release takes the copies away (the shapes stay grouped); Expand makes them plain shapes. Alt-drag or copy and paste a whole repeat to get a second one. Several shapes repeat together, each copy keeping its own paint; a repeat inside a repeat works too (a grid of radial flowers). The copies are real shapes, so they print, export to SVG and PDF, and open in an older version of the app as plain shapes. One undo step per change.' },
              { k: 'Rotate, Reflect and Scale', v: 'In the Modify group; they work on the selected shapes (select them first with Select or the Lasso). A blue crosshair marks the reference point: the centre of the selection, until you click somewhere to move it. Rotate: drag round the point to turn the shapes (Shift: 15° steps). Reflect: drag to aim a mirror line through the point; the shapes flip across it (Shift: 45° steps). Scale: drag away from the point to grow, towards it to shrink; each direction scales on its own, Shift keeps the proportions, and dragging past the point mirrors. Each drag is one undo step, and Transform Again (Ctrl/⌘+D) repeats it.' },
              { k: 'Type on a Path', v: 'In the Type group. Click the outline of a shape or a line and text runs along it, ready to type (the same as Type on a path in the shape menu). The text stays linked to the shape: reshape the path and the text follows.' },
              { k: 'Arc', v: 'In the Shapes group, vector layers only. Drag from one end to the other: a quarter curve that bulges away from the corner the drag makes (drag right and down for ⌒, down and right for a ( shape). Shift makes it a quarter circle. It is an open path with two points, so Direct Select or the Pen reshapes it.' },
              { k: 'Spiral', v: 'In the Shapes group, vector layers only. Press at the centre and drag out: the cursor is the outer end, and the spiral winds inwards clockwise. Segments (2–40) is how many quarter turns it makes; Decay (5–95 %) is each turn’s size as a percent of the one before — lower winds in faster. Shift turns it in 45° steps.' },
              { k: 'Rectangular Grid', v: 'In the Shapes group, vector layers only. Drag a box (Shift: square, Alt: from the centre) split into Columns and Rows (1–50 each). It is one object — the frame and the inner lines — so it moves, scales and restyles as one; Direct Select edits single lines. It is never filled.' },
              { k: 'Arc, Spiral or Grid on a paint layer', v: 'They make editable vector shapes, so on a paint layer a drag draws nothing and a notice offers New vector layer above.' },
              { k: 'The task bar', v: 'Select shapes with Select Shape and a short bar appears just under them with the likely next steps. Two or more shapes: Unite, Minus Front, Group, Clipping mask and Compound path. One shape: Edit points and Ungroup. Always: Join, Delete and More (the full shape menu: Simplify, Offset Path, Outline Stroke, Round Corners, arrange and the rest). It moves above the shapes when there is no room below, hides while you drag on the canvas, and hides while points, cutting, Width or Shape Builder are in use. On a touch screen its buttons are finger-sized.' },
            ]}
          />

          <h3>Stroke and fill</h3>
          <PropTable
            rows={[
              { k: 'Stroke', v: 'Brush draws the line with your current brush, so it keeps the nib’s texture. Plain is an exact line: width, line ends (round, butt, square), corners (round, miter, bevel), dashes and arrowheads, sharp at any zoom. Arrowheads go on the ends of open lines only — a closed shape has no ends — and take the line’s colour; the line stops inside the head, so a see-through line does not show darker where they meet. They scale with the line width, export to SVG and PDF, and Outline Stroke and Expand Appearance turn them into filled shapes. With shapes selected, changing the stroke settings restyles all of them; the bar shows the stroke of the shape you picked.' },
              { k: 'Fill', v: 'The Fill picker sets None, Solid, Linear, Radial, Freeform (colour points that blend — see Freeform gradients), Mesh (a bendable grid of colours — see Gradient meshes) or Pattern (artwork tiled across the shape — see Pattern fills). Fill FG / BG chooses whether a new solid fill takes the foreground or the background colour, so an outline and its fill can differ. Recolour paints the strokes in the foreground colour and fills in the Fill FG / BG swatch.' },
              { k: 'Gradients', v: 'Linear or Radial runs from the foreground to the background colour across the shape. Aim gradient (beside the picker) shows the start (a circle) and end (a square): drag on the canvas from where it should start to where it should end, or drag either end; Shift snaps to 45°; Esc or a click finishes. Colours… opens the Colour panel’s Gradient section on the shape: click the bar to add a stop, drag stops and midpoints, set each stop’s colour and opacity, use presets, Reverse. A gradient moves, scales and rotates with its shape.' },
            ]}
          />

          <h3>Move, scale, rotate, arrange</h3>
          <PropTable
            rows={[
              { k: 'Move', v: 'Drag a selected shape; all the selected shapes move together. Alt+drag drags off a copy and leaves the original.' },
              { k: 'Scale', v: 'Drag a corner handle to scale from the opposite corner, an edge handle to scale one way. Shift keeps the proportions; Alt scales from the centre; dragging past the other side mirrors. Plain line widths and dashes scale with the shape.' },
              { k: 'Rotate', v: 'Drag the round knob above the box; Shift snaps to 15°.' },
              { k: 'Arrange', v: 'Bring to front, forward one step, backward one step, send to back — within the layer. A group moves as a whole.' },
              { k: 'Measurements', v: 'While you drag shapes a small label under the selection shows how far they have moved (Δx, Δy); while you resize them, their width and height — in the units chosen in the Guides panel (px, cm or in).' },
              { k: 'Shapes in the Layers panel', v: 'A vector layer’s row has a ▸ beside it: open it to list the layer’s shapes and groups, top first, with a swatch of each shape’s colour. A click on a row selects that shape — or all of a group — with Select Shape; Shift-click adds or removes. Groups fold with their own ▸; double-click a group’s name to rename it. Each row has an eye and a lock: hidden shapes and groups are not drawn or exported, locked ones cannot be selected on the canvas. Drag a row — or its ⋮⋮ grip, which also works with a finger or a pen on a touch screen — to restack: drop on the upper or lower part of another row to put it above or below, on the middle of a group’s row to put it inside the group. The clip path of a clipping mask is marked (clip).' },
              { k: 'Group', v: 'Ctrl/⌘+G (or Path ▾ ▸ Group) groups the selected shapes: from then on a click on any of them selects the whole group, and moving, scaling, rotating, restyling, arranging and deleting act on all of it. The group takes the place of its topmost shape in the stacking order. Groups nest: grouping a group with other shapes keeps it whole inside the new one. Ctrl/⌘+Shift+G (Path ▾ ▸ Ungroup) undoes the grouping. Groups are saved with the drawing.' },
              { k: 'Inside a group', v: 'Double-click a shape of a group to work inside the group (isolation mode): an orange dashed outline and its name show where you are, clicks select single shapes (or groups nested in it), drags move just those, and Group, Ungroup, Arrange and clipping masks act inside it. Double-click a shape there to edit its points. Esc — or a click on a shape outside the group — leaves it. Double-clicking a shape that is in no group edits its points, as before.' },
              { k: 'Clipping mask', v: 'Select a shape on top and what it should frame, then Ctrl/⌘+7 (or Path ▾ ▸ Make Clipping Mask): the top shape becomes the clip path — it is no longer painted — and everything else shows only inside it, like a photo in a frame. The result is a group; move the clip path (double-click to edit its points) and what shows follows. Ctrl/⌘+Alt+7 (Release Clipping Mask) takes it apart, and the clip path shows its own paint again. Clipping masks nest, and SVG and PDF export keep them; shapes stroked with a textured Brush are clipped on the canvas too (SVG and PDF carry Brush strokes as pixels). In a browser tab Ctrl/⌘ + a digit may switch tabs: use the Path ▾ menu or the desktop app.' },
              { k: 'Compound path', v: 'Ctrl/⌘+8 (or Path ▾ ▸ Make Compound Path) joins the selected shapes into one shape in the topmost one’s style, where overlaps become holes — a donut from two circles, a frame from two rectangles. Ctrl/⌘+Alt+Shift+8 (Release Compound Path) splits it again, one shape per outer outline with its holes. In a browser tab Ctrl/⌘ + a digit may switch tabs instead: use the Path ▾ menu, the desktop app, or rebind the key in Settings.' },
              { k: 'Align and distribute', v: 'With shapes selected, the Transform & Align panel aligns and distributes the shapes themselves, by their outlines, to the canvas or to each other.' },
              { k: 'Smart guides', v: 'While you move or resize shapes, drag a point, draw a shape or click with the Pen, the edges, centres and points line up with the other shapes on visible layers, with text, artboards, the canvas edges and centre, straight guides and (with grid snapping on) the grid. A thin magenta line shows what lined up, and a ring shows a point landing on another point. Moving a shape also keeps equal spacing: dropped between two shapes of a row it snaps to the middle, so both gaps match, and beyond a row’s last shape it snaps to repeat the gap already in the row — the matching gaps are marked with short magenta bars. Turning shapes with the rotate knob, their straight edges snap parallel to other shapes’ straight edges, or level or upright, within about 2° — the edge they lined up with is drawn and the angle shows beside them (Shift still turns in 15° steps). Dragging a text object with the Text tool lines it up with shapes, other text and guides the same way. They pull within about 6 screen pixels at any zoom. Hold Ctrl/⌘ while dragging to place something freely; Ctrl/⌘+U, View ▸ Smart guides or the command palette turns them off and on (remembered). Artboards snap to shapes too.' },
            ]}
          />

          <h3>Editing points</h3>
          <p>
            Double-click a shape (or select it and press <kbd>Enter</kbd>, or the
            Edit points button) to show its points: white squares for corners,
            blue for smooth points, with their curve handles.
          </p>
          <PropTable
            rows={[
              { k: 'Drag a point or handle', v: 'Reshapes the curve. A smooth point’s handles stay in line; Alt+drag a handle breaks them apart. Shift snaps a handle to 45°.' },
              { k: 'Alt+click', v: 'On a point: switch it between corner and smooth. On the outline: add a point there, without changing the curve.' },
              { k: 'Ctrl/⌘+click a point', v: 'Delete it (a path keeps at least two points).' },
              { k: 'On a tablet', v: 'The Edit picker beside the button (Move, Add pt, Delete pt, Corner⇄Smooth) does the same with a plain tap.' },
              { k: 'Select points', v: 'Click a point to select it, Shift+click to add or drop one, or drag a box around several (start on empty canvas). Selected points have an orange ring. Drag any selected point and they all move together; a click on one of them, without dragging, selects just it. Delete removes the selected points and keeps the outline going round them; a shape left with no points goes.' },
              { k: 'Average…', v: 'With two or more points selected, the Average… menu moves them to their average position: Level (one height), Upright (one column), or One spot (all on the same point). Their handles move with them. Illustrator’s Object ▸ Path ▸ Average.' },
              { k: 'Join end points', v: 'Select two end points of open paths in the shape (click, then Shift+click) and press Ctrl/⌘+Alt+J (or Path ▾ ▸ Join): the two ends of one path close it; ends of two paths connect into one, turning one around if needed. Ends that touch become a single point.' },
              { k: 'Finish', v: 'Esc, or a click away from the shape. Dragging the outline away from the points still moves the shape. Each change is one undo step.' },
            ]}
          />

          <h3>Combine: Pathfinder</h3>
          <p>With two or more shapes selected, the Pathfinder buttons combine them, as in Illustrator.</p>
          <PropTable
            rows={[
              { k: 'Unite', v: 'Merge them into one shape.' },
              { k: 'Minus Front', v: 'Cut the shapes in front out of the backmost one.' },
              { k: 'Intersect', v: 'Keep only where they all overlap.' },
              { k: 'Exclude', v: 'Keep where an odd number overlap, so the overlaps become holes.' },
              { k: 'Divide', v: 'Split them into every piece their outlines make (up to 8 shapes at a time); each piece takes the colour of the shape on top of it.' },
              { k: 'The result', v: 'Takes the front shape’s style (Minus Front keeps the back one’s), sits where the selection was in the stack, and is selected. Curves stay curves: a circle with a bite out of it is a few smooth points with sharp corners at the cut. One undo step.' },
            ]}
          />

          <h3>Shape Builder</h3>
          <p>
            Pathfinder works on whole shapes; Shape Builder works on the pieces
            their outlines make. Select two or more shapes and press{' '}
            <kbd>Shift</kbd>+<kbd>M</kbd> (or the Shape Builder button beside
            Pathfinder). The pieces show as dashed outlines, and the one under
            the pointer lights up.
          </p>
          <PropTable
            rows={[
              { k: 'Merge', v: 'Drag across pieces: every piece you cross becomes one shape, in the colour of the piece you started on. The shapes it took from keep the rest, in their own style.' },
              { k: 'Separate', v: 'Click one piece (no drag) to make it its own shape.' },
              { k: 'Delete', v: 'Alt+drag across pieces, or Alt+click one, to remove them.' },
              { k: 'Keep going', v: 'It stays on, working on the result, until Esc, the button again, or fewer than two shapes are left. Each drag is one undo step. Up to 8 shapes at a time.' },
            ]}
          />

          <h3>Cut: Scissors and Knife</h3>
          <p>
            Press <kbd>C</kbd>, or the scissors button in the options bar, to
            cut shapes. The mode stays on for as many cuts as you like, until{' '}
            <kbd>Esc</kbd> or the button again. It cuts the selected shapes, or
            every shape on the layer when nothing is selected.
          </p>
          <PropTable
            rows={[
              { k: 'Click an outline (Scissors)', v: 'Cuts the path exactly where you click — in the middle of a curve too, without moving it. A closed shape opens there (its start and end are the cut point); an open path becomes two paths. The pieces keep the look of the original.' },
              { k: 'Drag across (Knife)', v: 'Drag a line across closed or filled shapes: each one the line crosses all the way is cut into separate shapes along it, each with the original’s fill and stroke. A drag that stops inside a shape leaves that shape alone. Hold Alt while dragging to cut in a straight line from where you pressed.' },
              { k: 'Undo', v: 'Each click or drag is one undo step, however many shapes it cut.' },
            ]}
          />

          <h3>Offset and outline</h3>
          <PropTable
            rows={[
              { k: 'Simplify…', v: 'Path ▾ ▸ Simplify… redraws each selected shape with as few points as keep its outline within the Precision you set (in pixels; 1 is a good start, smaller keeps more detail). Corners stay sharp and exactly where they were; only the points along curves and straight runs are thinned, so a traced or imported shape with hundreds of points becomes a handful you can edit. A shape that is already as simple as it gets is left alone, and a notice says how many points went (for example 720 → 4). One undo step; the precision is remembered.' },
              { k: 'Round Corners…', v: 'Path ▾ ▸ Round Corners… turns every corner of the selected shapes into a circular arc of the Radius you give, tangent to both sides, so a rectangle becomes a rounded rectangle and a star gets soft tips. Curved sides keep their curve; the ends of an open path are left alone. Where a side is shorter than two radii, its corners meet in the middle (a square rounded by half its side becomes a circle). The result is ordinary points — edit them like any other. One undo step; the radius is remembered.' },
              { k: 'Join', v: 'Path ▾ ▸ Join (Ctrl/⌘+Alt+J; Ctrl/⌘+J is Copy to new layer here, as in Photoshop) with one open path selected closes it with a straight side; with two open paths selected it connects them at their nearest ends into one path, turning either around if needed. Ends that already touch become a single point. The joined path takes the look of the front one. Closed shapes and compound shapes are not joined — a notice says why.' },
              { k: 'Offset Path…', v: 'Path ▾ ▸ Offset Path… asks for a distance and adds a new shape that far outside each selected shape (a negative distance goes inside), with round corners — behind the original for an outward offset, in front for an inward one. The originals stay; the distance is remembered.' },
              { k: 'Type on Path', v: 'Path ▾ ▸ Type on Path puts text along the selected shape’s outline: a new text layer above, with the editor open on a placeholder — type to replace it. See Type on a path under the Text tool.' },
              { k: 'Outline Stroke', v: 'Path ▾ ▸ Outline Stroke turns each selected shape’s stroke into a filled shape in the stroke’s colour. A filled shape keeps its fill as its own shape underneath. Line ends, corners (round, miter — with its limit — or bevel) and dashes follow the stroke: a dashed line becomes one filled piece per dash.' },
            ]}
          />

          <h3>Artboards</h3>
          <PropTable
            rows={[
              { k: 'Draw', v: 'The Artboard tool (Shift+C, the row of boards in the tool strip): drag on the canvas to draw an artboard. Or pick a size from the options bar’s New… menu (square, portrait and story posts, phone, tablet, desktop, HD, A4, icon) or the + button, and it is placed beside the others. The canvas grows when a board would stick out; the canvas around the boards is the pasteboard, shown dimmed.' },
              { k: 'Move and resize', v: 'Drag a board to move it: with Move artwork on (the default) the artwork goes with it in the same undo step — the paint inside the board, on every unlocked paint layer, the layer masks there (on any unlocked layer; the area the board leaves becomes fully visible), and the vector shapes and text whose middle is on it. The bottom (Background) layer stays, so the paper does not move. Paint goes with the board on and off the canvas: if a board reaches past the canvas edge (after Canvas Size cropped it, say), the paint kept out there moves with it, and paint a move takes past the edge is kept, not cut off. Edges and centres snap to the other boards (a pink line shows the snap). Drag a handle of the selected board to resize it; resized edges snap too.' },
              { k: 'Name and delete', v: 'Rename a board in the options bar. Delete (or the bin) removes the board; its artwork stays. Esc deselects.' },
              { k: 'Duplicate', v: 'Alt+drag a board, or the copy button in the options bar, makes a copy (“… copy”) with its artwork — paint, shapes and text — beside it or where you drop it. Text on a path in the copy keeps its path but is not linked to the original shape.' },
              { k: 'The list', v: 'The Layers panel lists the boards at its top, under Artboards, in export order (the order exports and PDF pages follow). Click a board to select it and bring it to the middle of the view; double-click its name to rename it; drag a row up or down to change the order; the bin deletes the board (its artwork stays). Each is one undo step. The arrow folds the list away. With two or more boards the options bar has the list too, with ‹ › buttons to move the selected board earlier or later.' },
              { k: 'Fit canvas', v: 'The fit button makes the canvas the boards plus a 40 px margin, cropping paint outside that (undo puts it back).' },
              { k: 'Export', v: 'Pick PNG, JPEG, SVG or PDF and press Export (or File ▸ Export artboards as …). Each board becomes its own file named after it, cut from the whole picture; several boards save as one .zip. PNG and JPEG carry the drawing’s DPI and colour profile; an SVG is the full SVG export with its view set to the board.' },
              { k: 'PDF', v: 'PDF puts every board on its own page of one file — a pitch deck, a set of print pages. Each page is the board’s size at the drawing’s DPI (a 2480 × 3508 board at 300 DPI is an A4 page). Vector layers drawn with Plain strokes and fills go in as real paths, with their gradients, opacity and blend modes — sharp at any size and editable in Illustrator; text goes in as real text with its fonts embedded (see File ▸ Export ▸ PDF); paint and Brush strokes go in as their pixels. PDF (flattened image) keeps the old way: one lossless image per page, transparency as white paper.' },
              { k: '1× · 2× · 3×', v: 'Beside the format: export PNG, JPEG or a flattened-image PDF at two or three times each board’s size, for high-density screens. Files end @2x / @3x, the iOS and Figma convention. The bigger sizes are resampled from the drawing’s pixels (smoothly, but they cannot add detail that is not there): draw at the largest size you need, or export SVG, which stays sharp at any size. In a PDF the scale raises the image resolution and leaves the page size alone.' },
              { k: 'Saved', v: 'Artboards are saved with the drawing and in .happypaint files, and canvas size and image size changes move and scale them with everything else.' },
            ]}
          />

          <h3>Symbols</h3>
          <PropTable
            rows={[
              { k: 'New Symbol', v: 'Select shapes, then Path ▾ ▸ New Symbol. They become one copy (an instance) of “Symbol 1”, which selects and moves as one piece.' },
              { k: 'More copies', v: 'Copy and paste, Ctrl/⌘+J, Alt+drag, or Path ▾ ▸ Place Symbol 1 or the Symbols panel (placed in the middle of the view; the menu shows how many copies there are). Each copy can be moved, scaled, rotated or mirrored on its own, on any vector layer.' },
              { k: 'Edit every copy', v: 'Double-click any copy with Select Shape to edit the symbol in place: an orange outline names it, clicks select its parts one at a time, and double-clicking a part edits its points. Recolour, move, reshape or delete parts; when you leave — Esc, a click on another shape, another tool or layer — every other copy is rebuilt to match, keeping its own position, size and angle (a copy inside a group: double-click once to enter the group, again to enter the symbol). Or change one copy without entering it, select the whole copy and choose Path ▾ ▸ Redefine Symbol. Either way, one undo puts the other copies back.' },
              { k: 'Break Link', v: 'Path ▾ ▸ Break Link to Symbol turns the selected copy into plain shapes that select one by one. Pathfinder, Shape Builder, Offset Path and Outline Stroke also give plain shapes.' },
              { k: 'Symbols panel', v: 'Path ▾ ▸ Symbols… lists the drawing’s symbols with a thumbnail and how many copies each has. Place drops a copy in the middle of the view; Edit closes the panel and opens the symbol for editing through one of its copies (on the active layer if it has one), brought to the middle of the view, exactly as double-clicking that copy does — Esc updates every copy (with no copies, place one first); Rename (or double-click the name) renames the symbol and every copy, in one undo step; Delete removes a symbol once it has no copies left.' },
              { k: 'Where they live', v: 'Symbols are saved with the drawing, so one stays listed when its last copy is deleted — place it again any time. Redefine Symbol updates the saved version too, so later copies are the new one. A symbol in shapes pasted from another drawing joins this drawing’s list.' },
              { k: 'SVG', v: 'SVG export writes each symbol once as a <symbol> and every copy as a <use> placed where it is, so Illustrator and Inkscape open them as symbols. A copy that was edited on its own or stretched unevenly goes out as ordinary paths, so the file still looks right. Importing an SVG with <symbol>s brings them in as symbols, with every <use> a copy.' },
            ]}
          />

          <h3>Width tool</h3>
          <p>
            A plain stroke can be wider in some places and thinner in others, as with Illustrator’s Width tool: a brush-like
            swell or taper that stays an exact, editable vector stroke.
          </p>
          <PropTable
            rows={[
              { k: 'Width (Shift+W)', v: 'The Width button in Select Shape’s options bar (or Shift+W) turns it on. Drag on a plain stroke to make it wider or thinner at that spot: the further from the path you drag, the wider it gets. It works on the selected shapes, or on every stroke when nothing is selected. Esc turns it off.' },
              { k: 'Width points', v: 'Each place you set shows as a white dot on the path with a line across the stroke’s width there. Drag either end of the line (or the dot) to change it; Alt+click it to remove it. Between points the width eases smoothly; past the first and last it holds.' },
              { k: 'Profiles', v: 'With shapes selected, the Profile… menu gives their plain strokes a ready-made width: Taper both ends, Taper start, Taper end, Bulge or Pinch. Uniform takes the width profile away. Also in the command palette (Width profile).' },
              { k: 'Plain strokes only', v: 'A Brush stroke draws with the brush’s own size; set the stroke to Plain to shape its width.' },
              { k: 'Export', v: 'SVG and PDF have no variable-width stroke, so a stroke with a width profile goes out as its outline, filled in the stroke colour. Outline Stroke makes the same outline a shape you can edit.' },
              { k: 'Saved', v: 'The width profile is saved with the drawing and in .happypaint files. An older version of HappyPaint opens the file but draws those strokes at an even width.' },
            ]}
          />

          <h3>Appearance: several fills and strokes, and effects</h3>
          <p>
            One shape can carry more than one fill and stroke, as with Illustrator’s Appearance panel: a double outline, a wide
            soft halo behind a crisp line, a tint laid over a fill. It stays one shape you select, move and edit.
          </p>
          <PropTable
            rows={[
              { k: 'Open it', v: 'Select a shape with Select Shape (V), then Path ▾ ▸ Appearance… (or Appearance in the command palette). The panel stays open while you work and follows the selection.' },
              { k: 'The stack', v: 'Rows are listed front first: the top row is drawn last, over the others. The shape’s own fill and stroke — the ones you set in the options bar — are one row, “Shape’s fill & stroke”.' },
              { k: 'Add', v: '+ Fill and + Stroke add one on top, in the foreground colour; a new stroke starts 4 px wide. Strokes in the stack are always plain (exact) strokes.' },
              { k: 'Each row', v: 'The eye shows or hides it; the colour box recolours it; the numbers set its width (px, strokes) and opacity (%); the arrows move it toward the front or the back; the bin deletes it. Move the shape’s own row too, to put an extra stroke or fill behind it. Every change is one undo step.' },
              { k: 'Several shapes', v: 'With more than one shape selected, the first is listed, and each change applies to every selected shape that has that row.' },
              { k: 'Expand Appearance', v: 'Path ▾ ▸ Expand Appearance (or Expand in the panel) turns each fill and stroke into a shape of its own, in the same order, so you can edit them apart.' },
              { k: 'With other tools', v: 'Moving, scaling and rotating scale every stroke and move every gradient in the stack. SVG and PDF export draw every paint (SVG as one group per shape). Outline Stroke outlines every stroke in the stack. Recolour Artwork lists and changes the stack’s colours. Global swatches link to the shape’s own fill and stroke only.' },
              { k: 'Drop shadow', v: 'Effects ▸ + Shadow puts a soft shadow under the whole shape — every fill and stroke as one silhouette. Set its X and Y offset (px), Blur (px), Opacity (%) and colour. It moves, scales and turns with the shape, and is not clickable. SVG export writes it as a filter; PDF as a sharp offset copy (PDF has no blur). It is drawn on vector layers of plain (exact) strokes and fills.' },
              { k: 'Roughen', v: 'Effects ▸ + Roughen gives the edge a hand-made look. Size is how far points may move (px), Detail how many points per 100 px of outline; Smooth makes a wobbly edge instead of a jagged one, and the dice button picks a new random edge. The edge stays the same until you change it. You still edit the clean points (Direct Selection), and the rough edge follows them.' },
              { k: 'Effects, more', v: 'One shadow and one roughen per shape. The eye hides an effect; the bin removes it. Expand Appearance makes a rough edge real points; it keeps a shadow on a shape with no stack, and removes it from one with a stack (a notice says so; undo brings it back). Offset Path, Outline Stroke and the Pathfinder work on the rough edge.' },
              { k: 'Saved', v: 'The stack and the effects are saved with the drawing and in .happypaint files. An older version of HappyPaint opens the file but shows only each shape’s own fill and stroke, without effects.' },
            ]}
          />

          <h3>Image Trace</h3>
          <p>
            Image Trace turns a picture on a paint layer (a scan, a photo, a painted sketch) into filled vector shapes (or, for line art, strokes), as
            Illustrator’s Image Trace and Inkscape’s Trace Bitmap do. The shapes go on a new vector layer, where every other
            vector command works on them.
          </p>
          <PropTable
            rows={[
              { k: 'Open it', v: 'Select a paint layer, then Layer ▸ Image Trace… (or Image Trace in the command palette). It is not offered for groups, text, vector or adjustment layers. It traces the layer’s own pixels: its mask, filters and layer style are not included.' },
              { k: 'Preview', v: 'The dialog shows the shapes as they will come out, with how many shapes and points that is; it updates as you change a setting. Show original swaps in the layer’s pixels to compare.' },
              { k: 'Colour', v: 'The picture is reduced to the number of Colours you set (2–16) and each colour becomes one shape. The shapes are stacked, the colour covering the most area at the bottom, and each shape also covers the colours drawn above it, so no thin gaps open between two colours. Ignore white leaves white areas empty, as paper.' },
              { k: 'Black and white', v: 'Pixels darker than the Threshold become one black shape (transparent pixels count as white). Soft, anti-aliased edges are followed, so a line keeps its weight.' },
              { k: 'Centre line', v: 'For line art (inks, a scanned sketch): each inked line becomes ONE open stroke along its middle, instead of a filled outline with two edges. The stroke is as wide as the ink, tapers where the ink tapers (a width profile you can change with the Width tool), takes the ink’s colour and has round ends. Two lines that cross, or the bar of a T, stay whole strokes through the crossing; a line that meets another ends on it. Threshold sets what counts as ink. Best on clean lines; a filled area comes out as a scribble through its middle.' },
              { k: 'Fit, Corners, Noise', v: 'Fit is how far a curve may stray from the pixels, in px: higher is smoother and uses fewer points. Turns sharper than the Corners angle stay corners; lower it to keep more corners. Noise leaves out specks and fills pinholes smaller than that area (px²).' },
              { k: 'Trace', v: 'Puts the shapes on a new vector layer named after the layer with “(traced)”, just above it; the paint layer stays as it was (hide it to see the shapes alone). One undo step removes it. Large pictures are traced at up to 2048 × 2048 working pixels and scaled back up; that takes a second or two.' },
            ]}
          />

          <h3>Live corners</h3>
          <p>
            A corner can be rounded without changing the shape’s points, as Illustrator’s live corners do: the point stays at the
            sharp corner and remembers a radius, so you can change the rounding — or take it away — at any time.
          </p>
          <PropTable
            rows={[
              { k: 'Corner field', v: 'With Select Shape (V) and shapes selected, the Corner field in the options bar rounds every corner of them: type a radius in pixels (0 = sharp). While editing points it acts on the selected points, or on all the shape’s corners when none is selected. It shows “mixed” when the corners differ.' },
              { k: 'Corner dots', v: 'While editing points (double-click a shape), each corner shows a small ring just inside it. Drag it into the corner to round it, back out to make it sharper; the radius shows as you drag. If that point is one of several selected points, they all round together. A rounded corner’s dot sits at the centre of its arc, filled.' },
              { k: 'Editing', v: 'Move a rounded corner’s point and it stays rounded. Scaling a shape scales its corners with it. A radius bigger than a side allows is limited, so two corners meet in the middle of a short side instead of crossing.' },
              { k: 'Made real', v: 'Cut, Simplify, Round Corners…, Pathfinder, Offset Path and Outline Stroke work on the outline as you see it: their result has the rounding as real points, with no radius left. SVG and PDF export write the rounded outline.' },
              { k: 'Saved', v: 'The radius is saved with the drawing and in .happypaint files. An older version of HappyPaint opens the file but shows those corners sharp.' },
            ]}
          />

          <h3>Global swatches</h3>
          <p>
            A global swatch is a named colour that shapes stay linked to, as in Illustrator: change the swatch and every shape
            painted with it changes too — a brand colour, a skin tone, a sky — on every vector layer, in one undo step.
          </p>
          <PropTable
            rows={[
              { k: 'Open', v: 'Select Shape (V) ▸ Path ▾ ▸ Global Swatches…, or the command palette (“Global Swatches”). The panel lists the drawing’s swatches, each with a white corner, its name and how many fills and strokes use it.' },
              { k: 'Make one', v: 'New makes a swatch in the foreground colour, named Swatch 1, Swatch 2… If shapes are selected, their fill (or stroke — the Fill / Stroke switch at the top) is painted with it and linked at the same time.' },
              { k: 'Paint with one', v: 'Select shapes, pick Fill or Stroke at the top of the panel, and click a swatch’s colour square. A shape without a fill gets one; Stroke leaves a shape with no stroke alone. A gradient fill becomes the solid swatch colour.' },
              { k: 'Change one', v: 'Click the small colour box on its row and choose a colour: every linked fill and stroke follows, on every vector layer and in symbol masters, as one undo step. Shapes on a locked layer keep their colour and stop following it (a note says so).' },
              { k: 'Unlink', v: 'Giving a shape another colour unlinks that part: Recolour with the foreground, a gradient, or any other colour change. The colour stays; it just no longer follows the swatch.' },
              { k: 'Select, rename, delete', v: 'The pointer button selects this layer’s shapes that use the swatch. The pencil (or a double-click on the name) renames it. The bin deletes it: shapes keep the colour they have and are unlinked.' },
              { k: 'Saved', v: 'Swatches and links are saved with the drawing and in .happypaint files. Each shape still stores its own colour, so a drawing looks the same in any version; an older version just doesn’t know about the links. These are the drawing’s own swatches, apart from the colour palettes in the colour panel, which belong to the app.' },
            ]}
          />

          <h3>Transform Each</h3>
          <p>
            Select Shape (V) ▸ Path ▾ ▸ Transform Each… (or the command palette) scales, moves, rotates and reflects every selected
            object about its own reference point, not about the selection as a whole — as Illustrator’s Transform Each does. Use it to
            shrink a row of icons in place, turn every leaf a little differently, or scatter a pattern.
          </p>
          <PropTable
            rows={[
              { k: 'Scale', v: 'Horizontal and vertical, in %. 100 % leaves the size.' },
              { k: 'Move', v: 'Horizontal and vertical, in the ruler units (px, pt, mm, cm or in; type 10mm etc. for another).' },
              { k: 'Rotate', v: 'An angle in degrees, clockwise.' },
              { k: 'Reflect X / Y', v: 'Mirror each object left–right or top–bottom.' },
              { k: 'Reference point', v: 'The 3×3 grid: the point of each object’s own box it turns and scales about (the centre by default).' },
              { k: 'Random', v: 'Each object gets its own amount, between none and the values given: a scale between 100 % and yours, a move between 0 and yours, an angle between 0° and yours. The dice draws new amounts.' },
              { k: 'Objects', v: 'A group moves as one object (inside an isolated group, its members are separate objects); so do the parts of a symbol instance.' },
              { k: 'OK, Copy, Cancel', v: 'The canvas previews as you type. OK keeps it as one undo step. Copy keeps the originals and adds the transformed copies on top, selected (copies of a group come out ungrouped). Cancel, Esc or a click outside puts everything back. The dialog remembers the last values you kept.' },
            ]}
          />

          <h3>Transform Again</h3>
          <p>
            With Select Shape (V) and shapes selected, Ctrl+D (or Path ▾ ▸ Transform Again) repeats the last thing you did to a
            selection: a move, a handle scale, a turn, or Transform Each. Alt+drag a copy 40 px to the right, then press Ctrl+D a
            few times for a row of evenly spaced copies; turn a shape 15° and press Ctrl+D to keep turning it. A scale or a turn
            repeats about the same point of the new selection (the pinned corner, or the centre). A copy repeats as a copy, so the
            new copies are selected and the next Ctrl+D copies them again. Outside Select Shape, or with nothing selected,
            Ctrl+D deselects as before.
          </p>

          <h3>Select Same</h3>
          <p>
            Select Shape (V) ▸ Path ▾ ▸ Select Same picks every shape on the layer that shares something with the selected
            shapes: <b>Fill</b> (the fill colour, or a gradient), <b>Stroke</b> (the stroke colour), <b>Weight</b> (the stroke
            width), <b>Fill &amp; stroke</b> (both), <b>Appearance</b> (every style setting, including effects) or <b>Symbol</b>
            (copies of the same symbol). Colours match at 8 bits a channel and opacity is ignored, as in Illustrator; a shape with
            no fill matches shapes with no fill. Hidden and locked shapes are left out, and a match inside a group selects its
            group, as a click would. The same choices are in the command palette.
          </p>

          <h3>Recolour Artwork</h3>
          <p>
            Select Shape (V) ▸ Path ▾ ▸ Recolour Artwork… (or the command palette) lists every colour in the selected shapes —
            fills, strokes and each gradient stop — once, most used first. Opened from the command palette with nothing selected, it takes every shape on the active vector layer.
            Like Illustrator’s Recolor Artwork, it is the quick way to try a drawing in another colour scheme.
          </p>
          <PropTable
            rows={[
              { k: 'One colour', v: 'Click the box after the arrow and choose a new colour: every fill, stroke and gradient stop in the old colour takes it. The canvas shows it as you pick. The round arrow puts that row back.' },
              { k: 'All at once', v: 'Hue turns every colour around the colour wheel (±180°). Saturation goes toward grey (−100) or full colour (+100); Lightness toward black (−100) or white (+100), in proportion, so nothing clips. They apply on top of the colours you picked; while one is moved, a round dot on each row shows the colour it will end up as.' },
              { k: 'OK, Cancel', v: 'OK keeps it as one undo step. Cancel, Esc or a click outside puts every shape back as it was. Reset clears the picks and the sliders.' },
              { k: 'Global swatches', v: 'A fill or stroke linked to a global swatch that changes colour here is unlinked (it keeps its new colour). To change a swatch everywhere, edit it in Global Swatches instead.' },
            ]}
          />

          <h3>Copy, paste, delete</h3>
          <PropTable
            rows={[
              { k: 'Delete', v: 'Delete or Backspace, the bin button, or Edit ▸ Clear removes the selected shapes. The empty vector layer stays, ready for more.' },
              { k: 'Copy / Cut / Paste', v: 'Ctrl/⌘+C, X and V (or the Edit menu). A copy pastes 10 px along, and each further paste another 10; a cut pastes back where it was. With a paint layer active, the shapes go onto a new vector layer. Copied shapes can be pasted into another open drawing.' },
              { k: 'Duplicate', v: 'Ctrl/⌘+J duplicates the selected shapes 10 px along.' },
            ]}
          />

          <h3>SVG in and out</h3>
          <p>
            File ▸ Import SVG as vector layer… brings shapes in from Illustrator,
            Inkscape or Figma as editable shapes, gradients included. Export →
            SVG writes vector layers drawn with plain strokes as real SVG paths
            (and everything else as pictures), keeping layers, groups, opacity,
            blend modes and masks. See{' '}
            <a href="#documents">Documents, save &amp; export</a> for the details.
          </p>
        </section>

        <section id="guides">
          <h2>Rulers, guides &amp; symmetry</h2>
          <p>
            Non-destructive overlays drawn above the canvas to help you align and
            construct — never part of the artwork or export. Open the{' '}
            <strong>Guides</strong> popover from the top row (it’s a movable,
            maximizable window). Everything here is saved with the drawing, so
            your setup is still there when you come back to it.
          </p>
          <h3>Rulers and guides</h3>
          <p>
            <strong>Shift + R</strong> puts tick bars along the top and left
            edges of the workspace. <strong>Drag from a bar onto the canvas to
            pull out a guide</strong> — from the top bar a horizontal one, from
            the left bar a vertical one. The bars stay on screen however far you
            zoom in and read the drawing's coordinates under them (past its
            edges too, where they go negative), so you can place a guide at an
            exact measurement without zooming out to find the corner. The stretch
            of each bar over the drawing is shaded a little lighter. Once you
            rotate the canvas, the bars move onto the drawing's own top and left
            edges and turn with it, so the numbers still measure the paper rather
            than the screen. Straighten it again and they return to the
            workspace edges.
          </p>
          <PropTable
            rows={[
              { k: 'Units', v: 'px, points, mm, cm or inches: the unit menu in the Transform & Align panel, View ▸ Units, the Guides panel’s Units button, or the command palette. The same units show in the rulers, the measure readout and the X / Y / W / H fields. Points, mm, cm and inches come from the drawing’s DPI, so set that in Document properties first if you are working to a print size. Saved with the drawing.' },
              { k: 'Typing units', v: 'Any length field takes a unit after a number: 10mm, 2in, 2", 12pt, 300px — and they mix: 72pt + 10mm. A number with no unit is in the unit the field shows. Arithmetic works as before: *2, /3, 50%.' },
              { k: 'Edit guides', v: 'Shift+G (or “Edit guides” in the panel) turns on the mode where guides are draggable. Painting is suspended while it is on, so a stroke is never eaten by a guide lying across your artwork. Escape leaves the mode.' },
              { k: 'Move a guide', v: 'In Edit guides, drag it.' },
              { k: 'Any angle', v: 'In Edit guides, drag on empty canvas to draw a guide along the drag — press where you want it anchored and pull in the direction you want it to run. Alt+drag an existing guide to swing it about its anchor. Hold Shift either way to lock to 15° steps, and the status bar shows the angle live as you set it.' },
              { k: 'Delete a guide', v: 'Drag it back onto a ruler, or off the drawing, while moving guides — the universal gesture. “Clear” in the panel removes them all at once.' },
              { k: 'Undo', v: 'Guides are on the same undo stack as your painting, so Ctrl/⌘+Z takes back an accidental nudge or a Clear. A whole drag counts as one step, not one per pixel moved.' },
              { k: 'Lock', v: '“Lock all” makes guides un-draggable while they keep snapping — useful once a layout is settled and you are painting over it. Locked guides draw dashed, in the same colour.' },
              { k: 'Guide colour', v: 'Pick one in the Guides panel. The default blue disappears over blue-heavy artwork, which is exactly when you need to see the guide — set it to something that contrasts with what you are painting. Saved per drawing, like the guides themselves.' },
              { k: 'Guides and canvas size', v: 'Guides stay on the artwork when the canvas changes: Canvas Size with an anchor, cropping and Trim move them with everything else, and Image Size scales them (a diagonal guide keeps running through the same artwork). Undo puts them back with the canvas. A guide that ends up off the canvas is kept until you drag it.' },
              { k: 'Snap to guides', v: 'On by default. A stroke started near a guide begins on it and runs along it, and the Pen tool drops anchors on it. Turn it off in the panel to keep the guides purely visual.' },
              { k: 'Add without a ruler', v: '“Add H” / “Add V” in the panel drop a guide down the middle of the drawing — the way in when you are zoomed too far in to see the edges.' },
              { k: 'Measure', v: 'Shift+D, then drag: the status bar reads the distance (in your chosen units) and the angle, and the line stays on screen until you take another or press Escape. Painting is suspended while measure is on.' },
            ]}
          />
          <h3>Grid, symmetry and perspective</h3>
          <PropTable
            rows={[
              { k: 'Grid', v: 'A reference grid (cell size 4–512 px + subdivisions) that pans/zooms/rotates with the canvas. Optional snap-to-grid. Assignable colour.' },
              { k: 'Symmetry', v: 'Mirrors your strokes live — vertical/horizontal/both (quadrant) for faces & symmetrical design, or radial (2–24 spokes) for mandalas. Y toggles; Shift+Y (or the crosshair) drags the axis to reposition the mirror. Works for brush, eraser, smudge and wet paint. On a vector layer (v0.264.0) it mirrors new shapes: a Rectangle, Ellipse or any shape, a Pencil or Blob Brush stroke and a Pen path each get their copies, as separate shapes, in the same undo step; the shape you drew stays where you put it.' },
              { k: 'Perspective', v: '1–5 vanishing points. Snapping is Off / Soft (nudges a freehand stroke toward the nearest VP, keeping wobble) / Hard (a clean re-aimable line committed on release; it keeps your pen pressure, so a light sketch line stays light). Drag the VPs in “Edit points”.' },
              { k: 'Fish-eye', v: '5-point spherical/curvilinear perspective — curved arc families + radial spokes; strokes can snap to the arcs (Soft/Hard). Density and colours are adjustable.' },
              { k: 'Show guides', v: 'Hide the overlay while keeping snapping active — sketch in perspective with no lines visible.' },
            ]}
          />
        </section>

        <section id="images">
          <h2>Images, camera &amp; reference</h2>
          <PropTable
            rows={[
              { k: 'Insert image', v: 'Add a photo/PNG as a new layer — File ▸ Insert image…, the image button in the tool options row, drag-and-drop onto the canvas, or paste a clipboard image (Ctrl/⌘+V). It’s scaled to fit and centred.' },
              { k: 'New doc from photo', v: 'From the gallery, start a fresh document sized to an image.' },
              { k: 'Camera', v: 'Capture a photo from your device camera straight onto a layer (editor) or as a new document (gallery) — live preview, front/rear toggle. Needs camera permission on a secure (https) page.' },
              { k: 'Copy / cut / paste', v: 'Ctrl/⌘+C / X / V on the selection (or the whole layer) via an internal clipboard; paste a system image with Ctrl/⌘+V. The same four are buttons on the selection strip.' },
              { k: 'Selection to its own layer', v: 'Ctrl/⌘+J copies the selected pixels onto a new layer right above (Layer via Copy); Shift+Ctrl/⌘+J cuts them there (Layer via Cut). One undo step, and the clipboard is left alone. Also the first two buttons on the selection strip, and Duplicate in the three-finger-swipe menu.' },
              { k: 'Copy a layer or group', v: 'Layer ⋯ ▸ Copy layer (Copy group on a folder) takes the whole thing — name, blend mode, opacity, mask, clipping, and for a folder every layer inside. ⋯ ▸ Paste layer above, or Ctrl/⌘+V, puts it back here or in another open drawing. Paste uses whichever you copied last: pixels or a layer.' },
              { k: 'Reference window', v: 'A floating companion panel: import a reference image, pan/zoom it, and eyedrop colours from it into your palette. Draggable/resizable; remembered per document.' },
            ]}
          />
        </section>

        <section id="generate">
          <h2>Procedural FX (Render)</h2>
          <p>
            The menu bar's <strong>Adjust</strong> menu ends with a
            <strong>Render</strong> section. <strong>Light Rays</strong> casts
            god rays from a light you place (click or drag on the canvas): only
            bright areas cast them, so a lit window throws shafts and dark shapes
            cut shadows into them. <strong>Lens Flare</strong> draws a camera
            flare — core, star, halo ring, optional anamorphic streak and ghost
            reflections along the line through the frame centre — onto a new
            layer set to Screen, so it only ever brightens. The rest synthesize
            content onto a new layer: <strong>Clouds</strong>, <strong>Fog</strong>,
            <strong>Smoke</strong>, <strong>Nebula</strong> and
            <strong>Starfield</strong> and <strong>Lightning</strong>, each with a live-preview panel.
          </p>
          <PropTable
            rows={[
              { k: 'New layer', v: 'Every generator makes its own layer above the active one, so it never alters what is below.' },
              { k: 'Region', v: 'With a selection active, the effect fills only the selection; otherwise the whole canvas.' },
              { k: 'Controls', v: 'Scale (feature size), Detail (octaves), Density, Softness, Swirl (domain warp), and two colours the noise blends between.' },
              { k: 'Re-roll', v: 'The 🎲 button picks a new random seed for a fresh pattern; the seed is saved, so the look is reproducible.' },
              { k: 'Presets', v: 'Clouds/Fog/Smoke/Nebula share one fractal-noise field (different scale/detail/warp/colours); Starfield scatters sparse bright points.' },
              { k: 'Lightning', v: 'A branching bolt (top→bottom, Start/End X positions), with Jaggedness, Branches, Glow, Width and colour — a glowing electric arc onto a new layer.' },
            ]}
          />
        </section>

        <section id="recording">
          <h2>Recording &amp; time-lapse</h2>
          <p>
            Record your session and replay or export it as a time-lapse — great
            for process videos and undo-proof history.
          </p>
          <PropTable
            rows={[
              { k: 'Record', v: 'View ▸ Record drawing logs every operation as you paint; a red ● REC chip in the menu bar shows it is on (click it to stop). Recording captures commands, not just frames, so replay is exact.' },
              { k: 'Replay', v: 'Open Replays to play back, scrub the timeline, change speed, and restart.' },
              { k: 'Branch', v: 'Seek to any point and Branch to save that state as a new document — explore a different direction without losing the original.' },
              { k: 'Export', v: 'Save the time-lapse as MP4 (or WebM) or an animated GIF. A portable .happypaint-rec file stores the whole recording.' },
            ]}
          />
        </section>

        <section id="animation">
          <h2>Animation (flipbook)</h2>
          <p>
            Turn a document into a frame-by-frame animation. Open it from the
            <strong>View ▸ Animation</strong> (or Shift + A). Each top-level layer
            becomes a <strong>frame</strong> (a layer <em>group</em> is a frame
            with sub-layers), bottom of the stack first. A timeline strip
            appears at the bottom; painting always lands on the current frame.
            Hiding a frame’s layer takes it out of the animation: playback,
            onion skins and export skip it, and showing it again puts it back
            in its place.
          </p>
          <PropTable
            rows={[
              { k: 'Flipping', v: 'The keys an animator wears out: , and . flip back and forward a frame, < and > jump to the first and last, K plays and pauses, N adds a frame after the current one, O toggles onion skins, Shift + M drops a marker, Alt + , and Alt + . flip marker to marker, Shift + I and Shift + O set the play range, and Shift + A turns animation mode on and off. All of them are rebindable under Settings → Animation.' },
              { k: 'Draw on what you see', v: 'The playhead owns the selection: step to a frame and you are painting on it, and the same holds while playback runs, so you can animate rain, sparks or speed lines by dabbing as the frames go by — the trick Callipeg is known for. A stroke never splits across two frames; whatever frame you started it on gets the whole thing. Selecting a frame’s layer in the Layers panel works the other way round and moves the playhead to it.' },
              { k: 'The ruler', v: 'Above the thumbnails is a ruler with one cell per frame of time: a frame held for six frames is six cells wide, so uneven timing is visible at a glance. Drag anywhere on it to scrub. The thumbnails stay a fixed width on purpose — they are there to identify a drawing, the ruler is there to show timing. Tap the frame count to read the timeline in seconds instead of frames.' },
              { k: 'Tracks (exposure sheet)', v: 'A flipbook is one row of drawings. + Track, beside the frames, turns them into a track and adds an empty one above it to draw on — a clean pass over a rough one, say. Convert to tracks… (in a frame’s ⋮ menu) does just the first half. Either way the timeline becomes a grid: rows are tracks, columns are frames of time. A cell spans however long its drawing is held, and a blank space is a gap — which is the point, because it lets a colour track hold still under a line track that changes every frame. Tap a cell to pick that drawing and that moment; tap a row name to switch to that track without leaving the column you are on. Background and foreground layers stay outside the tracks and show on every frame. Converting changes nothing about your timing: the drawings keep their holds and their order. Onion skins follow the track you are drawing on. Hiding a track in the Layers panel hides that row only — the other tracks keep playing — and a hidden drawing inside a track leaves a gap for its frames, so the timing of the row stays put.' },
              { k: 'Building up tracks', v: '+ Track at the bottom of the grid adds an empty row above the one you are on and moves you onto it, ready to draw — that is how you get a line track over a colour track over a background, each timed separately. Drag a cell along its row to retime that drawing: slide it later to open a gap, pull it back to close one. Dragging is retiming, never reordering, so a drawing cannot overlap or swap places with its neighbours — reordering drawings is still the Layers panel\u2019s job. A short press without movement is still just a tap, so selecting works as before. Tracks, their timing and any gaps are saved with the document.' },
              { k: 'Filling in a row', v: 'A blank cell is a gap: the row draws nothing there. Tap one to go to that column on that row, and double-tap it to add an empty drawing right there \u2014 or use + Drawing to add one at the playhead. Either way it lands only where the row is actually empty; a column that already shows a drawing is not a gap, and happypaint will say so rather than shove the neighbours along. That is the discipline of an exposure sheet: timing changes because you moved something, never as a side effect.' },
              { k: 'Managing the rows', v: 'Hover a row name and three controls appear. \u25b2 and \u25bc move that track in front of or behind the others \u2014 rows are the compositing order, so this is how the line track gets on top of the colour \u2014 and the timing is untouched by it. The bin deletes the track and every drawing on it; the last remaining track is always kept, since a tracks document with no tracks is just a flipbook again. Tap a row name to switch to that track without leaving the column you are on.' },
              { k: 'Retiming cells', v: 'The batch ops work on grid cells too: Shift or Ctrl/Cmd-tap a cell to start a selection, then Duration \u00d7N, Split into \u00d7N, In-between, Duplicate and Delete act on the cells you picked. A selection belongs to one row \u2014 the timing ops read the track you are on \u2014 so modifier-tapping a cell on another row moves you to that row and starts a fresh selection there.' },
              { k: 'Markers', v: 'The ⚑ button drops a marker on the playhead (Shift + M), and the panel there lists them all — rename one, tap its swatch to cycle its colour, tap the frame number to jump to it, or delete it. Markers show as coloured tabs on the ruler and belong to the ruler, not to the drawings: retiming or reordering frames leaves them where they are, because they mark a moment in the shot. Alt + , and Alt + . flip from marker to marker, which is how you check a run of key poses.' },
              { k: 'Play range (mark in/out)', v: 'Shift + I sets the in point and Shift + O the out point (both are in the ⚑ panel too). Playback then loops inside that range only, and the ruler hatches the slots outside it. Press play from outside the range and it starts at the in point rather than playing nothing. "Full range" clears it. Markers and the range are saved with the document.' },
              { k: 'Out of pegs', v: 'Animators slide the paper under their hand to keep a head turn on model — draw against a neighbour that sits where you need it rather than where it was drawn. Turn on Out of pegs at the bottom of the onion panel, pick which ghost to move, then drag the canvas: that ghost slides, and your drawing does not move at all. Rotate and Scale turn or resize it. It is purely a display offset — no pixels, no layers and no history are touched — so Reset this / Reset all put everything back exactly. The offsets are saved with the document. Nothing in Procreate does this.' },
              { k: 'Motion keys', v: 'The ◇ button opens Motion: move, turn, scale or fade the whole track you are on over time, without redrawing it (in a flipbook, the frame or background you are on). Each value shows what it is at the playhead. Drag a slider or type a number and that property gets a key at this frame; Add key pins every property here at once, and tapping it again removes them. Go to another frame, change a value, and the drawing travels between the two keys. ‹ and › jump between keys, and the small ◇ beside each value adds or removes the key for just that property. A diamond under a column of the track grid marks a frame with a key.' },
              { k: 'Move a part: arms, wheels, eyes', v: 'Motion can also move one layer or group inside a track. Pick a layer of that part in the Layers panel, and the buttons at the top of the Motion panel show the way down to it, for example Whole track, Figure, Arm, Hand: tap the one that should move. The panel, Move on canvas, routes, curves and Select keys then all work on that part. A part moves inside what holds it, so moves add up: turn the hand, the arm carries it, and the walking figure carries both. If you pick a layer outside the part, that layer becomes the part. It works the same in a flipbook, on the parts of a frame. Everything a part should carry goes in one group with it. Keys belong to the timeline, so a part moves only while its drawing shows.' },
              { k: 'Set the pivot on the canvas', v: 'An arm has to turn at the shoulder. In the Motion panel, scroll down to Set pivot on canvas, then tap or drag where the part should turn: the shoulder, the hip, the hub of a wheel. The orange cross shows the point; tap the button again (or Esc) when it is right. It is one Undo step and nothing paints. Set it before you add rotation, or on a frame where the part is not turned, because moving the pivot of a turned part also shifts the part. Until you set it, a part turns about the middle of what is drawn on it, and a whole track about the middle of the canvas.' },
              { k: 'Example: an arm that swings', v: 'Draw the body on one layer and the arm on another, and put both in a group, so they are one drawing. Pick the arm layer, open Motion and tap the arm’s button. Tap Set pivot on canvas and tap the shoulder. On frame 1 set Rotation to −30, on frame 12 to 30, and on frame 24 to −30 again, with Ease in and out on each. Then tap Whole track and draw a route: the figure travels while its arm swings.' },
              { k: 'Move single vector shapes', v: 'On a vector layer, one shape or a group of shapes can have motion of its own, so a whole figure can live on one layer. Open Motion, choose Select Shape and tap the shape: the buttons at the top of the panel now go on past the layer, for example Whole track, Wheel, Path 2. Tap the one that should move, then set keys, drag it with Move on canvas, draw a route or edit curves as for any part. Group Select takes one shape out of a group. If you select several shapes that are not in a group, tap Group them in the panel: they become one group, and that group is what moves. Until you do, keys move the whole layer. Shapes that move stay sharp at any zoom, connectors stay attached to them, and the shape itself is not changed: Clear motion puts it back where it was drawn.' },
              { k: 'Example: a wheel on a car', v: 'Draw the car body and a wheel with spokes on one vector layer. Select the wheel’s shapes and group them (Ctrl/Cmd + G, or Group in the bar below the shapes). Open Motion and tap the group’s button. On frame 1 set Rotation to 0, on frame 24 to 360, Linear. The wheel turns about its own middle. Then tap Whole track and key X: the car drives and its wheel turns.' },
              { k: 'Edit shapes that move', v: 'Select Shape picks a shape where you see it at the playhead, and a drag, a corner handle or a turn follows your pen there. The edit changes the drawing for the whole animation, not one frame, and the shape’s pivot goes with it; a route stays where it is on the page. To change one moment only, use a key. Edit points, Width, Scissors, Knife, Path Eraser, Smooth, Join and gradient handles work the same way: on the shape where you see it. Two open lines joined with Join meet at the ends you see, and the result keeps the motion of the first. Smart guides do not snap a shape that shows moved. When a group fades, it fades as one picture, so the shapes behind do not show through. Three things still use the shapes as drawn: onion skins, text on a path that moves, and combining shapes that move separately (Shape Builder, Unite and the other Pathfinder commands).' },
              { k: 'Clipped layers that move', v: 'A layer clipped to another moves with it, and can also have keys of its own: it then slides inside the shape and is still cut by its edge. That is how to move a pupil in an eye, or a shine across a window. Give the clipped layer the keys, not the shape. An adjustment layer has no picture of its own, so it cannot be moved.' },
              { k: 'Rows for parts', v: 'In the timeline, each part with keys has its own row under its track, marked ↳. Its diamonds work like a track’s: drag to retime, tap to go there, box-select over several rows. Tap the row’s name to move that part.' },
              { k: 'Move on canvas', v: 'In the Motion panel, Move on canvas turns the canvas into a handle for the track: drag with a finger, the pen or the mouse and the whole track follows, and its X and Y are keyed at the playhead when you lift. A drag is one Undo step, and a tap that does not move keys nothing. While the mode is on nothing paints, and the panel shrinks to a strip with the X / Y readout so the canvas and the timeline stay in view: drag, scrub to the next pose, drag again. Tap the button again, or close the panel, to paint.' },
              { k: 'Draw a route', v: 'In the Motion panel, Draw a route lets you draw the line a track travels along. Draw one stroke on the canvas, from where it starts to where it ends, with a finger, the pen or the mouse. The line is smoothed into a few points, the centre of your drawing is placed on it, and the trip is timed over all the frames the track shows, at an even speed: press Play to see it. End the stroke near where it began to make a loop. If the timeline is a single frame, the drawing is held for 24 frames so there is time to travel. A tap draws nothing, and one Undo takes the route away again. While you draw or edit a route nothing paints, the panel shrinks to a low strip, and two fingers still zoom and slide the canvas.' },
              { k: 'Edit the route', v: 'Once a track has a route, the button says Edit route. Drag a square to move a point; tap one to pick it and its round handles appear, which bend the line. Drag the line itself to move the whole route, or tap it to add a point there, which does not change its shape. Smooth / Corner switches the picked point, and Delete point removes it (a route keeps at least two). Reverse goes the other way, Loop joins the end to the start, Redraw lets you draw the line again and keeps the timing, and Remove takes the route away. Each edit is one Undo step. With a keyboard, Delete removes the picked point, and Esc lets go of it, then leaves the route.' },
              { k: 'Face along the route', v: 'Face along it turns the drawing to point the way it is going, like a car on a road or a fish on a curve. A drawing that faces right needs nothing more. If yours faces another way, set Rotation to make up for it: 180 for one that faces left, 90 for one that faces up. At a corner it turns at once; make the point Smooth for a gradual turn.' },
              { k: 'Speed along the route: Along', v: 'A track with a route has one more value, Along: how far along the line it is, in percent. Drawing a route keys it at 0 on the first frame and 100 on the last. It works like every other value: add a key to be half way at a certain frame, use two keys with the same value to pause, go from 100 back to 0 to return, pick an ease, or shape it in Edit curves. Distance is measured along the line, so adding points never changes the speed. The small dots on the line are frames: close together is slow, far apart is fast, and the orange dot is where the track is now. On a loop, 200 goes round twice. An overshooting ease such as Back runs a little past the end, straight on.' },
              { k: 'Routes and the other values', v: 'The point that rides the line is the Pivot, so move the pivot to choose which part of the drawing stays on it (the feet of a walker, for example). X and Y still work and shift the track off the line: key Y up and down for a bounce while it travels. If the track already had X or Y keys when you drew the route, a note tells you, since they add to it. Scale, Opacity and Rotation work as before. In a flipbook, a route belongs to the frame you are on and is timed over the time that frame is held. Copying Along keys to a track with no route takes the route along.' },
              { k: 'Retime a key', v: 'Drag a key’s diamond along its track row to move it to another frame; every value keyed there travels with it, and the playhead follows. A tap on a diamond goes to that frame. In the Motion panel, Move this key ▸ − 1 frame / + 1 frame does the same for the key at the playhead, which is easier with a finger and is the way to do it in a flipbook; it stops next to another key rather than replacing it. A key dragged onto another key does replace it. Each move is one Undo step.' },
              { k: 'Select keys', v: 'Turn on Select keys in the Motion panel to work on several keys at once. Drag along a track row to box-select the keys it spans (hold Shift to add to the selection), tap a key’s column to add it or take it out, or tap the frame numbers in the panel; All and None do what they say. In a flipbook, use the frame numbers. With a mouse you can also Shift / Ctrl / Cmd-click diamonds without the mode. To pick keys on several tracks, drag over their rows, tap keys on each, or tap All tracks (This track selects only the row you are on); the panel says how many are selected on how many tracks. In a flipbook the selection is on the frame you are on. While the mode is on, the track rows select keys instead of drawings; tap the button again, or close the panel, to go back.' },
              { k: 'Move, stretch, copy keys', v: 'With keys selected, drag any selected diamond, or tap − 1 frame / + 1 frame, to move them all, on every track they are on; the group stops at the first and last frame with its spacing kept. Stretch to sets how many frames there are from the first selected key to the last: the first key stays and the others keep their proportions, so a smaller number makes the move faster and a larger one slower. Keys never end up closer than one frame, and the run stops at the last frame. Copy, then go to a frame and Paste puts the first key there, with values and eases. Keys from one track land on the track you are on, so you can give one track’s move to another. Keys from several tracks keep their timing to each other and go back on their own tracks; if you are on a track that was not copied, they fill the rows from there down. When keys fall past the last frame the timeline gets longer to fit them: whatever shows on the last frame is held on, and Undo takes the extra frames away again. Delete removes the selected keys. Each action is one Undo step.' },
              { k: 'Shortcuts for keys', v: 'With keys selected, or Select keys on: Ctrl/Cmd + A selects every key on every track, Ctrl/Cmd + C copies, Ctrl/Cmd + X cuts, Delete removes, and Esc clears the selection (again: leaves Select keys). Ctrl/Cmd + V pastes at the playhead when keys are what you copied last. These work while the timeline or the Motion panel is the last thing you touched; press the canvas and the same shortcuts copy, clear and select the drawing, as always. Everything here has a button in the panel, so a tablet needs no keyboard.' },
              { k: 'Easing and pivot', v: 'Leaving this key sets how the motion leaves the key at the playhead: Linear (steady), Ease in and out (slow at both ends), Ease in (starts slow), Ease out (ends slow) or Hold (stays still, then jumps at the next key). Rotation and scale turn about the Pivot, a point in document pixels, which you can also place with Set pivot on canvas; Centre puts it in the middle of the canvas, and Drawing puts it at the centre of everything drawn on the track (all its drawings, so it does not jump from one drawing to the next). Rotation is not wrapped: a key at 720° after one at 0° spins twice.' },
              { k: 'Edit curves', v: 'In the Motion panel, Edit curves shows one property as a graph: frames across, its value up. Pick X, Y, Rotation, Scale, Opacity or Along (on a route) at the top (those with keys). Drag a diamond to change that key’s frame and value; it stops one frame before its neighbours, and the property’s keys move without the other properties’. The two round handles shape the stretch from the playhead’s key to the next one: flat is slow, steep is fast, and past the end value is an overshoot. Hold Shift to keep a drag to one direction, and press Esc to drop it. Each drag is one Undo step. Tap empty space to move the playhead. Pinch, scroll or use the magnifiers to zoom in time, drag empty space to look along the timeline, and Fit shows it all.' },
              { k: 'Ready-made eases', v: 'Under the graph, a strip of curves sets how the motion goes from the playhead’s key to the next; swipe it sideways for more. In starts slow, Out ends slow. Sine is the gentlest, then Cubic, Quint and Expo. Back winds up or overshoots, Bounce lands like a ball, and Elastic springs before it settles (Bounce and Elastic have no handles). Tick “Same curve for every property keyed at this frame” to give X and Y the same timing, so a diagonal move stays straight. Save ease… keeps a curve you shaped under a name, first in the strip, for every drawing on this device; its ✕ deletes it.' },
              { k: 'Smooth, and keys on the curve', v: 'Smooth rounds off the corner at a key so the motion flows through it, and flattens it at a peak or a dip. Add key puts a key on the curve at the playhead without changing the motion, ready to be pulled (on a Bounce or Elastic stretch, the part after the new key becomes straight). The Frame and value boxes take exact numbers.' },
              { k: 'Example: a bouncing ball', v: 'Key Y at the top on frame 1 and at the floor on frame 12, then pick Bounce out for frame 1. For a ball that keeps moving across, key X on the same two frames and leave it Linear. For a heavy landing without the bounce, use Cubic in instead: it speeds up all the way to the floor.' },
              { k: 'Motion never moves pixels', v: 'Like out of pegs, motion is shown, not painted: the layers keep their pixels, so Clear motion, which removes every key and the route, puts the drawing back exactly where it was drawn, and every key edit is one Undo step. Playback, scrubbing and every export use the same motion. Drawing on a frame where the track is moved still lands under your pen: the stroke is stored where the track was drawn, so it travels with it. Brush and eraser strokes map this way today; other tools (fill, smudge, selections) still work in the drawing’s own place.' },
              { k: 'Retiming several frames', v: 'The ☑ button turns on frame selection: tap thumbnails to add them (or Shift-tap for a range and Ctrl/Cmd-tap for individual frames without leaving the playhead). Then act on the lot — Duration ×N holds them all, Split into ×N cuts a long exposure into sheets of that length while keeping the total timing, In-between drops an empty frame after each one to draw into, plus Duplicate, Delete and All / Invert. With nothing selected, the ops fall back to the current frame.' },
              { k: 'Frames', v: 'Tap a thumbnail to select a frame; drag to reorder. + adds an empty frame right after the current one and moves onto it. The transport plays/pauses and steps frame-by-frame.' },
              { k: 'Onion skins', v: 'The ⧉ button ghosts neighbouring frames — previous in red, next in green — so you can draw against them. Up to eight each way, with opacity falling off the further a frame is from the one you are on. The on/off switch (also O) keeps your counts for when you turn them back on.' },
              { k: 'Onion bar', v: 'Under the before/after counts is a pip per neighbour (−3 … +3). Tap one to mute just that frame and tap again to bring it back — useful when one drawing in the run is muddying the view. The rest keep their distance fade, so muting −1 does not promote −2 to full strength.' },
              { k: 'Onion colours & placement', v: 'Set your own before/after colours (Reset returns to red/green), or untick Tint to see the neighbours in their original colours — handy for checking shadows and light across frames. Draw in front puts the ghosts over the current frame instead of under it, which is what you want when your drawing is dark enough to swallow them. Hide while scrubbing takes the ghosts out of the way while you drag the ruler.' },
              { k: 'Hold & roles', v: 'A frame’s ⋮ menu: duplicate, hold it for extra time (×N), delete, or mark it Background/Foreground so it shows under/over every frame (a static scene).' },
              { k: 'Playback', v: 'FPS and loop mode (Loop / Ping-pong / Once). Playback and onion skins are preview-only — your layers are never changed.' },
              { k: 'Export the marked range', v: 'With a play range set, the export menu offers “Marked range only” — the stretch you marked to review is the stretch you hand over, instead of the whole shot.' },
              { k: 'Export', v: 'The ⬇ button exports as an animated GIF, MP4/WebM video, a PNG sequence (.zip), or a Standalone HTML player — a single self-contained file that plays offline in any browser (no HappyPaint needed). Pick a background: transparent (kept for GIF/PNG; video falls back to white since video has no alpha), white, or a custom colour. All offline.' },
            ]}
          />
        </section>

        <section id="documents">
          <h2>Documents, save &amp; export</h2>
          <Shot src="new-document-dialog.png" alt="New document dialog" caption="New drawing: size presets, custom size, DPI, bit depth (and colour space on capable browsers)." />
          <p>
            Pixel size sets the canvas resolution; <strong>DPI</strong> only sets
            how big it prints (300 = print, 72 = screen) — it doesn’t change the
            pixels. The dialog previews the physical size live.
          </p>
          <PropTable
            rows={[
              { k: 'New', v: 'Name, size, DPI, bit depth, colour mode (stated: RGB · sRGB), and paper (a swatch grid: Smooth, Cold Press, Hot Press, Rough, Khadi, Washi, Laid, Canvas, Toned Sand, Kraft, Student, Linen). Picking a paper also sets the Background to the paper’s colour, until you pick a colour of your own. The name is focused when the dialog opens, and Enter creates the drawing from any field (Esc closes).' },
              { k: 'Size presets', v: 'Grouped by what you are making. Print has A4, A5, A3, Letter, Legal, Tabloid, 5 × 7 and 8 × 10, each at a real print resolution; Screen has Screen, HD, 4K UHD, Square, Social square and Phone at 72 DPI. Every card shows its pixel dimensions and DPI, because that is what you actually choose on. The bigger sheets are offered at 200 DPI to keep memory down. For any other size, type it in cm, mm, inches or px: a canvas can be as large as your graphics card allows, up to 16384 px per side. If the size you type goes past that, the dialog says so; it never shrinks the canvas without telling you.' },
              { k: 'Saved sizes', v: 'Set any width, height and DPI and press “+ Save” to keep it under the Saved tab — a name field opens straight away (optional; Enter keeps it, leave it empty and the card just reads W × H). “✎” on a card renames it, “✕” removes it. They persist across sessions. Handy if you always work to one client format.' },
              { k: 'Recent sizes', v: 'The last six sizes you made drawings at, newest first, under the Recent tab. Once you have made one, the dialog opens there with your last size already set, so making another at the same size is just Create. A size that matches a preset carries its name (A4, HD…); “✕” on a card forgets it.' },
              { k: 'Size readout', v: 'Pixels, centimetres and inches are shown together and update live, so you never have to switch the Unit control just to check the other measurement. The Orientation buttons (portrait, landscape) flip the width and height to match — A4 portrait to landscape without retyping; the lit one shows the current orientation, and a square canvas lights neither.' },
              { k: 'Paper', v: 'The surface you paint on: twelve choices, each shown as a swatch with a wash across one corner — Smooth, ten real papers (Cold Press, the all-round watercolour sheet; Hot Press, smooth and crisp; Rough, deep and knobbly; Khadi, lumpy handmade rag; Washi, cloudy Japanese kozo with long fibres; Laid, with laid and chain lines; Canvas, a fine plain weave; Toned Sand, a honeycomb tooth on a tan sheet; Kraft, smooth brown recycled; Student, an even machine texture) and Linen. The handmade and recycled sheets carry their own character too — Khadi’s cotton fibres and dark inclusions, Washi’s long silky fibres, Kraft’s streaks and flecks, a cloudy tone on most sheets — drawn into the paper like its relief. The papers are sized in millimetres, so a sheet looks the same at any resolution: at 300 DPI the tooth is large and crisp, at 72 DPI it is a fine grain. Each paper has a sheet colour; New drawing sets the Background to it, and Document properties has Apply paper colour to Background (one undo step). Drawings made before these papers keep their classic Rough, Fine grain or Canvas, which stays in the picker while the drawing uses it. The paper does three things. It is visible: pick Canvas or Linen and the weave is on the canvas straight away, lit as a real surface rather than printed as flat noise, anchored to the drawing so it scales as you zoom. It bites dry media: a pencil or charcoal on Rough breaks up over the ridges the way it does on real cold-press, and each further pass works more graphite into the tooth instead of leaving permanent white specks. And it drives the wet simulation — a rough tooth drinks water so washes dry unevenly, breaks a spreading front into ragged fingers, and granulates pigment into the valleys. Change it any time from Document properties; dried paint keeps the paper it was painted on. Smooth (the default) leaves the canvas perfectly flat. The eraser is never carved by the paper — erasing clears in one pass on any surface. Two controls shape how it reads: Texture scale in Document properties sizes the tooth (drop it for a fine sketching-paper grain, raise it for coarse blotchy cold-press) — it only appears once the paper is something other than Smooth, since a flat surface has no tooth to size — and each brush has its own Paper amount in the brush panel — ink and markers ignore the tooth so they stay high-contrast, pencil and charcoal take it in full.' },
              { k: 'Bit depth', v: '8-bit (standard), 16-bit float (smoother gradients — recommended), or 32-bit float (most precise). Float docs paint and composite in scene-linear light for correct edges and glow. Saving keeps exactly what you painted — every 16- or 32-bit value, colours brighter than white included — in autosave and in .happypaint files. That precision takes room: a float drawing’s saves are about 2× (16-bit) or 5× (32-bit) the size of an 8-bit one. Masks are stored at 8 bits (they are coverage, not colour), and PNG, JPEG and PSD exports are 8-bit. On an 8-bit drawing each stroke is still built at full precision and laid into the layer with a grain too fine to see, so soft brushes fade smoothly instead of in rings.' },
              { k: 'Graphics memory', v: 'The layer you are painting on is a full-canvas image on the graphics card: a 4096 × 4096 layer is 64 MB at 8-bit, 128 MB at 16-bit and 256 MB at 32-bit. Every other layer and mask is kept in compact form, holding only its painted 256 × 256 tiles, so a drawing with many partly painted layers needs far less (a 50-layer 3840 × 2160 16-bit drawing: about 300 MB instead of over 3 GB). Drawings also open in compact form. The picture is exactly the same; Settings ▸ Documents ▸ Compact layer storage turns it off if a drawing ever misbehaves, putting every layer back to full size. The New drawing dialog shows the memory per layer and roughly how many layers fit on this device, and Document Properties shows the whole drawing’s memory (and what a resize or scale would need). These are estimates — browsers don’t report graphics memory — so on a computer a size past the likely budget is flagged, not refused. On iPad and iPhone, and on devices with less than 4 GB of memory, a drawing has a layer limit, as in Procreate: the New drawing dialog shows it, and it depends on the canvas size and bit depth (an A4 300 dpi drawing on a regular iPad allows 26 layers at 8-bit and 11 at 16-bit; a 13-inch iPad allows about twice as many). Adding a layer past the limit is refused with a notice. A drawing that already has more layers keeps them all. If the card really can’t make room for another layer or mask, nothing is added and a notice says so: merge or delete layers, or use a smaller canvas or bit depth.' },
              { k: 'Colour mode', v: 'Documents are always RGB — painting, layers and blending all composite in RGB (like Procreate, and Krita’s default). There is no CMYK working mode; the print path is instead View → Print preview (CMYK proof) to see the ink shift on screen, and Export → TIFF (CMYK) to separate for the press, optionally through your own .icc profile. The New-drawing dialog and Document properties both state the mode so it never has to be inferred.' },
              { k: 'Colour space', v: 'Documents are sRGB. (Wide-gamut Display-P3 support is built into the display pipeline but the selector is hidden until the wide-gamut painting/import side lands — it’d look identical to sRGB until then.)' },
              { k: 'Document properties', v: 'Open it from File ▸ Canvas size, or by clicking the size/DPI in the status bar. It shows colour mode/depth/colour space, changes the paper (the canvas surface updates immediately and wet media re-simulates on the new texture; dried paint keeps the paper it was painted on), sizes its tooth with Texture scale (the slider unlocks as soon as the paper is not Smooth), sets the drawing’s Pigment mixing, and holds the two document-size operations: Resize the canvas (crop/extend with a 3×3 anchor) and Scale the image (resample all layers).' },
              { k: 'Add blending', v: 'Document properties ▸ Add blending (16-bit and 32-bit drawings only) chooses how bright the Add blend mode gets, for layers, groups and brushes. Same as 8-bit, the default for new drawings since v0.272.5, gives full, bright glows and stops at white. Softer (linear light) adds the way light does, so the same glow is dimmer; drawings made before v0.272.5 keep it, so they look as you left them. Switching redraws every layer and group set to Add; paint already merged or flattened stays as it is.' },
              { k: 'Pigment mixing', v: 'Document properties ▸ Pigment mixing chooses how this drawing’s wet paint mixes: live watercolour, the mixer brushes (Acrylic, Gouache, Oil Paint, Block-in and the rest), Smudge with pigment, and the Pigment Glaze blend of the watercolour washes. Spectral, for drawings made since v0.257.0, models each colour as a curve of how much light it reflects across the spectrum, built from seven base paints, and mixes those curves the way pigments absorb light (Kubelka–Munk, after spectral.js). It gives darks and tints their real weight: black and yellow make an olive, navy and white a mid blue, red and yellow an orange, and blue with a little yellow stays a blue-green rather than turning bright green. Spectral, covering is the default for drawings made since v0.271.3. It mixes the same way as Spectral, but white and pale paint have the hiding power of real titanium white: one stroke of white or a light tint over dark paint covers about as well as Classic did. Coloured mixes such as olive, green and orange are the same as in Spectral; tints with white come out a little paler. Classic is the earlier, three-curve model, which every drawing made before v0.257.0 keeps, so new strokes in an old painting mix the way its earlier ones did. Drawings made with Spectral keep Spectral. Switching affects only paint you mix from now on: what is already painted keeps its colours. The choice is saved with the drawing.' },
              { k: 'New area (canvas extension colour)', v: 'When the canvas GROWS, the exposed space is transparent by default. The "New area" picker \u2014 in the Canvas size dialog and in the options row while you drag the edges \u2014 fills it with the background or foreground colour, white or black instead, matching Photoshop\u2019s Canvas extension color. It only paints the BOTTOM layer, the one standing in for Photoshop\u2019s Background; every layer above it stays transparent out there, which is what you want when the layers above are line art.' },
              { k: 'Canvas size', v: 'Three ways to change the artboard without starting a new document, all one undo step and none of them resample the artwork. Type it: width, height and a 3×3 anchor deciding where the existing content sits in the new canvas. Drag it: “Drag the edges on canvas” puts handles on the canvas bounds — pull any edge or corner in to crop or out to add space, watch the live pixel readout, then Enter (or ✓) applies and Esc (or ✕) cancels. Or let the artwork decide: “Trim to artwork” (Photoshop’s Image ▸ Trim) opens the same drag session already set to the visible artwork’s bounds, so you see the crop before it happens — nudge any edge if you like, then ✓ (Enter) applies and ✕ (Esc) cancels. Trim looks at every visible layer, ignores layer masks (they only hide pixels — cropping what a mask could later reveal would be lossy), and says so rather than doing nothing when the artwork already fills the canvas. Cropping never throws art away: what falls outside a smaller canvas stays with its layer, out of sight, and a bigger canvas reveals it again. Guide lines, saved selections and artboards move with the artwork.' },
              { k: 'Autosave', v: 'Your drawing saves to the browser (IndexedDB), so the gallery always has it. Saving runs alongside drawing and writes only what changed, so it never stops your stroke. Settings ▸ Documents ▸ Auto-save picks when: When you pause (the default — a couple of seconds after you stop), Every 2 / 5 / 10 / 15 minutes, or Manual (only Ctrl/Cmd + S). Whatever you pick, switching drawings, going back to the gallery and hiding the tab still save — and if that save fails, the drawing stays open rather than lose the changes. Closing the browser tab with unsaved changes asks first, and an app update waits until your drawing is saved before it reloads (if the drawing can’t be saved, a notice says the update is waiting — use File ▸ Save to keep a copy). If HappyPaint cannot open its storage (a private window, or data saved by a newer version of the app), it still opens and shows “Autosave is off for this session”: you can draw as usual, but the work is kept only until you close the app, so use Save or Export to keep it. Some browsers cannot store pictures in their usual form (Chrome on an iPad, Safari private windows); HappyPaint notices and stores them as plain data instead, so autosave still works there. Offline-capable (PWA) — installable, works without a connection.' },
              { k: 'Reporting a problem', v: 'If something goes wrong, the error screen’s Copy report button (or Help ▸ Copy diagnostic report, or Copy diagnostic report in the command palette, any time) copies a short text report: the app version, your browser and device, the graphics chip and its limits (read from the drawing’s own graphics, and marked unknown if those were lost), how many graphics contexts the page holds, the error, and recent problems such as a graphics reset or a failed save. Paste it into your message to us. It holds no drawing and no document names, and nothing is sent anywhere unless you paste it. A graphics reset is recorded with what was going on (drawing size, layer count, graphics memory, tool, time open) and the last graphics steps before it (the brush stroke, relief, large textures and read-backs), named only, with no picture content. A moment when the app stopped responding (a third of a second or more while it is on screen) is recorded too, with how long it lasted and what was running — a save, a brush stroke, the stroke landing — plus the drawing size, colour depth and layer count; the report also says how many such moments this session had and the longest.' },
              { k: 'Canvas went blank', v: 'If the device takes the drawing’s graphics away (seen on iPad) and the browser does not give them back within a few seconds — even when the browser never says so, and the canvas just turns black — the error screen replaces the blank canvas. Reload brings your drawing back from its last autosave; strokes made since then may be lost. Copy report first if you can, and send it to us. On iPhone and iPad, HappyPaint keeps the graphics memory it uses steady (since 0.253.4) — no antialiasing on the canvas edge while rotated, and working memory kept rather than freed and re-made — because a sudden swing in memory is what makes iOS shut the graphics down. For the same reason, switching drawings or book pages there (since 0.267.0) waits for the drawing you leave to finish its last save and hand its graphics back before the next one opens; the canvas says “Saving the last drawing…” meanwhile, usually for a moment. Before, both drawings could be on the graphics card at once, which reset it on a big 16-bit drawing.' },
              { k: 'Graphics turned off', v: 'After a graphics reset, Safari (and every browser on iPad) can keep graphics off for all pages until it restarts. The error screen then says “The browser has turned graphics off”: reloading will not help. Your work is autosaved. Close the browser fully (on iPad, swipe it away in the app switcher), then open HappyPaint again; if that does not help, restart the device.' },
              { k: 'Desktop app updates', v: 'The desktop app (Windows, macOS, Linux) checks for a new version a few seconds after it starts, and every few hours while it stays open. When there is one, a card in the corner offers Install and restart; nothing installs until you click it. Installing saves your drawing first, downloads the update, checks its signature, installs it and restarts HappyPaint. Later hides the card until you check again: What’s New (tap the version) ▸ Check for updates. On Windows the installer runs and reopens the app. On Linux, a .deb or .rpm install asks for your password, because it installs a system package; the AppImage replaces its own file. Versions before 0.214.0 cannot update themselves: download 0.214.0 once from the Releases page.' },
              { k: 'Two tabs, one drawing', v: 'A drawing is edited in one browser tab (or window) at a time, so two tabs never save over each other. Open a drawing that is already open elsewhere and you get a choice instead of a second editor: Edit here instead (the other tab saves your latest strokes and hands the drawing over), Open a copy here (a new drawing from what was last saved), or Back to gallery. If the other tab doesn’t answer — a tab asleep in the background — you can Take over. Should a save ever find that another tab saved the drawing in the meantime, nothing is overwritten: your version is kept in the gallery as “<name> (conflict copy)”.' },
              { k: '.happypaint', v: 'The portable document file: all layers, masks, groups, editable text, depth/DPI in one file. Reopen it from the gallery — the only format that preserves everything.' },
              { k: 'Save / Save As (Ctrl + S / Ctrl + Shift + S)', v: 'File ▸ Save As… asks where to put the .happypaint file — any folder, any name — and File ▸ Save writes back to that same file without asking again (the first Save of a drawing asks, like Save As). Save also saves the drawing to the browser first, which is what Manual auto-save relies on — even if you cancel the file dialog. Each open drawing remembers its own file until you reload the app. Works in the desktop app and in Chrome / Edge; Firefox and Safari cannot write to a file you picked, so there both download the file instead, to wherever your browser puts downloads.' },
              { k: 'PSD / PSB', v: 'Open any Photoshop .psd or .psb from the gallery (Open file) — RGB, CMYK, Lab, Grayscale, Indexed and Duotone, at 8, 16 or 32 bits — and export back to .psd from the Export dialog. Layers, groups (including Pass Through), every blend mode, opacity, clipping, masks, locks, colour labels, resolution and guides come in and go out. Nothing in the file is lost: each layer keeps its original Photoshop data, so a layer you have not painted on goes back exactly as it came — its 16-bit or CMYK values, and text, smart objects and shapes included — and a file you open and export without changing anything comes back with the same layers, pixels and data. That Photoshop data is stored compactly, without losing any of it: where happypaint’s own copy of a layer holds exactly the same pixels, Photoshop’s second copy isn’t kept, and the rest is compressed better than Photoshop does (a 127 MB PSD came to about a third of the space it took before v0.241.24). The file Photoshop gets back is pixel for pixel the same, though no longer byte for byte, because its compression is redone. A CMYK, Lab or 16-bit file is shown and painted in RGB; a layer you paint on is converted back to the file’s own mode and depth (CMYK through the file’s colour profile). Text, smart objects and shapes show as Photoshop rendered them and can’t be edited here yet — painting on one turns that layer into pixels. Adjustment layers stay live for Invert, Posterize, Threshold, Brightness/Contrast, Levels, Curves, Hue/Saturation and Gradient Map, as do Solid Color and Gradient fill layers; layer styles go both ways as live layer effects (see Layer styles). A document that never was a PSD exports as 8-bit RGB.' },
              { k: 'Full-size picture', v: 'Each .happypaint file you save also holds the finished drawing as one full-size PNG — the same image Export PNG makes, paper and relief included, with its DPI and colour profile. Nothing in happypaint needs it to open the drawing; it is there so the picture can still be seen where the layers can’t be read: by other tools, or by a happypaint that can’t open the file (see Opening .happypaint files). It roughly doubles the size of a drawing with one layer, less with more layers, and adds a moment to each save. Settings ▸ Documents ▸ Save a full-size picture (on) turns it off; the next Save follows the setting. Autosave to the browser never stores it. File ▸ Save book stores one for every page, which makes saving a long book take longer.' },
              { k: 'Keep Photoshop data', v: 'Settings ▸ Documents ▸ Keep Photoshop data (on). Turn it off if you won’t take drawings back to Photoshop: a PSD then opens as plain happypaint layers, takes less space, and exports as a new 8-bit RGB file. For one drawing, Image ▸ Remove Photoshop data… does the same after it is open — it says how much space it frees and asks first, since it can’t be undone. What you see in happypaint doesn’t change either way. A drawing opened from a PSD before version 0.241.24 kept Photoshop’s data at full size; it now shrinks on its own a few seconds after you open it, with nothing lost.' },
              { k: 'Netpbm (.ppm)', v: 'Open .ppm / .pgm / .pbm / .pnm images from the gallery (ASCII P1–P3 and binary P4–P6, 8- or 16-bit) — the image lands on its own layer above a white Background. You can also drop one on the canvas or use Insert image to add it as a layer in the current drawing, and Export → PPM writes an uncompressed portable pixmap (binary P6 or plain-text P3, flattened onto white — no transparency). Handy for graphics/CV tooling browsers can’t display natively.' },
              { k: 'Export image', v: 'A preview at the top of the dialog shows the image as the chosen format will hold it: PNG and PSD keep transparency (shown on a checkerboard), JPEG and PPM are flattened onto white, and TIFF shows the press colours, as in Print preview. Flatten to PNG (keeps transparency) or JPEG (smaller), at 25–200% scale, with the document DPI and an ICC colour profile embedded — other apps and print drivers know the exact size and colour space instead of assuming. Exports carry the surface you painted on: the paper’s tooth and any impasto relief are baked into the file, so a Rough or Linen drawing looks in the export the way it looks on canvas. Press Export and a Save dialog asks where to put the file and what to call it — in the desktop app and in Chrome / Edge. The same goes for every other export: artboards, animations and time-lapses, brushes, palettes and recordings. Firefox and Safari cannot let a page choose a folder, so there the file goes to your browser’s downloads folder; to pick a folder each time, turn on your browser’s “Always ask where to save files” setting.' },
              { k: 'SVG import', v: 'File ▸ Import SVG as vector layer… (or the command palette) reads an SVG from Illustrator, Inkscape, Figma or anywhere else onto a new vector layer named after the file, as editable shapes: paths (every curve and arc command), rectangles (rounded corners too), circles, ellipses, lines, polylines and polygons, through nested groups and their transforms, with fill and stroke colour, linear and radial gradient fills (stops, units, transforms, a radial’s focal point, and pad / reflect / repeat), width, opacity, line ends, corners and dashes. Groups come in as groups (named from Inkscape’s labels or their ids; a group of one shape is not wrapped) and clip-path clipping as clipping masks, so a file exported from here or from Illustrator / Inkscape keeps its structure. Select Shape and the Pen edit them like shapes drawn here, and the whole import is one undo step. Not read: text, embedded images and patterns (a pattern fill arrives as black), masks, filters and CSS style sheets; hidden shapes stay out. A drawing bigger than your canvas is scaled down to fit. In a 16- or 32-bit drawing, half-transparent shapes blend in linear light, so they look a little lighter than in a browser.' },
              { k: 'SVG (vector)', v: 'Export → SVG writes the drawing at full size as an SVG file, the format Illustrator, Inkscape, Figma and browsers share. Vector layers drawn only with Plain strokes and fills become real, editable shapes — their fill, stroke width, line ends, corners and dashes intact. Every other layer goes in as its pixels: paint and text layers, and a vector layer with Brush strokes (a textured line has no SVG equivalent). Layers keep their names (they open as layers in Inkscape), order, groups, opacity, blend modes and masks, and hidden layers come along hidden. Clipping masks and adjustment layers are not kept; smart filters and layer styles are baked into the layer’s pixels.' },
              { k: 'PDF', v: 'Export → PDF writes the whole drawing as one page at its DPI. Vector layers drawn with Plain strokes and fills become real paths (gradients as gradients), every other layer goes in as its pixels, with opacity, blend modes and masks kept. Text goes in as real text — sharp, searchable and copyable, with the glyphs of each font it uses embedded — when happypaint can read the font file: a font you added (file, URL or Google Fonts), Dancing Script, or an installed font in Chrome (allow it when asked). A text layer whose font cannot be read (Sans, Serif and the other built-in names, a bold or italic the font does not have), balloon text, and text with a filter or layer style go in as pixels; Create outlines first to send those as shapes. The PDF is tagged sRGB, the colour space the canvas paints in. For several pages, use artboards (Artboard tool ▸ PDF).' },
              { k: 'Print (CMYK TIFF)', v: 'Export → TIFF (CMYK) writes the file print shops ask for: flattened onto white and separated into C/M/Y/K inks at the document DPI, within a 300% total ink limit and with black kept out of the light tones. It separates through the same press as Print preview, so what you proofed is what you hand over.' },
              { k: 'Press profiles (.icc)', v: 'Load your printer\u2019s CMYK profile (FOGRA, SWOP, GRACoL…) from either View → Print preview → Press, or the TIFF export dialog — it is the same app-wide press either way, and it is remembered between sessions. Print preview and the gamut warning then show exactly that press\u2019s colours, the TIFF separates through the profile, and the profile itself is embedded so prepress reads the intent. Without one, the built-in generic coated press applies.' },
              { k: 'Saving big drawings', v: 'File ▸ Save and Save As open the dialog first and build the file after you choose, showing “Saving the drawing…” meanwhile; layers unchanged since the last autosave are taken from what was already stored, so a big 16-bit drawing saves in seconds rather than minutes. In the desktop app, closing the window while a save is still running waits for it to finish; if it fails, the window stays open so you can save to a file.' },
              { k: 'Storage', v: 'Drawings are kept in the browser’s storage (in the desktop app, the app’s own). happypaint asks for it to be persistent, so it is not cleared when the disk runs low, and warns when it is 80% and 95% full. Settings ▸ Documents ▸ Storage shows how much is used and whether it is persistent; Help ▸ Copy diagnostic report includes it. Save important drawings to .happypaint files as well — a 16-bit drawing the size of an A4 page at 300 dpi with many layers can take a gigabyte.' },
              { k: 'Opening .happypaint files', v: 'Every .happypaint file ever saved opens in this version. Since v0.241.22 files are saved in the format happypaint 1.0 keeps, and versions before v0.241.22 cannot open them. A file that needs a newer happypaint than yours says so, and names what it needs, instead of opening wrong — update the app to open it. (For example, a drawing with art moved past the canvas edge, saved by v0.241.29 or later, stores that art in tiles that older versions can’t read.) A file that was cut short (an interrupted download or copy) still opens with everything saved before the cut; the layers that lost pixels are named when it opens, and the file as it was stored is kept in the gallery as a copy. When a file can’t be opened at all — it needs a newer happypaint, or it is too damaged to read — but was saved with its full-size picture, the picture is shown instead, read-only, with the reason and Export as PNG.' },
              { k: 'Saved by a newer happypaint', v: 'A drawing remembers which version of happypaint last saved it. If an older copy of the app opens it (a tab left open since before an update, or a desktop app that has not updated yet), the drawing does not open: the app shows its thumbnail, says it was saved by a newer happypaint and offers Update happypaint, or Open a copy anyway. The copy may lose what the newer version added; the original stays as it was. The same goes for a .happypaint file from a newer version: update, then open it. If a newer version saves a drawing while an older tab has it open, the older tab stops saving it and keeps its own changes in the gallery as a conflict copy.' },
              { k: 'Google Drive', v: 'Optionally connect Google Drive to save/open .happypaint files in the cloud (client-side, drive.file scope — only files you create).' },
            ]}
          />
        </section>

        <section id="settings">
          <h2>Settings &amp; customization</h2>
          <PropTable
            rows={[
              { k: 'Settings (Ctrl + ,)', v: 'Edit ▸ Settings… opens Settings, as does Ctrl/Cmd + , from anywhere in the editor (the same chord closes it, and it is rebindable under Settings ▸ View). The first section is configurable keyboard shortcuts, grouped as Tools, Brush, View and Animation — click an action to rebind it; duplicate combos are flagged; reset per-action or all. The search box at the top filters everything as you type — a setting’s name or description, a shortcut’s action or its keys; Esc clears it.' },
              { k: 'Brush cursor', v: 'Choose what follows the pointer while a paint tool is active: Ring (an outline at the brush’s size, following the tip shape), Crosshair (a small fixed cross at the exact centre), Ring + crosshair, or Dot. The crosshair earns its keep with a big soft brush, where a wide ring tells you the size but not precisely where the mark lands. The ring, the crosshair and a textured brush’s outline are drawn as a dark line with a thin light edge, so they show on white, black, grey and any colour. Cursor thickness (1–4 px) makes the line heavier; “cursor uses colour” tints it with the paint colour instead. The ring is always the brush’s full size, for a pen and a mouse alike, so it never shrinks to a dot after a light stroke. With a hovering pen (Apple Pencil hover, a tablet pen) and a pressure-sized brush, a fainter dashed ring inside it shows the mark you usually make: the pressure of your recent strokes, averaged, so one hard or light stroke barely moves it. A ring that would be wider than the view shows as the crosshair instead.' },
              { k: 'Follow brush shape', v: 'On by default: the ring is traced from the tip the brush actually stamps, so a leaf brush shows a leaf and a spatter brush shows its specks — the same idea as Photoshop’s brush-tip cursor. The outline sits at half coverage (the part of the dab that reads), which is why a very soft tip draws a little smaller than its nominal size. Round and square tips keep their exact geometric outline either way; turn it off to get a plain circle for every brush.' },
              { k: 'Cursor colour & thickness', v: 'Draw the cursor in the colour you’re painting with instead of the neutral outline — much easier to follow on a busy canvas, and it previews the colour. Thickness (1–4 px) fixes the other common complaint: a hairline outline disappears against a textured canvas or a mid-grey wash.' },
              { k: 'Pen pressure', v: 'Under Settings ▸ Brush: how your pen’s pressure is read, for every brush. The graph shows pen pressure across and brush pressure up. Full pressure at sets how hard you need to press for a full-width line — lower it if you have to bear down to get one. Curve makes the response softer (light touches count more) or firmer. Calibrate: draw a few strokes on the pad at your normal pressure, then Apply, and both are set from what your pen actually sends. Draw on the pad any time to try the result. A brush’s own Pressure setting still shapes the response on top.' },
              { k: 'Drawing sounds', v: 'Off by default, under Settings ▸ Brush. Play sounds makes the pencils, charcoal and chalks, ink nibs, markers and airbrushes sound like the real tool while you draw: the sound follows your speed and pressure (the pencils play slices of a real pencil recording), louder and denser as you draw faster, quiet when the pen is still: it starts within about 25 ms of the pen moving and fades within about 0.1 s of it stopping (plus your speakers’ own delay; Bluetooth headphones add more). Sound volume (default 60%) shows once it is on. All other brushes are silent. On an iPad or iPhone, silent mode mutes it. See Brush engine ▸ Drawing sounds.' },
              { k: 'Rejoin broken pen strokes', v: 'Off by default, under Settings ▸ Brush. Some pens stop reporting contact for a moment when you press lightly, so one slow line comes out as dashes and takes several undos. Turned on, a stroke carries on across a lift that is brief, slow and stays within about 40 screen px, following the path the pen took. The cost: it cannot tell that kind of lift from one you make on purpose, so marks placed close together (hatching, eyelashes, small details when zoomed in) join into a single stroke. Turn it on only if your lines break up; lowering the tip threshold in your tablet driver is the better fix where the driver offers it.' },
              { k: 'QuickShape', v: 'Under Settings ▸ Brush. Snap to a shape when you hold (on by default) turns draw-and-hold off; the hold time (0.4–2 s, default 0.6 s) is how long the pen must stay still before a stroke snaps; Also with a mouse or trackpad (on by default) can be unticked so a trackpad pause never snaps. See Shapes ▸ QuickShape.' },
              { k: 'Undo steps', v: 'How far back Undo and Redo can go — 5 to 1000 steps, 200 by default. Every step keeps the pixels it changed, so a long history on a big canvas costs memory: drop the number if you are working huge and want it back, raise it if you like undoing your way out of a long detour. Steps can still be dropped sooner once they add up to the engine’s memory budget (about 192 MB on a computer, 96 MB on an iPad or iPhone), and lowering the setting discards the oldest steps straight away. Each step keeps only the pixels it actually changed, so a stroke through a big painting costs a fraction of its tiles. Under the setting, a live readout shows how many steps are held and how much memory they use, and a warning appears if memory, not your step count, has started dropping old steps.' },
              { k: 'Interface size', v: 'Settings ▸ Interface, in the desktop app: 75% to 200%. Makes every button, panel and piece of text larger or smaller — for a big or high-resolution screen, or a pen display at arm’s length — the way Krita’s and Photoshop’s UI scaling does. The canvas keeps drawing at your screen’s full resolution at any size. On a narrow window a large size switches to the compact (tablet) layout, as a small screen would. In a browser tab, use the browser’s own zoom (its menu ▸ Zoom), which does the same thing.' },
              { k: 'Theme', v: 'View ▸ Light theme / Dark theme, remembered across sessions.' },
              { k: 'Tool dock layout', v: 'Drag to move, flip vertical/horizontal, and resize the column count (the dotted grip; double-click it for the default) — remembered. Compact icons with a mouse or pen, finger-sized buttons on touch.' },
              { k: 'Floating panels', v: 'The colour picker and Guides panel can be dragged out to float and stay open while you work; their positions persist.' },
              { k: 'Pin a panel', v: 'The pin in a panel’s title (docked or floating) fixes it where it is: while pinned it cannot be dragged, docked, undocked or resized, so it never moves by accident; fold and close still work. A floating group stays put while any panel in it is pinned. Click the pin again to move it. Pins are remembered.' },
              { k: 'Help', v: 'Press ? (or Help ▸ Shortcuts & gestures) for the in-app shortcut & gesture reference at any time. Its Manual button opens this guide in a new tab, so you can read it beside your drawing.' },
            ]}
          />
        </section>

        <section id="licence">
          <h2>Licence</h2>
          <p>
            Help ▸ Licence… (also the gallery footer, About, and the command palette) opens the licence screen. Its
            header shows whether this device is <b>Online</b> or <b>Offline</b>.
          </p>
          <PropTable
            rows={[
              { k: 'Activate', v: 'Enter the email address you bought HappyPaint with and the licence key from your receipt (HP-XXXX-XXXX-XXXX-XXXX). Paste the key any way you like: spaces, dashes and lower case are tidied up for you. Activation needs the internet.' },
              { k: 'Working offline', v: 'Once activated, the licence keeps working without the internet. Whenever the device is online, HappyPaint confirms the licence in the background, about once a day. If it cannot reach the licence server for 30 days in a row, premium features pause until it can; your drawings are never affected.' },
              { k: 'What needs a licence', v: 'The vector tools: new vector layers, Select Shape (and with it point editing, shape gradients, Pathfinder and Shape Builder, Offset Path, Outline Stroke, Simplify, Round Corners and Cut, symbols, type on a path), vector shapes from the Shape tool, the Artboard tool and SVG import as vector shapes. A locked control shows a small lock; using it says what it needs, with a button to enter a licence.' },
              { k: 'Free for everyone', v: 'Everything else: painting, every brush, layers (up to 10 in a drawing), text, the Pen tool, the Shape tool on paint layers, adjustments, and opening, saving and exporting — PNG, JPEG, TIFF, PSD, SVG and artboards. A drawing made with a licence opens, saves and exports without one, vector layers, artboards and all, and a drawing with more than 10 layers opens and saves as it is; only adding more layers is held back.' },
              { k: 'Check now', v: 'Confirms the licence with the server straight away, for example after a long time offline.' },
              { k: 'Remove from this device', v: 'Forgets the licence on this device (asks first) and frees its seat on the licence server, so you can activate the same key on another device. Each key has a set number of devices (seats); activating again on a device that already has the key does not use another. If the server cannot be reached when you remove it, the seat stays in use: write to support@algorisys.com to free it.' },
              { k: 'Devices', v: 'Each browser and each desktop app counts as its own device. The Linux AppImage and the .deb or .rpm install are separate devices too, because they keep separate data.' },
              { k: 'What is sent', v: 'Only your email, licence key and a random ID for this device go to the licence server. Your drawings never leave the device.' },
            ]}
          />
        </section>

        <section id="scripting">
          <h2>Scripting API</h2>
          <p>
            happypaint can be driven from JavaScript: the browser console, a bookmarklet, or a
            test tool such as Playwright. The API is off by default. Turn it on by adding{' '}
            <code>?api=1</code> to the address, before the <code>#</code>: for example{' '}
            <code>https://www.happypaint.art/app/?api=1#/</code>. Open a drawing and{' '}
            <code>window.happypaint</code> is there.
          </p>
          <p>
            Everything it does goes through the same paths as your pen, so a scripted stroke
            uses the current brush, shows up in the layer panel, can be undone, and is
            autosaved. Positions and sizes are in document pixels, whatever the zoom.
            Smoothing and the stabilizer are off for scripted strokes, so the brush follows
            the points exactly.
          </p>
          <PropTable
            rows={[
              { k: 'doc()', v: 'Width, height, the active layer id, and every layer (id, name, visible, opacity, blend mode, kind: layer, group, text, path or adjustment).' },
              { k: 'brushes() / setBrush(id, {size, opacity})', v: 'List the brushes (built-in and your own) and pick one, optionally with a size and opacity. The toolbar follows.' },
              { k: 'setColor("#rrggbb")', v: 'Set the paint colour.' },
              { k: 'stroke(points, options)', v: 'Paint one stroke. A point is [x, y], [x, y, pressure] or {x, y, pressure, tiltX, tiltY, twist}. Pressure is 0 to 1 and defaults to 1; tiltX and tiltY are −1 to 1 (degrees of lean divided by 90); twist is in degrees. Options: color, size, opacity, erase, and simulatePressure for a natural taper at both ends. Painting switches to the Brush tool. Returns false if the active layer cannot be painted (locked, hidden, a group, text, path, or an adjustment layer without its mask selected; erasing on an alpha-locked layer) or you are in the middle of a stroke. Wet and live brushes (watercolour, oils, blenders) paint exactly as they do with a pen: a live wash keeps spreading and settles into the layer over a few seconds. An erase stroke always erases cleanly, whatever the brush.' },
              { k: 'line(x0, y0, x1, y1, options)', v: 'A straight two-point stroke.' },
              { k: 'fill(x, y, {color, tolerance})', v: 'Flood fill from a point, like the Fill tool (its Grow setting applies). Tolerance is 0 to 1 and defaults to the Fill tool’s. Returns false outside the canvas or on a layer that cannot be filled.' },
              { k: 'addLayer(name) / setActiveLayer(id)', v: 'Add a layer above the active one (returns its id; adding and naming is one undo step), or switch layers.' },
              { k: 'setLayerProps(id, {name, opacity, visible, blendMode})', v: 'Change layer settings as one undo step.' },
              { k: 'undo() / redo()', v: 'Step through history. Returns false when there is nothing to undo or redo. Undo right after a live wash dries it, then takes it back.' },
              { k: 'exportPng()', v: 'The flattened drawing as a PNG Blob, as File ▸ Export makes it.' },
              { k: 'version', v: 'The app version.' },
            ]}
          />
          <p>Bad arguments (a missing coordinate, an unknown brush, a malformed colour) throw an error that says what was wrong. After switching drawings, read <code>window.happypaint</code> again: it always belongs to the drawing on screen, and a reference kept from a closed drawing stops working.</p>
          <pre>
            <code>{`const hp = window.happypaint;
hp.setBrush('manga-g-pen', { size: 24 });
hp.addLayer('Waves');
for (let i = 0; i < 5; i++) {
  const pts = [];
  for (let x = 100; x <= 900; x += 10) pts.push([x, 200 + i * 60 + 20 * Math.sin(x / 40)]);
  hp.stroke(pts, { color: '#2b6cb0', simulatePressure: true });
}`}</code>
          </pre>
        </section>

        <section id="shortcuts">
          <h2>Shortcuts &amp; gestures</h2>
          <div class="docs__cols">
            <div>
              <h3>Keyboard</h3>
              <PropTable
                rows={[
                  { k: 'B / E / G / V / S', v: 'Brush / Eraser / Fill / Move / Smudge.' },
                  { k: 'E (hold)', v: 'Temporary eraser — springs back to your drawing tool on release. Tap it to latch instead.' },
                  { k: 'H · Space (hold)', v: 'Pan tool · temporary pan with any tool (middle-mouse drag works too).' },
                  { k: 'T', v: 'Text.' },
                  { k: 'I · Alt+drag', v: 'Eyedropper tool (latched) \u00b7 transient eyedropper from any tool.' },
                  { k: 'M / L / W', v: 'Rect select / Lasso / Magic wand.' },
                  { k: 'P / U / A', v: 'Pen (vector path) / Shape (line, ellipse, rectangle, polygon) / Select Shape (vector shapes).' },
                  { k: '[ / ]', v: 'Brush size down / up. Brush, eraser and smudge each keep their own brush, size and opacity.' },
                  { k: 'Shift+[ / Shift+]', v: 'Brush angle −15° / +15°: turns the tip, shown on the canvas while it changes. No effect on a round tip unless it has Roundness below 100% or an image tip.' },
                  { k: 'F', v: 'Fill mode (silhouette) on/off.' },
                  { k: 'X / D', v: 'Swap foreground and background colour \u00b7 reset them to black on white.' },
                  { k: 'Alt+Backspace / Ctrl+Backspace', v: 'Fill the selection (or layer) with the foreground \u00b7 background colour.' },
                  { k: 'Y / Shift+Y', v: 'Symmetry on/off · move symmetry axis.' },
                  { k: 'Shift+R / Shift+G / Shift+D', v: 'Rulers on/off · edit guides (draw / move / angle) · measure.' },
                  { k: 'Ctrl+Z / Ctrl+Shift+Z', v: 'Undo / Redo.' },
                  { k: 'Ctrl+C / X / V', v: 'Copy / Cut / Paste (selection or layer).' },
                  { k: 'Ctrl+A / Ctrl+D / Ctrl+Shift+I', v: 'Select all / Deselect / Invert.' },
                  { k: '+ / − / 0 / 1 / 5', v: 'Zoom in/out / fit / 100% / reset rotation.' },
                  { k: 'Ctrl/⌘ + = / − / 0', v: 'Zoom in/out / fit — the canvas, not the page.' },
                  { k: 'Ctrl+[ / Ctrl+]', v: 'Rotate canvas ∓15°.' },
                  { k: 'Shift+H / Shift+V', v: 'Flip canvas (mirror the view) horizontally / vertically.' },
                  { k: 'Ctrl+Shift+Alt+E', v: 'Merge visible → new layer (Stamp Visible).' },
                  { k: 'Ctrl+Y', v: 'Grayscale value-check view.' },
                  { k: 'Ctrl+Shift+Y', v: 'Outline view (vector shapes as lines).' },
                  { k: 'Tab', v: 'Zen mode (hide UI).' },
                  { k: 'Delete', v: 'Clear layer.' },
                  { k: 'Ctrl + ,', v: 'Settings — rebind shortcuts, brush ceiling, cursor style, undo depth. Edit ▸ Settings… opens the same dialog.' },
                  { k: '? ', v: 'Help / shortcut reference.' },
                ]}
              />
            </div>
            <div>
              <h3>Touch gestures (Procreate-style)</h3>
              <PropTable
                rows={[
                  { k: 'One finger', v: 'Paint.' },
                  { k: 'Two-finger drag / pinch', v: 'Pan / zoom / rotate.' },
                  { k: 'Quick pinch-in', v: 'Fit to screen.' },
                  { k: 'Two-finger tap', v: 'Undo (hold = repeat).' },
                  { k: 'Three-finger tap', v: 'Redo.' },
                  { k: 'Three-finger swipe down', v: 'Copy/paste pill: Cut · Copy · Duplicate · Paste (honours the selection: Duplicate copies it onto a new layer; Paste drops in as a new layer).' },
                  { k: 'Touch & hold', v: 'Eyedropper (loupe). Suppressed under the Pan tool so a paused finger keeps panning.' },
                  { k: 'Three-finger scrub', v: 'Clear layer.' },
                  { k: 'Four-finger tap', v: 'Toggle UI (zen mode).' },
                  { k: 'Swipe the options row', v: 'A tool with more options than fit across the screen (Selection, Mixer, Shape, Artboard) scrolls its options row sideways: swipe it left or right with a finger. A faded edge shows that more controls are hidden that way.' },
                ]}
              />
              <p class="docs__note">
                On a touch screen the tool options grow to finger size: the row
                is taller, and every dropdown, number field and button in it is
                at least 40 px tall. A checkbox’s whole label is its tap target,
                not just the box. With a mouse the row keeps its compact size.
              </p>
              <p class="docs__note">
                Palm rejection ignores touches while a pen is active, so you can
                rest your hand on the screen while drawing with a stylus.
              </p>
              <p class="docs__note">
                Scrolling with a pen: drag a panel or list up or down with the
                pen, the way a finger does. The content follows the pen, and
                drifting sideways doesn’t stop it. A tap still picks, a
                long-press picks a brush tile up to drag it into a group, and
                sliders keep the pen. (Pens on iPad and Android scroll on their
                own, so this is for desktop pens.)
              </p>
            </div>
          </div>
        </section>

        <footer class="docs__footer">
          HappyPaint v{__APP_VERSION__} · <A href="/">Back to gallery</A>
        </footer>
      </article>
    </main>
  );
};

export default Docs;
