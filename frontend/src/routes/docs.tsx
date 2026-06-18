import { type Component, createSignal, For, onCleanup, onMount } from 'solid-js';
import { A } from '@solidjs/router';
import AppLogo from '../components/app-logo/app-logo';
import './docs.css';

/**
 * Docs — in-app reference manual. Single page with a sticky sidebar table of
 * contents and anchored sections. Screenshots live in public/docs/ and are
 * (re)captured by `bun run capture:docs`. Keep this in sync with features (see
 * CLAUDE.md working agreement).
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

const Shot: Component<{ src: string; alt: string; caption?: string }> = (props) => (
  <figure class="docs__figure">
    <img class="docs__img" src={`./docs/${props.src}`} alt={props.alt} loading="lazy" />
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
  ['layers', 'Layers'],
  ['selections', 'Selections & transform'],
  ['adjustments', 'Adjustments & filters'],
  ['text', 'Text'],
  ['guides', 'Guides & symmetry'],
  ['documents', 'Documents, save & export'],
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
        <header class="docs__hero">
          <h1>HappyPaint — User Guide</h1>
          <p>
            A browser-based raster painting app inspired by Procreate &amp; Krita:
            natural-media brushes, layers with blend modes, pressure/tilt input,
            and multi-touch gestures. This guide documents every tool and setting.
          </p>
        </header>

        <section id="overview">
          <h2>Overview</h2>
          <p>
            Paint on a stack of <strong>layers</strong> with a chosen{' '}
            <strong>tool</strong> (brush, eraser, fill, …). Each layer is a GPU
            texture; the engine composites them through the viewport every frame.
            Documents autosave to your browser (IndexedDB) and can be saved as a
            portable <code>.happypaint</code> file or exported to PNG/JPEG.
          </p>
          <p>
            Coordinate spaces are explicit: <em>screen</em> pixels (what you
            touch) convert to <em>document</em> pixels (the canvas) through the
            viewport transform — so painting stays accurate at any zoom/rotation.
          </p>
        </section>

        <section id="workspace">
          <h2>Workspace</h2>
          <Shot src="editor.png" alt="The HappyPaint editor" caption="The editor: header, floating tool dock, canvas, and layers panel." />
          <ul>
            <li>
              <strong>Header</strong> — document name, brush <em>Size</em> /{' '}
              <em>Opacity</em>, color, brush dynamics, grid, image insert, layers
              toggle, adjustments, save/export, theme, settings, and live zoom.
            </li>
            <li>
              <strong>Tool dock</strong> — a floating, draggable grid of drawing
              tools. Drag the top handle to move it; double-click it (or the
              toggle) to flip vertical/horizontal; drag the dotted right-edge grip
              to change how many icon columns it shows. Layout is remembered.
            </li>
            <li>
              <strong>Status bar</strong> — save state, active tool/brush, color,
              cursor position, document size + DPI, layer count, rotation dial,
              zoom, and undo/redo.
            </li>
            <li>
              <strong>Layers panel</strong> — the layer stack with opacity, blend
              mode, and per-layer actions.
            </li>
          </ul>
        </section>

        <section id="canvas">
          <h2>Canvas &amp; navigation</h2>
          <p>Pan, zoom, and rotate at any time; painting always maps to document space.</p>
          <PropTable
            rows={[
              { k: 'Zoom', v: 'Pinch, Ctrl/⌘+wheel, +/− keys, or the status-bar buttons (5%–6400%).' },
              { k: 'Pan', v: 'Two-finger drag or scroll wheel.' },
              { k: 'Rotate', v: 'Two-finger twist, Shift+wheel, Ctrl+[ / Ctrl+] (15° steps), or the status-bar dial. Snaps near 0/90/180/270°.' },
              { k: 'Fit / 100%', v: 'Quick pinch-in, or 0 (fit) and 1 (100%).' },
              { k: 'Reset rotation', v: '5, or click the rotation dial.' },
              { k: 'Symmetry', v: 'Y toggles symmetry on/off; the status bar has Krita-style vertical/horizontal mirror toggles (combine for a 4-way quadrant). Shift+Y (or the crosshair button) enters “move axis” — drag the canvas to reposition the mirror line. Full modes incl. radial/mandala live in the guides panel.' },
              { k: 'View menu', v: 'The eye button in the header opens a View menu of non-destructive toggles — Grayscale, Fill mode, and Symmetry mirrors — for one-tap access on tablets (kept separate from Adjustments, which bakes pixels).' },
              { k: 'Grayscale view', v: 'Ctrl+Y (or the status-bar contrast toggle) shows the artwork in grayscale to check values — non-destructive: your layers and exports stay in colour.' },
              { k: 'Transparency', v: 'Transparent areas show a checkerboard so you can see the canvas bounds.' },
            ]}
          />
        </section>

        <section id="tools">
          <h2>Tools</h2>
          <Shot src="toolbar.png" alt="Tool dock" caption="The floating tool dock (resize the width to reflow icons)." />
          <p>
            A tool decides what a stroke <em>does</em> on the active layer. The
            brush, eraser and smudge tools share the brush settings (size,
            opacity, dynamics); the others have their own options described below.
          </p>
          <PropTable
            rows={[
              { k: 'Brush (B)', v: 'Lays down the current color with the active brush preset. Pressure and speed drive size/opacity so lines taper naturally.' },
              { k: 'Eraser (E)', v: 'Same brush mechanics, but removes pixels (paints transparency) instead of color — soft brushes erase softly.' },
              { k: 'Fill (G)', v: 'Flood-fills a connected region with the current color. Tolerance controls how different a neighbouring pixel can be and still be filled: low = only near-identical color (stays inside clean outlines), high = bleeds across gradients and anti-aliased edges.' },
              { k: 'Fill mode (F)', v: 'A brush modifier (toggle in the brush panel, the status bar, or press F): instead of painting a textured line, the brush stroke fills its closed silhouette with a solid, hard-edged colour — draw a loop and get a filled shape. Inspired by Alchemy’s silhouette-thumbnailing workflow. A live preview shows while you drag; the fill commits on release as one undo step. Self-crossing scribbles fill their enclosed pockets (even-odd). Works with Symmetry — the silhouette is mirrored across the active axes (mandala / mirror).' },
              { k: 'Move / Transform (V)', v: 'Repositions, scales and rotates the whole layer — or just the selected pixels if there’s a selection. Corner handles scale uniformly, edges stretch one axis, the top handle rotates; Enter applies, Esc reverts.' },
              { k: 'Smudge (S)', v: 'Picks up paint under the brush and drags it, smearing colors into each other (blending, soft shading, hair/fur). Strength sets how much it pulls.' },
              { k: 'Gradient', v: 'Drag a line to lay a linear gradient from the current color to transparent; the drag sets its direction and length. Confined to the selection if one exists.' },
              { k: 'Liquify', v: 'Warps existing pixels like wet paint — Push shoves them along the drag, Twirl swirls around the cursor, Pinch/Expand pull in or push out, Reconstruct eases them back toward the original. Size sets the affected radius; Strength the intensity.' },
              { k: 'Text (T)', v: 'Editable, resolution-independent text layers (see the Text section).' },
              { k: 'Selections', v: 'Limit edits to an area: Rectangle (M), ellipse, lasso (L) for freehand, polygon for straight-edged. Everything outside the selection is protected.' },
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
            can tune and save as your own. Open the brush panel from the header to
            adjust the active brush; the <strong>Library</strong> button holds all
            presets and your saved brushes.
          </p>
          <Shot src="brush-panel.png" alt="Brush settings" caption="The brush panel — a live preview, a scratch ‘Try’ area, and every dynamic." />

          <h3>Creating &amp; saving a brush</h3>
          <ol>
            <li>
              Open the <strong>Library</strong> and pick the preset closest to
              what you want — it loads as the live brush.
            </li>
            <li>
              Tune it with the controls below. The <em>preview</em> at the top of
              the panel shows a sample stroke, and the <em>Try</em> scratch area
              lets you scribble to test the feel without touching your artwork.
            </li>
            <li>
              Reopen the Library, type a name in the <em>“New brush name…”</em>{' '}
              field, and click <strong>Save current</strong> — it captures every
              setting as a new brush under <strong>My brushes</strong>.
            </li>
            <li>
              Custom brushes persist in your browser and can be deleted from the
              library. (Built-in presets can’t be overwritten — saving always
              makes a new brush.)
            </li>
          </ol>
          <p class="docs__note">
            Presets are organised into categories — Sketching, Ink, Marker, Paint,
            Watercolor, Airbrush, Charcoal &amp; Chalk, Texture &amp; FX, Effects —
            each tuned for a different natural-media feel.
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
              { k: 'Opacity', v: 'The stroke’s maximum strength (1–100%): a ceiling that one pass of overlapping stamps won’t exceed — predictable, even coverage.' },
              { k: 'Flow', v: 'Paint laid per stamp (1–100%). Low + overlap = gradual build-up and smooth gradients; high = opaque immediately.' },
              { k: 'Blend', v: 'How the stroke combines with the layer (Normal, Multiply, Screen, …). A Multiply brush deepens shadows; Screen/Add paints glow — without a separate layer.' },
              { k: 'Wash', v: 'Non-buildup mode: coverage tops out at the opacity instead of darkening with every overlap — a flat marker rather than layered ink.' },
              { k: 'Even build', v: 'Smooths build-up so overlapping stamps accumulate evenly regardless of spacing — removes the darker “seams” where dabs overlap; higher = flatter, more uniform coverage.' },
            ]}
          />

          <h3>Tip shape &amp; smoothing</h3>
          <PropTable
            rows={[
              { k: 'Spacing', v: 'Gap between stamps as a fraction of size (2–200%). Tight = a smooth solid line; wide = a dotted/stamped trail.' },
              { k: 'Hardness', v: 'Edge falloff (0–100). 0 is a soft airbrushed edge that fades to nothing; 100 is a crisp, defined edge.' },
              { k: 'Smooth', v: 'Stabilizes shaky input (0–100%). Higher irons jitter into clean curves but adds a little lag/“pull” behind the cursor.' },
            ]}
          />

          <h3>Pressure &amp; tilt</h3>
          <p>
            How a pen’s pressure and tilt drive the brush. (No pressure hardware?
            Speed stands in, so fast strokes still taper.)
          </p>
          <PropTable
            rows={[
              { k: 'Pressure', v: 'The overall pressure response — soft (eases in, light touch stays thin) to firm (reaches full quickly). The curve editor below it gives point-by-point control of pressure → size.' },
              { k: 'Size·P', v: 'How much pressure controls size: 0 = constant width, 100 = pressure fully drives width (press-to-taper).' },
              { k: 'Flow·P', v: 'How much pressure controls flow/opacity: harder press lays down more paint.' },
              { k: 'Tilt', v: 'How far tilting a pen broadens/elongates the stamp, so you can shade with the side of the “pencil” (pen only).' },
            ]}
          />

          <h3>Jitter (randomness)</h3>
          <p>
            Jitter randomizes each stamp so strokes look organic instead of
            mechanically uniform — the basis of spray, charcoal and natural-media
            brushes. More jitter = rougher, more scattered texture.
          </p>
          <PropTable
            rows={[
              { k: 'Scatter', v: 'Throws each stamp off the stroke path (fraction of size) — spray, stipple, foliage.' },
              { k: 'Size·J', v: 'Varies each stamp’s size for uneven, hand-made line weight.' },
              { k: 'Angle·J', v: 'Randomly rotates each stamp — breaks up the repeat in textured/shaped tips.' },
              { k: 'Space·J', v: 'Varies the gap between stamps so the cadence isn’t perfectly even.' },
              { k: 'Color', v: 'Shifts each dab’s hue/saturation/value slightly for lively, painterly color.' },
            ]}
          />

          <h3>Taper</h3>
          <PropTable
            rows={[
              { k: 'Taper In', v: 'Thins the first N px of the stroke so it starts from a point — the clean entry of an inking pen.' },
              { k: 'Taper Out', v: 'Thins the last N px so the stroke ends in a point.' },
            ]}
          />

          <h3>Wet mixing (Mixer Brush)</h3>
          <p>
            Turns the brush into wet paint that smears and blends with what’s
            already on the canvas, like an oil/acrylic mixer.
          </p>
          <PropTable
            rows={[
              { k: 'Wet', v: 'How strongly the brush picks up and smears the canvas (0 = dry, ordinary paint).' },
              { k: 'Load', v: 'Reservoir of fresh paint that depletes along the stroke — it runs out into a pure smear, like a real loaded brush.' },
              { k: 'Mix', v: 'Canvas-pickup vs reservoir ratio (0 = your brush color, 100 = all picked-up canvas color). The reservoir color drifts toward the canvas as you drag.' },
            ]}
          />

          <h3>Grain (texture)</h3>
          <PropTable
            rows={[
              { k: 'Pattern', v: 'The paper/canvas/grain/halftone texture multiplied into the mark (or none) — gives the brush its tooth.' },
              { k: 'Scale', v: 'Texture tile size in doc px: small = fine tooth, large = coarse grain.' },
              { k: 'Amount', v: 'How strongly the texture shows through (0 = smooth, 100 = full tooth).' },
            ]}
          />

          <p class="docs__note">
            Under the hood, dynamics map sensors (pressure, speed, tilt, drawing
            angle, distance, fade, random) through editable curves onto
            size/flow/rotation/scatter — the foundation behind every slider above.
          </p>
        </section>

        <section id="color">
          <h2>Color</h2>
          <Shot src="color-picker.png" alt="Color picker" caption="Square / wheel / sliders color picker (draggable)." />
          <p>
            The current color is what the brush, fill, gradient and text paint
            with. Open the picker from the header swatch; it floats and can be
            dragged out of the way. Three ways to choose, all editing the same
            color:
          </p>
          <PropTable
            rows={[
              { k: 'Square + hue', v: 'Pick the hue on the strip, then drag inside the square for saturation (left→right) and brightness (top→bottom). The fastest way to nudge a chosen hue lighter/greyer.' },
              { k: 'Wheel', v: 'Hue around the ring, saturation/value inside — handy for spinning to a complementary or analogous hue.' },
              { k: 'H / S / V sliders', v: 'Type or drag exact Hue, Saturation and Value (and a hex value) for precise, repeatable colors.' },
              { k: 'Recent', v: 'Colors you’ve just used, kept so you can jump back without re-mixing.' },
              { k: 'Swatches', v: 'A palette you save deliberately; persists in the browser across sessions.' },
              { k: 'Eyedropper', v: 'Sample a color already on the canvas: Alt+click (mouse/pen) or touch-and-hold (finger). Picks the composited color under the cursor.' },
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
            the others.
          </p>
          <PropTable
            rows={[
              { k: 'Opacity', v: 'How strongly the whole layer shows over those below (0–100%) — fade a layer back without altering its pixels.' },
              { k: 'Visibility / Lock', v: 'The eye hides a layer from the composite (and export); the lock blocks any pixel edits so you don’t paint on it by accident.' },
              { k: 'Clipping mask', v: 'Confines a layer to the opaque pixels of the one below — paint shading or color “inside” existing artwork without spilling past its edges.' },
              { k: 'Groups', v: 'Bundle layers under one folder with its own opacity/blend, applied to the group as a whole. Single-level (no nested groups).' },
              { k: 'Text layers', v: 'Marked with a “T” badge and stay editable; “Convert to paint layer” bakes them to ordinary pixels (see Text).' },
              { k: 'Actions', v: 'Add, duplicate, merge down (flatten into the layer below), clear, delete, reorder (drag), rename, and select the layer’s opaque pixels.' },
            ]}
          />
          <h3>Blend modes &amp; what they do</h3>
          <p>
            A blend mode changes how the layer’s colors combine with the layers
            beneath — the heart of shading and lighting effects. They fall into
            families:
          </p>
          <PropTable
            rows={[
              { k: 'Normal', v: 'Plain stacking — the layer simply covers what’s below (subject to opacity).' },
              { k: 'Darken group', v: 'multiply, darken, color-burn, linear-burn — only darken the result. Multiply is the go-to for shadows, tinted glazes and ink (white disappears, dark stays).' },
              { k: 'Lighten group', v: 'screen, lighten, color-dodge, add — only lighten. Screen/Add are for glows, highlights, fire and light leaks (black disappears).' },
              { k: 'Contrast group', v: 'overlay, soft-light, hard-light — darken the darks and lighten the lights at once, boosting contrast and pop. Soft-light is gentle, hard-light strong.' },
              { k: 'Comparative', v: 'difference, exclusion, divide — invert/compare colors for high-contrast, psychedelic or alignment-checking effects.' },
              { k: 'Component', v: 'hue, saturation, color, luminosity — borrow just one attribute from the layer. “Color” recolors the art below while keeping its shading (classic flat-color-over-greyscale).' },
            ]}
          />
        </section>

        <section id="selections">
          <h2>Selections &amp; transform</h2>
          <p>
            A selection masks the canvas so painting, fills, adjustments and
            transforms only affect the chosen area — everything outside is
            protected. Marching-ants show the boundary; deselect to paint freely
            again.
          </p>
          <PropTable
            rows={[
              { k: 'Make', v: 'Rect / ellipse / lasso / polygon. Shift = add, Alt = subtract, Shift+Alt = intersect. While dragging a rect/ellipse, hold Shift (or rest a second finger on touch) to constrain to a square / circle. With the polygon lasso, hold Shift to constrain a segment to 45°.' },
              { k: 'Commands', v: 'Select all (Ctrl+A), invert (Ctrl+Shift+I), deselect (Ctrl+D), feather (soft edge).' },
              { k: 'From a layer', v: 'Ctrl/⌘-click a layer thumbnail (or "Select pixels") to select its opaque pixels.' },
              { k: 'Transform', v: 'Move tool: drag to move, corner/edge handles to scale, rotate handle to rotate; Enter commits, Esc cancels. Works on the layer or just the selection.' },
            ]}
          />
        </section>

        <section id="adjustments">
          <h2>Adjustments &amp; filters</h2>
          <Shot src="adjustments.png" alt="Adjustments menu" caption="Adjustments menu (live preview, Apply/Cancel, selection-masked)." />
          <p>
            Adjustments re-process the active layer’s existing pixels (they don’t
            paint new color). Each opens a live preview with sliders — drag to see
            the effect, then <strong>Apply</strong> or <strong>Cancel</strong>. If
            there’s a selection, only those pixels change.
          </p>
          <PropTable
            rows={[
              { k: 'Brightness & Contrast', v: 'Brightness shifts everything lighter/darker; contrast pushes lights and darks apart (more punch) or together (flatter). ±100 each.' },
              { k: 'Hue / Saturation / Brightness', v: 'Rotate all hues around the color wheel (±180°), and make colors more vivid or muted, lighter or darker (±100%). For recoloring and mood.' },
              { k: 'Curves', v: 'Reshape the tonal response by bending a curve — lift shadows, drop highlights, add an S-curve for contrast. The most precise tone control.' },
              { k: 'Color Balance', v: 'Push midtones along Cyan–Red, Magenta–Green and Yellow–Blue to warm/cool an image or correct a color cast.' },
              { k: 'Gradient Map', v: 'Replaces tones by brightness — darks become your shadow color, lights your highlight color — for duotones and stylized grading.' },
              { k: 'Color to Alpha', v: 'Makes a chosen color transparent (target + threshold) — knock out a flat background or turn white-on-black into usable transparency.' },
              { k: 'Gaussian / Motion blur', v: 'Gaussian softens uniformly by a radius (depth, glow, soft shadows); Motion smears along an angle + distance for speed.' },
              { k: 'Sharpen / Noise', v: 'Sharpen accentuates edges for crispness; Noise adds grain/tooth (optionally monochrome) to fight banding or add texture.' },
            ]}
          />
        </section>

        <section id="text">
          <h2>Text</h2>
          <p>
            The Text tool (<strong>T</strong>) creates <strong>text layers</strong>
            — a dedicated, non-raster layer kind. Like Procreate, Krita and
            Photoshop, text stays <strong>editable and resolution-independent</strong>
            until you rasterize it. Set font, size, color (the paint color),
            alignment, bold/italic, line height and letter spacing in the floating
            Text panel. Commit with ⌘/Ctrl+Enter or by clicking away; Esc cancels.
          </p>
          <PropTable
            rows={[
              { k: 'Add text', v: 'Click empty canvas to start typing. If a text layer is active the new text is added to it (multiple text objects per layer); otherwise a new text layer is created.' },
              { k: 'Edit', v: 'Tap an existing text with the Text tool to edit its wording/style. Clearing all its text deletes that object.' },
              { k: 'Move', v: 'Drag a text object with the Text tool to reposition it.' },
              { k: 'Scale / rotate', v: 'Use the Move tool (V): a uniform corner-scale or rotate stays crisp and editable (the text re-renders at the new size).' },
              { k: 'Convert to paint layer', v: 'Layer menu → bakes the text to pixels so you can paint on it. Painting is otherwise disabled on a text layer.' },
              { k: 'Auto-rasterize', v: 'Liquify/Warp, an adjustment, a non-uniform stretch, or merging down a text layer rasterizes it automatically (then proceeds).' },
            ]}
          />
          <p>
            <strong>Fonts:</strong> built-in system/web-safe families, plus your
            own — upload a <code>.ttf/.otf/.woff2</code> file or load a web font by
            URL (including a Google Fonts link). Custom fonts persist in the
            browser. Text layers stay editable across save/reload (the{' '}
            <code>.happypaint</code> file and autosave keep every text object).
          </p>
        </section>

        <section id="guides">
          <h2>Guides &amp; symmetry</h2>
          <p>
            Non-destructive overlays drawn above the canvas to help you align and
            construct — they’re never part of the artwork or the export.
          </p>
          <PropTable
            rows={[
              { k: 'Grid', v: 'A reference grid for alignment and proportion. Set cell size (4–512 px) and subdivisions; it pans/zooms/rotates with the canvas but is purely visual.' },
              { k: 'Symmetry', v: 'Mirrors your strokes live across an axis so both sides paint at once — vertical/horizontal/both for faces & symmetrical design, or radial (2–24 spokes) for mandalas and snowflakes. Drag the axis to reposition the mirror.' },
              { k: 'Perspective', v: '1–5 vanishing points for perspective construction. With snapping on, strokes are guided to converge toward the nearest vanishing point — straight, on-perspective edges for environments and architecture.' },
            ]}
          />
        </section>

        <section id="documents">
          <h2>Documents, save &amp; export</h2>
          <Shot src="new-document-dialog.png" alt="New document dialog" caption="New drawing: size presets, custom size, and DPI." />
          <p>
            Pixel size sets the canvas resolution; <strong>DPI</strong> (dots per
            inch) only sets how big it prints — 300 is print-quality, 72 is for
            screen. DPI doesn’t change the pixels, just the physical size the file
            reports, which the dialog previews live.
          </p>
          <PropTable
            rows={[
              { k: 'New', v: 'Name, size (64–4096 px; presets incl. A4/Letter), and DPI (default 300; screen presets 72), with a live physical-size readout.' },
              { k: 'Autosave', v: 'Every change saves to the browser (IndexedDB), debounced and flushed when you hide the tab — close and reopen and your work is still there.' },
              { k: '.happypaint', v: 'The portable document file: all layers, metadata, editable text and DPI in one file. Save from the header, reopen from the gallery — the only format that preserves layers/text.' },
              { k: 'Export', v: 'Flatten to a PNG (keeps transparency) or JPEG (smaller, no transparency), with the document DPI embedded so it prints at the right size.' },
            ]}
          />
        </section>

        <section id="shortcuts">
          <h2>Shortcuts &amp; gestures</h2>
          <div class="docs__cols">
            <div>
              <h3>Keyboard</h3>
              <PropTable
                rows={[
                  { k: 'B / E / G / V / S', v: 'Brush / Eraser / Fill / Move / Smudge.' },
                  { k: 'T', v: 'Text.' },
                  { k: 'M / L', v: 'Rect / Lasso select.' },
                  { k: '[ / ]', v: 'Brush size down / up.' },
                  { k: 'F', v: 'Fill mode (silhouette) on/off.' },
                  { k: 'Y / Shift+Y', v: 'Symmetry on/off · move symmetry axis.' },
                  { k: 'Ctrl+Z / Ctrl+Shift+Z', v: 'Undo / Redo.' },
                  { k: 'Ctrl+A / Ctrl+D / Ctrl+Shift+I', v: 'Select all / Deselect / Invert.' },
                  { k: '+ / − / 0 / 1 / 5', v: 'Zoom in/out / fit / 100% / reset rotation.' },
                  { k: 'Ctrl+Y', v: 'Grayscale value-check view (non-destructive).' },
                  { k: 'Delete', v: 'Clear layer.' },
                ]}
              />
            </div>
            <div>
              <h3>Touch gestures (Procreate-style)</h3>
              <PropTable
                rows={[
                  { k: 'One finger', v: 'Paint.' },
                  { k: 'Two-finger drag / pinch', v: 'Pan / zoom / rotate.' },
                  { k: 'Two-finger tap', v: 'Undo (hold = repeat).' },
                  { k: 'Three-finger tap', v: 'Redo.' },
                  { k: 'Touch & hold', v: 'Eyedropper.' },
                  { k: 'Three-finger scrub', v: 'Clear layer.' },
                  { k: 'Four-finger tap', v: 'Toggle UI.' },
                ]}
              />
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
