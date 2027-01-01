import type { Component } from 'solid-js';
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { toggleHelp } from '../../state/ui-store';
import { pushEscape } from '../../utils/escape-stack';
import { startTour } from '../onboarding-tour/onboarding-tour';
import { openAbout } from '../about-dialog/about-dialog';

/**
 * HelpDialog — keyboard shortcut & touch gesture reference. Keep in sync
 * with the bindings in paint-canvas and the gesture recognizer.
 */

const SECTIONS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: 'Getting started',
    rows: [
      ['Take the tour', 'A quick guided walkthrough of the workspace — start it with the button below, anytime'],
      ['Tap the version (status bar)', '“What’s new” — the latest features & fixes, plus a check-for-updates button'],
      ['Version dot', 'A small dot on the version means there are new changes you haven’t read yet'],
      ['“Still opening — reloading…”', 'A tab left open while HappyPaint updated can no longer reach the old app files, so it reloads itself to pick up the new ones — your drawings are saved and come straight back'],
      ['Search the manual', 'The box at the top of the manual finds any tool, setting or shortcut · / or Ctrl/⌘ + K jumps to it · ↑ ↓ and Enter pick a result'],
      ['Manual', 'The full guide to every tool and panel — the Manual button below opens it in a new tab (also Guide on the gallery)'],
      ['About HappyPaint', 'Version, who built it and the artists who field-test it (button below; also Help ▸ About, and the gallery footer)'],
      ['Menu bar (top row)', 'File · Edit · View · Image · Layer · Select · Adjust · Help — every action in one place, with its shortcut beside it. Once a menu is open, point at another title to switch; ← / → move between menus. On a narrow screen they fold into ☰'],
      ['Tool options (second row)', 'Colour, brush settings and guides, then the active tool’s own settings — brush size and opacity, selection mode, fill tolerance, transform buttons, shape kinds… One line for every tool; swipe or mouse-wheel it sideways when it overflows'],
      ['● REC (top row)', 'Shown while recording or screen-capturing — click it to stop'],
      ['Side sliders (beside the canvas)', 'Brush size (the dots icon), eyedropper square (one pick, then back to your tool), opacity (the overlapping circles), undo, redo. Hover a slider for its name. Tap a slider’s end icon (or Enter on a focused slider) to type an exact size in px or opacity in %. Place them on any edge, floating, or with the tools (View ▸ Sliders: … or Settings). On an edge the grip slides them along it; pull the grip off the edge to float them'],
      ['Floating sliders', 'Drag the grip anywhere · double-click the grip to turn them horizontal / vertical'],
    ],
  },
  {
    title: 'Tools',
    rows: [
      ['B', 'Brush'],
      ['E', 'Eraser'],
      ['Dip ink', 'Ink nibs (the Ink brushes, G-pen, Maru, Kabura, School pen): Brush settings ▸ Stroke ▸ Dip ink. The nib holds a few strokes (Ink per dip, default 2.5); the line pales, then scratches, and never quite stops. Pressing harder uses ink faster. Off by default'],
      ['Q', 'Dip the pen (dip-ink mode): full ink again. Also the ink bottle in the toolbar, or the ink well on the canvas'],
      ['Ink well on canvas', 'Under Dip ink: touch it with the pen to dip, drag it to move it. Always shown on a phone'],
      ['Drawing sounds', 'Settings ▸ Brush ▸ Drawing sounds (off by default): pencils scratch like graphite on paper (a real recording, sliced live); charcoal, chalks and pastels drag; ink nibs tick (harsher as a dip nib runs dry); markers squeak; airbrushes hiss. Faster is louder, a still pen is quiet. Sound volume under it. On an iPad or iPhone, silent mode mutes it'],
      ['Side-of-lead shading', 'Pencil, 6B Pencil, Graphite, Charcoal, Chalk, Soft Pastel, Pastel C: lean the pen past about 45° and the mark broadens and lightens, up to 3× as wide nearly flat; an ordinary grip draws as before. Needs a pen with tilt'],
      ['Lost & Found Edge (Paint)', 'A crisp edge with a soft fade on one side, in one stroke. Draw the other way to put the soft side on the other side; go over it to build it darker'],
      ['G', 'Fill (bucket) — tick Tone for a screentone, Wash for a live watercolour wash; Close gaps stops it leaking through small openings in the line'],
      ['Fill ▸ Method: Lasso Fill / Lasso Erase', 'Draw a freehand shape; on release its inside fills with the colour (or is erased), one undo. Opacity and Anti-alias in the options row; Esc (or a second finger, when drawing with a finger) cancels; with a Pencil, two-finger tap undoes; stays inside a selection'],
      ['I', 'Eyedropper — drag the canvas to sample a colour (the toolbar pipette latches the same tool)'],
      ['V  (or Ctrl/⌘ + T)', 'Move / Transform — flip, rotate, scale, distort, warp. Ctrl+T only works in the installed app; browsers keep it for New Tab. On a vector layer V is Select Shape instead (below)'],
      ['Move a group', 'Tap the group in the Layers panel (or make one with Group), press V and drag: everything inside moves together'],
      ['Move past the canvas edge', 'Nothing is deleted — the part outside is kept and comes back when you move it back or grow the canvas'],
      ['H', 'Pan (hand) — drag to move the canvas'],
      ['S', 'Smudge — smears with its own brush: soft, hard or textured'],
      ['Shift + B', 'Mixer brush — picks up the colour under it and mixes it with yours · presets (Dry … Very Wet) · Wet / Load / Mix · Keep colour · Clean'],
      ['T', 'Text'],
      ['M', 'Rectangle select'],
      ['L', 'Lasso select'],
      ['W', 'Magic wand — tap a colour to select it'],
      ['U', 'Shape — drag to draw a line, ellipse, rectangle, regular polygon or star (Points and Inner % in the options bar)'],
      ['Shift+N', 'Pencil (Shape tool, vector layer) — draw freehand; on release it becomes a smooth editable path. Sharp turns stay corners; end near the start to close it; Smooth sets how closely it follows you; Pressure lets a pen set the width (Plain) or feed the brush (Brush strokes)'],
      ['Blob Brush', 'Shape tool, the button after the Pencil (vector layer) — paint filled shapes at the brush size; a stroke over a shape of the same colour merges into it, as Illustrator’s Blob Brush does'],
      ['Connector', 'Shape tool, the last button (vector layer) — drag from one shape to another: the line stays attached and follows them. Straight, Elbow (around the shapes in the way; Radius rounds its corners) or Curved. Start or end on a diamond to pick the point; elsewhere on a shape picks the nearest side middles. Alt-click a shape’s outline adds a glue point (amber) ends can attach to; Alt-click it again removes it'],
      ['Connector, selected', 'Select Shape on a connector: Label (Enter; drag the label to slide it along), Size, Jumps (an arc over the connectors below). Double-click it and drag an end onto another shape to re-attach that end'],
      ['V (vector layer)', 'Select shape — pick, move, restyle and delete shapes, as V does in Illustrator, Affinity and Figma. The Move button (or Ctrl/⌘+T, or V with several layers picked) still moves the whole layer'],
      ['A', 'Direct select (vector layer) — one click shows a shape’s points, ready to drag'],
      ['Shift+C', 'Artboard — draw, move, duplicate and resize artboards; export each as its own file or one PDF (vector layers as real paths, text as real text)'],
      ['Panel (toolbar, no key)', 'Manga frames — drag to draw one, drag across one to cut it in two. Each panel is a group with its own Art layer and a locked Border (its frame line)'],
      ['Move a manga panel', 'Tap the panel group, press V and drag: frame, border and art move together, other panels stay. Tap its Border layer instead to move only the frame (re-crop)'],
      ['[ / ]', 'Brush size down / up — brush, eraser, smudge and mixer each remember their own brush, size & opacity'],
      ['Shift + [ / Shift + ]', 'Brush angle −15° / +15° (turns a flattened or image tip; ignored while Wet is above 0)'],
      ['Top strip', 'Shows the current brush (sample stroke + name; click for the library), then Size, Opacity, Angle and Stabilizer. Each has a slider and a number you can type into'],
      ['Stabilizer slider', 'Drag above 0 to turn the stabilizer on at that strength, to 0 to turn it off. The curve button toggles it and keeps the last strength'],
      ['E then a brush', 'The eraser keeps its own brush — pick one while erasing and the brush tool is untouched'],
      ['Brush groups (brush library)', 'Your own sections above the categories. Drag a brush onto a group to add it (touch: press and hold, then drag), drag within or between groups to reorder or move it, or use ⋯ on any brush. New brush group sits under the groups; ⋯ on a group renames, reorders or deletes it'],
      ['Vector toolbox', 'On a vector layer the tool dock shows the vector tools (VECTOR heading) and hides the painting tools; a paint layer brings them back. A painting tool becomes Select Shape (or your last vector tool) on a vector layer and comes back on a paint layer; a tool that works on both stays. Settings ▸ Interface ▸ Tool dock follows the layer turns it off'],
      ['Tool groups (corner mark)', 'A button with a corner triangle holds a group: click to use the tool shown; click again, right-click or press and hold to pick another'],
      ['Painting shortcut on a vector layer', 'B, E, G… offer New paint layer above or Convert to paint; the current tool stays until you choose'],
      ['A (Select tool in use)', 'Switch between Direct Select and Select Shape'],
      ['Group select · Lasso (vector Select group)', 'Group select: a click picks one shape inside its group, again for the group. Lasso: draw round shapes to select them (Shift adds)'],
      ['Free Transform (vector Modify group)', 'As Select, plus a side handle shears: drag along the side to slant, across to stretch · Shift: one or the other · Alt: from the centre'],
      ['Smooth · Path Eraser · Join (vector Draw group)', 'Drag along an outline to smooth it · drag across one to erase that part · drag from one open end to another to join (to its own other end: close)'],
      ['Distort (vector Modify group)', 'Drag a point of the grid over the selected shapes to bend them: Free distort, Perspective (straight lines stay straight) or Mesh (Rows × Cols) · Reset · Expand to plain points'],
      ['Blend (vector Modify group)', 'Tap one shape, then another: in-between shapes go from one to the other · or select shapes, Ctrl/⌘+Alt+B · options bar: Steps / Distance / Smooth colour, Align to path, Spine (select the blend and a path), Straight, Reverse, Release (Ctrl/⌘+Alt+Shift+B), Expand · Group Select moves one end; the steps follow'],
      ['Puppet Warp (vector Modify group)', 'Select shapes · tap on them to put pins · drag a pin to bend them (a press where there is no pin puts one and drags it) · pins left still hold their part · Alt-click a pin, or pick it and press Delete, to remove it · options bar: Stretch, Remove pin, Reset, Remove, Expand · a live effect: moving the shape takes the pins along'],
      ['Art, scatter and pattern brushes (vector lines)', 'Stroke: Plain · Brush list: None, Art (Taper, Comet: stretched along the line), Scatter (Dots, Leaves, Confetti: copies along it), Pattern (Chain, Zigzag, Stitch: a tile repeated) · Width sets the size · ··· Brush options: Colours Own / Tints, Flip, and Spacing, Scatter, Size ±, Turn ±, Upright · your own: select shapes, shape menu ▸ New Art / Scatter / Pattern Brush'],
      ['Freeform gradients (vector shapes)', "Select a shape · Fill: Freeform (four colour points over the shape, blended by distance) · Points shows them: drag a point to move it, tap one to pick it and choose its colour in the Colour panel, tap the shape to add a point in the current colour, Delete removes the picked one, Spread (0.25–4) sets how far its colour reaches · Esc to finish"],
      ['Gradient meshes (vector shapes)', "Select a shape · Fill: Mesh (a 3×3 grid of colour points over the shape, the inner ones lighter) · Points shows the grid: drag a point to bend the mesh, tap one to pick it and choose its colour · Rows and Columns (1–12) make the grid finer or coarser, colours kept · moving or resizing the shape takes the colours along"],
      ['Pattern fills (vector shapes)', 'Select a shape · Fill: Pattern · Pattern list: Dots, Polka dots, Stripes, Checks, Grid, Crosshatch, Waves, Bricks, or the drawing\'s own · ··· Pattern options: Scale %, Angle °, Move X / Y, Colours Own / Tints of the fill · moving or resizing the shape takes the pattern along · your own: select shapes, shape menu ▸ New Pattern · Expand Appearance makes the tiles shapes'],
      ['3D Extrude & Revolve (vector Modify group)', 'Tap a flat shape: it becomes a shaded 3D solid (Extrude, or Revolve round an upright axis at its left: pick it in the options bar first) · drag the solid to turn it (sideways: Y, up and down: X) · options bar: Extrude / Revolve, Depth (Extrude), Sweep and Offset (Revolve), X / Y / Z turn, Light direction, Strength, Ambient, Plastic (shiny highlight), Reset view, Release (flat again), Expand (plain shapes) · it stays live: edit or move the flat shape and the solid follows'],
      ['Perspective Grid (vector Modify group)', 'Walls and a floor in 1, 2 or 3 point perspective to draw on · options bar: Grid 1P / 2P / 3P (the Guides panel\u2019s vanishing points), Plane (Left / Right / Floor; in 1P Side / Front / Floor) · drag on empty canvas: a rectangle on the active plane · tap or drag a shape: it goes on the active plane where it shows, then slides along it (smaller toward the horizon) · drag the round dots to move the vanishing points, the square one to move the origin · with shapes selected: Put on plane, Depth (move the plane along its normal), Release (off the grid, keeping how it looks)'],
      ['Live Paint Bucket (vector Modify group)', 'Tap an area that lines close in: it fills with the current colour, as if it were a shape · works on the selected lines, or on the layer\u2019s ungrouped shapes (the first tap makes them a Live Paint group) · tap again to recolour · Alt-tap, or Clear in the options bar, takes the colour out · move or reshape a line and the colour follows · options bar: Gap (line ends this close still close an area), Release, Expand · the area under the pointer is tinted before you tap'],
      ['Repeat (vector Modify group)', 'Select shapes · tap Radial, Grid or Mirror: live copies round a circle, in rows and columns, or mirrored · options bar: Instances, Radius / Columns, Rows, Gap X, Gap Y / Offset, Angle, Release, Expand · edit a shape and its copies follow · Group Select: drag a copy to move its shape'],
      ['Symmetry on a vector layer', 'With symmetry on (Guides panel, Y), new shapes, Pencil and Blob strokes and Pen paths get mirrored copies, one undo step'],
      ['Rotate · Reflect · Scale (vector Modify group)', 'Drag to turn, mirror or resize the selected shapes about the blue crosshair (their centre); click first to move it. Shift: 15° / 45° steps / keep proportions'],
      ['Type on a path (vector Type group)', 'Click a shape’s outline or a line: text runs along it, linked to the path'],
      ['Zoom tool (Navigate group, with Pan)', 'Click: zoom in · Alt+click: zoom out · drag right / left: zoom smoothly about the press'],
      ['Customise the vector toolbar', 'Click the dock’s VECTOR heading (or Settings ▸ Interface) and untick tools to hide them; Reset shows them all'],
      ['Arc · Spiral · Rectangular grid', 'In the vector Shapes group: drag a quarter curve, a spiral from its centre (Segments, Decay) or a grid (Columns, Rows); vector layers only'],
      ['Task bar (vector)', 'Select shapes and a bar under them offers Unite, Minus Front, Group, Clip, Compound (2+), Edit points, Ungroup (1), Join, Delete and More'],
      ['Tool dock columns', 'Drag the dotted grip on its edge for more or fewer icon columns; double-click it for the default. Compact icons with a mouse or pen, finger-sized on touch. Tools in groups: paint · Move/Liquify · vector and text · layout · selection · Pan, Clear, Zen'],
      ['Tile size (brush library)', 'Tiles shrink as the panel narrows, then show the previews only (the name is the tooltip; on touch a tap shows it). View at the top (… when docked): Large, Compact (names take up to three lines) or List'],
      ['Recent (brush library)', 'The last 8 brushes you picked, newest first; the brush and the eraser keep their own lists'],
      ['Section names (brush library)', 'Tap a section name or its arrow to fold it (Recent, groups, categories, My brushes). Folded sections stay folded; a search still finds brushes inside them'],
      ['⋯ on a saved brush (brush library)', 'Export saves it as a .happybrush file; Delete removes it after asking (it cannot be brought back). Point at the tile or right-click it; on a tablet the ⋯ button is always shown. Works inside a group too'],
      ['Section headings (Brush settings)', 'Click or tap General, Stroke, Shape, Pressure curves, Jitter, Wet, Grain or Dual brush to fold that section to its heading; again to open it. Each folds alone and stays that way. A search opens folded sections that match'],
      ['Hold E', 'Temporary eraser — erase while held, spring back to your drawing tool on release. Tap E instead to stay on the eraser'],
      ['F', 'Fill mode — brush strokes fill their closed silhouette (Alchemy-style)'],
      ['Shape + Shift', 'Constrain — 45° line · circle · square · polygon in 15° steps'],
      ['Shape + Alt', 'Draw from the centre instead of a corner (line, ellipse, rectangle)'],
      ['Draw & hold', 'QuickShape — draw freehand with the brush or eraser and hold still to snap to line / ellipse / rect / polygon (it keeps your pressure). Settings ▸ Brush ▸ QuickShape: off, a longer hold, or pen only'],
      ['Hold + Shift', 'Constrain QuickShape (45° · circle · square)'],
      ['Draw off the snapped shape', 'Keeps the shape and paints the new stroke. A tap off it only keeps the shape; a drag on it moves it'],
      ['Hold, then keep dragging', 'Adjust the snapped shape without lifting — a line’s end follows the pen; other shapes scale and turn about their centre (Shift: 45° line · 15° turn)'],
      ['Shift + click', 'Straight line from where the last brush/eraser stroke ended · again to chain · drag to aim'],
      ['After a shape', 'Drag handles to edit · Enter/tap-off commits · Esc cancels'],
      ['Alt + click', 'Eyedropper — transient, from any tool (I latches the dedicated tool)'],
      ['Mixer + Alt + click', 'Load the brush with the whole brush-sized area under it (a gradient paints back as a gradient) — or press the strip\u2019s swatch, then tap the canvas'],
    ],
  },
  {
    title: 'View',
    rows: [
      ['Wheel', 'Pan'],
      ['Space + drag', 'Pan with any tool (hold Space) — release to go back to painting'],
      ['Scrollbars (canvas edges, desktop)', 'Shown zoomed in or out (hidden only for a tiny canvas): drag a thumb to pan, click the track to jump most of a screen. Work at any rotation · View menu → Scrollbars turns them off'],
      ['Middle-mouse drag', 'Pan with any tool'],
      ['Ctrl + wheel / pinch', 'Zoom at cursor'],
      ['Shift + wheel', 'Rotate canvas'],
      ['Ctrl + [ / Ctrl + ]', 'Rotate canvas 15° left / right'],
      ['5', 'Reset canvas rotation'],
      ['Shift + H / Shift + V', 'Flip canvas horizontally / vertically — mirror the view to check proportions (the drawing is not changed; the status bar shows Mirrored, click it to unmirror)'],
      ['+ / −', 'Zoom in / out'],
      ['Ctrl + = / − / 0', 'Zoom in / out / fit — what tablet zoom buttons send. Zoom and Space-pan also work with a filter or adjustment panel open'],
      ['0', 'Fit to screen'],
      ['1', 'Zoom 100%'],
      ['Y', 'Symmetry on/off (status-bar mirror toggles too)'],
      ['Shift + Y', 'Move symmetry axis — drag the canvas to reposition'],
      ['Shift + P', 'Edit perspective points — drag the VP handles on the canvas'],
      ['Shift + R', 'Rulers on/off — tick bars pinned to the top and left of the workspace, reading the drawing’s coordinates at any zoom (on a rotated canvas they ride the drawing’s edges instead)'],
      ['Drag from a ruler', 'Pulls out a guide: from the top bar a horizontal one, from the left bar a vertical one. Drag a guide back onto a ruler to delete it'],
      ['Shift + G', 'Edit guides — drag empty canvas to draw one at any angle; drag a guide to move it'],
      ['Alt + drag a guide', 'Swing it about its anchor to any angle (in Edit guides)'],
      ['Shift while dragging', 'Lock the guide angle to 15° steps'],
      ['Drag a guide off the drawing', 'Deletes it'],
      ['Ctrl/⌘ + Z', 'Undoes guide changes too — a whole drag is one step'],
      ['Shift + D', 'Measure — drag to read a distance and an angle in the status bar (Escape clears)'],
      ['Ctrl/⌘ + U', 'Smart guides on/off — vector shapes, points, new shapes, artboards and dragged text snap to other shapes’ edges, centres and points, and a rotation to other shapes’ edge angles (magenta lines show what lined up)'],
      ['Ctrl/⌘ while dragging a shape', 'Turns smart guides off for that drag'],
      ['Guides panel', 'Units (px / pt / mm / cm / in), guide colour, add a guide down the middle, snap to guides, lock all, clear all'],
      ['Ctrl + Y', 'Grayscale value-check view (non-destructive; status-bar toggle too)'],
      ['Ctrl + Shift + Y', 'Outline view: vector shapes as thin lines, no fills or strokes — find and pick hidden or overlapping paths; on screen only (View menu too)'],
      ['View menu', 'Print preview (CMYK proof) — see the artwork as the press prints it, non-destructive'],
      ['View menu', 'Non-printable colours — flag in red what the press cannot reach (ΔE 5, then 2, then off)'],
      ['Tab', 'Zen mode — hide/show all UI (four-finger tap too; ⊟ button to exit)'],
      ['Alt + L', 'Layers panel show/hide (View menu lists all panels; also Layers at the right of the top row)'],
      ['Top row, right end', 'Brushes (library) · Brush settings · Guides · Layers — Esc in the library’s search clears it, then closes'],
      ['Alt + B', 'Brush settings panel show/hide'],
      ['Alt + R', 'Reference window — import an image, pan/zoom, click to eyedrop its colours'],
      ['Drag a panel’s title bar', 'Tears it off; drop it on the left or right edge to dock it there'],
      ['Tap or click a floating panel', 'Brings it to the front, over the other floating panels and the tool dock (pen, finger or mouse, anywhere on it). The order is remembered'],
      ['Fold a floating panel (its chevron, or double-click the title)', 'It shrinks to a small chip with its icon and name. Tap the chip to open it again where it was; drag the chip to move it. A folded group shows an icon for each open panel: tap one to open the group on it'],
      ['A panel’s button, menu item or shortcut', 'Brings the panel into view if it is closed, folded, behind another tab or under another floating panel. Press again when all of it is in view to close it'],
      ['Drop it on a docked panel’s header', 'The two share one tab strip (Photoshop) — or press Tabs at the foot of the dock'],
      ['Drag a tab out', 'Tears that panel off again; the strip becomes a plain title bar at one panel'],
      ['Drag a floating panel’s edge or corner', 'Resizes it, and the size is remembered. The Color panel resizes in width and its picker grows to fill it; View ▸ Reset panel layout clears every size'],
      ['Ctrl + ,', 'Settings — shortcuts, brush ceiling, cursor, undo depth (also Edit ▸ Settings…)'],
      ['Ctrl/⌘ + K', 'Command palette — search through all tools, filters and commands for quick access (also Edit ▸ Command palette…; rebindable in Settings)'],
      ['Help ▸ About HappyPaint', 'Version, authorship and credits'],
    ],
  },
  {
    title: 'Documents',
    rows: [
      ['Ctrl/⌘ + S', 'Save — saves to the browser, then writes back to this drawing\u2019s .happypaint file (asks where the first time). With Auto-save set to Manual, this is how the drawing is saved'],
      ['Ctrl/⌘ + Shift + S', 'Save As — pick a new folder and name; later Saves go there'],
      ['File ▸ Export…', 'Every export (PNG, JPEG, TIFF, PSD, SVG, PDF, PPM, artboards, animations, brushes, palettes, recordings) asks where to save it. Firefox and Safari can only download: there the file goes to your browser\u2019s downloads folder'],
      ['Layer ▸ Image Trace…', 'A paint layer’s picture becomes filled shapes on a new vector layer just above it (the layer itself is not changed) — Colour (2–16 colours, Ignore white leaves the paper empty) or Black and white (Threshold) or Centre line (each ink line becomes one stroke along its middle, as wide as the ink); Fit, Corners and Noise set smoothness and detail; live preview, Show original to compare; one undo step'],
      ['File ▸ Import SVG as vector layer…', 'An SVG’s shapes (paths, rectangles, circles, ellipses, lines, polygons; groups and transforms; fill, linear and radial gradients, and stroke) become editable shapes on a new vector layer named after the file — one undo step. Text, images and patterns are not read (a pattern fill comes in black); a drawing larger than the canvas is scaled to fit'],
      ['File ▸ Export… → SVG', 'The drawing as SVG: vector layers with Plain strokes and fills as editable shapes (Illustrator, Inkscape, Figma); every other layer as its pixels. Keeps layer names, groups, opacity, blend modes, masks and hidden layers'],
      ['Open file (gallery) — .psd / .psb', 'Opens any Photoshop file: RGB, CMYK, Lab, Grayscale, 8 / 16 / 32-bit. Layers you don\u2019t paint on go back to Photoshop exactly as they came (text, smart objects and all) when you export as PSD'],
      ['Tabs', 'On by default; turn the strip off in Settings → Documents'],
      ['Tab strip', 'Click a tab to switch drawings; ✕ closes, + opens the gallery'],
      ['Ctrl + Alt + ← / →', 'Previous / next open drawing'],
      ['On a tablet', 'A switcher button above the canvas replaces the strip'],
      ['Ctrl/⌘ + C, then switch, then Ctrl/⌘ + V', 'Copy a layer or selection into another drawing'],
      ['Layer ⋯ ▸ Copy layer / Copy group', 'Copy a whole layer or folder (blend mode, mask, every layer inside), then Paste in this or another drawing'],
      ['Switching while it saves', 'The drawing you leave is saved first (wet paint dried) — the tab spinner covers the wait. If that save fails, you stay on it, changes intact'],
      ['Image ▸ Canvas size', 'Resize / scale the artboard, drag its edges, or trim it to the artwork'],
      ['Drag the edges on canvas', 'Handles on the canvas bounds — Enter applies, Esc cancels (one undo step)'],
      ['Trim to artwork', 'Previews a crop to the visible artwork (Photoshop\u2019s Image ▸ Trim) · ✓ / Enter applies, ✕ / Esc cancels'],
      ['New area', 'What fills the space a GROWN canvas exposes — transparent, the background/foreground colour, white or black (bottom layer only)'],
      ['Note', 'Switching reloads the drawing: the view, tool and brush come back, the undo history does not'],
    ],
  },
  {
    title: 'Layers panel',
    rows: [
      ['Search button (header)', 'Search & filter the layer list — by name, kind or attribute'],
      ['Curve button (header, beside +)', 'New vector layer — also Layer ▸ New vector layer. The Pen and Shape tools draw editable vector shapes on it; brushes cannot paint on it. Deleting its last shape keeps it a vector layer; ⋯ ▸ Convert to paint layer turns it into pixels'],
      ['⋯ (header)', 'Everything the header used to spell out as icons: Adjustments · Add adjustment layer · New fill layer (Solid Color, Gradient, Pattern) · Merge visible · Dock back to the right edge (floating only)'],
      ['⋯ → Adjustments', 'Applied to THIS layer\u2019s pixels — the same menu as Adjust in the menu bar, without leaving the panel'],
      ['⋯ → Add adjustment layer', 'An adjustment LAYER above the active one \u2014 re-editable forever, nothing baked. Its settings open in Properties'],
      ['Edit settings… (footer)', 'With an adjustment layer selected: open its settings in the Properties panel'],
      ['Blend (footer)', 'Point at a mode (mouse or pen) or use ↑ / ↓ to preview it on the artwork; click or Enter applies it as one undo step; off the list or Esc puts the original back'],
      ['⋯ → New fill layer: Solid Color', 'One colour, starting as your foreground colour \u2014 change it in Properties'],
      ['⋯ → New fill layer: Gradient', 'A Gradient fill layer above the active one, from the Gradient tool\u2019s stops \u2014 its ends are handles on the canvas, its colours are edited in the Colour panel'],
      ['⋯ → New fill layer: Pattern', 'A tiled pattern: eight built-ins in two colours, or Import image… \u2014 scale and angle in Properties, drag the round handle on the canvas to slide the tiling'],
      ['Double-click a fill layer\u2019s thumbnail', 'Open the Colour panel on it'],
      ['Filter ▼ (funnel)', 'Kind: paint / text / vector path / adjustment / group / has-a-mask. Attribute: locked, hidden, clipped, alpha-locked, masked, blend ≠ Normal, selected'],
      ['Esc (in the search box)', 'Clear the filter and close the bar'],
      ['Click a row', 'Make it the active layer (clears any multi-selection)'],
      ['Ctrl/⌘ + click a row', 'Add / remove that layer from a multi-selection'],
      ['Shift + click a row', 'Select everything between it and the last row you clicked'],
      ['Swipe a row right', 'Add / remove it from the multi-selection (touch)'],
      ['Multi-select bar', 'Group · Merge · Duplicate · Lock · Hide · Colour · Delete the whole set — one undo step'],
      ['\u203a / \u2304 on a group row', 'Collapse / expand the group. Stays folded when you reopen the drawing'],
      ['Groups inside groups', 'A group row\u2019s \u22ef \u25b8 Group wraps it in another group \u2014 or drag one group onto another. Nest as deep as you like'],
      ['\u22ef \u25b8 Duplicate group', 'Copies the whole folder \u2014 every layer, mask and nested group inside it \u2014 in one undo step'],
      ['Clipping mask over a group', 'Set Clipping mask on the layer directly above a GROUP and it clips to everything the group draws'],
      ['Right-click \u25b8 colour swatches', 'Colour-label a layer OR a group \u2014 a bar down the edge of the row. \u2298 clears it'],
      ['Colour a whole selection', 'The same swatches sit in the multi-select bar; one undo takes them all back off'],
      ['Searching a collapsed group', 'The filter opens folded groups, so a match is never hidden behind a twirl'],
      ['Drag a selected row’s grip', 'Reorder every selected layer together'],
      ['V with rows selected', 'Move / Transform acts on every selected layer at once (hidden and locked ones sit it out)'],
      ['Swipe a row left', 'Quick actions: Lock · Duplicate · Delete (Duplicate works on a group too)'],
      ['Ctrl/⌘ + click a thumbnail', 'Select the layer by its opacity — half-transparent pixels come out half selected (+Shift add, +Alt subtract, +Shift+Alt intersect)'],
      ['Right-click ▸ Select pixels', 'The same thing without a keyboard — with a selection live, Add / Subtract / Intersect sit under it (the only way on a tablet)'],
      ['Double-click the name', 'Rename the layer'],
      ['Masked layer: [content] [mask]', 'Two thumbnails. Click one to paint into it (it gets the accent frame); Ctrl/⌘-click the mask to load its greys as a soft selection (same Shift / Alt modifiers); a red cross = mask disabled'],
      ['Blend (Layers panel footer)', 'All of Photoshop’s modes — Dissolve, Darker / Lighter Color, Vivid / Linear / Pin Light, Hard Mix, Subtract and the rest. A group also offers Pass Through: its layers blend with everything below, as in Photoshop and Procreate. New groups start as Pass Through, so grouping never changes how the picture looks'],
      ['Alpha lock (α on the row)', 'Recolour the layer’s existing pixels only — its silhouette never changes. Your brush’s blend mode still applies, so you can glaze with Multiply or Color Dodge strictly inside the shape; smudge and blender stay inside it too'],
      ['Right-click / ⋯', 'Full layer menu (clip, mask, convert, flatten, …)'],
    ],
  },
  {
    title: 'Selection & transform',
    rows: [
      ['Mode buttons (options row)', 'New · Add · Subtract · Intersect — sticks until you change it, so no key is needed'],
      ['Shift + drag', 'Add to selection (overrides the mode button)'],
      ['Alt + drag', 'Subtract from selection (overrides the mode button)'],
      ['Shift + Alt + drag', 'Intersect with selection (overrides the mode button)'],
      ['Shift while dragging (rect / ellipse)', 'Constrain to a square / circle'],
      ['Second finger while dragging (touch)', 'Constrain to a square / circle'],
      ['Shift (polygon lasso)', 'Constrain segment to 45°'],
      ['Anti-alias (ellipse / lasso options)', 'On: a smooth curved edge. Off: hard, stair-stepped pixels. The rectangle has no such option'],
      ['Feather (selection strip)', 'Softens the selection edge by that many pixels, 0–1000 — the same scale as Photoshop. Fills, brushes, copy and transform all follow it'],
      ['Ctrl + A', 'Select all'],
      ['Ctrl + D', 'Deselect'],
      ['Ctrl + Shift + I', 'Invert selection'],
      ['Magic wand: layers icon (options row)', 'Sample all layers — select by what you see, not just the active layer'],
      ['Bookmark + (selection strip)', 'Save selection under a name, kept with the document'],
      ['Bookmark (selection strip)', 'Saved selections — click a name to load it with the current mode (New / Add / Subtract / Intersect); the bin deletes it'],
      ['Ctrl/⌘ + click layer thumbnail', 'Select that layer’s pixels by opacity, soft (+Shift add · +Alt subtract · +Shift+Alt intersect)'],
      ['Ctrl/⌘ + click mask thumbnail', 'Load the mask as a soft selection — grey = partly selected (same modifiers)'],
      ['Properties ▸ shapes (vector layer)', 'With shapes picked (Select Shape), type X / Y / W / H about the reference point, ∠ to turn; the shape’s own Opacity and Blend mode (with the shapes below on its layer); Fill, Stroke, Corners, connector and symbol details, and the path operations. The sliders button on the shape task bar opens it'],
      ['Properties ▸ Mask', 'Density (how strongly the mask hides) and Feather (soft edges) — non-destructive'],
      ['Properties ▸ Vector mask', 'Apply / Invert / Delete a vector mask (made with the Pen’s Create Vector Mask, or from a Photoshop file)'],
      ['Properties ▸ Knockout', 'Punch the layer’s shape through the layers under it — Shallow to below its group, Deep to the Background; lower the Fill to see the hole'],
      ['Properties ▸ Blend If', 'Show a layer only where its own tones / the tones under it are in range; Alt-drag (or Split) a slider for a soft fade'],
      ['Corner handle (transform)', 'Scale uniformly — the opposite corner stays put'],
      ['Side handle (transform)', 'Stretch one axis — the opposite side stays put'],
      ['Shift + drag a side handle', 'Scale proportionally (keeps the aspect ratio)'],
      ['Alt + drag any handle', 'Scale from the centre — the box grows on all sides'],
      ['Shift + Alt + drag a side handle', 'Scale proportionally from the centre'],
      ['Shift + drag the layer (transform)', 'Snap the move to horizontal / vertical / 45°'],
      ['Uniform / From centre buttons', 'Sticky versions of Shift / Alt for a tablet — Shift and Alt then invert them'],
      ['Second finger while a pen drags', 'Stands in for Shift: proportional scale, or a snapped move'],
      ['Flip H / Flip V buttons', 'Mirror the layer (or just the selection) left/right or up/down'],
      ['Drag an edge handle past the far side', 'Also mirrors — the classic drag-through flip'],
      ['Enter', 'Close polygon / apply transform'],
      ['Esc', 'Cancel selection / transform'],
    ],
  },
  {
    title: 'Text (T)',
    rows: [
      ['Click empty canvas', 'Add text (adds to the active text layer, else a new one) · its settings are in Properties ▸ Text'],
      ['Tap existing text', 'Edit it (caret where you tap)'],
      ['Drag text', 'Move that text object'],
      ['Text on a path: drag the round marker', 'Slide the text along its path · Properties ▸ Text ▸ Path: start, Flip, Release'],
      ['Clear the text', 'Deletes that object'],
      ['Esc · ✓ · ⌘/Ctrl + Enter', 'Keep what you typed and stop editing (✕ on the bar above the text cancels)'],
      ['Esc again', 'Leave the Text tool, back to the tool you used before (on touch: pick another tool)'],
      ['Hint chip ×', 'Hides the Text tool’s hint at the bottom of the canvas for good'],
      ['Select characters', 'Style just the selection: B · I · U · S · A− · A+ · colour · font (bar above the text)'],
      ['BG swatch · None (Properties ▸ Text)', 'A colour block behind the text, or none · replaces a balloon'],
      ['Line · Spacing (Properties ▸ Text)', 'Slider, or type an exact value in the field beside it'],
      ['Balloon row (Properties ▸ Text)', 'Wrap the text in a speech balloon — Speech, Rounded, Shout (spiky) or Thought (cloud)'],
      ['Balloon fill / outline', 'Its two colours, set beside the shape'],
      ['Properties ▸ Text', 'Font, size, style, spacing, colours, balloon, outline and fonts — shown while the Text tool is on; tap Text again to show or hide Properties'],
      ['Tail', 'Aim it at whoever is speaking; it travels with the text when you retype, restyle or rotate'],
      ['Move tool (V)', 'Scale/rotate stays crisp & editable (corners = uniform)'],
      ['Ctrl/⌘ + Shift + O', 'Create outlines — the selected text (or the whole text layer) becomes vector shapes you can reshape; also Layer ▸ Create outlines and Properties ▸ Text'],
      ['Layer menu', '“Convert to paint layer” bakes text to pixels'],
      ['Liquify / adjust / merge', 'Auto-rasterizes the text layer'],
      ['Delete / trash button', 'With the Text tool and a text selected: removes that text (the layer goes with its last one)'],
      ['Add Google Font', 'Type the family name + paste its fonts.googleapis.com URL → Add'],
      ['Upload font file', 'Use a local .ttf/.otf/.woff/.woff2 (works offline)'],
    ],
  },
  {
    title: 'Pen (P)',
    rows: [
      ['Anchor mode', 'Click = corner point · click-drag = smooth Bézier curve'],
      ['Click the point just placed', 'Cut its outgoing handle so the next segment starts fresh (Alt optional, as in Photoshop) · drag from it to aim a new handle alone'],
      ['Alt while dragging a curve', 'Break the mirror: only the outgoing handle moves'],
      ['Curvature mode', 'Tap points and a smooth curve is fitted through them'],
      ['Click the first point', 'Close the path (commit)'],
      ['Double-tap / Enter', 'Finish as an open path (keyboard-free on tablet)'],
      ['Backspace', 'Remove the last point · Esc cancels'],
      ['Shift / hold 2nd finger', 'Constrain handles to 45° (or the Constrain toggle)'],
      ['Drag an anchor/handle', 'Reshape a finished path · Alt-click a segment adds a point'],
      ['Shape / Path / Pixels', 'What a path becomes: a stroked path layer · a bare Work path (outline only) · paint on the active layer'],
      ['Stroke: Brush / Plain', 'Brush draws the outline with the current brush (its texture and grain). Plain draws an exact vector line, sharp at any zoom: W (width, sums work), Ends (butt · round · square), Corners (miter · round · bevel), Solid / Dashed / Dotted, Start / End arrowheads (arrow · triangle · diamond · dot · circle · bar; ⇄ swaps them, Head sets their size in %, ··· sets each end’s size, offset and flip)'],
      ['Fill: FG / BG (with Fill on)', 'Fill the closed path with the foreground (the stroke’s colour) or the background swatch — stroke and fill in two colours, as in Illustrator. X swaps the swatches'],
      ['Right-click / Path ▾', 'Make Selection · Fill Path · Stroke Path… (tool + Simulate Pressure) · Create Vector Mask · Free Transform · Delete'],
      ['Pixels land on', 'The paint layer directly below the path (the menu names it)'],
      ['Move tool on a path', 'Moves, scales, rotates and flips the path itself — it stays editable'],
      ['Layer menu', '“Path operations…” opens the same menu · “Convert to paint layer” bakes the path to pixels'],
    ],
  },
  {
    title: 'Select shape (A) — vector layers',
    rows: [
      ['Merge down (two vector layers)', 'Keeps every shape editable: the upper layer’s shapes go on top. A layer at less than 100%, another blend mode, a mask or a style merges as pixels instead (a notice says so)'],
      ['Click a shape', 'Select it. A filled shape is picked anywhere inside; an unfilled one on its outline. Click empty canvas to clear'],
      ['Shift + click', 'Add a shape to the selection, or take it out'],
      ['Drag on empty canvas', 'Marquee — selects every shape the box touches (Shift adds them to the selection)'],
      ['Arrange buttons', 'Bring to front · forward one step · backward one step · send to back, within the vector layer — one undo step each; a group moves whole'],
      ['Ctrl/⌘ + G', 'Group the selected shapes (Select Shape): a click on any of them then selects the group'],
      ['▸ on a vector layer row', 'List its shapes and groups in the Layers panel: click to select, Shift-click to add, double-click a group to rename'],
      ['Ctrl/⌘ + Shift + G', 'Ungroup the selected group'],
      ['Double-click a grouped shape', 'Work inside its group (isolation): select and move its shapes one by one; Esc leaves'],
      ['Ctrl/⌘ + 7', 'Make clipping mask — the topmost selected shape frames the rest (Path ▾ menu too)'],
      ['Ctrl/⌘ + Alt + 7', 'Release clipping mask'],
      ['Ctrl/⌘ + 8', 'Make compound path — the selected shapes become one, overlaps as holes (Path ▾ menu too; a browser tab may keep Ctrl+digits)'],
      ['Ctrl/⌘ + Alt + Shift + 8', 'Release compound path'],
      ['Drag a selected shape', 'Move every selected shape — one undo step · Alt+drag drags off a copy'],
      ['Delete / Backspace · Edit ▸ Clear', 'Delete the selected shapes'],
      ['Ctrl/⌘+C · X · V', 'Copy · cut · paste shapes (a copy pastes 10 px along; a cut pastes back in place; with a paint layer active, onto a new vector layer)'],
      ['Ctrl/⌘+J', 'Duplicate the selected shapes, 10 px along'],
      ['Path ▾ (selected shapes)', 'Simplify… — fewer points, same outline (corners kept) · Round Corners… — every corner an arc of a radius · Join (Ctrl/⌘+Alt+J) — close one open path, or join two at their nearest ends · Offset Path… — a new shape this far outside (negative: inside), round corners · Outline Stroke — the stroke becomes a filled shape (ends, corners and dashes as drawn) · Type on Path — text that follows the shape, and moves with it (one shape selected)'],
      ['Type on a path (Text tool)', 'Tap the text to edit it on the path (drag along it to select) · round marker = start, square marker = end · drag the text to move it with its shape · Properties ▸ Text: End slider, Align to path (Baseline / Ascender / Descender / Center)'],
      ['Artboard tool: drag on empty canvas', 'Draw an artboard · drag a board to move it (with the paint, shapes and text on it; edges snap to other boards) · Alt+drag duplicates it · drag a handle to resize · Delete removes it · options bar: the board list and order, name, W / H, presets, duplicate, Move artwork, Fit canvas, Export PNG / JPEG / SVG / PDF at 1× 2× 3×'],
      ['Layers panel ▸ Artboards', 'The boards in export order: click to select and bring into view · double-click to rename · drag a row to reorder · bin deletes (artwork stays)'],
      ['Appearance…', 'Select Shape ▸ Path ▾ (or the command palette): the selected shape’s fills and strokes as a stack, front at the top · + Fill / + Stroke add one on top in the foreground colour · per row: show/hide, colour, width, opacity, move up/down, delete · the shape’s own fill & stroke are one row · Effects: + Shadow (offset, blur, colour, opacity) and + Roughen (size, detail, smooth, a new random edge) · Expand Appearance makes one shape per paint and a rough edge real points'],
      ['Width (Shift+W)', 'Select Shape: drag on a plain stroke to make it wider or thinner there · drag a width point’s line to change it, Alt+click to remove it · Profile… gives the selected strokes a taper or bulge (Uniform resets) · Esc to finish'],
      ['Corner (live corners)', 'Select Shape options bar: round the selected shapes’ corners (or the selected points while editing points) by a radius, 0 = sharp · while editing points, drag the dot inside a corner to round it · the points stay where they are'],
      ['Path ▾ ▸ Global Swatches…', 'Named colours shapes stay linked to: New (foreground colour; links the selection), click a swatch to paint the selection’s Fill or Stroke, change its colour and every linked shape follows (one undo step) · Recolour unlinks · Delete keeps the colours'],
      ['Path ▾ ▸ Recolour Artwork…', 'Every colour of the selection (or the whole layer) once: pick a new colour per row, or shift Hue / Saturation / Lightness for all; live preview, OK = one undo step, Esc cancels'],
      ['Path ▾ ▸ symbols', 'New Symbol — the selection becomes one copy of a symbol, selected as one · Place <symbol> — another copy in the view · Redefine Symbol — every other copy rebuilt from the selected one · double-click a copy to edit the symbol in place (Esc updates every copy) · Break Link — back to plain shapes · Symbols… — the panel: thumbnails, copies, Place, Edit (into a copy, as a double-click), Rename, Delete (symbols are saved with the drawing)'],
      ['Transform & Align panel', 'With shapes selected, aligns and distributes the shapes themselves (to the canvas or to each other) — one undo step · the unit menu sets px / pt / mm / cm / in for X, Y, W, H and the rulers; type 10mm, 2in or 12pt in any field'],
      ['Transform Each…', 'Select Shape ▸ Path ▾ (or the command palette): scale, move, rotate and reflect each selected object about its own reference point · Random gives each its own amount (dice: new amounts) · OK (one undo step), Copy (keeps the originals), Cancel / Esc'],
      ['Ctrl+D · Transform Again', 'Select Shape with shapes selected: repeat the last move, scale, turn or Transform Each on the selection — Alt+drag a copy, then Ctrl+D for evenly spaced copies · a scale or turn repeats about the same point of the new selection · elsewhere Ctrl+D still deselects'],
      ['Path ▾ ▸ Select Same', 'From the selected shapes, select every shape on the layer with the same Fill (colour), Stroke (colour), Weight, Fill & stroke, Appearance or Symbol · colours match at 8 bits, opacity ignored · hidden and locked shapes are skipped'],
      ['Shift+M · Shape Builder button', 'Shape Builder for 2+ selected shapes: drag across the pieces they make to merge them · Alt+drag / Alt+click deletes pieces · a click on one piece makes it its own shape · Esc to finish'],
      ['Pathfinder (2+ shapes selected)', 'Unite · Minus Front (cut the front shapes out of the backmost) · Intersect · Exclude · Divide (every piece the outlines make) — one undo step; curves stay curves'],
      ['Corner / edge handles', 'Scale the selection from the opposite side (an edge scales one way) · Shift keeps the proportions · Alt scales from the centre · dragging past the other side mirrors'],
      ['Round knob above the box', 'Rotate the selection about its centre · Shift snaps to 15°'],
      ['Double-click a shape · Enter', 'Edit its points (also the Edit points button) · Esc or a click away to finish'],
      ['Drag a point / handle', 'Reshape · Alt+drag a handle breaks a smooth point · Shift snaps a handle to 45°'],
      ['Alt+click a point · the outline', 'Corner ⇄ smooth · add a point there'],
      ['Ctrl/⌘+click a point', 'Delete it (tablet: the Edit picker does these with a tap)'],
      ['Click · Shift+click · drag a box (editing points)', 'Select points (selected ones have an orange ring) · drag one to move them all · Delete removes them · Average… levels them, lines them up, or stacks them · Ctrl/⌘+Alt+J joins two selected end points'],
      ['C · Cut button', 'Cut mode: click a path’s outline to cut it there (Scissors) · drag across closed shapes to cut them into pieces (Knife) · Alt+drag cuts in a straight line · works on the selected shapes, or on all when none are · Esc to finish'],
      ['Fill picker', 'None · Solid · Linear · Radial · Freeform · Mesh · Pattern — a new gradient runs foreground → background across the shape; Freeform blends colour points; Mesh is a bendable grid of colours; Pattern tiles artwork across it'],
      ['Colours… (gradient fill)', 'Edit the shape’s gradient in the Colour panel: add stops (click the bar), drag stops and midpoints, presets, Reverse, Linear / Radial'],
      ['Aim gradient button', 'Drag on the canvas from start to end, or drag its ends (circle = start, square = end) · Shift snaps to 45° · Esc or a click to finish'],
      ['Stroke bar', 'Shows the picked shape’s stroke; changing it restyles every selected shape (Brush / Plain, width, ends, corners, dashes, arrowheads)'],
      ['Recolour', 'Stroke in the foreground colour; a filled shape’s fill in the Fill FG / BG swatch'],
      ['Bucket', 'Fill on / off for the selection'],
      ['Delete / Backspace', 'Delete the selected shapes (the layer stays a vector layer) · Esc clears the selection'],
      ['Reshape', 'Switch to the Pen (P) and drag an anchor or a handle'],
    ],
  },
  {
    title: 'Shape (U)',
    rows: [
      ['Line', 'Drag end to end · Shift snaps to 45° · Alt grows it both ways from the press'],
      ['Ellipse / Rectangle', 'Drag out the box · Shift makes a circle/square · Alt draws from the centre'],
      ['Polygon', 'Drag out from the centre · the drag angle spins it · Shift snaps that to 15° · Sides 3–12'],
      ['Fill', 'Toolbar toggle — fills the shape with the current colour, under the outline'],
      ['After the drag', 'Handles stay live: a corner resizes, the round knob rotates (polygons too), a vertex reshapes'],
      ['Drag the shape itself', 'Moves it — grab anywhere inside (or on a line) and slide. A tap instead of a drag commits'],
      ['Shift while rotating', 'Snaps the rotation to 15° steps'],
      ['Draw another', 'Just start the next drag — it commits the one on screen and draws the new one'],
      ['Enter / tap off', 'Commit · Esc cancels · switching tool commits too'],
      ['Shift / hold 2nd finger', 'Constrain, keyboard-free on a tablet'],
      ['Uses your brush', 'The outline is stroked with the current brush, colour and size'],
      ['On a vector layer', 'The shape is an editable vector object instead of paint: the options bar says “Vector layer” and shows Stroke (Brush / Plain, width, ends, corners, dashes) and Fill FG / BG. Reshape it afterwards with the Pen (drag an anchor or a handle)'],
      ['Size / Opacity', 'The side sliders drive shapes too, and [ / ] resize while the tool is active'],
    ],
  },
  {
    title: 'Manga & comics',
    rows: [
      ['Manga brushes', 'A Manga category in the brush library: G-pen, Maru (mapping) pen, Millipen, Tone Scraper, Tone Fade'],
      ['G-pen / Maru pen', 'Pressure-flared inking nibs — the G-pen swells hard, the Maru pen stays fine'],
      ['Crowquill (Ink)', 'A fine flexible dip nib: a hairline under a light hand that swells only when you press hard, with a sharp lift-off. Same width whatever you press? Settings ▸ Brush ▸ Pen pressure ▸ Calibrate. Dip ink makes it run dry (see Brushes)'],
      ['Lettering Pen (Ink)', 'For writing in speech bubbles by hand: an even line with clean ends, even on tiny strokes. Tapered pens (Comic Inker, G-pen…) draw every stroke to a point, and stabilized ones (Studio Pen, Millipen) straighten small curves'],
      ['Short strokes with a tapered pen', 'G-pen, Kabura, School, Maru, Comic Inker, Crowquill, Chisel Inker, Studio Pen: a flick shorter than Taper In + Taper Out is a small pointed mark (the taper shrinks to fit) · a tap is a full dot · pen, finger and mouse alike · set both Taper sliders to 0 (Brush settings ▸ Stroke) for an even line'],
      ['Brush Pen (Ink)', 'A pocket brush pen: solid black at every pressure, a hairline under a light hand and a wedge when you press, in one stroke. A tap leaves a dot, a quick flick keeps its ink. Lean the pen over for a broad stroke with the side of the tip. Sumi-e Brush is the ink wash that pales under a light hand; this one stays black. Dip ink makes it run dry (see Brushes)'],
      ['Millipen', 'A technical fineliner: deliberately uniform, so a frame or a ruled line does not thin under a light hand'],
      ['Screentone', 'Layers panel → Add adjustment layer → Screentone. A recipe, not pixels: it re-screens at whatever you export'],
      ['Tone settings', 'LPI (lines per inch, as tone sheets are sold) · Density · Angle · shape: Dot, Line, Cross or Sand'],
      ['Density from', 'Take the level from the art underneath, or ramp it across the page with Gradient'],
      ['Tone checkbox (Fill tool)', 'Click inside your line art and it drops a screentone masked to exactly that region, in one undo step'],
      ['Scraping tone back', 'A new tone arrives with its mask active — erase on it with Tone Scraper (hard) or Tone Fade (gradual)'],
      ['Zoomed out', 'Tone is previewed as flat grey rather than a shimmering grid; exports always contain real dots'],
      ['Focus / Speed Lines', 'Bottom of the same Add-adjustment menu — drawn with your CURRENT brush, arriving as editable path layers'],
      ['Run them again', 'A fresh random arrangement each time'],
      ['See also', 'Panel (manga) for frames, Books (multi-page) for a chapter'],
    ],
  },
  {
    title: 'Books (multi-page)',
    rows: [
      ['New book (gallery)', 'A multi-page project — pick a size and you get a book with page one'],
      ['Page bar', 'Under the tabs: ‹ › to turn, numbered pages to jump, + to add one at the end'],
      ['Drag a page number', 'Reorders the book — a tap still turns to that page'],
      ['Gaps in the strip', 'Mark where each facing pair begins, so you can see the spreads'],
      ['Book menu (book icon)', 'The book’s name, reading direction (right-to-left for manga), whether page 1 stands alone, and Export every page'],
      ['Export every page (book menu, or File)', 'PDF (one page per page, sized from the DPI) · Comic (CBZ, for comic and manga readers; keeps right-to-left) · PNG images (a ZIP of numbered pages) · HappyPaint book (with layers)'],
      ['One tab per book', 'Turning pages never opens more tabs, so your other drawings stay open'],
      ['File → Save book', 'Writes a .happypaint-book with every page — an ordinary zip of .happypaint files'],
      ['Open file', 'Takes a .happypaint-book straight back, pages and order intact'],
      ['Pages are drawings', 'Every per-drawing feature works per-page'],
      ['Gallery', 'A book shows as one card with its first page as the cover; ✎ renames it, the bin deletes it (you choose to keep its pages as drawings or delete them too). Its pages stay out of Drawings unless Show book pages is ticked'],
      ['Undo and page turns', "Each page has its own history, like tabs — turning a page starts fresh (your work is saved first)"],
    ],
  },
  {
    title: 'Panel (manga)',
    rows: [
      ['Drag on bare page', 'Draws a panel — a group with an empty Art layer inside, plus its border'],
      ['Drag a corner handle', 'Reshapes that corner — the handles show whenever the tool is active'],
      ['Drag the frame line', 'Moves the whole frame. The art stays put, so this re-crops what you drew'],
      ['Drag inside a panel', 'Cuts it in two along the line — the panel keeps its art and one half'],
      ['While dragging', 'A new frame previews as a rectangle · a cut previews as a line across the panel'],
      ['A very short drag', 'Does nothing — a stray tap never leaves a stray frame'],
      ['Art is clipped', "Anything painted on a panel's layers stops at its frame"],
      ['Borders', "Each panel has its own locked Border layer (its frame line), redrawn whenever that frame changes. Hide it to drop that line, lower its opacity to soften it"],
      ['Drawing in a panel', "Start a stroke inside any panel and it draws there, on the layer you last drew on in that panel (else its top paint layer); a chip says which. Gutter strokes, and strokes while a layer outside the panels is picked, stay on the picked layer. Settings ▸ Brush ▸ Draw in the panel under the pen turns it off"],
      ['Grid (tool options)', 'Ready-made layouts (1×2 … 4×2) if you would rather not draw them — shown whenever the Panel tool is picked'],
    ],
  },
  {
    title: 'Properties',
    rows: [
      ['What it shows', 'The selected adjustment layer\u2019s settings (sliders, curve, gradient stops, colour samples…) — moved out of the Layers panel so the layer list keeps its room. Also a Solid Color or Pattern fill layer\u2019s settings'],
      ['Open it', 'View menu → Properties · Edit settings… in the Layers panel footer · double-click an adjustment layer\u2019s thumbnail · it opens on its own when you add an adjustment layer'],
      ['Where it lives', 'Docked on the right, under Layers. Drag its title to float it, dock it on either side, or drop it on a panel header to share a tab strip'],
      ['Other layers', 'For a paint, text or path layer it says so; a Gradient fill\u2019s colours are edited in the Colour panel'],
      ['Editing', 'Live as you drag; each slider drag or change is one undo step'],
    ],
  },
  {
    title: 'Transform & align',
    rows: [
      ['Open it', 'View ▸ Transform & align. Docks and tears off like any other panel'],
      ['X · Y', 'Type the box position in pixels — by default its top-left on the canvas'],
      ['3×3 grid (reference point)', 'Pick which point X · Y measure — a corner, an edge middle or the centre. Resizing keeps that point in place: centre grows the box evenly on every side'],
      ['Arithmetic in fields', 'Type a sum and press Enter: *2 doubles, /3 thirds, 50% halves, 120+16 adds. Works in Pro’s Size / Opacity boxes too'],
      ['Pro workspace', 'With the Move tool, the reference grid and X · Y · W · H · ∠ also sit in the options bar'],
      ['W · H', 'Type the exact size in pixels. The link button keeps the aspect ratio (it is the Move tool\'s Uniform toggle too)'],
      ['Angle', 'Type a rotation in degrees; it turns about the box centre'],
      ['Applying', 'Typing arms the Move tool and shows the box — Enter or ✓ applies, Esc or ✕ cancels, like a drag. Distort and Warp have no numbers'],
      ['What it moves', 'The layers you have multi-selected in the Layers panel (swipe rows right on touch, Ctrl/⌘- or Shift-click with a mouse), or the current layer when none are — the same set V / Move transforms. Hidden and locked layers sit it out; a selected group means its children'],
      ['One layer', 'Tap a layer and align it to the canvas — centre a title, push art to an edge'],
      ['Measured by', "Each layer's artwork, not the canvas — the tight bounding box of its non-transparent pixels"],
      ['Align (six buttons)', 'Left · centre · right, then top · middle · bottom'],
      ['Distribute centres', 'Spaces the centres evenly and leaves the two outermost layers put (needs 3+)'],
      ['Even gaps', 'Equalises the space BETWEEN layers instead — different from distribute when they are different sizes (needs 3+)'],
      ['Align to: Canvas', 'The page edges'],
      ['Align to: Selection', 'The live selection. With nothing selected it means the chosen layers themselves — so "centre these eight faces on each other" is one click'],
      ['Undo', 'One step, however many layers moved'],
    ],
  },
  {
    title: 'Panels & docking',
    rows: [
      ['Workspace (status bar, or View ▸ Workspace)', 'Paint is the Procreate-style layout. Pro is Krita-style: Colour, Brushes and Layers docked on the right (with Navigator and Undo History folded above and below them), and Size / Opacity in the options bar instead of the side sliders. Each workspace remembers its own arrangement; Pro needs a window at least 1024px wide'],
      ['Pro: Size / Opacity in the options bar', 'Drag across the box to set the value, or click it to type one (Enter to apply, Esc to cancel). Arrow keys step it; Shift steps ×10'],
      ['Navigator (View ▸ Panels, or docked in Pro)', 'The whole drawing small, with the part on screen outlined. Press or drag on it to move the view there. Below it: zoom out · the zoom (click for 100%) · zoom in · fit'],
      ['Undo History (View ▸ Panels, or docked in Pro)', 'Every kept undo step by name, oldest first. Click a step to go back to it; the steps after it dim, and a click on one goes forward again. Start = before every kept step. A new edit drops the dimmed steps, as redo always did'],
      ['Docked Brushes: ⋯ beside the search', 'Shows Save · Export · Capture · Import. Docked, that row is folded away so the brushes come first'],
      ['Drag a panel’s title bar', 'Tear it off into a floating window'],
      ['Drop it at a screen edge', 'Dock it to that side; the drop height picks its slot'],
      ['Splitter between sections', 'Drag to rebalance two docked panels’ heights'],
      ['Chevron on a docked panel', 'Collapse it to its title strip (accordion)'],
      ['Chevron / double-click on a floating panel’s title', 'Fold it to just its title bar, where it is; again to open it at its old size'],
      ['Tabs (foot of a dock)', 'With 2+ panels docked to a side, stack them as ONE tab strip instead — the Photoshop arrangement. Gives the whole side’s height to whichever panel you are using'],
      ['Tap a tab', 'Show that panel. The open tab carries its icon, name and ✕, the others just their icon (point at one for its name), so the panel’s own title row keeps only its real controls'],
      ['Drag a tab', 'Tear that panel off into a floating window — or drag it to an edge to dock it there. Same gesture as dragging its title bar'],
      ['Icon in the tab strip', 'Back to stacked sections. Each side remembers its own mode and open tab'],
      ['Down to one panel', 'The strip stands down to a plain section by itself — a single tab is a title bar that costs height'],
      ['Drop a floating panel on another floating panel’s title bar', 'They join as ONE floating window with a tab each (the title bar lights up while you hover). Drop more on its tab strip to add them'],
      ['Floating group: drag a tab out', 'Float that panel on its own again. Down to one panel, the group dissolves and that panel stays where the group was'],
      ['Floating group: drag the strip’s empty space', 'Move the whole window. Its chevron (or a double-click) folds it to the strip; ✕ closes every panel in it'],
      ['Floating group: drop the strip at a side edge', 'Docks every panel in it together, same tab showing. On an empty side they arrive as tabs; drop on a docked header to join its tab strip'],
      ['Docked panels: drag the tab strip’s empty space', 'Floats every open panel on that side together, as one group'],
      ['Float (icon in a dock’s tab strip, or the foot of a stacked dock)', 'The same without a drag: the side’s open panels float out as one group'],
      ['Floating group: close a tab', 'The panel keeps its place in the group; open it again and it comes back there'],
      ['Floating group: a panel’s dock button (◫)', 'Takes that panel out of the group and back to the toolbar'],
      ['Pen drag up / down on a panel', 'Scrolls it, as a finger does; sideways drift doesn’t stop it. Tap still picks; long-press a brush tile to drag it'],
      ['Brush settings preview', 'Stays pinned at the top while the settings scroll'],
      ['View ▸ Reset panel layout', 'Everything back where it started'],
    ],
  },
  {
    title: 'History',
    rows: [
      ['Ctrl + Z', 'Undo'],
      ['Ctrl + Shift + Z', 'Redo'],
      ['Ctrl + Shift + Alt + E', 'Merge visible → new layer (also Layers ⋯ → Merge visible)'],
      ['Delete / Backspace', 'Clear active layer'],
    ],
  },
  {
    title: 'Images & clipboard',
    rows: [
      ['Insert image button', 'Pick a file / photo → new layer (also drag-drop onto the canvas)'],
      ['Paste image button', 'Drop the clipboard image as a new layer — one tap on iPad (no Cmd+V needed)'],
      ['Layers ⋯ → Paste image from clipboard', 'Same clipboard paste from a layer’s context menu'],
      ['Ctrl/Cmd + V', 'Paste an image, a copied region, or a copied layer / group — whichever you copied last'],
      ['Ctrl/Cmd + J', 'Selection → a new layer (Layer via Copy); no selection duplicates the layer'],
      ['Shift + Ctrl/Cmd + J', 'Cut the selection to a new layer (Layer via Cut)'],
      ['Selection strip', 'Copy to new layer · Cut to new layer · Copy · Paste buttons whenever a selection is active'],
    ],
  },
  {
    title: 'Animation (flipbook)',
    rows: [
      ['View ▸ Animation, Shift + A', 'Turn the document into frames (each top-level layer = one frame)'],
      [', / .', 'Flip back / forward one frame — the fastest way to check your timing'],
      ['< / >', 'First / last frame'],
      ['K', 'Play / pause'],
      ['N', 'Add an empty frame right after the current one'],
      ['O', 'Onion skins on/off'],
      ['Draw while playing', 'You always paint on the frame you’re looking at, playback included (rain, sparks, speed lines)'],
      ['Hide a frame’s layer', 'Takes that frame out of playback, onion skins and export — no blank frame'],
      ['+ Track (beside the frames)', 'Turn the frames into a track and add an empty one above — rough under clean'],
      ['Frame ⋮ → Convert to tracks…', 'Turn the frames into one track, so other tracks can sit beside it'],
      ['Track grid', 'Rows are tracks, columns are frames of time — a cell spans its hold, a blank is a gap'],
      ['Tap a cell', 'Picks that drawing and that moment · tap a row name to switch track, same column'],
      ['Drag a cell', 'Retimes that drawing along its row — slide it later to open a gap, back to close one'],
      ['Shift/Ctrl-tap a cell', 'Adds it to the batch, so Duration / Split / In-between act on the cells you picked'],
      ['Tap a blank cell', 'Goes to that column on that row · double-tap it to draw a new sheet there'],
      ['+ Track', 'Adds an empty track above the current one and moves you onto it'],
      ['+ Drawing', 'Adds a drawing to the current track at the playhead (only where the row is empty)'],
      ['Row ▲ / ▼', 'Moves that track in front of / behind the others — rows are the compositing order'],
      ['Row 🗑', 'Deletes that track and every drawing on it; the last track is always kept'],
      ['Timeline ruler', 'Drag it to scrub — one cell per frame of time, so a held frame is visibly wider'],
      ['Frame count readout', 'Tap it to count in seconds instead of frames'],
      ['Shift + M', 'Drop a marker on the playhead (name and colour it in the ⚑ panel)'],
      ['Alt + , / Alt + .', 'Flip to the previous / next marker'],
      ['Shift + I / Shift + O', 'Mark in / mark out — playback loops inside that range only'],
      ['⚑ panel', 'Markers list (rename, recolour, jump, delete) · Mark in/out · Full range'],
      ['Select frames (☑)', 'Then Shift-tap for a range, Ctrl/Cmd-tap to add one — or just tap in select mode'],
      ['Selection actions', 'Duration ×N · Split into ×N · In-between · Duplicate · Delete · All / Invert'],
      ['Timeline strip', 'Tap a thumbnail to select · drag to reorder · + adds a frame after the current one'],
      ['Frame ⋮ menu', 'Duplicate · hold ×N · delete · use as Background/Foreground'],
      ['Onion skins (⧉)', 'Ghost neighbouring frames — up to 8 each way, previous red, next green'],
      ['Onion bar (−3 … +3)', 'Tap a pip to mute just that neighbour; tap again to bring it back'],
      ['Onion colours', 'Pick your own before/after colours, or untick Tint to see the drawings as they are'],
      ['Draw in front', 'Put the ghosts over the current frame — for when your drawing is dark'],
      ['Hide while scrubbing', 'Ghosts step out of the way while you drag the ruler'],
      ['Out of pegs', 'Move a ghost without moving the drawing — pick a ghost, then drag the canvas'],
      ['Rotate / Scale (ghost)', 'Turn or resize the chosen ghost; Reset this / Reset all put them back'],
      ['Motion (◇)', 'Move, turn, scale or fade the track you are on over time with keys — the drawing is never redrawn'],
      ['Motion ▸ Whole track / a part', 'Choose what moves: the whole track, or a group or layer inside it (the way down to the layer you are on). A part moves inside what holds it, so the moves add up'],
      ['Motion ▸ Add key', 'Pin the pose at the playhead: every property gets a key there · tap again to remove them'],
      ['Motion ▸ a value', 'Drag the slider or type a number: that property gets a key at the playhead'],
      ['Motion ▸ Move on canvas', 'Drag the canvas (finger, pen or mouse) to move the track: keys X and Y at the playhead, one Undo step per drag · the panel shrinks to a strip · tap again or close the panel to paint'],
      ['Motion ▸ Draw a route', 'One stroke on the canvas is a line the track follows, timed over all its frames · end near the start for a loop · two fingers still move the canvas'],
      ['Motion ▸ Edit route', 'Drag a point, a round handle or the whole line · tap the line to add a point · Face along it, Loop, Reverse, Smooth / Corner, Delete point, Redraw (keeps the timing), Remove · Delete takes the picked point, Esc lets go, then leaves'],
      ['Motion ▸ Along', 'How far along its route the track is, in percent: key it to pause, speed up or go back · one dot per frame on the line, far apart is fast'],
      ['Drag a motion key ◇', 'Moves the key to another frame · tap goes to it · Motion ▸ Move this key nudges it one frame'],
      ['Motion ▸ Edit curves', 'Drag diamonds to change a key’s frame and value, and round handles to shape speed · tap the graph to move the playhead, pinch or scroll to zoom · the strip below has ready-made eases (Back, Bounce, Elastic…) and your own · Shift keeps one direction, Esc drops the drag'],
      ['Motion ▸ Select keys', 'Drag along a track row to box-select, or tap a key or its frame number · then drag them together, stretch, copy, paste or delete · Shift / Ctrl / Cmd-click a diamond selects without the mode'],
      ['Keys on several tracks', 'Drag over more than one row, tap keys on any row, or tap All tracks (All rows when a part has keys) · they move and stretch in step, one Undo step'],
      ['Paste keys', 'Tap Paste at frame N · one track lands on the track you are on, several on their own tracks · keys past the last frame make the timeline longer'],
      ['Ctrl/⌘ + A · C · X · V, Delete, Esc on keys', 'Select all, copy, cut, paste, delete, deselect motion keys — while the timeline is the last thing you touched; after a press on the canvas they mean the drawing'],
      ['Motion ▸ ◇ beside a value', 'Add or remove the key for just that property at this frame'],
      ['Motion ▸ ‹ / ›', 'Jump to the previous / next key'],
      ['Motion ▸ Leaving this key', 'How the motion leaves the key: Linear · Ease in and out · Ease in · Ease out · Hold'],
      ['Motion ▸ Pivot', 'The point rotation and scale turn about (document pixels) · Centre puts it mid-canvas · Drawing puts it at the centre of what is drawn · Set pivot on canvas: tap or drag where it should turn (a shoulder, a wheel hub), Esc or the button ends it'],
      ['Move one vector shape', 'Select Shape, tap the shape (Group Select for one inside a group), then tap its name at the top of the Motion panel · several loose shapes: tap Group them in the panel · a shape that moves is picked, dragged and edited (points, Width, Scissors, Knife, Path Eraser, Smooth, Join) where you see it · a group fades as one picture'],
      ['Motion ▸ Clear motion', 'Remove every key and the route: the drawing goes back exactly where it was drawn'],
      ['Diamonds on a row', 'Frames where that track has a key · a row that starts with ↳ is a part or a vector shape of the track above; tap its name to move it'],
      ['Draw on a moved frame', 'The stroke lands under your pen; it is stored where the track was drawn'],
      ['Transport', 'Play/pause · step · FPS · Loop / Ping-pong / Once'],
      ['Export (⬇)', 'GIF · MP4 · WebM · PNG (.zip) · HTML player — with a transparent/white/custom background'],
      ['Marked range only', 'With a play range set, export just that stretch instead of the whole animation'],
    ],
  },
  {
    title: 'Colour & palettes',
    rows: [
      ['Header swatch (front)', 'The foreground — the colour you paint with. Click to open the picker; drag its title bar to float/dock it'],
      ['Swatch behind it', 'The background — a second colour parked for later. Click it to swap it to the front'],
      ['X', 'Swap foreground and background'],
      ['D', 'Reset them to black on white'],
      ['Mini black/white square', 'The same reset, next to the swatches'],
      ['Alt + Backspace', 'Fill the selection (or the whole layer) with the foreground colour'],
      ['Ctrl/⌘ + Backspace', 'Fill it with the background colour instead'],
      ['Gradient tool', 'Drag to paint · tool options row: Pixels or Fill layer, then the shape (Linear / Radial / Angle / Reflected / Diamond) · Reverse · the sliders button opens its options in this panel'],
      ['Gradient section (Colour panel)', 'Shown while the Gradient tool is active, or a Gradient fill layer is selected (then it edits that layer): shape, the stop bar, the selected stop, Reverse and presets'],
      ['Gradient stop bar', 'Click to add a stop · drag one to move it · double-click (or the bin) to delete — a gradient keeps two'],
      ['Gradient midpoint (◇ above the bar)', 'Drag to move where two colours are half and half · double-click to centre it'],
      ['Gradient stop colour', 'Fg / Bg follow the header swatches (marked F / B on the handle) · Colour is its own · each stop has its own opacity'],
      ['Recolour a stop', 'Select the stop, then pick with the square, wheel, sliders, hex or a swatch: an F stop changes the foreground, a B stop the background, a Colour stop just itself (“Editing: stop N” shows above the picker)'],
      ['Gradient presets', 'Foreground → Transparent and Foreground → Background are built in · + saves the current stops · × deletes one of yours'],
      ['Harmony tab', 'Complementary / split / analogous / triadic / tetradic companions · + saves the whole scheme'],
      ['Mix tab', 'Colours 2–6 sets how many to blend · tap one above or below the grid to set it to your colour · tap a cell to paint with it · 2 colours or Rows 1 = a ramp · Perceptual, RGB or Pigment blend (mixed like paint) · + saves the grid as a palette'],
      ['+ (next to hex)', 'Save the current colour into the active palette'],
      ['Palette dropdown', 'Switch palettes right in the picker'],
      ['Drag a swatch', 'Reorder within the palette (a plain tap picks the colour)'],
      ['Manage (⚙ in picker)', 'Open the Palettes panel — dockable, like Layers'],
      ['Palettes panel', 'Palette cards: rename · duplicate · export .swatches · delete'],
      ['Panel header', '+ new palette · import .swatches/.aco/.ase/.gpl · new from image'],
      ['Eyedropper tool (I)', 'The toolbar pipette — drag the canvas to sample, no modifier needed. Sample (toolbar): Point, or the 3×3 / 5×5 / 11×11 average around it (default 5×5 — steadier on textured paper); it applies to every pick'],
      ['Alt + drag / touch & hold', 'Eyedrop a colour from the canvas without leaving your tool'],
    ],
  },
  {
    title: 'Filters (Adjust menu)',
    rows: [
      ['Adjust (menu bar)', 'Categories: Color · Blur · Sharpen & Noise · Distort · Pixelate · Stylize · Render · Effect lines'],
      ['Adjust ▸ Color ▸ Exposure / Vibrance / Photo Filter / Channel Mixer', 'Photoshop’s versions, as adjustments or adjustment layers — and they round-trip through PSD as live adjustment layers'],
      ['Adjust ▸ Color ▸ Black & White / Color Balance', 'Six colour weights + tint; shadows / midtones / highlights + Preserve luminosity — live through PSD too'],
      ['Adjust ▸ Color ▸ Color Lookup', 'Load a .cube or .3dl LUT; Photoshop’s Color Lookup layers open live with their table'],
      ['Adjust ▸ Color ▸ Selective Color', 'Photoshop’s CMYK version: a colour range, then its Cyan / Magenta / Yellow / Black (Relative or Absolute); Selective Color+ is the sampled-colour one'],
      ['Smart Filter (in the filter panel)', 'Keep the filter live instead of baking it — listed under the layer: eye hides it, click the name to edit, arrows reorder, ✕ deletes'],
      ['Layer ⋯ → Bake smart filters', 'Make the filtered look the layer’s pixels (merge down and PSD export bake automatically)'],
      ['Layer ⋯ → Blending options…', 'Layer styles: Bevel & Emboss (with Contour and Texture), Stroke, Drop / Inner Shadow, Outer / Inner Glow, Satin, Color / Gradient / Pattern Overlay, Fill opacity — each with its own blend mode; live, editable, non-destructive. On groups too (styled as one picture). PSD files keep them as live Photoshop effects'],
      ['Styles (Layer Style)', 'Apply a saved look in one click (Sticker, Neon, Gold…); New Style saves the current one for every drawing; Import brings in a Photoshop .asl style library'],
      ['+ beside an effect (Layer Style)', 'Add another Stroke, Shadow or Overlay (up to four); − removes it. Use Global Light shares one light angle across every shadow and bevel'],
      ['Layer ⋯ → Remove relief', 'Clear a layer’s relief: impasto, or a bevel made with the old Bevel slider'],
      ['fx badge on a layer', 'Click to edit its layer style · Layer ⋯ → Copy / Paste / Bake / Clear layer style'],
      ['Open a category', 'Hover (mouse) or tap (touch / pen) · keyboard: ↑/↓ move, → open, ← / Esc back · Recent = your last picks'],
      ['Blur', 'Gaussian · Motion · Radial (Zoom or Spin) · Tilt-Shift · Iris · Field · Spin Blur'],
      ['Filter handles', 'Drag them on the canvas; click elsewhere to move the centre (Field Blur: add a pin)'],
      ['Tilt-Shift', 'Solid lines = sharp zone · dashed = fully blurred · end handle turns the band'],
      ['Iris Blur', 'Outer handles size and turn the ellipse · inner handle sets the sharp core'],
      ['Field Blur', 'Click to add a pin (up to 8) · drag to move · Alt-click to remove · blur per pin in the panel'],
      ['Spin Blur', 'Fit the ellipse to a wheel or fan (perspective too) · Spin sets the sweep'],
      ['Light bokeh', 'Tilt-Shift / Iris / Field: bright spots in the blur become lens discs'],
      ['Distort', 'Twirl · Pinch / Bulge · Ripple · Polar Coordinates · Liquify (switches to the Liquify brush)'],
      ['Pixelate', 'Mosaic · Crystallize · Halftone'],
      ['Stylize', 'Emboss · Oil Paint · Wind · Bloom · Chromatic Aberration · Glitch (Amount, Direction, Bands, Colour split, Shuffle) · Line Art'],
      ['Enter / Esc', 'Apply / Cancel the open filter'],
      ['As a layer', '⋯ → Add adjustment layer — the same filters, re-editable, under the same categories'],
    ],
  },
  {
    title: 'Selective Color+ (colour grading)',
    rows: [
      ['Adjust ▸ Color ▸ Selective Color+', 'Recolour by sampled colour range, not by a fixed primary'],
      ['Pipette on a row', 'Arms the eyedropper — click the canvas to sample that row\u2019s colour'],
      ['Reach · Softness', 'How far the selection spreads from the sample, and how soft its edge is'],
      ['Hue · Sat · Val', 'The shift applied to that range only'],
      ['Add colour', 'Stack up to 8 ranges; overlaps blend instead of doubling up'],
      ['Show range', 'Preview the selection — red = selected, dimmed = not'],
      ['As a layer', 'Layers panel → add adjustment layer, for a re-editable grade'],
    ],
  },
  {
    title: 'Procedural FX (Render)',
    rows: [
      ['Adjust ▸ Render', 'Light Rays · Lens Flare · Clouds · Fog · Smoke · Nebula · Starfield · Lightning'],
      ['Light Rays', 'Bright areas cast rays away from the light you place on the canvas'],
      ['Lens Flare', 'A camera flare on a new Screen layer; click or drag to place the light'],
      ['Generators', 'Lens Flare, Clouds… each go onto a new layer; fill the selection or whole canvas'],
      ['Controls', 'Scale · Detail · Density · Softness · Swirl + two colours'],
      ['🎲 Re-roll', 'New random pattern (seed saved — reproducible)'],
    ],
  },
  {
    title: 'Touch gestures (Procreate-style)',
    rows: [
      ['One finger', 'Paint with the active tool'],
      ['Drag the colour swatch → canvas', 'ColorDrop fill · hold then slide to set the threshold'],
      ['Two-finger drag / pinch', 'Pan · zoom · rotate canvas (transforms the layer in Move tool)'],
      ['Quick pinch-in', 'Fit to screen'],
      ['Two-finger tap', 'Undo (hold to repeat)'],
      ['Three-finger tap', 'Redo'],
      ['Three-finger swipe down', 'Cut · Copy · Duplicate · Paste pill (Duplicate = selection to a new layer; Paste adds a new layer)'],
      ['Touch & hold', 'Eyedropper (except with the Pan tool, where a paused finger keeps panning)'],
      ['Second finger while dragging', 'Constrain — Shape, marquee and Pen handles, with no keyboard'],
      ['Three-finger scrub ↔', 'Clear active layer'],
      ['Four-finger tap', 'Toggle UI (fullscreen canvas)'],
      ['Swipe the options row ↔', 'Reach a tool’s options that do not fit across the screen; a faded edge shows more that way'],
    ],
  },
];

const HelpDialog: Component = () => {
  onMount(() => onCleanup(pushEscape(() => toggleHelp(false))));
  const [query, setQuery] = createSignal('');
  let inputRef: HTMLInputElement | undefined;
  onMount(() => inputRef?.focus());

  // Filter sections by the query, matching either the key chord or its
  // description (case-insensitive). Sections with no surviving rows drop out.
  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.map((s) => ({
      title: s.title,
      rows: s.rows.filter(
        ([key, desc]) =>
          key.toLowerCase().includes(q) ||
          desc.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(q),
      ),
    })).filter((s) => s.rows.length > 0);
  });

  return (
    <div
      class="dialog-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && toggleHelp(false)}
    >
      <div class="dialog dialog--help" role="dialog" aria-label="Shortcuts and gestures">
        <h2 class="dialog__title">Shortcuts &amp; gestures</h2>
        <input
          ref={inputRef}
          class="help__search"
          type="search"
          placeholder="Search shortcuts &amp; gestures…"
          aria-label="Search shortcuts and gestures"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <Show
          when={filtered().length > 0}
          fallback={<p class="help__empty">No matches for “{query().trim()}”.</p>}
        >
          <div class="help__columns">
            <For each={filtered()}>
              {(section) => (
                <section class="help__section">
                  <h3>{section.title}</h3>
                  <table>
                    <tbody>
                      <For each={section.rows}>
                        {([key, desc]) => (
                          <tr>
                            {/* Short combos stay on one line; long phrase-y
                                keys ("Ctrl/⌘ + C, then switch, then ⌘ + V")
                                must wrap or they set the table's min-content
                                width and the dialog scrolls sideways. */}
                            <td class="help__key" classList={{ 'help__key--wrap': key.length > 18 }}>
                              {key}
                            </td>
                            <td>{desc}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </section>
              )}
            </For>
          </div>
        </Show>
        <p class="help__license">
          HappyPaint v{__APP_VERSION__} · free to use
        </p>
        <div class="dialog__actions">
          <button
            class="button help__tour-btn"
            onClick={() => {
              toggleHelp(false);
              startTour();
            }}
          >
            Take the tour
          </button>
          {/* The long-form manual, in a new tab so the drawing stays open. The
              in-app route (not the prerendered /docs/ snapshot) always matches
              this build; target="_blank" also keeps the router from hijacking
              the click. Relative, so it resolves under /app/. */}
          <a class="button" href="./#/docs" target="_blank" rel="noopener">
            Manual
          </a>
          <button
            class="button"
            onClick={() => {
              toggleHelp(false);
              openAbout();
            }}
          >
            About
          </button>
          <button class="button button--primary" onClick={() => toggleHelp(false)}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default HelpDialog;
