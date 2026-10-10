# Release notes

One Markdown file per shipped version: `release-notes/<version>.md` (e.g.
`0.116.0.md`). Created as part of the **"ship it"** workflow (see `CLAUDE.md`,
step 2) — never skipped. Newest at the top of the index below.

The version is the one in `frontend/package.json` (shown in the status bar). For
the deeper *why/how* behind a change, see `docs/learnings.md`; for fixed bugs,
`docs/bugs/bug-fixes.md`. These notes are the user-facing per-release summary.

## Template

```markdown
# <version> — <short title> (<YYYY-MM-DD>)

## Highlights
- One-line, user-facing summary of the headline change(s).

## Features
- New capabilities.

## Fixes
- Bugs fixed (symptom → cause, briefly).

## Internal / tests / docs
- Infra, test, refactor, doc changes.

## Breaking changes / migration
- Anything users must adjust (or "None").
```

## Index
<!-- newest first by ship date; mostly version order too, except the short-lived
     0.5.0 reset (2026-06-29), corrected forward by 0.126.0 the same day -->

- [0.202.1](0.202.1.md) — Vector masks
- [0.202.0](0.202.0.md) — Blend If, and mask Density & Feather
- [0.201.7](0.201.7.md) — Brush library: All brushes first
- [0.201.6](0.201.6.md) — Color Lookup (LUTs)
- [0.201.5](0.201.5.md) — Photoshop's Selective Color
- [0.201.4](0.201.4.md) — Brushes and Layers buttons are back
- [0.201.3](0.201.3.md) — Black & White and Color Balance, the Photoshop way; side sliders and colour picker fit short windows
- [0.201.2](0.201.2.md) — Four more Photoshop adjustments; brush/guides buttons to the right
- [0.201.1](0.201.1.md) — Big Photoshop files open faster
- [0.201.0](0.201.0.md) — Work on your Photoshop files
- [0.200.1](0.200.1.md) — Better Photoshop files
- [0.200.0](0.200.0.md) — Menu bar, tool options bar and side sliders
- [0.199.13](0.199.13.md) — Faster opening, readable book settings
- [0.199.12](0.199.12.md) — Snappier strokes and smudges
- [0.199.11](0.199.11.md) — Fewer pauses on big drawings
- [0.199.10](0.199.10.md) — Live watercolour stays smooth while it dries
- [0.199.9](0.199.9.md) — Smooth painting on drawings with many layers
- [0.199.8](0.199.8.md) — Big drawings open without restarting
- [0.199.7](0.199.7.md) — Layer styles without the wait
- [0.199.6](0.199.6.md) — No more browser pop-ups
- [0.199.5](0.199.5.md) — Drawings open in a blink
- [0.199.4](0.199.4.md) — What's New is up to date
- [0.199.3](0.199.3.md) — Rename and Delete that always answer
- [0.199.2](0.199.2.md) — Wet-on-Wet Live feathers again
- [0.199.1](0.199.1.md) — One watercolour for every drawing
- [0.199.0](0.199.0.md) — Watercolour that behaves like paper
- [0.198.2](0.198.2.md) — Papers with character
- [0.198.1](0.198.1.md) — Wet-in-wet with a water wash
- [0.198.0](0.198.0.md) — Wash fill
- [0.197.0](0.197.0.md) — Ten real papers
- [0.196.8](0.196.8.md) — Import Photoshop style libraries
- [0.196.7](0.196.7.md) — Saved layer styles
- [0.196.6](0.196.6.md) — More than one of an effect, and Global Light
- [0.196.5](0.196.5.md) — Layer styles in Photoshop files
- [0.196.4](0.196.4.md) — Layer styles on groups
- [0.196.3](0.196.3.md) — A blend mode per layer effect
- [0.196.2](0.196.2.md) — Satin and Pattern Overlay
- [0.196.1](0.196.1.md) — Bevel & Emboss layer style
- [0.196.0](0.196.0.md) — Layer styles (Blending Options)
- [0.195.4](0.195.4.md) — Brush angle in the top strip
- [0.195.3](0.195.3.md) — Live watercolor takes the brush tip
- [0.195.2](0.195.2.md) — Live watercolor brushes run dry; damp paper shows
- [0.195.1](0.195.1.md) — Untouched transforms no longer fade a soft selection
- [0.195.0](0.195.0.md) — Soft selection
- [0.194.0](0.194.0.md) — Saved selections and Sample all layers
- [0.193.0](0.193.0.md) — Photoshop round trips keep adjustments and fills
- [0.192.1](0.192.1.md) — What's New catches up
- [0.192.0](0.192.0.md) — Canvas scrollbars
- [0.191.0](0.191.0.md) — Solid Color and Pattern fill layers
- [0.190.0](0.190.0.md) — Floating panels dock into each other
- [0.189.0](0.189.0.md) — Properties panel
- [0.188.0](0.188.0.md) — Gradient shapes, stops, presets and fill layers
- [0.187.3](0.187.3.md) — Off-canvas art comes back whole
- [0.187.2](0.187.2.md) — Brush panel back on screen
- [0.187.1](0.187.1.md) — Pinned rulers, folding floating panels
- [0.187.0](0.187.0.md) — Nothing lost past the canvas edge
- [0.186.2](0.186.2.md) — Layer + mask thumbnails, full-size New Canvas
- [0.186.1](0.186.1.md) — Deploy fix: pinned dependencies
- [0.186.0](0.186.0.md) — Smart filters
- [0.185.1](0.185.1.md) — No more cropped drawings
- [0.185.0](0.185.0.md) — Pen: Shape, Path, Pixels and the path menu
- [0.184.0](0.184.0.md) — Copy layers, safer switching, clipping and noise fixes
- [0.183.0](0.183.0.md) — Load the Mixer from the canvas
- [0.182.1](0.182.1.md) — Mixer presets, Trim preview, Portrait/Landscape
- [0.182.0](0.182.0.md) — Mixer brush
- [0.181.3](0.181.3.md) — Smudge with your brush
- [0.181.2](0.181.2.md) — Adjustments by category
- [0.181.1](0.181.1.md) — Much deeper undo on real paintings
- [0.181.0](0.181.0.md) — Filters by category, a Blur Gallery, and handles on the canvas
- [0.180.2](0.180.2.md) — Stabilizer slider and current brush in the top strip
- [0.180.1](0.180.1.md) — Flatten and turn any brush tip
- [0.180.0](0.180.0.md) — Brush groups, and panels you can resize
- [0.179.0](0.179.0.md) — Groups inside groups, duplicated whole, clipped to
- [0.178.0](0.178.0.md) — Collapse groups, colour your layers
- [0.177.1](0.177.1.md) — Drop a panel on a panel to tab it; subtract a layer without a keyboard
- [0.177.0](0.177.0.md) — Align & distribute, tabbed panels, a tidier Layers header
- [0.176.6](0.176.6.md) — the help catches up on alpha lock
- [0.176.5](0.176.5.md) — Alpha lock keeps your blend mode
- [0.176.4](0.176.4.md) — About HappyPaint: who made it, and the artists who test it
- [0.176.3](0.176.3.md) — Shift and Alt while you transform (and the tablet buttons for them)
- [0.176.2](0.176.2.md) — the in-app help catches up on manga
- [0.176.1](0.176.1.md) — reorder pages by dragging, and see your spreads
- [0.176.0](0.176.0.md) — books: multi-page projects, a page bar, and `.happypaint-book`
- [0.175.1](0.175.1.md) — panel handles: reshape a corner, drag the frame line to move it
- [0.175.0](0.175.0.md) — the Panel tool: drag to create a frame, drag across to split one
- [0.174.10](0.174.10.md) — Panels actually clip now
- [0.174.9](0.174.9.md) — Multi-page groundwork
- [0.174.8](0.174.8.md) — Find the panel layouts
- [0.174.7](0.174.7.md) — Panel borders
- [0.174.6](0.174.6.md) — Panels
- [0.174.5](0.174.5.md) — Panels persist
- [0.174.4](0.174.4.md) — Panel groundwork
- [0.174.3](0.174.3.md) — Speech balloons
- [0.174.2](0.174.2.md) — Focus lines and speed lines
- [0.174.1](0.174.1.md) — The tone bucket
- [0.174.0](0.174.0.md) — Screentones
- [0.173.10](0.173.10.md) — Manga pens
- [0.173.9](0.173.9.md) — Recordings replay faithfully, and your layer selection sticks
- [0.173.8](0.173.8.md) — A disabled mask stays disabled
- [0.173.7](0.173.7.md) — Pen fills get smooth edges
- [0.173.6](0.173.6.md) — Undo brings masked layers back properly
- [0.173.5](0.173.5.md) — Layers keep what they are when copied
- [0.173.3](0.173.3.md) — Foreground → background gradients
- [0.173.2](0.173.2.md) — Fill with a colour, and choose what a grown canvas exposes
- [0.173.1](0.173.1.md) — Bare `bun test` now says what is wrong
- [0.173.0](0.173.0.md) — Canvas size, selection modes, foreground & background
- [0.172.3](0.172.3.md) — Draw shapes back to back
- [0.172.2](0.172.2.md) — Brush size and opacity are back with the Shape tool
- [0.172.1](0.172.1.md) — Move a shape before you commit it
- [0.172.0](0.172.0.md) — The Shape tool
- [0.171.4](0.171.4.md) — Google Drive sign-in works again
- [0.171.3](0.171.3.md) — Don't write a document you cannot read
- [0.171.2](0.171.2.md) — Undo works on guides
- [0.171.1](0.171.1.md) — Touch input, guarded
- [0.171.0](0.171.0.md) — Rulers, guides and measure
- [0.170.8](0.170.8.md) — Tabs on by default
- [0.170.7](0.170.7.md) — Stop a bad redirect from being permanent
- [0.170.6](0.170.6.md) — Unstick the apex domain too
- [0.170.5](0.170.5.md) — Unstick everyone frozen on v0.164.x
- [0.170.4](0.170.4.md) — The app is installable and works offline again
- [0.170.3](0.170.3.md) — A new landing image actually shows up
- [0.170.2](0.170.2.md) — The manual is reachable again
- [0.170.1](0.170.1.md) — Shortcuts & gestures fits a phone
- [0.170.0](0.170.0.md) — Copy between drawings
- [0.169.0](0.169.0.md) — Keep several drawings open (tabs)
- [0.168.2](0.168.2.md) — Switching documents no longer overwrites the one you switch to
- [0.168.1](0.168.1.md) — Beta badge on the landing page
- [0.168.0](0.168.0.md) — Move several layers as one
- [0.167.2](0.167.2.md) — `#/gallery` is no longer a blank page
- [0.167.1](0.167.1.md) — Footer credit; external links open in a new tab
- [0.167.0](0.167.0.md) — Search and filter the layer list
- [0.166.2](0.166.2.md) — Landing page: GitHub links removed
- [0.166.1](0.166.1.md) — Landing page: real artwork, readable text
- [0.166.0](0.166.0.md) — Work on several layers at once
- [0.165.3](0.165.3.md) — The manual is readable on a phone
- [0.165.2](0.165.2.md) — The Eyedropper is a tool now, not just a shortcut
- [0.165.1](0.165.1.md) — Pigment blends smoothly; the manual gets a real URL
- [0.165.0](0.165.0.md) — A landing page at last; the app moves to /app/
- [0.164.7](0.164.7.md) — Selective Color+: grade by sampled colour range, stack up to 8
- [0.164.6](0.164.6.md) — Google can find the site now
- [0.164.5](0.164.5.md) — The cursor is the brush; pen handles keep up
- [0.164.4](0.164.4.md) — Fill mode respects your brush opacity
- [0.164.3](0.164.3.md) — Settings has a gear and a shortcut
- [0.164.2](0.164.2.md) — Choose how many undo steps to keep
- [0.164.1](0.164.1.md) — Sketching brushes and Warp keep your artwork
- [0.164.0](0.164.0.md) — Finish the exposure sheet; stop losing your timing on save
- [0.163.2](0.163.2.md) — Pin the track model against odd file data
- [0.163.1](0.163.1.md) — Track controls documented + tracks round-trip verified
- [0.163.0](0.163.0.md) — Build a real exposure sheet: add tracks, drag drawings in time
- [0.162.1](0.162.1.md) — The tool strip really clears the header (measured --topbar-h)
- [0.162.0](0.162.0.md) — The timeline becomes an exposure sheet (track grid)
- [0.161.4](0.161.4.md) — The tool panel stops covering the header
- [0.161.3](0.161.3.md) — Animation tracks: the engine can composite an exposure sheet
- [0.161.2](0.161.2.md) — Groundwork for animation tracks (exposure-sheet model + spec)
- [0.161.1](0.161.1.md) — Export just the marked range (+ architecture doc: Animation Assist)
- [0.161.0](0.161.0.md) — Out of pegs: move the onion skin, not the drawing
- [0.160.0](0.160.0.md) — Onion skins you can actually tune (+ autosave DataCloneError fix)
- [0.159.0](0.159.0.md) — Markers on the ruler, and a play range
- [0.158.0](0.158.0.md) — A timeline you can scrub, and frames you can retime in bulk
- [0.157.1](0.157.1.md) — Flip through your frames, and draw while it plays
- [0.157.0](0.157.0.md) — Oil and Pigment are the paint now, and the tooth knows when it's full (artist feedback round 4)
- [0.156.0](0.156.0.md) — Oils that blend, and a dropper you can trust (artist feedback round 3)
- [0.155.1](0.155.1.md) — The Texture scale slider stops hiding
- [0.155.0](0.155.0.md) — Exports keep your paper, and a print preview you can trust (artist feedback round 2)
- [0.154.0](0.154.0.md) — Paper that behaves, ink that stays ink (artist feedback round 1)
- [0.153.1](0.153.1.md) — A New-drawing dialog that knows about print
- [0.153.0](0.153.0.md) — Paper you can draw into (dry media catches the tooth)
- [0.152.0](0.152.0.md) — Paper you can see, a cursor you can choose (+ autosave fix)
- [0.151.0](0.151.0.md) — The eraser is its own tool (per-tool brushes + Eraser category)
- [0.150.1](0.150.1.md) — Colour mode stated (RGB), Paper labelled as wet-media
- [0.150.0](0.150.0.md) — Pan (hand) tool, hold-Space to pan, per-tool brush size & opacity
- [0.149.2](0.149.2.md) — Cleaner gallery thumbnails + Enter creates a drawing
- [0.149.1](0.149.1.md) — Beta badge near the logo + no blank flash opening a drawing
- [0.149.0](0.149.0.md) — Netpbm `.ppm` open & export (+ export dialog no longer clips)
- [0.148.0](0.148.0.md) — Guided tour + What's New popup (tap the version)
- [0.147.7](0.147.7.md) — Dragon mascot animates (breathing, wing flutter, paint drip)
- [0.147.6](0.147.6.md) — Dragon loading mascot (boot splash + gallery empty-state)
- [0.147.5](0.147.5.md) — Fairy brushes move to import-only `.happybrush` samples
- [0.147.4](0.147.4.md) — Drop Skin Blend from Portrait (now 5 brushes)
- [0.147.3](0.147.3.md) — Skin Blend deposits at the cursor (scatter/jitter removed)
- [0.147.2](0.147.2.md) — Portrait brush category, built in (6 curated skin/lash/hair/brow brushes)
- [0.147.1](0.147.1.md) — Nature Outline / Fairy brushes: meaningful names + solid (non-faint) strokes
- [0.147.0](0.147.0.md) — Nature Outline + Fairy brush categories, built in (49 recreated brushes)
- [0.146.1](0.146.1.md) — Procreate grass/foliage brushes import faithfully (scatter/rotation + tip polarity)
- [0.146.0](0.146.0.md) — Recolour thick-paint (RGBA) tips + search box in the brush settings
- [0.145.1](0.145.1.md) — Charcoal brushes fill solid (fewer white gaps/speckle)
- [0.145.0](0.145.0.md) — Thick oil (RGBA) brushes + velocity sensitivity (Speed→Size / Opacity)
- [0.144.7](0.144.7.md) — Charcoal Rock Soft brush (from Krita) + brush library search autofocus
- [0.144.6](0.144.6.md) — Fix background layer sometimes not loading on iPad (resilient decode)
- [0.144.5](0.144.5.md) — Tap the version on the home page to check for updates
- [0.144.4](0.144.4.md) — Fix intermittent broken gallery thumbnails on iPad (lazy decode)
- [0.144.3](0.144.3.md) — Brush-size drag preview matches the cursor ring / painted size
- [0.144.2](0.144.2.md) — Fix brush studio horizontal scroll (unstyled Tip col colour input)
- [0.144.1](0.144.1.md) — Marigold opens into a fan along the stroke (fade-driven width)
- [0.144.0](0.144.0.md) — Marigold brush: paint a flower in one stroke (bristle fan + hue-sweep + two-colour load)
- [0.143.1](0.143.1.md) — Impasto relief tracks move/transform/clear (and undo)
- [0.143.0](0.143.0.md) — Impasto relief survives reload + rename drawings from the gallery
- [0.142.5](0.142.5.md) — Two-finger canvas rotate works again (was only zooming) + wider tablet layer drawer
- [0.142.4](0.142.4.md) — Layer dock actually widens + status-bar "…" overflow triggers on iPad portrait
- [0.142.3](0.142.3.md) — Double-click the status-bar compass label to reset canvas rotation to 0°
- [0.142.2](0.142.2.md) — Tablet-portrait UX polish: wider layer panel, status-bar "…" overflow, smoother swipe-to-close
- [0.142.1](0.142.1.md) — Text options panel no longer auto-opens on document open
- [0.142.0](0.142.0.md) — Procedural FX: generate clouds/fog/smoke/nebula/starfield + lightning onto a new layer
- [0.141.0](0.141.0.md) — Animation Assist: frame-by-frame animation (onion skin, holds, GIF/MP4/WebM/PNG/HTML export)
- [0.140.3](0.140.3.md) — Dialogs cap to the viewport and scroll internally (short laptops)
- [0.140.2](0.140.2.md) — Fan corners: direction-following brushes sweep through sharp turns
- [0.140.1](0.140.1.md) — Rich-text toolbar: smooth hold-to-repeat sizing + real colour picker
- [0.140.0](0.140.0.md) — Rich text: per-character bold/italic/size/colour/font (beyond Procreate)
- [0.139.0](0.139.0.md) — Copy/paste gesture pill (exact Procreate gesture parity) + new-doc background + editable DPI
- [0.138.5](0.138.5.md) — Canvas surround (pasteboard) follows the theme — light gray in light theme
- [0.138.4](0.138.4.md) — Autosave DataCloneError fixed (brush curve overrides poisoned the workspace snapshot)
- [0.138.3](0.138.3.md) — Picker mode tabs wrap into a roomy grid (were cramped after Harmony)
- [0.138.2](0.138.2.md) — Colour Harmony picker mode + Studio Pen brush; save-failure diagnostics & retry
- [0.138.1](0.138.1.md) — Palettes get their own dockable panel; the colour picker slims down
- [0.138.0](0.138.0.md) — Named colour palettes: organise, share (.swatches/.aco/.ase/.gpl), extract from photos
- [0.137.1](0.137.1.md) — Custom fonts now work fully offline (URL fonts embedded + Google Fonts runtime-cached)
- [0.137.0](0.137.0.md) — Press profiles: proof and separate through your printer's .icc
- [0.136.4](0.136.4.md) — Change the paper on an existing document (Document properties)
- [0.136.3](0.136.3.md) — Metallic strength slider + Metals colour swatches
- [0.136.2](0.136.2.md) — Paper presets are now visually distinct (per-paper tile scales)
- [0.136.1](0.136.1.md) — Metallic paint: per-layer gold/silver glints that shimmer as the canvas rotates
- [0.136.0](0.136.0.md) — Live oils: Oil Paint Live stays wet and workable until you dry it
- [0.135.3](0.135.3.md) — Pencil/Graphite/6B tooth fills when you scrub (grain gate floor)
- [0.135.2](0.135.2.md) — Canvas no longer nudges while drawing (save-status reflow fix)
- [0.135.1](0.135.1.md) — Textured paper: washes absorb, drag and granulate with the document's paper
- [0.135.0](0.135.0.md) — Water brush re-wets dried paint; new Blow brush pushes wet paint
- [0.134.6](0.134.6.md) — Dock the color palette (5th dockable panel)
- [0.134.5](0.134.5.md) — Masks save incrementally too (file v8); fixed float-doc masks brightening every reopen
- [0.134.4](0.134.4.md) — Incremental autosave: documents store 256² tiles, saves re-encode only what changed (.happypaint v7)
- [0.134.3](0.134.3.md) — Reference window docks like a panel; insertion-line drop preview
- [0.134.2](0.134.2.md) — New documents start with your last-used tool, brush and color
- [0.134.1](0.134.1.md) — Undo memory: every edit retains only its changed tiles (tile history phases 2–3)
- [0.134.0](0.134.0.md) — Print & CMYK: soft-proof view, ICC-tagged exports, CMYK TIFF
- [0.133.7](0.133.7.md) — Android no longer crashes on load (Adreno shader compile fix)
- [0.133.6](0.133.6.md) — Impasto relief stays on its own layer (per-layer height fields; no more leak onto the base layer)
- [0.133.5](0.133.5.md) — Wet sim memory scales with the wash, not the canvas (wet-rect allocation)
- [0.133.4](0.133.4.md) — Stirring wet paint makes swirls (vorticity confinement)
- [0.133.3](0.133.3.md) — The brush shoves wet paint (drag + velocity impulse)
- [0.133.2](0.133.2.md) — Red into blue no longer turns green (KM hue-arc guard)
- [0.133.1](0.133.1.md) — Watercolor washes merge instead of shingling (wet-into-wet ridge fix)
- [0.133.0](0.133.0.md) — Imported brushes keep their parameters (brush-import phase 2)
- [0.132.0](0.132.0.md) — Share brushes: open `.happybrush` export/import (brush-import phase 3a)
- [0.131.1](0.131.1.md) — Tablet/phone friendliness: compact fallbacks for docked panels, touch-sized handles
- [0.131.0](0.131.0.md) — Pick up where you left off (per-document workspace); tool strip docks as a rail
- [0.130.4](0.130.4.md) — Docking follows the panel, not the pointer; live edge-drop highlight
- [0.130.3](0.130.3.md) — Accordion docks: collapse a docked panel to its title strip
- [0.130.2](0.130.2.md) — Same-side panels stack vertically (Layers top, Brushes below — your choice)
- [0.130.1](0.130.1.md) — Dock zones on both edges, tab-stacking, resizable docks, dockable brush library
- [0.130.0](0.130.0.md) — Dockable panels: tear off Layers & Brush into floating windows
- [0.129.4](0.129.4.md) — Brush library moves to IndexedDB: big imported packs persist
- [0.129.3](0.129.3.md) — Wet-into-wet strokes merge without seam lines (slope-force dead-zone)
- [0.129.2](0.129.2.md) — Organic wash edges: fingering breaks up the hard-outline look
- [0.129.1](0.129.1.md) — Wet paint has momentum: velocity field, coasting runs, puddle spreading (wet-engine phase 4)
- [0.129.0](0.129.0.md) — Import Photoshop `.abr` & Procreate `.brush`/`.brushset` packs (tips, grains, names)
- [0.128.9](0.128.9.md) — Mixer colours fixed (grey-stroke bug); richer pigment mixes (red+blue → violet)
- [0.128.8](0.128.8.md) — Fluid sliders: tune Live brushes (Water / Pigment) in the UI
- [0.128.7](0.128.7.md) — Vibrant washes, clean edges, KM mixing under the brush
- [0.128.6](0.128.6.md) — Continuous washes (no dab shingles)
- [0.128.5](0.128.5.md) — Impasto: thick paint catches the light (wet-engine phase 3)
- [0.128.4](0.128.4.md) — Washes dried too pale; Opacity now works on Live brushes
- [0.128.3](0.128.3.md) — Tilt pad documented
- [0.128.2](0.128.2.md) — Canvas tilt: wet paint runs downhill (wet-engine phase 2)
- [0.128.1](0.128.1.md) — Pigment-true blooms: yellow into blue makes green
- [0.128.0](0.128.0.md) — Live watercolor: paint that stays wet (wet-engine phase 1)
- [0.127.3](0.127.3.md) — Watercolor dried edges & granulation (wet-engine phase 0)
- [0.127.2](0.127.2.md) — Custom-font workflow (Google Font URL + Upload) documented in both help surfaces
- [0.127.1](0.127.1.md) — Pen mode segmented toggle, keyboard-free path finishing, Shift+P perspective
- [0.127.0](0.127.0.md) — Light theme, Pen fill/snap/tablet editing, pen twist
- [0.126.0](0.126.0.md) — Version corrected forward (from 0.5.0)
- [0.5.0](0.5.0.md) — Version reset (from 0.125.1)
- [0.125.1](0.125.1.md) — Fan-corner dabs: investigated & dropped
- [0.125.0](0.125.0.md) — Curvature mode for the Pen (phase 5)
- [0.124.0](0.124.0.md) — Editable Pen paths (phase 4)
- [0.123.0](0.123.0.md) — Vector path layers (Pen tool phase 3)
- [0.122.0](0.122.0.md) — Pen tool (vector bezier paths)
- [0.121.1](0.121.1.md) — Pen tool groundwork (geometry core)
- [0.121.0](0.121.0.md) — Per-channel Curves + histogram
- [0.120.1](0.120.1.md) — The Cursive text font is actually cursive
- [0.120.0](0.120.0.md) — Tile-based undo history (phase 1)
- [0.119.8](0.119.8.md) — Background errors no longer vanish silently
- [0.119.7](0.119.7.md) — Tool-dock tooltips stay on screen
- [0.119.6](0.119.6.md) — Friendlier empty & error states
- [0.119.5](0.119.5.md) — No more white-screen crashes
- [0.119.4](0.119.4.md) — Recover artwork after a graphics reset
- [0.119.3](0.119.3.md) — Opacity works on wet brushes
- [0.119.2](0.119.2.md) — Taper for no-pressure styluses
- [0.119.1](0.119.1.md) — Mask operations are undoable
- [0.119.0](0.119.0.md) — Nature brushes: Foliage & Grass
- [0.118.0](0.118.0.md) — Painting brush pack + truer brush previews
- [0.117.4](0.117.4.md) — Size-scaling quick toggle + searchable help
- [0.117.3](0.117.3.md) — Clipboard paste: handle links & give feedback
- [0.117.2](0.117.2.md) — Paste image from clipboard
- [0.117.1](0.117.1.md) — Pressure overrides in the brushstrip
- [0.117.0](0.117.0.md) — Global pen-pressure overrides
- [0.116.2](0.116.2.md) — Versioning policy
- [0.116.1](0.116.1.md) — Release-notes process
- [0.116.0](0.116.0.md) — Compact mobile/tablet topbar + iPad breakpoint fix
- [0.115.3](0.115.3.md) — Cache headers in the build + reliable version tap
- [0.115.2](0.115.2.md) — Faster PWA updates on iOS
- [0.115.1](0.115.1.md) — iPad-portrait topbar overflow fix
- [0.115.0](0.115.0.md) — Consolidated View / panels menu

> Per-release notes start at **0.115.0** (the first release after this folder was
> introduced, 2026-06-28). The full prior history lives in `git log` and the
> running `docs/learnings.md`.
