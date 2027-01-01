/**
 * What's-New changelog data — the source for the popup opened by tapping the
 * version in the status bar / gallery footer (see components/whats-new-dialog).
 *
 * Hand-maintained, **newest first**. Add ONE entry per shipped release as part
 * of the "ship it" ritual (CLAUDE.md, step 2), alongside the long-form
 * `release-notes/<version>.md`. Keep the copy **user-facing and benefit-first**
 * — what the artist gets, not the commit message. A handful of bullets is
 * plenty; the release note carries the detail. Trim the tail occasionally so the
 * list stays a "recent highlights" reel rather than the full history.
 */

export interface WhatsNewEntry {
  /** Must match a real shipped version (drives the "current" badge + seen dot). */
  version: string;
  /** Ship date, YYYY-MM-DD. */
  date: string;
  /** Optional short headline for the entry. */
  title?: string;
  /** Benefit-first, end-user language. */
  items: string[];
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    version: '0.276.4',
    date: '2027-01-01',
    title: 'Small marks with the tapered pens',
    items: [
      'G-pen, Kabura Pen, School Pen, Maru Pen, Comic Inker, Crowquill, Chisel Inker and Studio Pen now leave a mark on a short flick. Before, a stroke of about 4 to 16 px left nothing at all.',
      'A short stroke is a small pointed mark: the taper shrinks to fit it. Dots, hatching ticks, eyelashes and small letters work without turning Taper off.',
      'Long strokes are unchanged, and so are vector lines you drew before.',
      'This works with a pen, a finger and a mouse.',
    ],
  },
  {
    version: '0.276.3',
    date: '2027-01-01',
    title: 'Brushes panel and Brush settings',
    items: [
      'Saved and imported brushes show their preview and name in Compact view (before, their buttons hid both). A name takes up to three lines, so brushes whose names start alike can be told apart.',
      'Export and Delete moved into a saved brush’s ⋯ menu, beside Add to Favourites. Delete asks first.',
      'Brush settings: click or tap a heading (General, Stroke, Shape, Pressure curves, Jitter, Wet, Grain, Dual brush) to fold that section. The folds are remembered.',
      'A narrow Brush settings panel keeps every slider and its number in view, and the Grain picker no longer runs off the edge with long texture names.',
      'Tablet: the ⋯ button on a brush tile is visible now.',
      'Search settings shows only the sections that match.',
    ],
  },
  {
    version: '0.276.2',
    date: '2027-01-01',
    title: 'Brush Pen',
    items: [
      'New Brush Pen in the Ink brushes: solid black ink that goes from a hairline to a broad wedge in one stroke, as a pocket brush pen does.',
      'A tap leaves a dot, small or large with your pressure, and quick flicks keep their ink: good for stippling, hatching and leaves.',
      'Lean the pen over to draw a broad stroke with the side of the tip.',
    ],
  },
  {
    version: '0.276.1',
    date: '2027-01-01',
    title: 'Edit moving shapes where you see them',
    items: [
      'Edit points, Width, Scissors, Knife, Path Eraser, Smooth and Join now work on an animated vector shape where it shows on the canvas, not where it was first drawn.',
      'A group of shapes that fades now fades as one picture, so the shapes behind do not show through the ones in front.',
      'Several shapes selected? Tap Group them in the Motion panel and they move as one.',
    ],
  },
  {
    version: '0.276.0',
    date: '2027-01-01',
    title: 'Animate single vector shapes',
    items: [
      'Give one shape, or a group of shapes, on a vector layer its own movement: a wheel that turns on a car, a door that opens, a logo that builds up. Pick the shape with Select Shape and use the Motion panel as before.',
      'Moving shapes stay sharp at any zoom, and you can pick and drag them where you see them.',
      'Fixed: duplicating a vector layer, or changing the canvas or image size, lost the shapes’ effects, extra fills and strokes, opacity, blend mode and connector links.',
      'Fixed: changing the canvas or image size now takes motion keys, pivots and routes along.',
    ],
  },
  {
    version: '0.275.2',
    date: '2027-01-01',
    title: 'Keep drawing after a QuickShape',
    items: [
      'After a stroke snaps to a shape, your next stroke paints straight away. Before, it only accepted the shape and drew nothing. A tap off the shape still just keeps it.',
    ],
  },
  {
    version: '0.275.1',
    date: '2027-01-01',
    title: 'A pen for writing in speech bubbles',
    items: [
      'New Lettering Pen in the Ink brushes: an even line with clean ends, made for the short strokes of hand lettering.',
      'The manual now says which pens suit lettering, and what to turn off on the others (Lettering speech bubbles by hand).',
    ],
  },
  {
    version: '0.275.0',
    date: '2026-12-31',
    title: 'Move a part: an arm that swings on a body that walks',
    items: [
      'Motion works on any layer or group inside a track or frame, not only the whole of it. The buttons at the top of the Motion panel choose what moves.',
      'Moves add up: turn the hand, the arm carries it, and the walking body carries both.',
      'Set pivot on canvas: tap the shoulder, the hip or the hub of a wheel, and the part turns about it.',
      'Each part with keys has its own row in the timeline, under its track.',
      'A clipped layer can move inside the shape it is clipped to, like a pupil in an eye.',
    ],
  },
  {
    version: '0.274.0',
    date: '2026-12-31',
    title: 'Motion along a route you draw',
    items: [
      'Motion ▸ Draw a route: draw one line on the canvas and the track travels along it. Works with a finger, a pen or a mouse.',
      'Face along it turns the drawing the way it goes. Loop joins the ends, and Reverse goes the other way.',
      'Drag a point or the whole line to change the route, or tap the line to add a point. A dot for each frame shows where it is fast and slow.',
      'Along is a new value with keys and curves, so you can speed up, pause or go back on the route.',
      'On a phone, every timeline button is now on the screen.',
    ],
  },
  {
    version: '0.273.1',
    date: '2026-12-31',
    title: 'Panels are easier to find',
    items: [
      'A panel’s button now brings it into view when it is folded, behind another tab or under another panel. It closes the panel only when you can see all of it.',
      'A folded group shows an icon for each open panel instead of “+1”. Tap one to open that panel.',
      'Tabs show icons, with the name on the open one, so more fit.',
    ],
  },
  {
    version: '0.273.0',
    date: '2026-12-31',
    title: 'Curve editor for motion',
    items: [
      'Motion ▸ Edit curves shows each value as a graph over time. Drag keys and handles, by finger, pen or mouse, to shape how a move speeds up and slows down.',
      '24 ready-made eases, including Back, Bounce and Elastic, and you can save your own.',
      'Smooth makes motion flow through a key, and Add key leaves the motion as it was.',
    ],
  },
  {
    version: '0.272.5',
    date: '2026-12-31',
    title: 'Brighter glows in 16-bit',
    items: [
      'Add layers, groups and glow brushes are now as bright in new 16-bit and 32-bit drawings as in 8-bit ones.',
      'Drawings you already have keep their look. To switch one, open Document properties ▸ Add blending.',
    ],
  },
  {
    version: '0.272.4',
    date: '2026-12-31',
    title: 'Search the manual',
    items: [
      'The manual has a search box: type a tool, setting or shortcut and jump straight to it. Press / or Ctrl/Cmd + K to reach it.',
      'New in the manual: how to colour a greyscale drawing with Gradient Map, and light it with blend modes.',
      'Fixed: in 8-bit drawings, a Multiply layer or brush disappeared where nothing was painted under it.',
      'Fixed: in 16-bit drawings, Hard Mix turned white over black into black.',
    ],
  },
  {
    version: '0.272.3',
    date: '2026-12-31',
    title: 'Motion keys across tracks',
    items: [
      'Select motion keys on several tracks at once (drag over the rows, or tap All tracks) and move, stretch, copy or delete them together.',
      'Pasting keys past the last frame now makes the timeline longer instead of leaving them out.',
      'Ctrl/Cmd + A, C, X, V, Delete and Esc work on motion keys while you are working in the timeline.',
      'Fixed: + Track could move the drawing you were on into the new track.',
    ],
  },
  {
    version: '0.272.2',
    date: '2026-12-31',
    title: 'Retime and copy motion keys',
    items: [
      'Drag a key’s diamond on a track row to move it to another frame, or nudge it one frame at a time in the Motion panel.',
      'Motion ▸ Select keys: drag along a row or tap frame numbers to pick several keys, then move, stretch, copy or delete them together.',
      'Copy a move from one track and paste it on another, starting at the frame you are on.',
      'The Motion panel now opens above the timeline, so the track rows and their keys stay in view.',
    ],
  },
  {
    version: '0.272.1',
    date: '2026-12-30',
    title: 'Move a track on the canvas',
    items: [
      'Motion ▸ Move on canvas: drag the canvas with a finger, the pen or the mouse and the whole track follows; its position is keyed at the frame you are on. Drag, go to the next pose, drag again.',
      'Pivot ▸ Drawing puts the turning point at the centre of what is drawn on the track, so it spins in place.',
    ],
  },
  {
    version: '0.272.0',
    date: '2026-12-30',
    title: 'Motion keys for animation',
    items: [
      'Move, turn, scale or fade a whole track over time without redrawing it: open Motion (◇) in the animation bar, set a value at one frame, change it at another, and the drawing travels between the keys.',
      'Each key has an ease (linear, ease in and out, ease in, ease out, or hold), and rotation and scale turn about a pivot you set.',
      'Diamonds on the track rows show where the keys are; every key edit is one Undo step, and Clear motion puts the drawing back exactly where it was drawn.',
      'Drawing on a frame where the track has moved still lands under your pen. Playback, scrubbing and every export use the same motion.',
    ],
  },
  {
    version: '0.271.4',
    date: '2026-12-30',
    title: 'Panels come to the front',
    items: [
      'Tap or click a floating panel and it comes to the front, over the other panels and the tool dock. The order is remembered.',
      'A folded floating panel is now a small chip with its icon and name. Tap it to open the panel again, or drag it to move it.',
    ],
  },
  {
    version: '0.271.3',
    date: '2026-12-30',
    title: 'White paint that covers',
    items: [
      'New drawings use Spectral, covering: white and pale paint cover dark paint about as well as the Classic model did, while olive, green, orange and the other Spectral mixes stay the same.',
      'Switch any drawing in Document properties ▸ Pigment mixing. Drawings you already made keep the mixing they had.',
    ],
  },
  {
    version: '0.271.2',
    date: '2026-12-30',
    title: 'Search your drawings',
    items: [
      'Search the gallery: type part of a drawing’s or a book’s name. Every word has to match, in any order, ignoring capitals and accents. Book pages are found too, labelled with their book.',
      'New layers and groups no longer repeat a name: after reopening a drawing, the next layer continues from the highest number (Layer 4 after Layer 3), not from Layer 2 again.',
      'Flat Brush lays down a new colour on a painted layer: before, it mostly smeared the paint already there. Pick Flat Brush again in Brushes to get the new setting.',
    ],
  },
  {
    version: '0.271.1',
    date: '2026-12-29',
    title: 'Export a whole book',
    items: [
      'Books export every page as one PDF, a comic archive (CBZ) for comic and manga readers, or a ZIP of PNG images — from the book menu or File.',
      'The book menu can rename the book.',
      'In the gallery a book shows its first page as a cover, can be renamed or deleted, and its pages no longer crowd the Drawings list (Show book pages lists them).',
    ],
  },
  {
    version: '0.271.0',
    date: '2026-12-29',
    title: '3D Extrude and Revolve',
    items: [
      '3D (vector Modify group): tap a flat shape to extrude it into a shaded block, or revolve it round an axis — draw half a vase, get the whole vase.',
      'Drag the solid to turn it in space. Depth, Sweep, the light, Ambient and a shiny Plastic highlight are in the options bar.',
      'It stays live: edit or move the flat shape and the solid follows. Expand makes the faces plain shapes; Release brings the flat shape back.',
    ],
  },
  {
    version: '0.270.0',
    date: '2026-12-29',
    title: 'Perspective Grid for vector shapes',
    items: [
      'Perspective Grid (vector Modify group) shows walls and a floor in 1, 2 or 3 point perspective. Drag on the grid to draw a rectangle on a wall or the floor.',
      'Tap a flat shape to put it on a plane where it shows, then drag it along: it shrinks toward the horizon. Depth moves a wall further back; Release takes a shape off the grid, keeping its look.',
      'Drag the dots to move the vanishing points and the origin. The grid shares its points with the Guides panel, so brush sketches and vector shapes line up.',
    ],
  },
  {
    version: '0.269.0',
    date: '2026-12-29',
    title: 'Live Paint: colour between the lines',
    items: [
      'The Live Paint Bucket (vector Modify group) fills any area your lines close in with the current colour, like a colouring book, while the lines stay editable. Tap again to recolour, Alt-tap or Clear to take the colour out.',
      'Move or reshape a line and the colour follows: an area you cut in two stays coloured on both sides. Gap closes small openings where hand-drawn lines stop short.',
      'Each colour is a real shape behind the lines, so it can take a gradient or pattern, exports to SVG and PDF, and Expand makes it a plain shape.',
    ],
  },
  {
    version: '0.268.0',
    date: '2026-12-29',
    title: 'Freeform gradients and gradient meshes',
    items: [
      'Fill: Freeform shades a vector shape from colour points that blend like paint. Drag a point to move it, tap one and pick a colour to recolour it, tap the shape to add one in the current colour, Delete to remove it, and Spread to widen its reach.',
      'Fill: Mesh lays a grid of colour points over the shape. Drag a point to bend the shading, recolour points one by one, and set Rows and Columns for a finer or coarser grid.',
      'Both move, turn and scale with the shape, save with the drawing, and export to SVG and PDF. Points are bigger under a finger on a tablet.',
    ],
  },
  {
    version: '0.267.2',
    date: '2026-12-29',
    title: 'Draw in any manga panel without picking its layer',
    items: [
      'Start a stroke inside any panel and it draws there, on the layer you last drew on in that panel. No more trips to the Layers panel first, and no more strokes that vanish because another panel\u2019s frame clipped them.',
      'A short chip says where the stroke went. Strokes in a gutter, or while a layer outside the panels is picked (speed lines over the page), stay on the picked layer.',
      'Prefer to pick layers yourself? Settings \u25b8 Brush \u25b8 Draw in the panel under the pen.',
    ],
  },
  {
    version: '0.267.1',
    date: '2026-12-28',
    title: 'Big drawings open more safely on iPad',
    items: [
      'Opening a drawing with many 16-bit layers uses much less memory: each layer goes straight into compact storage instead of passing through a full-size copy first.',
      'The copy of a drawing read from storage is let go once it is open, so it no longer sits in memory beside the layers.',
    ],
  },
  {
    version: '0.267.0',
    date: '2026-12-28',
    title: 'Easier text, closer drawing sounds',
    items: [
      'Text settings are now in the Properties panel. The floating Text window, which opened on top of the text you were typing, is gone.',
      'Esc keeps what you typed (it used to throw it away). Press Esc again to leave the Text tool for the tool you used before; ✕ still cancels.',
      'A hint at the bottom of the canvas says how to add text and how to leave the Text tool. Its × hides it.',
      'On a tablet held upright, Properties opens at the bottom right, so the canvas stays clear.',
      'Drawing sounds follow the pen more closely: they start sooner and stop about twice as fast when your hand stops.',
      'iPad: switching drawings or book pages no longer makes the graphics reset on big 16-bit drawings.',
    ],
  },
  {
    version: '0.266.0',
    date: '2026-12-28',
    title: 'Pattern fills',
    items: [
      'New: Fill: Pattern for vector shapes. Fill a shape with dots, polka dots, stripes, checks, a grid, crosshatching, waves or bricks, in your fill colour.',
      'Pattern options (the ··· beside the list): scale, turn and slide the pattern inside the shape, or keep the artwork\'s own colours. Moving or resizing the shape takes the pattern with it.',
      'Make your own: select shapes, then New Pattern in the shape menu. It is saved with the drawing, and exports to SVG as a real pattern.',
    ],
  },
  {
    version: '0.265.0',
    date: '2026-12-28',
    title: 'Art, scatter and pattern brushes',
    items: [
      'New: a Brush list for plain vector lines. Draw artwork along a line instead of a stroke — stretched (Taper, Comet), scattered (Dots, Leaves, Confetti) or tiled (Chain, Zigzag, Stitch). The Width sets its size.',
      'Brush options (the ··· beside the list): colour the artwork in tints of your stroke colour, flip it, and space, scatter, size and turn a scatter brush.',
      'Make your own: select shapes, then New Art, Scatter or Pattern Brush in the shape menu. It is saved with the drawing.',
    ],
  },
  {
    version: '0.264.0',
    date: '2026-12-28',
    title: 'Repeat, and Symmetry on vector layers',
    items: [
      'New: Repeat in the vector Modify group. Select shapes and tap Radial, Grid or Mirror: live copies round a circle, in rows and columns, or mirrored. Change the count, radius or gaps any time, and edit a shape: every copy follows.',
      'Symmetry now works on vector layers: with it on, each new shape, Pencil stroke and Pen path gets its mirrored copies (vertical, horizontal, four-way or radial), undone in one step.',
      'Fixed: Alt-dragging or pasting a whole blend (or group) makes a second one, instead of adding the copies to the first.',
    ],
  },
  {
    version: '0.263.1',
    date: '2026-12-28',
    title: 'Moving a blend keeps it a blend',
    items: [
      'Fixed: selecting a whole blend and dragging it (or resizing or turning it) no longer turns its in-between steps into new ends with more steps between them. The blend moves as one and keeps its steps.',
    ],
  },
  {
    version: '0.263.0',
    date: '2026-12-28',
    title: 'Puppet Warp for vector shapes',
    items: [
      'New: Puppet Warp in the vector Modify group. Tap on selected shapes to put pins, then drag a pin: the shape bends like rubber, and pins you leave still hold their part in place. Pose an arm, curl a tail, sway a stem.',
      'It stays editable: the shape keeps its own points, the pins move with the shape, and Reset, Remove or Expand are one click away. Several shapes warped together share one set of pins.',
      'Stretch lets pins pulled apart stretch the shape; off, it bends and keeps its size. Works with a finger, a pen or a mouse; Alt-click or Delete removes a pin.',
    ],
  },
  {
    version: '0.262.0',
    date: '2026-12-28',
    title: 'Blend vector shapes',
    items: [
      'New: Blend in the vector Modify group. Tap one shape, then another, and in-between shapes go from one to the other: outline, colour, stroke and size. Or select shapes and press Ctrl/⌘+Alt+B.',
      'It stays live: move or edit an end and the steps follow. Choose a number of steps, a distance between them, or Smooth colour for a gradient without bands.',
      'Spine: select the blend and a path, then Spine, and the steps follow that path (Align to path turns them with it). Release takes the steps away; Expand makes them plain shapes.',
    ],
  },
  {
    version: '0.261.0',
    date: '2026-12-27',
    title: 'Distort vector shapes',
    items: [
      'New: Distort in the vector Modify group. Drag a point of the grid over the selected shapes to bend them.',
      'Three kinds: Free distort (four corners), Perspective (straight lines stay straight, for signs and floors at an angle) and Mesh (a grid of up to 8 × 8 points that bends smoothly).',
      'It stays editable: move or resize the shape and the distortion comes along; change the grid later, Reset it, or Expand it to plain points.',
    ],
  },
  {
    version: '0.260.1',
    date: '2026-12-27',
    title: 'Shapes keep their opacity when moved',
    items: [
      'Fixed: moving, resizing or turning a vector shape reset its own Opacity and Blend mode to 100 % and Normal. They now stay as you set them.',
    ],
  },
  {
    version: '0.260.0',
    date: '2026-12-27',
    title: 'Properties for vector shapes',
    items: [
      'The Properties panel now follows the shapes you pick on a vector layer. Open it from the new sliders button on the shape task bar.',
      'Type X, Y, W and H about a reference point to place and size shapes exactly, or an angle to turn them. Keep proportions, units and arithmetic work as in the Move tool.',
      'Fill, Stroke (width, ends, corners, dashes, arrowheads, width profile) and corner radius in one place, with “Mixed” when the shapes differ.',
      'Connector and symbol details, and the path operations (Offset, Outline, Simplify, Round Corners, Transform Each, Recolour Artwork and more) as buttons.',
      'New: Opacity and Blend mode for each shape. Fill, stroke and arrowheads fade together, with no darker overlap, and a shape can Multiply, Screen, Overlay… with the shapes below it.',
    ],
  },
  {
    version: '0.259.2',
    date: '2026-12-27',
    title: 'V selects shapes on a vector layer',
    items: [
      'On a vector layer V is now Select Shape, as in Illustrator, Affinity and Figma: click a shape to pick it, drag to move it.',
      'A is Direct Select (a click shows a shape’s points); press A again to go back to Select Shape.',
      'On a paint layer V is still Move / Transform. To move a whole vector layer, use the Move button, Ctrl/⌘+T in the app, or pick several layers and press V.',
      'The drawing no longer flickers while you resize a docked panel or the window.',
    ],
  },
  {
    version: '0.259.1',
    date: '2026-12-27',
    title: 'More vector tools',
    items: [
      'New in the vector Shapes group: Arc, Spiral (with Segments and Decay) and Rectangular Grid (with Columns and Rows).',
      'Direct Select, in the Select group: one click on a shape shows its points, ready to drag. Press A again to switch between Select and Direct Select.',
      'Group Select and Lasso in the Select group: pick one shape inside a group (click again for the group), or draw round shapes to select them.',
      'Rotate, Reflect and Scale in the Modify group turn, mirror and resize the selection about a reference point you can move with a click.',
      'Type on a Path is now a tool in the new Type group: click an outline and type along it.',
      'A Zoom tool, with Pan in the new Navigate group: click to zoom in, Alt+click out, or drag to zoom smoothly.',
      'Smooth, Path Eraser and Join in the vector Draw group: drag along an outline to smooth it, across one to erase that part, or from one open end to another to join them.',
      'Free Transform in the Modify group: like Select, and a side handle also slants (shears) the shapes.',
      'Customise the vector toolbar: click the VECTOR heading and untick the tools you do not use.',
      'On a touch screen, double-tapping a shape to edit its points now works even when the two taps land a little apart.',
    ],
  },
  {
    version: '0.259.0',
    date: '2026-12-27',
    title: 'A vector toolbox',
    items: [
      'Pick a vector layer and the tool dock shows the vector tools, under a small VECTOR heading; a paint layer brings the painting tools back. A painting tool gives way to Select Shape on a vector layer and comes back on a paint layer; a tool that works on both stays.',
      'Shapes, Draw and Modify are tool groups, like Illustrator\u2019s: a corner mark shows there is more. Click again, right-click or press and hold to pick another tool from the group.',
      'Select shapes and a task bar appears under them with the next likely steps: Unite, Minus Front, Group, Clip, Compound, Edit points, Join, Delete and More.',
      'A painting shortcut on a vector layer now offers a new paint layer above (or to convert the layer) instead of doing nothing.',
    ],
  },
  {
    version: '0.258.5',
    date: '2026-12-26',
    title: 'A compact tool dock',
    items: [
      'With a mouse or pen the tool dock is compact, like Krita\u2019s: small plain icons in tight rows, so every tool fits without scrolling. The chosen tool sits in a tinted square.',
      'Tools sit in short groups with a small gap between them: painting, transform, vector and text, layout, selection, and canvas (Pan now sits with Clear layer and Zen mode).',
      'Its scrollbar is thin and keeps its own room, so it no longer pushes the second column of tools out.',
      'On a touch screen the buttons stay finger-sized, and the column count you set with the grip now fits them exactly.',
    ],
  },
  {
    version: '0.258.4',
    date: '2026-12-26',
    title: 'Brush tiles that fit the panel',
    items: [
      'The brush library\u2019s tiles follow the panel\u2019s width: full tiles when it is wide, shorter ones as it narrows, and finally the stroke previews only, with each name as a tooltip.',
      'Choose the tile size with View at the top of the library (behind … when docked): Large, Compact (three or four columns) or List (one row per brush, never hides the name).',
      'A floating library now narrows to 200 px. On a touch screen names stay much longer, and a tap on a preview-only tile shows its name.',
      'The brush ring is easier to see: a dark line with a thin light edge, so it stands out on white, black and every colour (it was a faint grey line). The crosshair and a textured brush\u2019s outline got the same fix.',
    ],
  },
  {
    version: '0.258.3',
    date: '2026-12-26',
    title: 'Soft Skin and a steady pen cursor',
    items: [
      'Soft Skin (Portrait) paints where you draw: one smooth soft stroke, no longer a spray of dots up to four brush widths away, and no faint boxes around each dab.',
      'A hovering pen shows the brush at its full size, so the ring no longer shrinks to a dot after a light stroke or grows after a hard one. A faint dashed ring inside shows the mark you usually make.',
    ],
  },
  {
    version: '0.258.2',
    date: '2026-12-26',
    title: 'Tool options sized for your finger',
    items: [
      'On an iPad or other touch screen, every dropdown, number field, button and checkbox in the tool options row is now big enough to tap: at least 40 px tall, where some were under 20.',
      'A tool with more options than fit across the screen shows a faded edge. Swipe the row to reach the rest.',
      'With a mouse, the row looks exactly as before.',
    ],
  },
  {
    version: '0.258.1',
    date: '2026-12-26',
    title: 'QuickShape settings',
    items: [
      'Strokes turning into lines or circles by themselves? Settings ▸ Brush ▸ QuickShape now turns draw-and-hold off, or gives it a longer hold (0.4 to 2 s; 0.6 s as before).',
      'A laptop trackpad pauses mid-drag when you move your finger. Untick “Also with a mouse or trackpad” to keep QuickShape for the pen only.',
      'Lasso Fill on a tablet: a second finger cancels a shape drawn with a finger; with a Pencil, lift and two-finger tap to undo.',
    ],
  },
  {
    version: '0.258.0',
    date: '2026-12-26',
    title: 'Lasso Fill and Lasso Erase',
    items: [
      'Fill tool ▸ Method ▸ Lasso Fill: draw a freehand shape and its inside fills with your colour when you lift the pen. One undo per shape, the fastest way to lay in flats.',
      'Lasso Erase does the same in reverse: everything inside the shape you draw is erased.',
      'Both have Opacity and an Anti-alias switch (off for a hard pixel edge), stay inside a selection, and cancel with Esc. Search “Lasso” in the command palette to jump to them.',
    ],
  },
  {
    version: '0.257.1',
    date: '2026-12-26',
    title: 'A stuck drawing open recovers sooner',
    items: [
      'If opening a drawing ever stalls, HappyPaint now notices after 12 seconds (it could take up to 24) and reopens it for you.',
    ],
  },
  {
    version: '0.257.0',
    date: '2026-12-25',
    title: 'Paint that mixes like real pigment',
    items: [
      'New drawings mix wet paint the way real pigment does: black and yellow make an olive, navy and white a mid blue, red and white a warm pink, and blue with a little yellow stays blue-green. This covers live watercolour, Acrylic, Gouache, Oil Paint and the other mixer brushes, Smudge and Pigment Glaze.',
      'Drawings you made before keep mixing exactly as they did. Switch any drawing between Spectral and Classic in Document properties ▸ Pigment mixing.',
      'Colour picker ▸ Mix ▸ Pigment: the in-between colours of the Mix grid can now be mixed like paint too.',
    ],
  },
  {
    version: '0.256.5',
    date: '2026-12-25',
    title: 'Paint over oil, and panels on mid-size screens',
    items: [
      'Acrylic, Gouache, Block-in, Flat Brush, Watercolor and the Mixer now cover the ridges of RGBA Oil, Thick Paint and the other thick paints, instead of leaving them lit through the new colour.',
      'On screens 601 to 900 pixels wide (an iPad in portrait), the colour panel now opens, and the brush settings and guides panels open inside the window instead of off its edge.',
    ],
  },
  {
    version: '0.256.4',
    date: '2026-12-25',
    title: 'A border per manga panel',
    items: [
      'Each manga panel now has its own Border layer inside its group, like Clip Studio. Hide or dim one panel\'s frame without touching the others.',
      'Move tool on a panel: tap the panel group, press V and drag — its frame, border and art move together, and the other panels stay put. Tap its Border layer instead to move only the frame.',
      'Cutting a panel in two and pressing Undo now brings back the one panel. Grouping or ungrouping panels no longer loses their frames.',
      'Pages made before keep their look: the shared Panel borders layer turns into a border per panel when nothing would change, and stays as it was otherwise.',
    ],
  },
  {
    version: '0.256.3',
    date: '2026-12-25',
    title: 'Smooth watercolour strokes',
    items: [
      'Watercolor, Wet Wash and Watercolor Wet no longer draw strokes that look like a row of circles. The stroke is as dark and as wide as before, just smooth.',
    ],
  },
  {
    version: '0.256.2',
    date: '2026-12-25',
    title: 'A real pencil sound',
    items: [
      'With drawing sounds on, the pencils now play a real recording of a pencil on paper instead of a made-up hiss. It is sliced and mixed live from your stroke, so it still follows your speed and pressure and never loops.',
      'The recording loads the first time a pencil plays (about 300 KB) and then works offline.',
    ],
  },
  {
    version: '0.256.1',
    date: '2026-12-25',
    title: 'Drawing sounds',
    items: [
      'Hear your tools: turn on Settings ▸ Brush ▸ Drawing sounds and the pencils scratch like graphite on rough paper, charcoal and chalks drag, ink nibs tick, markers squeak and airbrushes hiss.',
      'The sound is made live from your stroke, so it never repeats: faster is louder and denser, pressing harder is louder, and a still pen goes quiet. A volume slider sits under the switch.',
      'With Dip ink, a nib running dry scratches harsher. Ink per dip now goes up to 20 strokes.',
      'Off by default. On an iPad or iPhone, silent mode mutes it; headphones bring out the paper.',
    ],
  },
  {
    version: '0.256.0',
    date: '2026-12-25',
    title: 'Dip ink: a pen that runs dry',
    items: [
      'Draw with the Crowquill and the other ink nibs as a real dip pen: turn on Dip ink in Brush settings. The nib holds a few strokes of ink; the line pales as it runs low and breaks into a dry scratch near empty, but never stops.',
      'Dip the pen with the ink bottle in the toolbar (it shows the ink left), the Q key, or an ink well you can place on the canvas and touch with the pen.',
      'Ink per dip sets how long a dip lasts (2.5 strokes by default). Pressing harder uses ink faster; fine hairlines last much longer. Off by default, and nothing changes in your drawings or brush files.',
    ],
  },
  {
    version: '0.255.6',
    date: '2026-12-24',
    title: 'Shade with the side of the pencil',
    items: [
      'Pencil, 6B Pencil, Graphite, Charcoal, Chalk, Soft Pastel and Pastel C: lean the pen well past your normal grip and the mark broadens and lightens, like a lead or a stick laid on its side — up to 3× as wide, for soft tone. At an ordinary grip they draw exactly as before.',
      'New brush in Paint: Lost & Found Edge. One stroke gives a crisp edge with a soft shadow fading off one side — a jaw against the neck, the edge of a cast shadow. Draw the other way to put the soft side on the other side.',
      'Brushes whose tip turns with the stroke (flat brushes, chisel nibs) no longer leave a few wrongly turned marks where a stroke starts going left or up.',
      'When an app update cannot install because the drawing cannot be saved, a notice now says so instead of “reloading…” that never happens.',
    ],
  },
  {
    version: '0.255.5',
    date: '2026-12-24',
    title: 'Autosave works in Chrome on iPad',
    items: [
      'Autosave failed every time in Chrome on an iPad (and in Safari private windows) with “Save failed”, so drawings were not kept. Those browsers cannot store pictures in their usual form; HappyPaint now notices and stores them in a form they accept, at once and from then on.',
    ],
  },
  {
    version: '0.255.4',
    date: '2026-12-24',
    title: 'A lighter Soft Airbrush',
    items: [
      'Soft Airbrush lays a lighter haze per pass (flow 20%, was 35%), so a gradient builds gently over a few passes instead of going dark at once. Raise Flow in the brush panel for the old strength.',
    ],
  },
  {
    version: '0.255.3',
    date: '2026-12-24',
    title: 'Smooth soft brushes on 8-bit drawings',
    items: [
      'On an 8-bit drawing, a soft airbrush or soft round now fades smoothly to nothing: no rings where you hold the pen, no faint hard edge at the end of the haze.',
      'Strokes are built at full precision and written to the layer with a grain too fine to see, the way professional painting apps do. 16- and 32-bit drawings were already smooth and are unchanged.',
    ],
  },
  {
    version: '0.255.2',
    date: '2026-12-24',
    title: 'Merge vector layers as shapes; delete a text',
    items: [
      'Merge Down of two vector layers keeps every shape editable: the upper layer’s shapes go on top of the lower layer’s, groups included.',
      'Delete a text with the Text tool: select it and press Delete, or tap the trash button in the toolbar (it works while you type too).',
      'RGBA Oil paints in the colour you pick; turn on Tip colour for its own baked oil colours.',
      'A merge that turns a vector or text layer into pixels now always says so.',
    ],
  },
  {
    version: '0.255.1',
    date: '2026-12-24',
    title: 'Crowquill nib',
    items: [
      'A new Crowquill brush in the Ink category: a fine flexible dip nib that stays a hairline under a light hand and swells only when you press hard, with a sharp lift-off.',
      'Fast strokes thin a little, the way a nib skates over paper; crossing your own line stays solid black.',
    ],
  },
  {
    version: '0.255.0',
    date: '2026-12-24',
    title: 'Faster Save for big drawings; connector labels, line jumps and arrowhead options',
    items: [
      'Save opens its dialog straight away on big drawings (it could take minutes on a large 16-bit drawing), and builds the file faster from what autosave already stored.',
      'Desktop app: closing the window waits for the last save to finish, so no layers are lost. Settings ▸ Documents shows how much storage your drawings use.',
      'Label a connector: select it and type in Label. The text rides beside the line and follows it; drag the label to slide it along.',
      'Line jumps where connectors cross, lanes so parallel elbows run side by side, and glue points you add with Alt-click on a shape’s outline.',
      'Drag a connector’s end onto another shape to re-attach it (double-click the connector to edit its points).',
      'Arrowheads: ··· in the stroke bar sets each end’s size, an offset along the line and a flip. The Appearance panel’s strokes have heads too, and SVG markers import as heads.',
    ],
  },
  {
    version: '0.254.0',
    date: '2026-12-24',
    title: 'Connectors',
    items: [
      'Join shapes with connectors: pick Connector in the Shape tool on a vector layer and drag from one shape to another. The line stays attached and follows when either shape moves, scales or turns.',
      'Straight, Elbow or Curved: an elbow runs across and down, leaving each shape square to its side and going round the shapes in the way, with optional rounded corners. Connectors take the stroke bar’s arrowheads.',
    ],
  },
  {
    version: '0.253.13',
    date: '2026-12-24',
    title: 'Arrowheads',
    items: [
      'Put an arrowhead on either end of a vector line: Start and End in the stroke bar offer Arrow, Triangle, Diamond, Dot, Circle and Bar, ⇄ swaps them, and Head sets their size. They grow with the line width, take its colour, and export to SVG and PDF.',
    ],
  },
  {
    version: '0.253.12',
    date: '2026-12-23',
    title: 'Close gaps for Fill and ColorDrop',
    items: [
      'Fill no longer leaks out of a shape that is not quite closed: set Close gaps in the Fill options row (or Gaps in the status bar) and an opening in the line up to that size counts as closed. The fill still reaches the line all round. Works for Fill, Tone, Wash and ColorDrop; Off by default.',
    ],
  },
  {
    version: '0.253.11',
    date: '2026-12-23',
    title: 'The diagnostic report records freezes',
    items: [
      'When the app stops responding for a moment, the diagnostic report (Help ▸ Copy diagnostic report) now records how long it lasted and what was running — a save, a brush stroke — so a freeze you report can be traced.',
    ],
  },
  {
    version: '0.253.10',
    date: '2026-12-23',
    title: 'Smoother Apple Pencil lines on iPad',
    items: [
      'On iPad, strokes now use every Apple Pencil sample — about 240 a second — instead of one per screen refresh, so fast curves stay round on a 60 Hz iPad (9th gen, Air, mini).',
    ],
  },
  {
    version: '0.253.9',
    date: '2026-12-23',
    title: 'A big pencil without a repeating pattern',
    items: [
      'Pencil has its own paper texture, Pencil Tooth: the same fine pores on a tile four times larger, so a big pencil no longer shows the same patch side by side.',
      'Two or three passes now fill the paper’s pores with graphite, as on real paper. The new Fill slider (brush settings, Grain) sets how fast that happens for any grainy brush.',
      'Drawings and brushes you saved before keep exactly their look.',
    ],
  },
  {
    version: '0.253.8',
    date: '2026-12-22',
    title: 'A zoomed-out stroke lands the way it looked; docked panels fit',
    items: [
      'Zoomed out, a grainy brush (Pencil, charcoal, chalk) over earlier strokes looked darker while you drew and got lighter when you lifted the pen. Now the stroke shows exactly what it leaves.',
      'A side dock dragged narrow no longer cuts off its panel. The Layers ⋯ menu and the Opacity slider stay visible: a dock is never drawn narrower than the panels in it.',
    ],
  },
  {
    version: '0.253.7',
    date: '2026-12-22',
    title: 'Gallery thumbnails no longer go blank',
    items: [
      'On iPad, a drawing in the gallery sometimes showed "empty" instead of its picture, on every other visit. A thumbnail that fails to load is now read again, and the drawing you just left updates its picture as soon as its last save lands.',
    ],
  },
  {
    version: '0.253.6',
    date: '2026-12-22',
    title: 'A drawing that keeps failing to save now recovers',
    items: [
      'If saving a drawing to the browser fails, the next try writes the whole drawing fresh from what is on your canvas, instead of re-using pieces of the earlier save. One drawing on an iPad that had crashed before kept failing every save; this is the fix for that.',
      'When a save fails, the diagnostic report (Help ▸ Copy diagnostic report) now names the reason the browser gave.',
    ],
  },
  {
    version: '0.253.5',
    date: '2026-12-21',
    title: 'Inking no longer stalls after you pan or zoom',
    items: [
      'On big pages — a 600 dpi manga page with panels, say — each new stroke after a pan or a zoom froze for half a second or more while the layers around the one you paint were rebuilt. They are now kept between strokes, so inking zoomed in stays smooth.',
    ],
  },
  {
    version: '0.253.4',
    date: '2026-12-21',
    title: 'iPad graphics hold steady; manga frames stay under your artwork',
    items: [
      'iPad: the canvas no longer allocates and frees graphics memory as you paint, save and open drawings — the pattern that made iOS shut the graphics down and turn the canvas black. Painting reuses the memory it already has, and opening a drawing makes each texture once.',
      'iPad: the canvas edge is no longer antialiased while rotated, which saves about 90 MB of graphics memory on a 13" iPad.',
      'Pages made with the Panels grid could draw their frame lines over a character on a higher layer after you edited a panel. The frames now stay below the panels, and artwork above the panels covers them.',
      'Grid pages made before this update keep working: their border layer is recognised when the page opens.',
    ],
  },
  {
    version: '0.253.3',
    date: '2026-12-21',
    title: 'iPad: a black canvas now shows the recovery screen',
    items: [
      'When an iPad drops the drawing’s graphics without telling the page, the canvas used to turn black and stop responding. HappyPaint now checks every second and shows the recovery screen, with Reload.',
      'Saving 16-bit drawings and oil relief now reads the pixels back from the graphics chip in their own half-size format, which may avoid the iPad failure. The saved values are exactly the same.',
      'Closing a drawing is no longer recorded as a graphics failure in the diagnostic report.',
    ],
  },
  {
    version: '0.253.2',
    date: '2026-12-21',
    title: 'Better reports when the graphics are lost',
    items: [
      'When a device takes away the drawing’s graphics, the diagnostic report now lists the last graphics steps before it: the brush stroke, its relief, large textures and read-backs. It names steps only and holds no picture content. This helps us find what makes iPads drop the graphics.',
    ],
  },
  {
    version: '0.253.1',
    date: '2026-12-20',
    title: 'No more frozen blank canvas after a graphics reset',
    items: [
      'If the device takes away the drawing’s graphics and the browser does not give them back, HappyPaint now shows the recovery screen after a few seconds, instead of a blank canvas that does nothing. Reload brings the drawing back from its last save.',
      'Help ▸ Copy diagnostic report: copy the details for a bug report on a tablet, no keyboard needed.',
    ],
  },
  {
    version: '0.253.0',
    date: '2026-12-20',
    title: 'Blob Brush, and pen pressure on the Pencil',
    items: [
      'New Blob Brush (Shape tool, after the Pencil): paint filled vector shapes at the brush size. Painting over a shape of the same colour merges the two into one shape, as in Illustrator.',
      'The vector Pencil now follows pen pressure: a light touch draws thin, pressing hard draws wide. On a Plain stroke it is a width profile, editable with the Width tool; on a Brush stroke the path keeps your pressure and draws with your brush’s own pressure response. Turn it off with the Pressure button.',
    ],
  },
  {
    version: '0.252.14',
    date: '2026-12-20',
    title: 'Clearer advice when the browser turns graphics off',
    items: [
      'After a graphics reset, Safari on iPad can keep graphics off for every page until it restarts. HappyPaint now tells you when that has happened and how to get them back: close the browser fully and open it again.',
      'Copy report now records what was going on when the graphics were reset, to help us find the cause.',
    ],
  },
  {
    version: '0.252.13',
    date: '2026-12-20',
    title: 'Trace line art to strokes',
    items: [
      'Image Trace has a Centre line mode: each inked line becomes one editable stroke along its middle, as wide as the ink and tapering where it tapers, instead of a filled outline.',
      'Crossing lines stay whole strokes, and a line that meets another ends on it.',
    ],
  },
  {
    version: '0.252.12',
    date: '2026-12-20',
    title: 'Outline view',
    items: [
      'Ctrl+Shift+Y (or View ▸ Outline) shows vector shapes as thin lines, without fills or strokes, so you can find shapes hidden under others and stray paths. Paint layers show as usual, and exports are unchanged.',
    ],
  },
  {
    version: '0.252.11',
    date: '2026-12-20',
    title: 'Transform Again and Select Same',
    items: [
      'Ctrl+D with Select Shape repeats your last move, scale, turn or Transform Each. Alt+drag a copy, then press Ctrl+D for a row of evenly spaced copies.',
      'Select Same in the Path menu selects every shape with the same fill colour, stroke colour, stroke weight, fill and stroke, appearance or symbol.',
      'The Path menu scrolls on short screens, so its last items are no longer cut off.',
    ],
  },
  {
    version: '0.252.10',
    date: '2026-12-19',
    title: 'Less graphics memory',
    items: [
      'The canvas no longer reserves a depth buffer it never used. On a 13-inch iPad this frees up to about 90 MB of graphics memory, which helps drawings with many layers stay open.',
    ],
  },
  {
    version: '0.252.9',
    date: '2026-12-19',
    title: 'Paint covers thick paint',
    items: [
      'Painting over RGBA Oil, Oil Paint or other thick paint with an ordinary brush now covers it. The old ridges and the bright highlight strips along them no longer show through.',
      'A thin glaze still lets some texture through, thick brushes still pile up on each other, and other blend modes tint without flattening.',
      'Drawings you already made look the same; the change applies where you paint next.',
    ],
  },
  {
    version: '0.252.8',
    date: '2026-12-19',
    title: 'A layer limit on iPad and iPhone',
    items: [
      'On iPad and iPhone a drawing now has a layer limit, as in Procreate. It depends on the canvas size and bit depth, and New drawing shows it before you start: an A4 300 dpi drawing allows 26 layers at 8-bit and 11 at 16-bit on a regular iPad, and about twice as many on a 13-inch iPad.',
      'Past the limit, Add Layer says so instead of letting the browser run out of memory and close the drawing. Drawings that already have more layers keep them all.',
      'Computers are unchanged: they show a memory estimate, with no limit.',
    ],
  },
  {
    version: '0.252.7',
    date: '2026-12-19',
    title: 'Fewer graphics resets on iPad',
    items: [
      'Opening the brush settings no longer uses up the page’s graphics. Each opening used to keep a little behind, and on iPad, after enough of them, the browser could drop the drawing’s graphics and leave the canvas blank.',
      'Copy report now describes the drawing’s own graphics and says “unknown” when they were lost, instead of guessing.',
    ],
  },
  {
    version: '0.252.6',
    date: '2026-12-19',
    title: 'Manga panel borders fixed',
    items: [
      'A big panel’s border is drawn all the way round. Before, long edges could stop short and leave a gap.',
      'The drawn border always matches where your strokes are clipped. Undoing a new panel or deleting one now removes its border too.',
      'The Panel borders layer is locked, so it can’t be dragged off its panels by accident. Reshape a frame with the Panel tool and its border follows.',
    ],
  },
  {
    version: '0.252.5',
    date: '2026-12-19',
    title: 'Undo uses less memory on iPad',
    items: [
      'On an iPad or iPhone, Undo keeps up to 96 MB of past steps instead of 192 MB, leaving more memory for your layers. On a big canvas that can mean fewer steps to undo; computers are unchanged.',
    ],
  },
  {
    version: '0.252.4',
    date: '2026-12-18',
    title: 'Empty layers use no memory',
    items: [
      'A new layer uses no graphics memory until you draw on it. Adding layers no longer fills memory on tablets with less of it, such as a 3 GB iPad.',
    ],
  },
  {
    version: '0.252.3',
    date: '2026-12-18',
    title: 'Slow loads open where you were going',
    items: [
      'When a drawing takes a long time to open (a slow connection), the app now reloads into that drawing. It used to go back to the gallery and leave an empty new drawing there.',
    ],
  },
  {
    version: '0.252.2',
    date: '2026-12-18',
    title: 'Steadier release checks',
    items: [
      'Behind the scenes: the tests run before each release now tell a real problem from a busy computer, so fixes reach you with fewer false alarms. Nothing in the app changes.',
    ],
  },
  {
    version: '0.252.1',
    date: '2026-12-17',
    title: 'Exports ask where to save',
    items: [
      'Export now asks where to save the file and what to call it, for PNG and JPEG too. They used to go straight to Downloads.',
      'Animations, time-lapse videos, brushes, palettes and recordings ask the same way.',
      'If the Save dialog can\u2019t open, the file still saves to Downloads, and a message tells you so.',
    ],
  },
  {
    version: '0.252.0',
    date: '2026-12-17',
    title: 'Units and Transform Each',
    items: [
      'Rulers and the X / Y / W / H fields now work in px, pt, mm, cm or inches (Transform & Align ▸ the unit menu).',
      'Type any unit into a field — 10mm, 2in, 12pt — and mix them: 72pt + 10mm.',
      'Path ▾ ▸ Transform Each… scales, moves, rotates or reflects each object about its own centre, with Random for variety.',
    ],
  },
  {
    version: '0.251.0',
    date: '2026-12-16',
    title: 'Live effects: drop shadow and roughen',
    items: [
      'Appearance ▸ Effects: a soft drop shadow under the whole shape, with offset, blur, colour and opacity.',
      'Roughen gives a shape a jagged or wobbly edge; its points stay clean and editable.',
      'Both stay live: hide, change or remove them at any time. Expand Appearance makes a rough edge real.',
    ],
  },
  {
    version: '0.250.0',
    date: '2026-12-16',
    title: 'Appearance: several fills and strokes',
    items: [
      'Path ▾ ▸ Appearance… stacks extra fills and strokes on one shape: double outlines, halos, tints.',
      'Hide, recolour, resize and reorder each one; the shape stays one editable object.',
      'Expand Appearance splits them into separate shapes when you need to.',
    ],
  },
  {
    version: '0.249.0',
    date: '2026-12-16',
    title: 'Image Trace',
    items: [
      'Layer ▸ Image Trace… turns a picture into filled vector shapes on a new vector layer.',
      'Colour (up to 16 colours) or black and white, with a live preview.',
      'Fit, Corners and Noise set how smooth and how detailed the shapes are.',
    ],
  },
  {
    version: '0.248.0',
    date: '2026-12-16',
    title: 'Width tool',
    items: [
      'Shift+W, then drag on a plain stroke to make it wider or thinner right there.',
      'Profile… gives selected strokes a taper, bulge or pinch in one go.',
      'Still an exact vector stroke: SVG and PDF export get its outline.',
    ],
  },
  {
    version: '0.247.0',
    date: '2026-12-16',
    title: 'Live corners',
    items: [
      'Round a shape’s corners with the Corner field in Select Shape’s options — and change it again, or set 0, any time.',
      'Editing points? Drag the little dot inside a corner to round just that one.',
      'The points stay where they were, so moving a rounded corner keeps it round.',
    ],
  },
  {
    version: '0.246.0',
    date: '2026-12-16',
    title: 'Recolour Artwork',
    items: [
      'Select Shape ▸ Path ▾ ▸ Recolour Artwork…: every colour in your shapes in one list — change any of them, and see it on the canvas as you pick.',
      'Hue, Saturation and Lightness sliders move all the colours at once: try a whole new colour scheme in seconds.',
      'OK is one undo step; Cancel puts everything back.',
    ],
  },
  {
    version: '0.245.0',
    date: '2026-12-15',
    title: 'Global swatches: change a colour everywhere at once',
    items: [
      'Select Shape ▸ Path ▾ ▸ Global Swatches…: make named colours, and paint shapes’ fills or strokes with them.',
      'Change a swatch and every shape using it changes too, on every layer, in one undo step.',
      'Saved with the drawing; your drawings look the same in any version.',
    ],
  },
  {
    version: '0.244.0',
    date: '2026-12-15',
    title: 'Pencil: draw freehand, get an editable path',
    items: [
      'Shape tool ▸ Pencil (Shift+N) on a vector layer: draw freely, and when you let go your stroke becomes a smooth path of a few points you can reshape.',
      'Sharp turns stay sharp; finish near where you started to close the shape (and fill it).',
      'Smooth, beside the button, sets how closely the path follows your hand.',
    ],
  },
  {
    version: '0.243.0',
    date: '2026-12-15',
    title: 'Cut shapes, and edit several points at once',
    items: [
      'Select Shape ▸ C (or the scissors button): click a path’s outline to cut it there, or drag across shapes to cut them into pieces. Alt+drag cuts in a straight line.',
      'Editing points: click, Shift+click or drag a box to select several points, then move them together or press Delete.',
      'Average… lines up the selected points (level, upright or on one spot), and Ctrl/⌘+Alt+J joins two selected end points.',
      'Pathfinder, Divide and Shape Builder keep curves closer to the original (a cut circle used to sag up to 2.7 px).',
      'Adding a point on a straight side (Alt+click) now puts it exactly where you click.',
    ],
  },
  {
    version: '0.242.0',
    date: '2026-12-14',
    title: 'Star, Simplify, Round Corners and Join for vector shapes',
    items: [
      'Shape tool: a Star, with the number of points and how deep its valleys go (Inner %). Works on paint and vector layers.',
      'Select Shape ▸ Path ▾ ▸ Simplify…: a traced or imported shape with hundreds of points becomes a handful you can edit, with the same outline and its corners kept sharp.',
      'Path ▾ ▸ Round Corners…: every corner of the selected shapes becomes a smooth arc of the radius you choose.',
      'Path ▾ ▸ Join (Ctrl/⌘+Alt+J): close an open path, or connect two open paths into one at their nearest ends.',
    ],
  },
  {
    version: '0.241.37',
    date: '2026-12-13',
    title: 'Web fonts are ready when you use them',
    items: [
      'A font added from a web address (such as a Google Fonts link) is ready before you type with it. Text typed straight away could show in a stand-in font, and Create Outlines then traced it instead of using the font’s own shapes.',
    ],
  },
  {
    version: '0.241.36',
    date: '2026-12-13',
    title: 'Recovering after an update lands where you were going',
    items: [
      'If the app was updated while it was open and a page could not load, it reloads straight into the drawing (or page) you opened, instead of back on the gallery.',
    ],
  },
  {
    version: '0.241.35',
    date: '2026-12-13',
    title: 'One pen stroke, one Undo',
    items: [
      'Undo removes a gradient drawn with a pen in one step. Before, the first Undo left the canvas filled with one colour.',
      'Brush and Eraser strokes made with a pen are one undo step each again, and the History panel lists each stroke once.',
    ],
  },
  {
    version: '0.241.34',
    date: '2026-12-13',
    title: 'Impasto that lasts',
    items: [
      'Impasto relief comes back exactly as you saved it. Before, each save after reopening lowered it a tiny step, and the faintest relief disappeared.',
      'Saving a drawing with impasto is lighter: the relief is stored in tiles, and only the parts you changed are written again.',
    ],
  },
  {
    version: '0.241.33',
    date: '2026-12-12',
    title: 'Books open every time',
    items: [
      'New book and opening a book file now work after you have had a drawing open. Before, you could be left on the gallery with nothing happening.',
      'Drawings saved in the first weeks of happypaint look exactly as they did when saved.',
      'Every past version of the file format is now checked before each release, so old drawings keep opening the same way.',
    ],
  },
  {
    version: '0.241.32',
    date: '2026-12-12',
    title: 'No pause when autosave starts',
    items: [
      'On large 16-bit drawings, autosave could freeze the canvas for about a sixth of a second when it started, if a layer had sat untouched for a while. It no longer does.',
      'The first stroke on such a layer no longer waits for a save in progress.',
      'Painting and zooming over layers you are not editing no longer hitch now and then.',
      'Saved drawings are exactly the same as before.',
    ],
  },
  {
    version: '0.241.31',
    date: '2026-12-12',
    title: 'Smooth from the first save',
    items: [
      'On large 16-bit drawings, the first autosave after opening could still make the canvas hitch for a moment while you painted. That is gone.',
      'Saved drawings are exactly the same as before.',
    ],
  },
  {
    version: '0.241.30',
    date: '2026-12-11',
    title: 'Saving no longer stutters while you paint',
    items: [
      'On large 16-bit drawings, an autosave made while you painted could freeze the canvas for a fraction of a second. Saving, undo and layer compaction no longer wait on the graphics card, so painting stays smooth while your work is saved.',
      'Your drawings, undo and gallery thumbnails come out exactly as before.',
    ],
  },
  {
    version: '0.241.29',
    date: '2026-12-11',
    title: 'Art past the canvas edge saves in small pieces',
    items: [
      'The part of a layer you have moved past the edge of the canvas is now saved in 256-pixel tiles instead of one big image, so moving art far off the canvas can no longer make a save fail on devices with tight image limits, such as iPads.',
      'Drawings saved before still open as they were, and switch to tiles the next time they are saved.',
      'A file that has art past the edge needs this version or later to open; older versions name the reason and show the saved picture.',
    ],
  },
  {
    version: '0.241.28',
    date: '2026-12-10',
    title: 'Every saved drawing carries its picture',
    items: [
      'Each .happypaint file now also holds the finished drawing as one full-size PNG — exactly what Export PNG makes — so other apps can show it and the art stays viewable even where the layers can’t be read.',
      'A drawing that can’t be opened (it needs a newer happypaint, or the file is damaged) now shows its saved picture, with Export as PNG, instead of only an error.',
      'Books carry a picture of every page, and a drawing saved by a newer happypaint shows its thumbnail instead of only a message.',
      'Settings ▸ Documents ▸ Save a full-size picture turns it off if you prefer smaller files.',
    ],
  },
  {
    version: '0.241.27',
    date: '2026-12-10',
    title: 'Text looks the same everywhere',
    items: [
      'Sans, Serif, Mono, Condensed, Slab and Rounded are now real fonts that come with the app (Inter, Source Serif, JetBrains Mono, Roboto Condensed, Roboto Slab, Nunito), so text set in them looks the same on every device. Text you set before keeps its fonts, listed as System fonts.',
      'A font you added yourself is kept inside the drawings that use it: they open with it on another computer or for a friend. Turn this off in Document properties ▸ Fonts.',
      'If a drawing’s font is missing, its text keeps exactly the look it was saved with. Its layer shows a warning: click it to add the font, and the text can be edited again.',
    ],
  },
  {
    version: '0.241.26',
    date: '2026-12-10',
    title: 'Paths keep their brush',
    items: [
      'A Pen path or shape you draw with one of your own brushes now uses that brush, and keeps it when you edit it. Before, it was drawn with the first built-in brush. Paths you drew before keep the look they have.',
      'Each path keeps a copy of the brush it was drawn with, your tweaks included, so changing or deleting the brush later does not change the drawing.',
      'A drawing carries the brush tips and grains its paths use, so it looks the same on another device or for someone without your brushes.',
    ],
  },
  {
    version: '0.241.25',
    date: '2026-12-09',
    title: 'Older Photoshop drawings shrink too',
    items: [
      'A drawing you opened from a PSD before 0.241.24 now takes less space on its own: a few seconds after you open it, Photoshop’s data is stored compactly in the background. Nothing is lost, and it still goes back to Photoshop with the same pixels.',
    ],
  },
  {
    version: '0.241.24',
    date: '2026-12-09',
    title: 'Smaller drawings from Photoshop files',
    items: [
      'A PSD you open now takes far less space: a 127 MB PSD that used to become a 160 MB drawing is now 71 MB. Nothing is lost — layers you don’t paint on still go back to Photoshop with the same pixels, text, smart objects and effects.',
      'Image ▸ Remove Photoshop data… frees the rest for a drawing that won’t go back to Photoshop, and Settings ▸ Documents ▸ Keep Photoshop data turns it off for every PSD you open.',
    ],
  },
  {
    version: '0.241.23',
    date: '2026-12-09',
    title: 'Drawings are safe from older versions',
    items: [
      'An older copy of happypaint (a tab left open since before an update, a desktop app that hasn’t updated yet) can no longer save over a drawing a newer version saved, and quietly lose what that version added. It offers to update instead, or to open a copy.',
      'A .happypaint file saved by a newer version asks you to update happypaint before it opens.',
    ],
  },
  {
    version: '0.241.22',
    date: '2026-12-08',
    title: 'The 1.0 file format',
    items: [
      'Drawings now save in the file format happypaint 1.0 will keep: future versions will open them, and a drawing that needs a newer happypaint says so instead of opening wrong.',
      'A .happypaint file that was cut short (an interrupted download or copy) now opens with everything before the cut, and tells you which layers lost pixels, instead of refusing the whole drawing.',
    ],
  },
  {
    version: '0.241.21',
    date: '2026-12-08',
    title: 'Steadier when the network changes',
    items: [
      'If a page fails to load because your connection changed (switching Wi-Fi, a VPN) or the app updated while open, the tab now recovers by itself every time, not just the first time.',
    ],
  },
  {
    version: '0.241.20',
    date: '2026-12-08',
    title: 'Scrollbars when zoomed out',
    items: [
      'The canvas scrollbars now stay visible when you zoom out below the window, and no longer flicker or vanish while you drag them.',
    ],
  },
  {
    version: '0.241.19',
    date: '2026-12-08',
    title: 'Animation: hidden frames and + Track',
    items: [
      'Hiding a frame’s layer now takes it out of the animation. Playback, onion skins and export skip it, so there is no blank frame. Show it again and it returns to its place.',
      '+ Track sits beside the frames. One tap turns your frames into a track and adds an empty track above, for a clean pass over a rough one.',
      'New tracks are named Track 1, Track 2 and so on, not Group 1, Group 2.',
    ],
  },
  {
    version: '0.241.18',
    date: '2026-12-06',
    title: 'Variable fonts in Create Outlines and PDF',
    items: [
      'Create Outlines and PDF export now handle variable fonts, including Google Fonts that serve every weight from one file. Bold text gets the font’s real bold shapes, at the optical size it was drawn at.',
      'Adding a Google Fonts stylesheet in the Text panel works again.',
    ],
  },
  {
    version: '0.241.17',
    date: '2026-12-06',
    title: 'Real text in PDF exports',
    items: [
      'PDF export now writes your text as real text, with the fonts it uses embedded: sharp at any zoom, and you can search and copy it in any PDF reader. This works for fonts you added, Dancing Script, and installed fonts in Chrome.',
      'PDFs are tagged sRGB, so colour-managed apps show your colours as you painted them.',
    ],
  },
  {
    version: '0.241.16',
    date: '2026-12-06',
    title: 'Edit a symbol from the Symbols panel',
    items: ['The Symbols panel has an Edit button: it opens the symbol through one of its copies, right in the middle of the view. Press Esc and every copy updates.'],
  },
  {
    version: '0.241.15',
    date: '2026-12-06',
    title: 'Artboards in the Layers panel',
    items: [
      'Your artboards are listed at the top of the Layers panel: click to jump to one, double-click to rename, drag to change the export order.',
      'Moving an artboard that reaches past the canvas edge now takes all of its paint, including the part outside the canvas.',
    ],
  },
  {
    version: '0.241.14',
    date: '2026-12-06',
    title: 'Type on a path, finished',
    items: [
      'Edit text on a path right on the path: tap to place the caret, drag along the letters to select.',
      'An end marker sets where the text stops, and Align to path hangs it below, stands it on, or centres it on the path.',
      'Dragging linked text now moves its shape with it.',
    ],
  },
  {
    version: '0.241.13',
    date: '2026-12-06',
    title: 'Copy a diagnostic report',
    items: ['If something goes wrong, Copy report on the error screen (or Copy diagnostic report in the command palette) copies the details we need to fix it — no drawing, nothing sent unless you paste it.'],
  },
  {
    version: '0.241.12',
    date: '2026-12-06',
    title: 'Pinned panels, settings search, steadier taps',
    items: [
      'Pin any panel (the pin in its title) so it stays exactly where it is.',
      'Settings has a search box: type part of a setting or shortcut to find it.',
      'A pen tap with the Move tool no longer nudges the layer.',
      'Brightness in new Hue / Saturation / Brightness layers lightens toward white, so bright and pure colours lighten too (older layers keep their look; switch them in Properties).',
      'With a hovering pen, the brush ring shows the size you actually paint at, and a huge brush shows a crosshair instead of a ring bigger than the screen.',
    ],
  },
  {
    version: '0.241.11',
    date: '2026-12-05',
    title: 'Artboards carry their masks; steadier iPad graphics',
    items: [
      'Moving or copying an artboard now takes the layer masks on it along with the paint, so masked artwork arrives looking the same.',
      'iPad: closing a drawing now gives its graphics memory back at once, so opening the next one no longer fails; if the device does reset graphics, the app says so and how to recover.',
    ],
  },
  {
    version: '0.241.10',
    date: '2026-12-05',
    title: 'Smart guides for rotation and text',
    items: [
      'Rotating shapes snaps their straight edges parallel to other shapes’ edges, or level and upright, and shows the angle as you turn.',
      'Text objects dragged with the Text tool line up with shapes, other text and guides.',
    ],
  },
  {
    version: '0.241.9',
    date: '2026-12-05',
    title: 'Edit a symbol in place',
    items: ['Double-click a symbol copy to edit the symbol: change its parts, then press Esc and every other copy updates to match.'],
  },
  {
    version: '0.241.8',
    date: '2026-12-05',
    title: 'Outlines letter by letter',
    items: [
      'Create Outlines now makes a group per text object with one shape per letter, so you can move, recolour or reshape a single letter.',
      'Pathfinder, Shape Builder and Offset Path keep a letter’s overlapping strokes filled instead of cutting holes where they cross.',
    ],
  },
  {
    version: '0.241.7',
    date: '2026-12-05',
    title: 'Sharp zoom with more filters',
    items: ['Chromatic aberration, emboss, oil paint, wind, line art (XDoG) and the tilt-shift, iris and field blurs no longer turn off sharp zoom: they are drawn at screen resolution when you zoom in.'],
  },
  {
    version: '0.241.6',
    date: '2026-12-05',
    title: 'Sharp zoom with fill layers and generators',
    items: ['Gradient and pattern fill layers, and clouds, fog, smoke, nebula, starfield and lens flare layers, no longer turn off sharp zoom: they are drawn at screen resolution, so a pattern’s edges and a starfield’s stars stay crisp when you zoom in.'],
  },
  {
    version: '0.241.5',
    date: '2026-12-05',
    title: 'Sharper layer styles when zoomed in',
    items: [
      'Zoomed in, a layer style’s edges (strokes, bevels, hard shadows and glows) are now as sharp as the screen, a moment after you stop zooming or panning.',
      'Styled groups, and styled layers that also have a mask, keep the sharp rendering too.',
    ],
  },
  {
    version: '0.241.4',
    date: '2026-12-05',
    title: 'Sharp zoom with layer styles',
    items: ['Layers with styles (stroke, drop shadow, glow, bevel, overlays…) no longer turn off sharp zoom: vector shapes and text stay crisp with their effects drawn at screen resolution.'],
  },
  {
    version: '0.241.3',
    date: '2026-12-05',
    title: 'Sharp vector masks when zoomed in',
    items: ['A vector mask’s edge now stays as sharp as the shapes and text around it at any zoom, sharpening a moment after you stop zooming or panning.'],
  },
  {
    version: '0.241.2',
    date: '2026-12-04',
    title: 'Sharp zoom with blur adjustments',
    items: ['Gaussian blur, motion blur, sharpen and bloom adjustment layers now stay sharp at any zoom.'],
  },
  {
    version: '0.241.1',
    date: '2026-12-04',
    title: 'Glitch controls',
    items: [
      'Glitch now goes from a subtle flicker to a wrecked signal: Amount sets how many bands tear and how far.',
      'New: Direction (horizontal or vertical tears), Bands, Colour split, and Shuffle for a different set of torn bands.',
    ],
  },
  {
    version: '0.241.0',
    date: '2026-12-04',
    title: 'Mirror canvas',
    items: [
      'Flip the view horizontally (Shift+H) or vertically (Shift+V) to check proportions with fresh eyes — also in View ▸ Flip canvas and the Navigator panel.',
      'Only the view is mirrored: your drawing, saves and exports are untouched, and you can keep painting while flipped. The status bar shows Mirrored until you flip back.',
    ],
  },
  {
    version: '0.240.4',
    date: '2026-12-04',
    title: 'Eyedropper sample size',
    items: [
      'The eyedropper now averages a 5×5 square by default, so a dark fleck in a textured paper (khadi, kraft) no longer makes a pick come out darker than the paint.',
      'Choose Point, 3×3, 5×5 or 11×11 under Sample in the toolbar while the Eyedropper is active.',
    ],
  },
  {
    version: '0.240.3',
    date: '2026-12-04',
    title: 'Sharp zoom with pattern adjustments',
    items: ['Noise, halftone, screentone, mosaic and crystallize adjustment layers now stay sharp at any zoom, their patterns fixed to the drawing as you pan and zoom.'],
  },
  {
    version: '0.240.2',
    date: '2026-12-04',
    title: 'Sharp zoom with knockout',
    items: ['Layers set to knock out (shallow or deep) no longer switch the drawing to the older, softer rendering when you zoom in.'],
  },
  {
    version: '0.240.1',
    date: '2026-12-04',
    title: 'Sharp zoom with colour adjustment layers',
    items: ['Drawings with colour adjustment layers (levels, curves, hue/saturation, colour balance, invert…), on their own or clipped, now stay sharp at any zoom.'],
  },
  {
    version: '0.240.0',
    date: '2026-12-04',
    title: 'Sharp zoom for more drawings',
    items: [
      'Drawings with smart filters, vector masks, impasto, metallic layers or manga panels now stay sharp at any zoom too — before, any of them switched the whole drawing to the older, softer rendering.',
    ],
  },
  {
    version: '0.239.9',
    date: '2026-12-04',
    title: 'Sharp zoom with feathered masks',
    items: ['A drawing with a feathered layer mask now stays sharp at any zoom too (it used the older, softer rendering).'],
  },
  {
    version: '0.239.8',
    date: '2026-12-04',
    title: 'Restack shapes by touch',
    items: ['Shape and group rows in the Layers panel have a grip: drag it with a finger or a pen to restack on a touch screen.'],
  },
  {
    version: '0.239.7',
    date: '2026-12-04',
    title: 'Hide and lock single shapes',
    items: ['Every shape row in the Layers panel now has an eye and a lock too, not just groups.'],
  },
  {
    version: '0.239.6',
    date: '2026-12-04',
    title: 'Drag shapes in the Layers panel',
    items: ['Drag a shape or group row in a vector layer’s list to restack it, or drop it on a group to put it inside.'],
  },
  {
    version: '0.239.5',
    date: '2026-12-04',
    title: 'Measurements while dragging',
    items: ['Dragging shapes shows how far they moved (Δx, Δy); resizing shows their width and height — in the Guides panel’s units.'],
  },
  {
    version: '0.239.4',
    date: '2026-12-04',
    title: 'Hide and lock groups',
    items: ['In the Layers panel, a group of shapes has an eye (hide it: not drawn, not exported) and a lock (it cannot be selected on the canvas).'],
  },
  {
    version: '0.239.3',
    date: '2026-12-04',
    title: 'SVG export keeps groups',
    items: ['SVG export writes groups as named groups and each clipping mask as one clipped group, so Illustrator, Inkscape and SVG import here get the structure back.'],
  },
  {
    version: '0.239.2',
    date: '2026-12-04',
    title: 'Clipping masks clip Brush strokes',
    items: ['Shapes stroked with a textured Brush are now clipped by a clipping mask too, like fills and Plain strokes.'],
  },
  {
    version: '0.239.1',
    date: '2026-12-04',
    title: 'Fading gradients in PDF',
    items: ['A gradient that fades (stops of different opacity) now fades in the PDF too, instead of taking one average opacity.'],
  },
  {
    version: '0.239.0',
    date: '2026-12-04',
    title: 'Equal spacing',
    items: [
      'Smart guides keep shapes evenly spaced: drop one between two others and both gaps match; past the end of a row it repeats the row’s gap. The matching gaps are marked.',
      'Group, Ungroup, clipping masks and compound paths are in the command palette.',
    ],
  },
  {
    version: '0.238.0',
    date: '2026-12-04',
    title: 'Work inside a group',
    items: [
      'Double-click a shape of a group to work inside the group: select and move its shapes one by one, group and arrange inside it. Esc leaves.',
    ],
  },
  {
    version: '0.237.0',
    date: '2026-12-04',
    title: 'SVG import keeps groups and clipping masks',
    items: [
      'Importing an SVG keeps its groups (named from Inkscape labels) and turns clip paths into clipping masks — files from Illustrator, Inkscape and this app keep their structure.',
    ],
  },
  {
    version: '0.236.0',
    date: '2026-12-04',
    title: 'Shapes in the Layers panel',
    items: [
      'Open the ▸ on a vector layer to list its shapes and groups. Click a row to select it on the canvas, Shift-click to add, double-click a group to rename it.',
    ],
  },
  {
    version: '0.235.0',
    date: '2026-12-03',
    title: 'Clipping masks',
    items: [
      'Make Clipping Mask (Ctrl/⌘+7, Path ▾ menu): the topmost selected shape frames the rest — they show only inside it. Release with Ctrl/⌘+Alt+7.',
      'Kept in SVG and PDF export. Groups and clipping masks now also survive a saved .happypaint file.',
    ],
  },
  {
    version: '0.234.0',
    date: '2026-12-03',
    title: 'Compound paths',
    items: [
      'Make Compound Path (Ctrl/⌘+8, Path ▾ menu): the selected shapes become one, where overlaps are holes — a donut from two circles. Release Compound Path splits it again.',
    ],
  },
  {
    version: '0.233.0',
    date: '2026-12-03',
    title: 'Groups',
    items: [
      'Group shapes with Ctrl/⌘+G (Path ▾ ▸ Group): a click on any of them selects the whole group, and moving, scaling, restyling and arranging act on all of it. Ctrl/⌘+Shift+G ungroups.',
      'Groups nest, and are saved with the drawing.',
    ],
  },
  {
    version: '0.232.0',
    date: '2026-12-03',
    title: 'Vector PDF',
    items: [
      'PDF export keeps vector layers as real paths — sharp at any size, editable in Illustrator — with gradients, opacity, blend modes and masks. Paint and text go in as their pixels.',
      'Export → PDF for the whole drawing; artboards export one page per board. “PDF (flattened image)” keeps the old single-image pages.',
    ],
  },
  {
    version: '0.231.0',
    date: '2026-12-03',
    title: 'Create outlines',
    items: [
      'Turn text into vector shapes: Ctrl/⌘+Shift+O, Layer ▸ Create outlines or the Text panel. Reshape the letters, recolour them, combine them with Pathfinder, export them as paths.',
      'Uses the font’s own outlines for fonts you added and the bundled Cursive font (and installed fonts in Chrome, once allowed); otherwise traces the text very closely.',
      'Shapes keep their holes properly: vector shapes now support the non-zero fill rule, and SVG files keep theirs on import.',
    ],
  },
  {
    version: '0.230.0',
    date: '2026-12-03',
    title: 'Smart guides',
    items: [
      'Shapes snap to each other: moving, resizing, dragging a point, drawing a new shape or clicking with the Pen lines up with the edges, centres and points of the other shapes, text, artboards, the canvas and straight guides. A magenta line shows what lined up.',
      'Hold Ctrl/⌘ while dragging to place freely; Ctrl/⌘+U (or View ▸ Smart guides) turns them off and on.',
      'Artboards snap to shapes as well as to each other.',
      'Without a licence a drawing can now have 10 layers (was 5).',
    ],
  },
  {
    version: '0.229.0',
    date: '2026-12-03',
    title: 'Sharp at any zoom',
    items: [
      'Vector shapes and text stay sharp however far you zoom in, on any canvas size — 800 %, 3200 % and beyond on a 4K drawing. They sharpen a moment after a zoom or pan comes to rest.',
      'Works with blend modes, groups, layer and clipping masks, painting and the paper tooth.',
      'Fixed: with Select Shape, the selection box and handles now move with the shapes while you drag, not only when you let go.',
    ],
  },
  {
    version: '0.228.9',
    date: '2026-12-03',
    title: 'Smooth vector editing on big canvases',
    items: [
      'Moving, scaling and reshaping vector shapes and text now redraws only what changed: a 4K drawing with 2 000 shapes drags at 60 fps (it was 8–15 fps).',
    ],
  },
  {
    version: '0.228.8',
    date: '2026-12-03',
    title: 'Artboards carry their paint',
    items: [
      'Moving an artboard now takes the paint on it along, not only shapes and text.',
      'Alt+drag (or the copy button) duplicates an artboard with its artwork.',
      'Artboards snap to each other, and the options bar lists them: jump to one, or change the export order.',
    ],
  },
  {
    version: '0.228.7',
    date: '2026-12-03',
    title: 'A Symbols panel',
    items: [
      'Path ▾ ▸ Symbols… lists your symbols with thumbnails and copy counts: place, rename (every copy too) and delete them.',
      'Symbols are saved with the drawing, so one stays even after its last copy is deleted.',
      'SVG export writes symbols as <symbol> and <use>, and SVG import reads them back as symbols.',
    ],
  },
  {
    version: '0.228.6',
    date: '2026-12-03',
    title: 'Type on a path follows its shape',
    items: [
      'Text on a path now stays linked to its shape: move, scale or reshape the shape and the text goes with it. Unlink in the Text panel to edit them apart.',
    ],
  },
  {
    version: '0.228.5',
    date: '2026-12-03',
    title: 'Artboards to PDF, and at 2× and 3×',
    items: [
      'Export artboards as one PDF with a page per board, each page the board’s real size at your DPI.',
      'Export PNG, JPEG or PDF at 1×, 2× or 3× for high-density screens; files are named @2x and @3x.',
    ],
  },
  {
    version: '0.228.4',
    date: '2026-12-03',
    title: 'Interface size and recent canvas sizes',
    items: [
      'Desktop app: Settings ▸ Interface size makes buttons, panels and text larger or smaller (75–200%) for big or high-resolution screens. The canvas stays sharp at any size.',
      'New drawing remembers the sizes you used last: a Recent tab, opened on your last size.',
    ],
  },
  {
    version: '0.228.3',
    date: '2026-12-03',
    title: 'Light lines stay light',
    items: [
      'Perspective Hard snap and draw-and-hold shapes (QuickShape) now keep your pen pressure: a light sketch line snaps to a light line instead of a bold one.',
      'You can zoom and pan while a filter or adjustment panel is open, to judge the effect up close: Ctrl + = / − / 0, your tablet’s zoom keys, Ctrl+wheel and Space-drag.',
    ],
  },
  {
    version: '0.228.2',
    date: '2026-12-03',
    title: 'Guides stay on the artwork',
    items: [
      'Guide lines now move with your drawing when you change the canvas size, crop or trim, and scale with it on Image Size. One undo puts them back.',
    ],
  },
  {
    version: '0.228.1',
    date: '2026-12-02',
    title: 'Vector tools come with a licence',
    items: [
      'The new vector tools — vector layers, Select Shape, Pathfinder, symbols, type on a path and artboards — are part of a happypaint licence (Help ▸ Licence). They show a small lock until one is entered.',
      'Painting, text, the Pen and everything you already used stay free, up to 5 layers in a drawing. Drawings always open, save and export, whatever is in them.',
    ],
  },
  {
    version: '0.228.0',
    date: '2026-12-02',
    title: 'Artboards',
    items: [
      'Lay out several designs in one drawing with the Artboard tool (Shift+C): social posts, screen sizes or icons side by side, from presets or drawn by hand.',
      'Moving an artboard takes its shapes and text along, and Export saves each artboard as its own PNG, JPEG or SVG.',
    ],
  },
  {
    version: '0.227.0',
    date: '2026-12-02',
    title: 'Symbols',
    items: [
      'Turn shapes into a symbol (Path ▾ ▸ New Symbol) and place as many copies as you like, each moved, sized and turned on its own.',
      'Change one copy, then Redefine Symbol: every other copy updates to match, staying where it is.',
    ],
  },
  {
    version: '0.226.0',
    date: '2026-12-02',
    title: 'Type on a path',
    items: [
      'Put text along any shape: select it with Select Shape, then Path ▾ ▸ Type on Path, and type. The letters follow the curve and stay editable.',
      'Drag the round marker to slide the text along the path; the Text panel can flip it to the other side or release it back to a plain line.',
    ],
  },
  {
    version: '0.225.2',
    date: '2026-12-02',
    title: 'More of SVG gradients',
    items: [
      'SVG import and export keep a radial gradient’s focal point and repeating or mirrored gradients, matching what browsers show.',
    ],
  },
  {
    version: '0.225.1',
    date: '2026-12-02',
    title: 'Outline Stroke keeps corners and dashes',
    items: [
      'Outline Stroke now keeps miter and bevel corners and turns a dashed line into one filled piece per dash.',
    ],
  },
  {
    version: '0.225.0',
    date: '2026-12-02',
    title: 'Shape Builder',
    items: [
      'Select shapes and press Shift+M: drag across the pieces their outlines make to merge them, Alt+drag to delete pieces, or click one to separate it.',
    ],
  },
  {
    version: '0.224.4',
    date: '2026-12-02',
    title: 'Much faster vector layers',
    items: [
      'Editing a vector layer with many shapes is up to 60× faster: moving one of 200 shapes went from over a second to about 17 ms, so drags stay smooth.',
    ],
  },
  {
    version: '0.224.3',
    date: '2026-12-02',
    title: 'A Vector shapes chapter in the manual',
    items: [
      'The user guide has a Vector shapes section: layers, stroke and fill, gradients, points, Pathfinder, offset, copy and paste, SVG.',
      'Fixed: the screenshots in the in-app user guide did not load, and its Documents link jumped to the wrong section.',
    ],
  },
  {
    version: '0.224.2',
    date: '2026-12-02',
    title: 'Offset, outline and align shapes',
    items: [
      'Select Shape: Path ▾ has Offset Path… (grow or shrink a shape into a new one) and Outline Stroke (a stroke becomes a filled shape).',
      'The Transform & Align panel aligns and distributes selected shapes, not just layers.',
    ],
  },
  {
    version: '0.224.1',
    date: '2026-12-02',
    title: 'Edit shape gradients',
    items: [
      'Select Shape: Colours… opens a shape’s gradient in the Colour panel — add stops, drag midpoints, use presets, Reverse.',
    ],
  },
  {
    version: '0.224.0',
    date: '2026-12-02',
    title: 'Pathfinder',
    items: [
      'Select two or more shapes and combine them: Unite, Minus Front, Intersect, Exclude or Divide.',
      'Curves stay editable curves, and the result keeps the right colour and place in the stack.',
    ],
  },
  {
    version: '0.223.1',
    date: '2026-12-02',
    title: 'Copy, paste and duplicate shapes',
    items: [
      'Select Shape: Ctrl/⌘+C, X and V copy, cut and paste shapes; Ctrl/⌘+J duplicates them; Alt+drag drags off a copy.',
      'Edit ▸ Clear deletes the selected shapes, like Delete. On a vector layer the hint now points to Select Shape.',
    ],
  },
  {
    version: '0.223.0',
    date: '2026-12-02',
    title: 'Gradient fills for shapes',
    items: [
      'Select Shape: the new Fill picker gives shapes a linear or radial gradient, foreground → background.',
      'Aim gradient: drag across the shape to set where it starts and ends, or drag its ends. It follows the shape when you scale or rotate it.',
      'SVG export writes real gradients, and SVG import now reads them (they used to come in black).',
    ],
  },
  {
    version: '0.222.1',
    date: '2026-12-02',
    title: 'Edit a shape’s points',
    items: [
      'Select Shape: double-click a shape (or press Enter) to show its points, then drag points and curve handles to reshape it.',
      'Alt+click a point for corner ⇄ smooth, Alt+click the outline to add a point, Ctrl/⌘+click to delete one. On a tablet, the Edit picker does the same with a tap.',
    ],
  },
  {
    version: '0.222.0',
    date: '2026-12-02',
    title: 'Import SVG',
    items: [
      'File ▸ Import SVG as vector layer…: bring in drawings from Illustrator, Inkscape or Figma as editable shapes on a new vector layer.',
      'Paths, rectangles, circles, polygons, groups and transforms come in with their fill and stroke, ready for Select Shape and the Pen.',
    ],
  },
  {
    version: '0.221.2',
    date: '2026-12-02',
    title: 'Scale and rotate selected shapes',
    items: [
      'Select Shape: drag a corner or edge handle to scale the selected shapes (Shift keeps proportions, Alt scales from the centre).',
      'Drag the round knob above them to rotate (Shift snaps to 15°). Shapes stay exact, and line widths and dashes scale too.',
    ],
  },
  {
    version: '0.221.1',
    date: '2026-12-02',
    title: 'Marquee and Arrange for shapes',
    items: [
      'Select Shape: drag on empty canvas to select every shape the box touches.',
      'Arrange buttons bring the selected shapes to the front, forward, backward or to the back.',
      'With a Plain line on a vector layer, the Shape tool hides the brush controls it does not use.',
    ],
  },
  {
    version: '0.221.0',
    date: '2026-12-02',
    title: 'Export to SVG',
    items: [
      'File ▸ Export… → SVG: vector shapes drawn with Plain strokes and fills arrive in Illustrator, Inkscape or Figma as real, editable shapes.',
      'Painted layers come along as pictures, and layer names, groups, opacity, blend modes, masks and hidden layers are kept.',
    ],
  },
  {
    version: '0.220.0',
    date: '2026-12-02',
    title: 'Select Shape tool',
    items: [
      'New Select Shape tool (A, the arrow in the tool strip) for vector layers: click a shape to select it, Shift-click to add more, and drag to move them.',
      'With shapes selected, the options bar changes their stroke, Recolour paints them in your colours, the bucket turns their fill on or off, and Delete removes them.',
      'The status bar now names every tool (Pen, Shape, Text, Liquify and others showed an internal name).',
    ],
  },
  {
    version: '0.219.0',
    date: '2026-12-02',
    title: 'Vector layers',
    items: [
      'New vector layer: the curve button beside + in the Layers panel, or Layer ▸ New vector layer. It holds editable shapes instead of pixels, the way a text layer holds text.',
      'The Shape tool draws editable vector shapes on a vector layer, with the stroke and fill controls in the options bar, and still paints on a paint layer. The options bar says which one you are on.',
      'Reshape a vector shape afterwards with the Pen. Deleting the last shape keeps the layer ready for more.',
    ],
  },
  {
    version: '0.218.0',
    date: '2026-12-02',
    title: 'Plain vector lines for Pen shapes',
    items: [
      'Pen shapes can now have a plain vector outline instead of a brush stroke: choose Stroke: Plain in the Pen options, then set the width, the line ends, the corners and dashes.',
      'Plain lines stay sharp however far you zoom in.',
      'Fill a shape with the background colour (Fill: BG) for a two-colour shape: outline in the foreground, fill in the background.',
    ],
  },
  {
    version: '0.217.1',
    date: '2026-12-02',
    title: 'Clean circles and rectangles with tapering brushes',
    items: [
      'Fixed: a circle or rectangle drawn with a tapering brush such as G-pen had a notch where the outline started and ended. Closed shapes now keep an even line all the way round; lines still taper.',
    ],
  },
  {
    version: '0.217.0',
    date: '2026-12-02',
    title: 'Navigator and Undo History',
    items: [
      'Navigator panel: the whole drawing small, with the part on screen outlined. Press or drag on it to move there; zoom and fit buttons sit below it.',
      'Undo History panel: every undo step by name. Click one to go back to it, and click a dimmed step to go forward again.',
      'Both open from View ▸ Panels in any workspace. Pro docks them on the right, folded until you open them.',
      'Docked Brushes put the brushes first: Save, Export, Capture and Import fold behind the ⋯ beside the search box.',
    ],
  },
  {
    version: '0.216.1',
    date: '2026-12-02',
    title: 'Exact numbers, and sums in the fields',
    items: [
      'Pro workspace: with the Move tool, X, Y, W, H and the angle sit in the options bar, so you can type exact values without opening a panel.',
      'A 3×3 reference point picks which point X and Y measure: a corner, an edge middle or the centre. Resizing keeps that point in place, so the centre grows a shape evenly on every side.',
      'Number fields take sums: *2 doubles, 50% halves, 120+16 adds. This works in the Transform fields and in Pro’s Size and Opacity boxes.',
    ],
  },
  {
    version: '0.216.0',
    date: '2026-12-02',
    title: 'A Pro workspace, laid out like Krita',
    items: [
      'New Pro workspace: Colour, Brushes and Layers stay docked on the right, and the tools are on the left. Switch between Paint and Pro at the right of the status bar, or in View ▸ Workspace.',
      'In Pro, brush Size and Opacity are in the options bar. Drag across a box to set it, or click it to type an exact value.',
      'Each workspace remembers its own panel arrangement, and Reset panel layout resets only the one you are in.',
      'Pro needs a window at least 1024px wide. If the window gets narrower, the app switches to Paint and returns to Pro when there is room again.',
    ],
  },
  {
    version: '0.215.15',
    date: '2026-12-01',
    title: 'Smoother text, and undo that sticks',
    items: [
      'Changing a text’s size, font or style is instant. Each change used to stall for up to a second on a large drawing; moving text no longer pauses when you let go either.',
      'Undoing a text change now really undoes it. Before, the old look came back on screen but the change was still stored, so it reappeared on the next edit or after saving and reopening.',
      'Tapping existing text puts the caret where you tapped, instead of selecting all of it (where the first key typed replaced the whole text).',
      'The text editor’s ✓ Done button can no longer end up under the Text options panel.',
      'Convert to paint layer can be undone, for text and vector paths.',
      'Editing vector paths is faster, and undoing a path edit sticks too.',
      'The text box stands a little off the letters, so its handles no longer cover them.',
    ],
  },
  {
    version: '0.215.14',
    date: '2026-12-01',
    title: 'New drawing fits on one screen',
    items: [
      'The New drawing window uses two columns on a wide screen — size and colour depth on the left, paper and background on the right — so everything shows without scrolling, even on a 1280 × 720 laptop. On a narrow screen it stays one column.',
    ],
  },
  {
    version: '0.215.13',
    date: '2026-12-01',
    title: 'Faster painting over idle layers',
    items: [
      'Layers you have not touched for a while are stored compactly, and drawing them over a small area of the canvas copied each of them whole, every frame. Now only the part being redrawn is copied: on a test drawing a stroke frame costs about a third of what it did, and dragging a layer’s opacity while zoomed in about a sixth. Drawings with many layers gain the most.',
    ],
  },
  {
    version: '0.215.12',
    date: '2026-12-01',
    title: 'Bloom glows, and undo works in adjustments',
    items: [
      'Bloom now glows on a layer of highlights over transparency. Before, it only changed layers painted edge to edge, so on a highlights layer it seemed to do nothing.',
      'Ctrl/⌘+Z and the Undo button work while an adjustment is open: undo steps back your last change to the settings, and with none left it closes the panel and undoes as usual.',
      'Selecting another layer while an adjustment is open moves the preview to that layer, with the same settings. The first layer goes back exactly as it was.',
    ],
  },
  {
    version: '0.215.11',
    date: '2026-12-01',
    title: 'Big drawings open with far less memory',
    items: [
      'Opening a drawing no longer builds a full-size picture of every layer first. A 50-layer 4K drawing needed about 2.9 GB for that; now about 220 MB, with exactly the same pixels.',
    ],
  },
  {
    version: '0.215.10',
    date: '2026-12-01',
    title: 'No pause at the end of a stroke',
    items: [
      'Lifting the pen no longer freezes the canvas for a moment on big drawings. On a 4K 16-bit drawing a large stroke used to stall about 100 ms as it ended; now about 2 ms. Undo works exactly as before.',
    ],
  },
  {
    version: '0.215.9',
    date: '2026-12-01',
    title: 'Smooth painting with blur, sharpen and styled layers',
    items: [
      'Painting stays fast when a blur or sharpen adjustment layer, a layer style, a smart filter or a feathered mask is visible. Before, such a layer made the whole drawing redraw on every frame; now only the area your stroke can affect is redrawn, with the same picture.',
    ],
  },
  {
    version: '0.215.8',
    date: '2026-12-01',
    title: 'Feathered masks stay right after zooming in',
    items: [
      'Fixed: after an edit while zoomed in, a feathered layer mask could show a wrong soft edge on parts of the drawing panned into view, and an export made then could carry it. Your saved layers and masks were never changed.',
    ],
  },
  {
    version: '0.215.7',
    date: '2026-11-30',
    title: 'Large drawings open without a memory spike',
    items: [
      'Drawings now open with their layers already in compact form. A 50-layer 4K 16-bit drawing needs about 290 MB of graphics memory while opening instead of 3.2 GB, so it opens on laptops that could not hold it before.',
      'New: Settings ▸ Documents ▸ Compact layer storage (on). Turn it off to put every layer back to full size.',
    ],
  },
  {
    version: '0.215.6',
    date: '2026-11-30',
    title: 'Drawings with many layers use far less graphics memory',
    items: [
      'Layers you are not working on are now kept as compact tiles holding only their painted parts. A 50-layer 4K 16-bit drawing went from about 3 GB of graphics memory to about 320 MB, with the picture pixel-for-pixel the same.',
      'Painting on such a layer turns it back into a full layer while you work on it. Saved files are unchanged.',
    ],
  },
  {
    version: '0.215.5',
    date: '2026-11-30',
    title: 'Groundwork for drawings with many layers',
    items: [
      'Nothing changes on screen yet: this release adds the ability to keep layers as compact tiles, the first step towards drawings with 50 or more layers using far less graphics memory.',
    ],
  },
  {
    version: '0.215.4',
    date: '2026-11-30',
    title: 'Big drawings use about half the graphics memory',
    items: [
      'Working buffers that only some features need are now made when used and released when idle. A 4K 16-bit drawing with 5 layers went from about 1 GB of graphics memory to under 450 MB while idle, which helps most on laptops.',
    ],
  },
  {
    version: '0.215.3',
    date: '2026-11-30',
    title: 'Zoomed out, the canvas redraws at screen resolution',
    items: [
      'When a big drawing is zoomed out, changes are drawn at the resolution your screen can show instead of the full drawing size. On a 4K drawing at 25%, dragging a layer\'s opacity does about 13 times less graphics work. Saving, export and the eyedropper still use every pixel.',
      'Fixed: with a text layer visible and the view zoomed in, live wet paint and onion skins could show in the wrong place.',
    ],
  },
  {
    version: '0.215.2',
    date: '2026-11-30',
    title: 'Smooth panning and zooming on big drawings',
    items: [
      'Panning and zooming no longer redraw your drawing when the part on screen is already drawn. On a 4K 16-bit drawing at 400%, panning does about 60 times less graphics work.',
      'Changing a layer while zoomed in (opacity, visibility, undo) redraws only the part you can see.',
    ],
  },
  {
    version: '0.215.1',
    date: '2026-11-30',
    title: 'Smoother painting on big drawings',
    items: [
      'While you paint, HappyPaint now redraws only the part of the canvas your stroke touches, not the whole drawing. On a 4K 16-bit drawing that is about 45 times less graphics work per frame, so the brush keeps up with the pen.',
    ],
  },
  {
    version: '0.215.0',
    date: '2026-11-29',
    title: 'Licence activation works, and desktop updates install',
    items: [
      'Help ▸ Licence… now activates for real: enter the email and licence key (HP-XXXX-XXXX-XXXX-XXXX) from your purchase. It works in the browser and in the desktop app.',
      'Remove from this device frees the licence for another device.',
      'Desktop app: Install and restart on the update card works. It saves your drawing, downloads the update, checks it and reopens HappyPaint on the new version.',
    ],
  },
  {
    version: '0.214.0',
    date: '2026-11-29',
    title: 'The desktop app updates itself',
    items: [
      'Desktop app (Windows, macOS, Linux): when a new version is out, a card offers Install and restart. HappyPaint saves your drawing, installs the update and reopens. Nothing installs until you click.',
      'What\'s New ▸ Check for updates now works in the desktop app too.',
      'This is the first version that can update itself: from here on you will not need to download HappyPaint again by hand.',
    ],
  },
  {
    version: '0.213.2',
    date: '2026-11-29',
    title: 'HappyPaint opens even when storage fails',
    items: [
      'If HappyPaint cannot open its saved drawings, it now opens anyway and tells you autosave is off for this session. You can keep drawing, and use Save or Export to keep your work. Before, the app stopped at "Something went wrong".',
      'Linux AppImage: fixed "Unable to establish IDB database file" on computers that had run another HappyPaint desktop build. The AppImage now keeps its data in a folder of its own.',
    ],
  },
  {
    version: '0.213.1',
    date: '2026-11-29',
    title: 'Desktop apps on the way',
    items: [
      'HappyPaint desktop apps for Windows, macOS (Apple Silicon and Intel) and Linux are now built automatically for each release, and published on the project\'s GitHub releases page.',
    ],
  },
  {
    version: '0.213.0',
    date: '2026-11-27',
    title: 'Activate your licence',
    items: [
      'New: Help ▸ Licence… Enter the email you bought HappyPaint with and your licence key to activate it. The screen shows whether you are online or offline.',
      'Once activated, your licence keeps working offline. HappyPaint confirms it in the background whenever you are online.',
    ],
  },
  {
    version: '0.212.1',
    date: '2026-11-27',
    title: 'No more brush lag with a selection',
    items: [
      'Painting inside a selection is smooth again. While a selection was active, the whole drawing was redrawn every frame just to move the marching ants, so the brush fell behind the pen on large drawings with many layers.',
    ],
  },
  {
    version: '0.212.0',
    date: '2026-11-26',
    title: 'Set your pen pressure',
    items: [
      'New in Settings ▸ Brush: Pen pressure. If you have to press hard to get a full line, lower Full pressure at, or press Calibrate and draw a few strokes at your normal pressure.',
      'It works for every brush. Each brush’s own Pressure setting still applies on top.',
    ],
  },
  {
    version: '0.211.12',
    date: '2026-11-25',
    title: 'See your export before you save it',
    items: [
      'The Export dialog now shows a preview of the image at the top.',
      'The preview follows the format: PNG and PSD show transparency on a checkerboard, JPEG and PPM show the white they flatten onto, and TIFF shows the colours your press will print.',
    ],
  },
  {
    version: '0.211.11',
    date: '2026-11-23',
    title: 'Gradient stops and groups behave',
    items: [
      'Select a gradient stop and pick a colour: the stop changes. An F stop recolours the foreground, a B stop the background, a Colour stop just itself.',
      'Grouping layers no longer changes their colours. New groups are Pass Through, so Color Dodge and other blend modes keep working on the painting below.',
    ],
  },
  {
    version: '0.211.10',
    date: '2026-11-23',
    title: 'Desktop upgrades load the new version',
    items: [
      'Installing a desktop update now replaces the cached app shell too, without removing your saved drawings.',
    ],
  },
  {
    version: '0.211.9',
    date: '2026-11-22',
    title: 'Dock a panel group in one go',
    items: [
      'Drag a floating panel group to the left or right edge and all its panels dock there together, with the same tab showing.',
      'Drag a dock’s tab strip by its empty space, or press Float, and its panels come back out as one floating group.',
    ],
  },
  {
    version: '0.211.8',
    date: '2026-11-22',
    title: 'Slow strokes stay unbroken',
    items: [
      'Drawing slowly, especially zoomed in, now gives a continuous line. Before, it could lag and break into dashes, or leave only a dot.',
      'If you turned on Rejoin broken pen strokes because slow lines came out dashed, you can probably turn it off again: that was this bug.',
    ],
  },
  {
    version: '0.211.7',
    date: '2026-11-19',
    title: 'Close marks stay separate',
    items: [
      'Lifting the pen and touching down again nearby no longer joins the two marks into one stroke. Hatching and small details when zoomed in now come out as the separate strokes you drew, each with its own undo.',
      'If your pen breaks one slow line into dashes, turn on Settings ▸ Brush ▸ Rejoin broken pen strokes. It was always on before; it is now off unless you ask for it.',
    ],
  },
  {
    version: '0.211.6',
    date: '2026-11-19',
    title: 'Shift responds at once on shapes',
    items: [
      'While dragging a QuickShape or a shape handle, pressing or releasing Shift now takes effect straight away, even if your pen or mouse is standing still. Before, nothing happened until the next move.',
    ],
  },
  {
    version: '0.211.5',
    date: '2026-11-18',
    title: 'QuickShape: keep dragging after the snap',
    items: [
      'Draw a line, hold until it straightens, then keep dragging without lifting: the end follows your pen, so you can extend or re-aim it in one gesture.',
      'The same works for circles, rectangles and polygons: after the snap, pull away to resize or swing around to turn the shape about its centre.',
      'Shift (or a second finger) locks the line to 45° and the turn to 15° steps. Shift now also locks a line to 45° when you drag one of its end handles.',
    ],
  },
  {
    version: '0.211.4',
    date: '2026-11-18',
    title: 'Safer .happypaint files',
    items: [
      'Saved .happypaint files now carry checksums. If a file gets damaged in storage or transfer, happypaint opens what is intact, blanks only the broken part and tells you, instead of showing silently wrong pixels.',
      'Files saved now still open in earlier versions of happypaint.',
    ],
  },
  {
    version: '0.211.3',
    date: '2026-11-18',
    title: 'Behind the scenes',
    items: [
      'Maintenance only: a steadier test suite and refreshed developer docs. Nothing changes in how you paint.',
    ],
  },
  {
    version: '0.211.2',
    date: '2026-11-18',
    title: 'Stroke Path with wet brushes',
    items: [
      'Stroke Path and the Pen’s Pixels mode now paint watercolour, oils and the live wet brushes wet, the way your pen does.',
    ],
  },
  {
    version: '0.211.1',
    date: '2026-11-18',
    title: 'Script with any brush',
    items: [
      'The scripting API now paints with watercolour, oils, blenders and the live wet brushes, exactly as your pen does.',
      'A scripted live wash spreads and settles like a hand-painted one, and undo dries it first.',
    ],
  },
  {
    version: '0.211.0',
    date: '2026-11-18',
    title: 'Paint from JavaScript',
    items: [
      'Add ?api=1 to the address and window.happypaint lets you paint from the browser console or a script.',
      'Strokes with pressure, fills, layers, undo and PNG export, all through your real brushes.',
      'Scripted edits undo and autosave like anything you draw by hand. See Scripting API in the manual.',
    ],
  },
  {
    version: '0.210.0',
    date: '2026-11-14',
    title: 'Dock the Text panel',
    items: [
      'Drag the Text panel to the left or right edge to dock it, or group it with other panels.',
      'Once docked it stays open while you switch tools, so font and size are always one click away.',
      'Show or hide it any time from View ▸ Text.',
    ],
  },
  {
    version: '0.209.1',
    date: '2026-11-14',
    title: 'Balloons and text backgrounds that stick',
    items: [
      'Speech balloons and the text background colour now apply every time, including on a selected text object, and None removes the background.',
      'Picking a background colour replaces a balloon, and picking a balloon replaces the background, so one never hides the other.',
      'Type exact Line and Spacing values in the Text panel, beside the sliders.',
    ],
  },
  {
    version: '0.209.0',
    date: '2026-11-12',
    title: 'Exact transforms, real feather, smooth curves',
    items: [
      'Type exact X, Y, width, height and angle in the new Transform section of View ▸ Transform & align — with a link to keep the aspect ratio.',
      'Feather now softens fills too, not just brush strokes, and uses Photoshop’s scale: type up to 1000 px.',
      'Ellipse, Lasso and Polygon selections have an Anti-alias option (on by default), so a filled circle gets a smooth edge instead of stair steps.',
    ],
  },
  {
    version: '0.208.4',
    date: '2026-11-12',
    title: 'Steadier release checks',
    items: [
      'Behind the scenes: an impasto test that failed at random now gives the same answer every run, so release checks catch real problems instead of noise.',
    ],
  },
  {
    version: '0.208.3',
    date: '2026-11-12',
    title: 'Merge any selected layers',
    items: [
      'Select layers that aren’t next to each other — say Layer 1 and Layer 3 — and Merge combines them, leaving the layers in between untouched.',
      'Alt-click to pick a colour no longer leaves the brush stuck picking colours after you let go of Alt.',
    ],
  },
  {
    version: '0.208.2',
    date: '2026-11-12',
    title: 'Accurate stored size',
    items: [
      'Document Properties now shows how much space a drawing really takes in storage — every layer, mask and relief, not just the thumbnail.',
      'Closing a drawing while Liquify is open no longer leaves its snapshot taking up graphics memory.',
      'The desktop app now runs under a strict content security policy.',
    ],
  },
  {
    version: '0.208.1',
    date: '2026-11-12',
    title: 'Know what a canvas costs',
    items: [
      'New drawing and Document Properties now show how much graphics memory a canvas needs, and roughly how many layers fit on your device — very large sizes are flagged before you start.',
      'If your graphics card runs out of room for another layer or mask, nothing breaks: the layer isn’t added and a notice explains what to do.',
    ],
  },
  {
    version: '0.208.0',
    date: '2026-11-12',
    title: 'Lighter saves, safer recovery',
    items: [
      'Impasto relief now saves only where you painted, instead of re-reading the whole canvas after every stroke — big impasto drawings stay smoother while they save.',
      'Opening a large drawing decodes its pieces a few at a time, using far less memory at once.',
      'If the graphics reset just after you resized the canvas, your drawing now comes back from its last save instead of staying blank until reopened.',
    ],
  },
  {
    version: '0.207.0',
    date: '2026-11-12',
    title: 'Float drawings keep every value',
    items: [
      '16- and 32-bit drawings now save exactly what you painted — smooth gradients stay smooth and colours brighter than white come back after reopening. Before, saving rounded them to 8 bits.',
      'Works for autosave and .happypaint files alike. Float drawings take more room to save: about 2× (16-bit) or 5× (32-bit) an 8-bit drawing.',
    ],
  },
  {
    version: '0.206.0',
    date: '2026-11-12',
    title: 'One drawing, one tab',
    items: [
      'A drawing open in one browser tab no longer opens a second editor in another — that tab offers Edit here instead (your latest strokes come along), Open a copy here, or Back to gallery.',
      'If the other tab is asleep and doesn’t answer, you can take the drawing over.',
      'Two tabs can no longer save over each other: if one ever finds the drawing was saved elsewhere meanwhile, its version is kept in the gallery as a conflict copy.',
    ],
  },
  {
    version: '0.205.3',
    date: '2026-11-12',
    title: 'Every way out saves first',
    items: [
      'Going back to the gallery, closing the last tab or pressing Back now saves your drawing before it leaves — and if the save fails, the drawing stays open instead of losing the changes.',
      'An app update waits until you lift the pen and your drawing is saved before it reloads.',
      'Closing the browser tab with unsaved changes now asks first in every auto-save mode.',
      'Saving when you switch away from the app (or hide the tab) finishes in a moment instead of crawling.',
      'Watching or exporting a timelapse gives your drawing back complete, including anything moved past the canvas edge.',
      'The command palette follows its shortcut in Settings, stays out of the way while you type, and works better with the keyboard and screen readers.',
      'Moving a hidden group no longer moves its invisible layers.',
      'A damaged file now says so when you open it, instead of hanging.',
    ],
  },
  {
    version: '0.205.2',
    date: '2026-11-12',
    title: 'Safer saving',
    items: [
      'Deleting or moving a layer while the drawing saves can no longer leave a layer out of the saved copy.',
      'If part of a layer can’t be read when a drawing opens, the layer still opens (with that part blank) instead of disappearing — and the drawing as it was stored is kept in the gallery as “(original)”.',
      'After a graphics reset that couldn’t restore the drawing, you can leave it again, and saving a file refuses instead of writing a blank one.',
      'Autosave waits while a timelapse replay or video export is running.',
    ],
  },
  {
    version: '0.205.1',
    date: '2026-11-09',
    title: 'A tidier brush library, and two fixes',
    items: [
      'Recent brushes: the last eight brushes you picked sit at the top of the library. The eraser keeps its own list.',
      'Fold any section of the brush library (Recent, your groups, a category, My brushes) by tapping its name. It stays folded next time.',
      'Export, Save current, Capture brush and Import are now at the top of the library, so you no longer scroll past every brush to reach them.',
      'A drawing reopens on the layer you were working on, instead of always the top layer.',
      'The Move tool moves a group: tap it (or make one with Group), press V and drag.',
    ],
  },
  {
    version: '0.205.0',
    date: '2026-11-06',
    title: 'Saving never interrupts your drawing',
    items: [
      'Keep drawing while your work saves. Saving used to freeze the app for a moment after every pause, and for several seconds on big drawings; now it only saves what you changed, a little at a time.',
      'Choose when it saves: Settings ▸ Documents ▸ Auto-save. When you pause (as before), every 2, 5, 10 or 15 minutes, or Manual with Ctrl/Cmd+S. Leaving a drawing always saves it.',
      'Ctrl/Cmd+S now saves to the browser as well as to your .happypaint file.',
    ],
  },
  {
    version: '0.204.19',
    date: '2026-11-06',
    title: 'No more stray lines between quick strokes',
    items: [
      'Lift your pen, move to a new spot and touch down again as quickly as you like: the new stroke starts where you touch. Before, a quick hop could leave a thin line joining it to the end of your last stroke.',
    ],
  },
  {
    version: '0.204.18',
    date: '2026-11-06',
    title: 'Brushes panel keeps its title bar',
    items: [
      'Scroll as far down the Brushes panel as you like: the title bar stays at the top, so you can still drag the panel to a new spot or close it.',
      'The pinned tops of the Brushes and Brush settings panels now sit flush, with no brushes peeking out above them.',
    ],
  },
  {
    version: '0.204.17',
    date: '2026-11-03',
    title: 'Drawing stays fast when you zoom in',
    items: [
      'Every brush keeps up when you zoom in to ink small details like eyes. Past 125% zoom the canvas was doing up to nine times the drawing work each frame, even with nothing on it that needed it. That work now only happens when the document has text.',
      'Studio Pen and Millipen feel the same at every zoom. Their stabilizer trailed the pen by a fixed distance on the canvas, so zoomed in it trailed by hundreds of pixels on screen and swallowed short strokes. It now trails by the same amount on screen at any zoom.',
    ],
  },
  {
    version: '0.204.16',
    date: '2026-11-03',
    title: 'Housekeeping',
    items: [
      'Behind-the-scenes tidy-up: stray backup files removed from the published source, and the release notes for 0.204.10 (QuickShape) and 0.204.11 (Command palette) put back under the versions they shipped as. Nothing changes in the app.',
    ],
  },
  {
    version: '0.204.15',
    date: '2026-11-03',
    title: 'Inking brushes keep up with your pen',
    items: [
      'Brushes with a tapered end (Comic Inker, G-Pen and the other inkers) now draw right up to the pen tip while you draw. Before, the last stretch of the line only appeared when you lifted, so the ink seemed to lag behind. The taper now shows as you go, and lifting leaves exactly what you see.',
    ],
  },
  {
    version: '0.204.14',
    date: '2026-11-03',
    title: 'Shift+click for straight lines',
    items: [
      'Brush and Eraser: Shift+click draws a straight line from where your last stroke ended, as in Photoshop. Shift+click again to chain lines; keep the button down and drag to aim the end. One undo per line.',
    ],
  },
  {
    version: '0.204.13',
    date: '2026-11-03',
    title: 'Pen: cut a curve’s handle, as in Photoshop',
    items: [
      'Pen tool: click (or Alt+click) the point you just placed to cut its outgoing handle, so the next segment starts fresh instead of carrying the curve on. Drag from that point to aim a new handle on its own, or hold Alt mid-drag to move only the outgoing handle.',
    ],
  },
  {
    version: '0.204.12',
    date: '2026-11-03',
    title: 'Tablet zoom buttons zoom the canvas',
    items: [
      'Zoom buttons and rings on drawing tablets (XP-Pen, Wacom, Huion) now zoom the canvas instead of blowing up the whole app. Ctrl+= / Ctrl+− / Ctrl+0 zoom in, out and fit, and Ctrl+scroll zooms the canvas wherever the pointer is.',
    ],
  },
  {
    version: '0.204.11',
    date: '2026-10-26',
    title: 'Command palette: quick-access search for all tools and commands',
    items: [
      'Press Ctrl+K (or Cmd+K on Mac) to search and trigger any tool, menu action, adjustment filter, layer operation or view command instantly.',
      'Type to filter tools and commands, navigate with the up/down arrow keys, and press Enter to select.',
      'Also reachable from Edit \u25b8 Command palette\u2026 and customizable in Settings \u25b8 Keyboard shortcuts.',
    ],
  },
  {
    version: '0.204.10',
    date: '2026-10-25',
    title: 'QuickShape waits for your hand',
    items: [
      'QuickShape now snaps only when your pen or mouse has really been still, so a slow moment on a busy computer can’t turn a stroke into a line partway through.',
    ],
  },
  {
    version: '0.204.9',
    date: '2026-10-21',
    title: 'Safer saving, and no more double Brush panels',
    items: [
      'Docking Brushes or Brush settings out of a panel group no longer opens a second copy of the panel.',
      'If a drawing can’t be saved when you switch away, it now stays open with your changes, and saves again as soon as it can.',
      'Masks on adjustment and fill layers are kept when you reopen a drawing.',
      'After the graphics reset, a resized drawing comes back at its new size. Undoing a deleted or merged impasto layer brings its relief back.',
      'Pen tip dips while tracing slowly join the stroke again instead of splitting it, and a cancelled finger no longer triggers two-finger undo.',
    ],
  },
  {
    version: '0.204.8',
    date: '2026-10-20',
    title: 'Blend-mode preview, a leafier Mixer, pen scrolling',
    items: [
      'Point at a blend mode in the Layers panel to see it on your artwork before you choose. Click to apply; move off the list to put it back.',
      'The Mixer now keeps your brush\u2019s scatter, size variation and tip angle, so blending with a leaf or flower brush mixes as leaves, not one smooth smear.',
      'The brush preview stays at the top of Brush settings while you scroll, so you can see every change.',
      'Scroll panels with your pen: drag up or down anywhere in the list, and drifting sideways no longer stops it.',
      'Fixed: impasto strokes you undid could come back, embossed, under new paint. Fixed: the drawing vanished while erasing zoomed in.',
    ],
  },
  {
    version: '0.204.7',
    date: '2026-10-17',
    title: 'Mix 2 to 6 colours; type exact brush sizes',
    items: [
      'The Mix colour grid blends 2 to 6 colours, not just four corners: set Colours to choose. Two makes a simple ramp; five and six add colours to the middle of the edges.',
      'Type an exact brush size or opacity: tap the icon at the end of a side slider (the dots for Size, the circles for Opacity) and enter the number. The Brush settings panel now takes a typed opacity too.',
      'Dragging a panel out of a docked or stacked group with a pen no longer leaves a stroke on the canvas along the way.',
      'A Photo Filter layer in a Photoshop file now tints with its real colour. Filters from current Photoshop did nothing before, and some older ones went dark.',
    ],
  },
  {
    version: '0.204.6',
    date: '2026-10-15',
    title: 'Free for personal use',
    items: [
      'HappyPaint stays free for personal use: painting for yourself, learning and teaching. Using it for paid, commercial work will take a commercial licence for a small fee (write to support@algorisys.com).',
      'HappyPaint\u2019s source code is now licensed under the PolyForm Noncommercial License 1.0.0 (it was AGPL-3.0).',
    ],
  },
  {
    version: '0.204.5',
    date: '2026-10-15',
    title: 'Small fixes',
    items: ['The colour swatches\u2019 outline is no longer cut off on the left.'],
  },
  {
    version: '0.204.4',
    date: '2026-10-15',
    title: 'Square colour swatches',
    items: ['The foreground and background colours are now overlapping rounded squares, which makes the pair easier to read at a glance.'],
  },
  {
    version: '0.204.3',
    date: '2026-10-15',
    title: 'A tidier top bar',
    items: [
      'The menus now sit right after the logo, and the drawing\u2019s name is centred, like a title bar. Click the name to rename the drawing.',
      'Brushes, Brush settings, Guides and Layers have moved to the top row, with their names written out when the window is wide enough.',
      'Stabilizer and Pressure are labelled: Pressure is a Size | Opacity switch instead of two pen icons. Zoom is now a menu at the end of the second row.',
      'Desktop app on Linux and Windows: the top row is now the window\u2019s title bar, with minimise, maximise and close at its right end, so the canvas gets more room.',
    ],
  },
  {
    version: '0.204.2',
    date: '2026-10-15',
    title: 'Save and Save As',
    items: [
      'File ▸ Save As… (Ctrl/⌘+Shift+S) lets you put your .happypaint file in any folder, under any name. After that, File ▸ Save (Ctrl/⌘+S) writes back to the same file without asking.',
      'The desktop app now opens your system\u2019s own Save dialog, for drawings, books and PSD exports, instead of dropping the file in Downloads.',
    ],
  },
  {
    version: '0.204.1',
    date: '2026-10-14',
    title: 'Align works on one tap',
    items: [
      'The Align panel now works on the layer you tapped: pick a layer, choose Align to: Canvas, and centre it or push it to an edge. On a touch screen, swipe rows right to align several at once.',
      'The Size and Opacity side sliders are easy to tell apart: each has its own small icon, and hovering shows its name.',
    ],
  },
  {
    version: '0.204.0',
    date: '2026-10-13',
    title: 'Put the sliders anywhere',
    items: [
      'The Size & Opacity sliders now go where you want them: left or right edge, across the top or bottom, floating anywhere over the canvas, or inside the tool panel so they move with your tools.',
      'Pull the grip away from an edge and the sliders come loose and float. Double-click a floating strip’s grip to turn it horizontal or vertical.',
      'Choose a placement from View ▸ Sliders or Settings. It is remembered.',
    ],
  },
  {
    version: '0.203.0',
    date: '2026-10-13',
    title: 'Intermediate colours',
    items: [
      'New Mix tab in the colour picker: set four corner colours and get a grid of every blend between them, like Clip Studio Paint’s Intermediate Color palette. Tap a cell to paint with it.',
      'Choose the grid size up to 15 × 15. One row gives a clean two-colour ramp, handy for stepping from shadow to highlight.',
      'Perceptual mixing keeps the steps even and the blends clean; switch to RGB for Clip Studio’s look. + saves the whole grid as a palette.',
    ],
  },
  {
    version: '0.202.3',
    date: '2026-10-13',
    title: 'Tooltips that show',
    items: [
      'Hover any tool, brush button or header control to see its name and shortcut. Most of these tooltips were being cut off by their panels and never appeared.',
      'Tooltips now stay on screen: beside the tool rail on whichever side it is docked, and above or below a control when there is no room.',
    ],
  },
  {
    version: '0.202.2',
    date: '2026-10-11',
    title: 'Knockout',
    items: [
      'Knockout (Properties panel): punch a layer’s shape through the layers under it — Shallow to below its group, Deep to the Background. Lower the Fill to see the hole.',
      'Photoshop files open with their knockout setting live, and save it back.',
    ],
  },
  {
    version: '0.202.1',
    date: '2026-10-11',
    title: 'Vector masks',
    items: [
      'The Pen’s Create Vector Mask now makes a real vector mask: paths that hide outside them, crisp at any zoom and after any move or scale.',
      'Properties ▸ Vector mask: Apply, Invert, Delete — each one undo step. A pixel mask and a vector mask can share a layer.',
      'Photoshop files open with their vector masks live, and save them back.',
    ],
  },
  {
    version: '0.202.0',
    date: '2026-10-10',
    title: 'Blend If, and mask Density & Feather',
    items: [
      'Blend If (Properties panel): show a layer only where its own tones — or the tones under it — fall in range, with soft fades by splitting a slider.',
      'Mask Density and Feather: weaken a mask or soften its edges without touching it.',
      'Photoshop files keep all three, both ways.',
      'Merge Down now keeps a layer’s mask (it used to reveal what the mask hid).',
    ],
  },
  {
    version: '0.201.7',
    date: '2026-10-10',
    title: 'Brush library: All brushes first',
    items: ['In the brush library, “All brushes” now comes before the tool’s own list (Erasers) — the eraser’s list is still what opens.'],
  },
  {
    version: '0.201.6',
    date: '2026-10-10',
    title: 'Color Lookup (LUTs)',
    items: [
      'Adjust ▸ Color ▸ Color Lookup: load a .cube or .3dl colour table — a film look or a grade from your editor — as an adjustment or adjustment layer.',
      'Photoshop’s Color Lookup layers now open live with their table, and save back as Color Lookup layers.',
    ],
  },
  {
    version: '0.201.5',
    date: '2026-10-10',
    title: 'Photoshop’s Selective Color',
    items: [
      'Adjust ▸ Color ▸ Selective Color: pick a colour range (reds … neutrals, blacks) and add or remove cyan, magenta, yellow and black in it — Relative or Absolute.',
      'Opens live from Photoshop files and saves back as a live adjustment layer. Our sampled-colour Selective Color+ stays alongside it.',
    ],
  },
  {
    version: '0.201.4',
    date: '2026-10-10',
    title: 'Brushes and Layers buttons are back',
    items: [
      'Brushes (the library) and Layers have buttons again, at the right of the tool options bar beside Brush settings and Guides — as in Procreate.',
      'Esc in the brush library’s search clears it, and a second Esc closes the library.',
    ],
  },
  {
    version: '0.201.3',
    date: '2026-10-10',
    title: 'Black & White and Color Balance, the Photoshop way',
    items: [
      'Black & White: set how light each of six colours turns, plus a tint.',
      'Color Balance: shadows, midtones and highlights each get their own sliders, with Preserve luminosity.',
      'Both open live from Photoshop files and save back as live adjustment layers.',
      'The size / opacity side sliders shrink to fit a short window instead of sliding under the top bar, and the colour picker opens fully in view.',
    ],
  },
  {
    version: '0.201.2',
    date: '2026-10-10',
    title: 'Four more Photoshop adjustments',
    items: [
      'New in Adjust ▸ Color, and as adjustment layers: Exposure, Vibrance, Photo Filter and Channel Mixer.',
      'They open live from Photoshop files and save back as live adjustment layers.',
      'Brush settings and Guides moved to the right end of the tool options bar — and their panels open fully in view again.',
    ],
  },
  {
    version: '0.201.1',
    date: '2026-10-10',
    title: 'Big Photoshop files open faster',
    items: [
      'A large PSD opens in a fraction of the time: a 5000 × 3333, 20-layer file now opens again in about 4 seconds, and imports and opens in about 20.',
    ],
  },
  {
    version: '0.201.0',
    date: '2026-10-10',
    title: 'Work on your Photoshop files',
    items: [
      'Open any Photoshop file — .psd or the large .psb — in RGB, CMYK, Lab or Grayscale, at 8, 16 or 32 bits.',
      'Nothing in the file is lost: layers you don’t paint on go back to Photoshop exactly as they came, text, smart objects and shapes included.',
      'Open a PSD and export it without changes, and you get the very same file back.',
      'Paint on a CMYK or 16-bit file and the painted layer is written back in the file’s own colour mode and depth.',
    ],
  },
  {
    version: '0.200.1',
    date: '2026-10-10',
    title: 'Better Photoshop files',
    items: [
      '16-bit and 32-bit PSD files open with their real colours (they came in washed out to white).',
      'Every Photoshop blend mode: Dissolve, Darker and Lighter Color, Vivid, Linear and Pin Light, Hard Mix and Subtract join the list.',
      'Groups can be Pass Through, as in Photoshop, so PSD groups keep their look.',
      'PSD files keep layer locks, colour labels, collapsed groups, resolution and guides, both when opening and when exporting.',
      'A PSD saved without layers opens as an image instead of an empty canvas.',
    ],
  },
  {
    version: '0.200.0',
    date: '2026-10-10',
    title: 'Menu bar, tool options bar and side sliders',
    items: [
      'A menu bar across the top: File, Edit, View, Image, Layer, Select, Adjust and Help, each item with its shortcut beside it.',
      'Things that only had a shortcut now have a menu: select all, invert, copy to a new layer, merge visible, zoom and rotate the canvas, and more.',
      'The top bar is two steady rows, menus above and your tool’s settings below, and no longer jumps around when you switch tools.',
      'Every tool’s settings (selection modes, fill tolerance, transform buttons, shape kinds, pen modes…) moved from the tool dock to that second row, Photoshop-style, so the dock is just tools and stops growing.',
      'Procreate-style side sliders beside the canvas: brush size, an eyedropper square that picks one colour and goes back to your tool, opacity, undo and redo. Size follows a curve, so small sizes are easy to dial in. Move it up or down by its grip, or to the right for left-handed painting (View menu).',
      'The tool dock starts docked to the left edge; drag it away to float it.',
      'A red ● REC chip shows while you record; click it to stop.',
      'On a narrow screen every menu is under one ☰ button, the same menus as on a wide one.',
    ],
  },
  {
    version: '0.199.13',
    date: '2026-10-10',
    title: 'Faster opening, readable book settings',
    items: [
      'A drawing with many layers loads two layers at a time when you open it, instead of one after another.',
      'The book settings menu is readable in the dark theme.',
    ],
  },
  {
    version: '0.199.12',
    date: '2026-10-10',
    title: 'Snappier strokes and smudges',
    items: [
      'Smudge and Mixer strokes start without a pause on big drawings.',
      'The frame after you finish a stroke, a smudge or drying paint draws faster on drawings with many layers.',
    ],
  },
  {
    version: '0.199.11',
    date: '2026-10-10',
    title: 'Fewer pauses on big drawings',
    items: [
      'Starting a Live watercolour or oil stroke on a big drawing no longer pauses first.',
      'Adding a layer, finishing a stroke and drying paint pause less: the Layers panel updates its thumbnails in the background now.',
    ],
  },
  {
    version: '0.199.10',
    date: '2026-10-10',
    title: 'Live watercolour stays smooth while it dries',
    items: [
      'Live watercolour and oils no longer slow down the longer paint stays wet: a stroke on a big drawing now dries at a smooth 60 frames a second, where it dropped to about 11.',
      'Pressing Dry is quicker after small strokes, too.',
    ],
  },
  {
    version: '0.199.9',
    date: '2026-10-10',
    title: 'Smooth painting on drawings with many layers',
    items: [
      'Painting stays smooth however many layers a drawing has: on a 30-layer drawing a stroke now runs at 60 frames a second, where it ran at about 9.',
      'Live watercolour and oils on big drawings are faster too.',
    ],
  },
  {
    version: '0.199.8',
    date: '2026-10-10',
    title: 'Big drawings open without restarting',
    items: [
      'Opening a large drawing no longer reloads the page partway through. A safety check took any open over 12 seconds for a stuck one and started it again; a 50-layer drawing took 43 seconds instead of 20.',
      'Large drawings also open about 2 seconds sooner.',
    ],
  },
  {
    version: '0.199.7',
    date: '2026-10-10',
    title: 'Layer styles without the wait',
    items: [
      'Drawings with layer styles open quickly, and turning on your first style no longer freezes the app for several seconds on some computers.',
      'Styles look exactly as before.',
    ],
  },
  {
    version: '0.199.6',
    date: '2026-10-10',
    title: 'No more browser pop-ups',
    items: [
      'Deleting a palette and saving a selection now use HappyPaint’s own boxes, like Rename and Delete in the gallery. The browser’s pop-ups could be switched off, and then these did nothing.',
    ],
  },
  {
    version: '0.199.5',
    date: '2026-10-10',
    title: 'Drawings open in a blink',
    items: [
      'Opening or creating a drawing is much faster: under half a second where it took up to 13 seconds on some computers.',
      'Drawings with layer styles still take a few seconds on those computers the first time the styles draw.',
    ],
  },
  {
    version: '0.199.4',
    date: '2026-10-10',
    title: 'What’s new is up to date',
    items: [
      'This list now always includes the version you are running. 0.199.3 had shipped without its entry.',
    ],
  },
  {
    version: '0.199.3',
    date: '2026-10-10',
    title: 'Rename and Delete that always answer',
    items: [
      'Renaming or deleting a drawing in the gallery now opens HappyPaint’s own box. The browser’s pop-ups could be switched off, and then the buttons did nothing.',
      'Delete starts on Cancel, so a stray Enter can’t delete a drawing.',
      'New Manual button in the Help dialog (?) opens the full manual in a new tab, next to your drawing.',
    ],
  },
  {
    version: '0.199.2',
    date: '2026-10-09',
    title: 'Wet-on-Wet Live feathers again',
    items: [
      'Wet-on-Wet Live strokes wet the paper around themselves, so their colour feathers out softly instead of stopping at a crisp edge.',
      'New Halo slider for every Live brush (brush panel → Fluid): how far the water reaches past the colour.',
    ],
  },
  {
    version: '0.199.1',
    date: '2026-10-09',
    title: 'One watercolour for every drawing',
    items: [
      'Every drawing now paints with the new watercolour behaviour, including ones made before 0.199.',
    ],
  },
  {
    version: '0.199.0',
    date: '2026-10-09',
    title: 'Watercolour that behaves like paper',
    items: [
      'Live watercolour now acts like real paper: on dry paper a stroke stays where you put it and dries with a crisp edge, and on wet paper colour flows and blooms softly.',
      'Tip the canvas and a very wet stroke still runs downhill.',
    ],
  },
  {
    version: '0.198.2',
    date: '2026-10-08',
    title: 'Papers with character',
    items: [
      'The handmade and recycled papers now look the part: Khadi shows its cotton fibres and dark inclusions, Washi its long silky fibres, Kraft its streaks and flecks, and most sheets a gentle cloudy tone.',
    ],
  },
  {
    version: '0.198.1',
    date: '2026-10-08',
    title: 'Wet-in-wet with a water wash',
    items: [
      'Wash → Water only: wet an area with clear water, then paint into it with a Live watercolour brush. The colour blooms out softly across the wet area and stops at its edge.',
      'Colour washes now flow more naturally inside their area while they dry.',
    ],
  },
  {
    version: '0.198.0',
    date: '2026-10-08',
    title: 'Wash fill',
    items: [
      'Fill tool → Wash: tap an area and a live watercolour wash spreads out from where you tapped, flows around anything in the way, then blooms, granulates into the paper and dries.',
      'The wash stays inside your line art, while it is wet and after it dries. Tap an empty layer above the lines: it finds the area in everything you can see.',
      'Water, Pigment, Graded (fades out across the area), Soft edge and Speed shape it.',
    ],
  },
  {
    version: '0.197.0',
    date: '2026-10-08',
    title: 'Ten real papers',
    items: [
      'Pick your paper from swatches: Cold Press, Hot Press, Rough, Khadi, Washi, Laid, Canvas, Toned Sand, Kraft and Student, plus Smooth and Linen. Each swatch shows how a wash sits in its tooth.',
      'Papers are sized in millimetres, so a sheet looks the same at any resolution, and each one changes how pencil bites and how watercolour granulates.',
      'Picking a paper sets the Background to its colour (Kraft is brown, Toned Sand is tan). Document properties can apply it to an existing drawing.',
      'Fixed: in 16-bit drawings a coloured Background came out lighter than the colour you picked, and layer thumbnails looked darker than the canvas.',
    ],
  },
  {
    version: '0.196.8',
    date: '2026-10-08',
    title: 'Photoshop style libraries',
    items: [
      'Import your Photoshop styles: Layer Style ▸ Styles ▸ Import Photoshop styles (.asl) adds every style in the library to yours.',
      'Effects can now use Color, Hue, Saturation and Luminosity, so a Color Overlay can recolour art and keep its shading.',
    ],
  },
  {
    version: '0.196.7',
    date: '2026-10-08',
    title: 'Saved layer styles',
    items: [
      'Layer Style has a Styles page: apply Sticker, Ink Outline, Soft Shadow, Neon, Embossed or Gold in one click.',
      'Save any style you make with New Style and reuse it in every drawing.',
    ],
  },
  {
    version: '0.196.6',
    date: '2026-10-08',
    title: 'Two strokes, and Global Light',
    items: [
      'Press + beside Stroke, Drop Shadow, Inner Shadow or an Overlay to add another: a white stroke inside a dark one, or two shadows at once.',
      'Use Global Light ties shadows and bevels to one light: turn one and every linked effect in the drawing turns with it.',
    ],
  },
  {
    version: '0.196.5',
    date: '2026-10-08',
    title: 'Layer styles in Photoshop files',
    items: [
      'Exporting to PSD keeps your layer styles as live Photoshop effects you can edit there.',
      'Opening a PSD brings its layer effects in as editable styles: strokes, shadows, glows, bevels, satin and overlays.',
    ],
  },
  {
    version: '0.196.4',
    date: '2026-10-08',
    title: 'Layer styles on groups',
    items: [
      'Give a whole group one outline or shadow: Blending options now works on groups, styling everything inside as one picture.',
      'Inherit-alpha layers can have layer styles too.',
    ],
  },
  {
    version: '0.196.3',
    date: '2026-10-08',
    title: 'Blend modes for layer effects',
    items: [
      'Each layer effect now has its own blend mode: a Multiply shadow darkens a coloured background, a Screen glow brightens it.',
      'New shadows start on Multiply and glows on Screen, as in Photoshop. Effects you made earlier keep their look.',
    ],
  },
  {
    version: '0.196.2',
    date: '2026-10-08',
    title: 'Satin and Pattern Overlay',
    items: [
      'Satin adds a silky sheen inside a shape; shape its bands with the same Contour curves as Bevel & Emboss.',
      'Pattern Overlay fills a layer with dots, brick, weave and more, in two colours of your choice.',
      'Blending Options now has every effect from Photoshop’s Layer Style list.',
    ],
  },
  {
    version: '0.196.1',
    date: '2026-10-08',
    title: 'Bevel & Emboss',
    items: [
      'Bevel & Emboss is now a layer style: Inner and Outer Bevel, Emboss and Pillow Emboss, with your own light angle, highlight and shadow.',
      'Shape the slope with a Contour (Ring, Cone, Gaussian…) and press a pattern into it with Texture.',
      'It replaces the Bevel slider under the Layers panel; Layer ⋯ ▸ Remove relief clears a bevel made the old way.',
    ],
  },
  {
    version: '0.196.0',
    date: '2026-10-08',
    title: 'Layer styles',
    items: [
      'Blending Options for any layer (Layer ⋯ ▸ Blending options…): Stroke, Drop and Inner Shadow, Outer and Inner Glow, Color and Gradient Overlay, and Fill opacity.',
      'The effects follow your art: paint, erase or move the layer and its outline and shadow move with it. Change or remove them any time, or click the fx badge to reopen them.',
      'Copy a layer style and paste it onto other layers to give a whole sheet the same outline.',
    ],
  },
  {
    version: '0.195.4',
    date: '2026-10-08',
    title: 'Brush angle at hand',
    items: [
      'Angle now sits in the top strip next to Size and Opacity: drag the little dial to turn the brush tip (Shift snaps to 15°, double-click resets), or type a number.',
      'Shift+[ and Shift+] turn the tip 15° at a time while you paint, with the turned nib shown on the canvas.',
    ],
  },
  {
    version: '0.195.3',
    date: '2026-10-08',
    title: 'Live watercolor takes the brush tip',
    items: [
      'Live watercolor brushes now paint with their own tip. A Bristle or Chalk tip, a flattened Roundness or an Angle shapes the wet marks, and the tip turns with the stroke when the brush is set to follow direction.',
      'On textured paper, live washes now granulate into the valleys of the paper instead of onto its ridges, as real pigment does.',
    ],
  },
  {
    version: '0.195.2',
    date: '2026-10-08',
    title: 'Live watercolor feels more like a real brush',
    items: [
      'Live watercolor brushes run out on a long stroke: the wash narrows, then turns into a dry brush that catches only the ridges of a textured paper. Press harder to reach the valleys; start a new stroke to reload.',
      'A single tap now leaves a proper wet dab instead of a speck, and going over the same spot no longer floods it.',
      'Wet paper looks a shade darker while it is damp, so you can see what is still workable.',
    ],
  },
  {
    version: '0.195.1',
    date: '2026-10-07',
    title: 'Transform fix',
    items: [
      'Opening a transform on a soft or feathered selection and committing it without moving anything no longer fades the selected area.',
    ],
  },
  {
    version: '0.195.0',
    date: '2026-10-07',
    title: 'Soft selection',
    items: [
      'Selections can now be soft: a pixel can be partly selected, as in Photoshop and Krita. Fills, copies, clears and strokes act in proportion.',
      'Ctrl/⌘-click a layer to select it by its opacity, so faint brush edges stay faint when you copy or fill them.',
      'Ctrl/⌘-click a layer mask to load its greys as a selection, with Shift to add, Alt to subtract and Shift+Alt to intersect.',
    ],
  },
  {
    version: '0.194.0',
    date: '2026-10-07',
    title: 'Saved selections and Sample all layers',
    items: [
      'Save a selection under a name and load it back any time, alone or combined with the current one. Saved selections stay with the document.',
      'The Magic Wand can now Sample all layers, selecting by the picture as you see it.',
    ],
  },
  {
    version: '0.193.0',
    date: '2026-10-07',
    title: 'Photoshop round trips keep adjustments and fills',
    items: [
      'PSD export and import now keep Levels, Curves, Hue/Saturation, Brightness/Contrast, Gradient Map, Invert, Posterize and Threshold as live adjustment layers.',
      'Solid Color and Gradient fill layers stay editable through Photoshop too.',
      'Layer masks on adjustment and fill layers are no longer lost when opening a PSD, and switched-off masks stay off.',
    ],
  },
  {
    version: '0.192.0',
    date: '2026-10-07',
    title: 'Canvas scrollbars',
    items: [
      'Scrollbars along the canvas show where you are when zoomed in: drag one to pan, or click its track to jump.',
      'They work at any rotation and can be turned off in View → Scrollbars.',
    ],
  },
  {
    version: '0.191.0',
    date: '2026-10-07',
    title: 'Solid Color and Pattern fill layers',
    items: [
      'New fill layers: Solid Color, and Pattern with eight built-in patterns in your colours, or your own image as the tile.',
      'Scale, angle and a draggable origin let you set the pattern exactly; it stays editable until you merge it down.',
      'Undo now works after changing a colour or curve on an adjustment layer.',
    ],
  },
  {
    version: '0.190.0',
    date: '2026-10-07',
    title: 'Floating panels dock into each other',
    items: [
      'Drop a floating panel on another floating panel\u2019s title bar and they become one window with tabs.',
      'Drag a tab out to float it alone again; move, fold or resize the group like any panel, and it is remembered next time.',
    ],
  },
  {
    version: '0.189.0',
    date: '2026-10-07',
    title: 'Properties panel',
    items: [
      'Adjustment-layer settings now open in their own Properties panel, so the Layers panel keeps its room for your layers.',
      'It opens when you add an adjustment layer, from Edit settings… in the Layers panel, from the View menu, or by double-clicking the layer\u2019s thumbnail. Float it or dock it like any panel.',
      'Keyboard changes to adjustment sliders can now be undone.',
    ],
  },
  {
    version: '0.188.0',
    date: '2026-10-07',
    title: 'Gradient shapes, stops and fill layers',
    items: [
      'The Gradient tool now paints Linear, Radial, Angle, Reflected and Diamond gradients.',
      'Its colours live in the Colour panel while the tool is active: add, move and delete stops, slide midpoints, and give each stop its own opacity.',
      'Gradient fill layers: switch the tool to Fill layer and drag, and the gradient stays editable. Drag its ends on the canvas or change its colours any time.',
      'Save your own gradient presets next to the built-in Foreground to Transparent and Foreground to Background.',
    ],
  },
  {
    version: '0.187.3',
    date: '2026-10-05',
    title: 'Off-canvas art comes back whole',
    items: [
      'Moving a layer back onto the canvas brings all of it back, not just the part that had been off the edge.',
      'Layer options stay visible for layers nested inside groups within groups.',
    ],
  },
  {
    version: '0.187.2',
    date: '2026-10-04',
    title: 'Brush panel back on screen',
    items: [
      'The Brush settings panel opens fully on screen again instead of hanging off the left edge.',
      'With rulers on, the tool strip steps clear of them so the numbers stay readable.',
    ],
  },
  {
    version: '0.187.1',
    date: '2026-10-04',
    title: 'Rulers that stay put, panels that fold',
    items: [
      'Rulers now stay on the edges of the workspace however far you zoom in, and show where you are in the drawing, so you can pull out a guide at an exact measurement without zooming out first. Drag a guide back onto a ruler to delete it.',
      'Floating panels fold to just their title bar: tap the chevron or double-click the title. Do it again to open the panel at its old size.',
    ],
  },
  {
    version: '0.186.1',
    date: '2026-09-29',
    title: 'Back on the web',
    items: [
      'The website had been stuck on an older version since 24 September. It now updates again, so everything below — including the fix for drawings reopening cropped — is live.',
    ],
  },
  {
    version: '0.186.0',
    date: '2026-09-29',
    title: 'Smart filters',
    items: [
      'Keep a filter live instead of baking it: set it up, then press Smart Filter. It’s listed under the layer and the pixels stay untouched.',
      'Click a smart filter to change its settings, use the eye to hide it, the arrows to reorder, ✕ to delete — any time.',
      'Keep painting on the layer: your strokes get the filters too.',
      'Layer ⋯ ▸ Bake smart filters when you want the result as pixels.',
    ],
  },
  {
    version: '0.185.1',
    date: '2026-09-29',
    title: 'No more cropped drawings',
    items: [
      'Fixed: switching between drawings of different sizes could save one with the other’s size, so it opened cropped. Each drawing now always keeps its own size.',
      'A drawing already saved at the wrong size opens whole again, as long as it hasn’t been saved since it was cropped.',
      'Fixed: a DPI or paper change no longer carries over into the next drawing you open.',
    ],
  },
  {
    version: '0.185.0',
    date: '2026-09-29',
    title: 'Pen: Shape, Path, Pixels and the path menu',
    items: [
      'The Pen has Photoshop’s Shape / Path / Pixels choice. Path makes a bare, editable outline; Pixels paints the path straight onto your layer.',
      'Right-click with the Pen (or Path ▾): Make Selection, Fill Path, Stroke Path, Create Vector Mask, Free Transform Path and Delete Path.',
      'Stroke Path traces the path with the Brush, Eraser, Smudge or Mixer — tick Simulate Pressure for tapered ends.',
      'Moving, scaling, rotating or flipping a path layer keeps it an editable path instead of turning it into pixels.',
      'Paths drawn with a scattered or jittery brush no longer change their look every time you edit them.',
    ],
  },
  {
    version: '0.184.0',
    date: '2026-09-29',
    title: 'Copy layers, safer switching, fixes',
    items: [
      'Copy a selection onto its own layer in one step: Ctrl+J, or the new buttons on the selection strip (Shift+Ctrl+J cuts it there). Copy and Paste are on the strip too.',
      'Copy layer and Copy group in the layer menu keep everything — blend mode, mask, every layer inside a folder — and paste into this or another drawing.',
      'A clipped adjustment layer now works right out to soft brush edges, and a clipped blur stays inside its layer.',
      'Add Noise is truly random now — no more diagonal pattern on big canvases. Textured brushes can shift their texture per stroke (Random, in the grain settings).',
      'Switching drawings saves the one you leave first, wet paint included, so the last few seconds of work are never cut off.',
      'Saved canvas sizes can be named and renamed.',
    ],
  },
  {
    version: '0.183.0',
    date: '2026-09-24',
    title: 'Load the Mixer from the canvas',
    items: [
      'Alt-click with the Mixer brush to load it with the whole area under the brush, not one colour. Sample a gradient and your stroke paints the gradient back.',
      'No keyboard? Press the swatch in the Mixer strip, then tap the canvas. The swatch shows what the brush is holding; pick a colour or Clean to unload it.',
    ],
  },
  {
    version: '0.182.1',
    date: '2026-09-24',
    title: 'Mixer presets, Trim preview, orientation',
    items: [
      'The Mixer brush has Photoshop’s presets — Dry, Moist, Wet and Very Wet, each with a light and heavy variant — one pick sets Wet, Load and Mix.',
      'Trim to artwork now shows the crop first: adjust the edges if you like, then ✓ to apply or ✕ to cancel.',
      'New drawing has Portrait and Landscape buttons.',
    ],
  },
  {
    version: '0.182.0',
    date: '2026-09-22',
    title: 'Mixer brush',
    items: [
      'New Mixer brush (Shift+B), like Photoshop’s: it paints your colour and picks up the colour on the canvas, mixing them as you drag. Set Wet, Load and Mix in the tool strip.',
      'Keep colour lets the brush hold what it picked up into the next stroke. Clean it, or pick a new colour, to load fresh paint.',
    ],
  },
  {
    version: '0.181.3',
    date: '2026-09-22',
    title: 'Smudge with your brush',
    items: [
      'Smudge now uses its brush: soft brushes blend softly, hard brushes drag a crisp edge, and textured brushes leave their texture in the smear. Smudge keeps its own brush, so your painting brush stays put.',
      'Pen pressure now works through the whole stroke on Smudge and on wet brushes.',
    ],
  },
  {
    version: '0.181.2',
    date: '2026-09-22',
    title: 'Adjustments by category',
    items: [
      'The Adjustments menus now open on categories (Color, Blur, Distort, Stylize…). Hover or tap one to see its effects, the way Photoshop’s Filter menu works.',
      'Your last few effects sit under Recent at the top, one click away.',
    ],
  },
  {
    version: '0.181.1',
    date: '2026-09-22',
    title: 'Much deeper undo on real paintings',
    items: [
      'Undo goes much further back on a finished painting: each step now keeps only the pixels it changed, about a fifth of the memory for a normal stroke.',
      'Settings → History shows how many steps are held and how much memory they use, and warns you if memory has started dropping old steps.',
    ],
  },
  {
    version: '0.180.1',
    date: '2026-09-18',
    title: 'Flatten and turn any brush tip',
    items: [
      'New Angle and Roundness under Tip: flatten Round into a calligraphy nib or Square into a chisel, and turn it to any angle. Thick-and-thin strokes now work with a mouse too.',
      'A flattened brush keeps its long side at your brush Size, and its thin hairlines stay solid.',
      'The brush cursor shows the flattened, turned nib before you paint.',
    ],
  },
  {
    version: '0.179.0',
    date: '2026-09-12',
    title: 'Groups that behave like folders',
    items: [
      'Groups go inside groups. A Character folder can hold a Head folder holding Line art, Flats and Shading — nest as deep as the drawing needs.',
      'Duplicate a whole group in one go: ⋯ ▸ Duplicate group copies every layer, mask and nested folder inside it, as a single undo step.',
      'A clipping mask can clip to a GROUP, not just one layer — shade or glaze a character built from a folder of parts without merging it first.',
    ],
  },
  {
    version: '0.178.0',
    date: '2026-09-10',
    title: 'Tidy a big layer stack',
    items: [
      'Groups collapse \u2014 tap the chevron on a group row to fold it away. It stays folded when you reopen the drawing.',
      'Colour-label any layer or group: right-click a row and pick from the swatch strip. With several rows selected, the multi-select bar colours the whole set at once.',
      'Fixed: layer thumbnails now match your canvas shape \u2014 a portrait page no longer looks squashed.',
      'Fixed: renaming, locking, hiding or fading a layer is now saved even if you don\u2019t paint afterwards.',
    ],
  },
  {
    version: '0.176.4',
    date: '2026-09-03',
    title: 'About HappyPaint',
    items: [
      'A proper About box \u2014 the version, who built HappyPaint, the licence, and the artists whose paintings put it through real work.',
      'Open it from the gallery footer, the View menu, or the About button in Shortcuts & gestures.',
    ],
  },
  {
    version: '0.173.3',
    date: '2026-09-01',
    title: 'Gradients between your two colours',
    items: [
      'The Gradient tool can now ramp from the foreground colour to the background one, not just fade a single colour out \u2014 and X flips the ramp.',
      'A Reverse button paints the gradient the other way round without re-dragging it.',
    ],
  },
  {
    version: '0.173.2',
    date: '2026-09-01',
    title: 'Fill with a colour',
    items: [
      'Alt+Backspace fills your selection with the foreground colour, Ctrl/\u2318+Backspace with the background \u2014 the whole layer if nothing is selected.',
      'Growing the canvas no longer has to expose transparency: pick Background, Foreground, White or Black under "New area" when you resize.',
    ],
  },
  {
    version: '0.173.0',
    date: '2026-09-01',
    title: 'Canvas size, selection modes, foreground & background',
    items: [
      'Resize the canvas without starting over: File \u25b8 Canvas size lets you type a size, drag the canvas edges on screen, or trim the canvas to fit your artwork \u2014 one undo step, nothing resampled.',
      'Every selection tool now has New \u00b7 Add \u00b7 Subtract \u00b7 Intersect buttons, so you can build a selection out of pieces with a pen alone. Shift and Alt still work.',
      'Foreground and background colours are back where you expect them: X swaps the pair, D resets it to black on white, and the little swatches do the same by tap.',
    ],
  },
  {
    version: '0.171.0',
    date: '2026-08-28',
    title: 'Rulers, guides and measure',
    items: [
      'Shift+R puts rulers along the top and left edges of your drawing — in pixels, centimetres or inches.',
      'Drag from a ruler onto the canvas to pull out a guide. Strokes and pen anchors snap to it, so lining things up stops being a matter of squinting.',
      'Guides go at any angle, not just across and down: Shift+G, then draw one along your drag, or Alt+drag one already there to swing it. Hold Shift for 15° steps and watch the angle in the status bar.',
      'Shift+G also moves guides around; drag one off the drawing to throw it away. Shift+D measures: drag, and the status bar gives you the distance and the angle.',
      'The rulers turn with the canvas, so after you rotate the paper they still measure the paper — not the screen.',
      'All of it is saved with the drawing. So is your grid, symmetry and perspective setup, which used to vanish every time you closed a drawing.',
      'Ctrl/⌘+Z undoes guide changes too — a nudge, a delete, a Clear — and a whole drag counts as one step.',
    ],
  },
  {
    version: '0.170.8',
    date: '2026-08-28',
    title: 'Tabs are on by default',
    items: [
      'The strip of open drawings above the canvas is on for everyone now — it was there since v0.169.0, but behind a setting nobody had reason to find.',
      'Which means copying a layer from one drawing into another is a couple of keystrokes away by default: Ctrl/⌘+C, click the other tab, Ctrl/⌘+V.',
      'Not for you? Settings → Documents → "Open documents in tabs" turns the strip off, and it stays off.',
    ],
  },
  {
    version: '0.170.0',
    date: '2026-08-28',
    title: 'Several drawings open at once',
    items: [
      'Turn on Settings → Documents → "Open documents in tabs" and a strip appears above the canvas — keep a few drawings open and click between them instead of going back to the gallery.',
      'Copy in one drawing, switch, paste in another: it arrives as a new layer. Copying between files was the point of the whole thing.',
      'Only the drawing you are looking at is loaded, so the rest cost nothing to keep open. Switching takes about half a second, and the undo history of the one you leave does not come with you.',
      'Also fixed, and worth knowing: moving between two drawings in one session used to save the one you left over the one you opened. That is gone.',
    ],
  },
  {
    version: '0.168.0',
    date: '2026-08-28',
    title: 'Move several layers as one',
    items: [
      'Pick a few layers in the panel, press V, and the Move tool takes all of them — drag, scale, rotate, flip, distort or warp them together.',
      'They stay separate layers the whole time. Nothing is flattened, and one undo puts the lot back.',
      'Hidden and locked layers sit it out, so a locked background stays where you put it. Select a group and its contents move.',
    ],
  },
  {
    version: '0.167.0',
    date: '2026-08-28',
    title: 'Find a layer in a forty-layer file',
    items: [
      'The magnifier in the Layers header opens a search box — type part of a name and the list narrows to it.',
      'The funnel beside it filters by what a layer is (paint, text, vector path, adjustment, group, has a mask) and what has been done to it (locked, hidden, clipped, alpha locked, masked, a blend mode other than Normal, selected).',
      'A group shows up whenever it matches or anything inside it does, so you never lose a layer behind a closed folder.',
    ],
  },
  {
    version: '0.166.0',
    date: '2026-08-28',
    title: 'Work on several layers at once',
    items: [
      'Ctrl/⌘-click layer rows to pick out a few, or Shift-click to take everything in between. On a tablet, swipe a row right as before.',
      'The bar above the list then acts on all of them: group, merge, duplicate, lock, hide or delete — and one undo puts it all back.',
      'Drag any selected row by its grip and the whole set moves together, keeping its order.',
    ],
  },
  {
    version: '0.163.0',
    date: '2026-08-17',
    title: 'Build a real exposure sheet',
    items: [
      '+ Track adds a row, so you can finally have a line track over a colour track over a background — each with its own timing.',
      'Drag a drawing along its row to retime it: slide it later to open a gap, or pull it back. A tap still just selects it.',
      'Also fixed: the tool strip and its docked rail now start below the header instead of tucking under it.',
    ],
  },
  {
    version: '0.162.0',
    date: '2026-08-16',
    title: 'The timeline becomes an exposure sheet',
    items: [
      'Convert your frames into a track and the timeline turns into a grid: rows are tracks, columns are frames of time, and a cell is as wide as the drawing is held.',
      'Gaps are allowed, which is the point — a colour track can hold still under a line track that changes every frame.',
      'Tap a cell to pick that drawing and that moment; tap a row name to switch tracks without leaving the column you are on.',
      'Also fixed: dragging the left tool panel could park it on top of the header.',
    ],
  },
  {
    version: '0.161.0',
    date: '2026-08-16',
    title: 'Out of pegs — move the onion skin, not the drawing',
    items: [
      'Slide, turn or resize an onion skin without moving the drawing it came from, the way you would pull the paper under your hand to keep a head turn on model.',
      'Turn on Out of pegs in the onion panel, pick a ghost, then drag the canvas. Rotate and Scale are there too, and Reset puts everything back exactly — nothing was ever moved for real.',
      'The offsets are saved with your drawing.',
    ],
  },
  {
    version: '0.160.0',
    date: '2026-08-16',
    title: 'Onion skins you can tune',
    items: [
      'Mute a single ghost frame: the onion panel has a pip per neighbour (−3 … +3), so you can drop one muddy drawing out of the view and keep the rest.',
      'Up to eight neighbours each way, in colours you choose — or turn Tint off and see the neighbouring drawings in their own colours to check your light and shadow.',
      'Draw the ghosts in front of the current frame when your drawing is too dark to see them through, and have them hide while you scrub the timeline.',
      'Fixed: autosave could fail once you muted a neighbour — please update if you are on 0.159.0.',
    ],
  },
  {
    version: '0.159.0',
    date: '2026-08-16',
    title: 'Markers, and playing just the bit you are working on',
    items: [
      'Drop markers on the timeline (Shift + M) to label your key poses or beats, give them names and colours, and flip straight from one to the next with Alt + , and Alt + .',
      'Mark in and mark out (Shift + I / Shift + O) to loop just a section while you work on it — the rest of the timeline is hatched out, and play always starts inside the range.',
      'Markers and the play range are saved with the drawing.',
    ],
  },
  {
    version: '0.158.0',
    date: '2026-08-16',
    title: 'A timeline you can scrub — and bulk retiming',
    items: [
      'The animation bar now has a ruler: one cell per frame of time, so a frame you hold for six is six cells wide. Drag it to scrub anywhere in the animation.',
      'Select a range of frames (the ☑ button, or Shift-tap) and retime them together: set their duration, split a long exposure into shorter sheets without changing the total timing, or drop in-betweens between them to draw into.',
      'Tap the frame count to read the timeline in seconds instead of frames — handy for timing an animatic.',
    ],
  },
  {
    version: '0.157.1',
    date: '2026-08-16',
    title: 'Flip through your frames — and draw while it plays',
    items: [
      'Animation now has the keys you actually use: , and . flip a frame back and forward, < and > jump to the ends, K plays and pauses, N adds a frame, O toggles onion skins, Shift + A opens animation mode. Rebind any of them in Settings.',
      'You always paint on the frame you are looking at — playback included. Leave it playing and dab as the frames go by to animate rain, sparks or speed lines.',
      'No more painting into thin air: picking a frame’s layer in the Layers panel moves the playhead to it, and the playhead moves the selection back.',
      '+ now adds a frame right after the one you are on, instead of at the end.',
    ],
  },
  {
    version: '0.155.0',
    date: '2026-08-07',
    title: 'Exports keep your paper — and a print preview you can trust',
    items: [
      'PNG, JPEG, TIFF, PPM and PSD exports now carry the surface you painted on: the paper’s tooth and any impasto relief are in the file, so a Rough or Linen drawing no longer flattens out (and unpainted pits stop reading as white speckle).',
      'Print preview leaves printable colour alone. A muted sky or a skin tone now proofs to itself; only colours the press genuinely cannot reach shift — so when something dulls, that is real information.',
      'New: View → Non-printable colours flags in red exactly what the press cannot reproduce, at ΔE 5 or a stricter ΔE 2.',
      'Simulate paper white and Simulate black ink are now yours to choose, under Print preview — off by default, so the preview is no longer washed out by the stock’s tint.',
      'Load your press .icc straight from View → Print preview → Press, not just the export dialog. The CMYK TIFF separates through the same press you proofed with, keeps black out of the light tones, and stays within a 300% ink limit.',
    ],
  },
  {
    version: '0.153.1',
    date: '2026-08-04',
    title: 'New drawing, made for print too',
    items: [
      'Size presets are now split into Print (A4, A5, A3, Letter, Legal, Tabloid, 5 × 7, 8 × 10) and Screen (HD, 4K, Square, Social, Phone) — and each one tells you its pixel size and its DPI.',
      'Save your own sizes: set a width, height and DPI, press “+ Save”, and it is waiting for you next time.',
      'Pixels, centimetres and inches are all shown at once, and ⇄ swaps width and height for landscape.',
    ],
  },
  {
    version: '0.153.0',
    date: '2026-08-04',
    title: 'Paper you can draw into',
    items: [
      'Your pencil now catches the paper. Draw on Rough and the stroke breaks over the ridges like real cold-press; on Fine grain it only whispers; on Smooth nothing changes.',
      'Keep going over the same spot and the graphite works into the tooth, just like the real thing — no permanent white specks.',
      'Erasing is untouched: one pass still clears completely, whatever paper you are on.',
    ],
  },
  {
    version: '0.152.0',
    date: '2026-08-04',
    title: 'Paper you can see',
    items: [
      'Pick Linen or Canvas and you can actually see the weave — the paper is now a lit surface on the canvas, not just something wet paint reacts to. It scales as you zoom, and Smooth stays perfectly flat.',
      'The brush library follows your tool: with the eraser active it shows your erasers and says so. Tap “All brushes” for the full set — any brush still works as an eraser.',
      'Three more erasers: Square Hard (clears into a corner), Square Soft, and Spatter for distressing an edge.',
      'Choose your brush cursor in Settings — ring, crosshair, both or a dot, in your paint colour if you like, at the thickness you like.',
      'Fixed: autosave could stop working after you adjusted a brush (a bug introduced in 0.151.0). If you are on 0.151.0, please update.',
    ],
  },
  {
    version: '0.151.0',
    date: '2026-08-03',
    title: 'The eraser is its own tool',
    items: [
      'Real erasers: a new Eraser category in the brush library — Hard (clears in one pass), Soft (feathered) and Textured (lifts tone like a kneaded eraser).',
      'The eraser keeps its own brush. Pick a proper eraser while erasing and your brush tool is untouched — no more switching back to the pencil after every erase.',
      'Pick up the eraser for the first time and you get Hard Eraser, not whatever you were painting with. Any brush still works as an eraser if you want its texture — it just stays on the eraser.',
      'The Canvas/Screen brush setting is now called “Brush size follows” and explains, on screen, what changes when you zoom.',
    ],
  },
  {
    version: '0.150.1',
    date: '2026-08-03',
    title: 'Colour mode in plain sight',
    items: [
      'The New drawing dialog now tells you the colour mode: RGB (sRGB). If you are heading to print, it points you at View → Print preview (CMYK proof) and Export → TIFF (CMYK), which takes your own press .icc profile.',
      'Document properties shows the same, for a drawing you already have open.',
      '“Paper” is now labelled “Paper (wet media)” — it changes how watercolour spreads, dries and granulates, and is not a visible canvas texture. Picking Linen no longer looks like nothing happened.',
    ],
  },
  {
    version: '0.150.0',
    date: '2026-08-01',
    title: 'Pan tool · the eraser keeps its own size & opacity',
    items: [
      'A new Pan (hand) tool: press H, or pick the hand in the toolbar, and drag to move the canvas around — with a mouse, a stylus or one finger.',
      'Hold Space with any tool for a quick pan, then let go and carry on painting. A middle-mouse drag pans too.',
      'Panning never touches your pixels, so it works on text and path layers as well.',
      'The eraser now remembers its own size and opacity — take it big and opaque to wipe an area, and your brush comes back exactly as small and as soft as you left it (smudge keeps its own settings too).',
    ],
  },
  {
    version: '0.149.2',
    date: '2026-07-29',
    title: 'Tidier gallery, faster new drawing',
    items: [
      'Gallery thumbnails no longer look half-transparent — your drawing sits on a neutral card with a soft shadow, and the checkerboard shows only where the artwork really is see-through.',
      'In the New drawing dialog the name is ready to type the moment it opens, and Enter creates the drawing from any field.',
    ],
  },
  {
    version: '0.149.1',
    date: '2026-07-22',
    title: 'Beta badge · no more blank flash',
    items: [
      'Opening or creating a drawing no longer flashes a blank page — you get the dragon loading screen, or the gallery simply stays put until the editor is ready.',
      'HappyPaint now wears a “Beta” badge beside the logo.',
    ],
  },
  {
    version: '0.149.0',
    date: '2026-07-21',
    title: 'Open & export .ppm',
    items: [
      'Open .ppm / .pgm / .pbm / .pnm images — a format browsers can\u2019t show at all. Start a new drawing from one, drop it on the canvas, or add it as a layer with Insert image.',
      'Export \u2192 PPM writes an uncompressed portable pixmap (binary or plain text) for graphics and computer-vision tooling.',
      'The Export dialog no longer clips its format buttons on a tablet \u2014 they wrap into comfortable, touch-sized chips.',
    ],
  },
  {
    version: '0.147.7',
    date: '2026-07-10',
    title: 'The dragon comes alive',
    items: [
      'The loading dragon now gently breathes, flutters its wing, and drips a drop of pink paint — on the boot splash and the empty gallery.',
      'Respects your system “reduce motion” setting: it holds still if you’ve asked for less animation.',
    ],
  },
  {
    version: '0.147.0',
    date: '2026-07-06',
    title: 'Nature & Fairy brushes',
    items: [
      'Two new built-in brush categories: Nature Outline (grass, foliage, botanical outlines) and Fairy (sprigs, leaves, sparkles).',
      '49 natural-media brushes with real textured tips — no import needed.',
    ],
  },
  {
    version: '0.145.0',
    date: '2026-07-06',
    title: 'Thick oils + velocity',
    items: [
      'Thick oil (RGBA) paint brushes with real loaded-brush colour — bristle ridges, picked-up value, warm/cool hue break.',
      'Velocity sensitivity: link size and opacity to stroke speed, so a mouse gets a natural taper without pen pressure.',
      'Recolour a colour tip and search the brush settings to find any control fast (0.146.0).',
    ],
  },
  {
    version: '0.143.0',
    date: '2026-07-05',
    title: 'Impasto persists',
    items: [
      'Thick, light-catching impasto/oil relief is now saved with your document — no more going flat when you reopen.',
      'Rename a drawing straight from the home page, without opening it.',
    ],
  },
  {
    version: '0.142.0',
    date: '2026-07-05',
    title: 'Procedural FX',
    items: [
      'New Generate group in the Adjustments (wand) menu: Clouds, Fog, Smoke, Nebula, Starfield and Lightning.',
      'Live-preview panel with sliders, colours and a 🎲 re-roll — always non-destructive (a fresh layer), masked to your selection.',
    ],
  },
  {
    version: '0.141.0',
    date: '2026-07-05',
    title: 'Animation Assist',
    items: [
      'A Procreate-style flipbook built on the layer stack — each layer becomes a frame.',
      'Scrub and play back, onion-skin neighbours, hold frames, and export to GIF, MP4, WebM, a PNG sequence, or a standalone HTML player.',
    ],
  },
  {
    version: '0.140.0',
    date: '2026-07-05',
    title: 'Rich text',
    items: [
      'Style individual characters in a text object — bold, italic, underline, strike, size and colour on just the selection.',
      'A smoother text toolbar with a real colour picker.',
    ],
  },
  {
    version: '0.138.0',
    date: '2026-07-05',
    title: 'Named palettes',
    items: [
      'Organise colours into named palettes — rename, duplicate, import/export, and extract a palette from any photo.',
      'A dockable Palettes panel, plus harmony companions (complementary, triadic, and more) in the picker.',
    ],
  },
  {
    version: '0.137.0',
    date: '2026-07-05',
    title: 'Press profiles',
    items: [
      'Soft-proof and separate through your printer’s own .icc profile for print-accurate colour.',
      'Part of the print/CMYK pipeline: proof it on screen, tag it, and hand it off (0.134.0).',
    ],
  },
  {
    version: '0.136.0',
    date: '2026-07-05',
    title: 'Live oils',
    items: [
      'Paint that stays wet until you dry it — smear and blend into it, re-wet dried paint, and blow wet paint around.',
      'Textured paper that the paint catches on.',
    ],
  },
  {
    version: '0.130.0',
    date: '2026-07-03',
    title: 'Dockable panels',
    items: [
      'Tear off the Layers and Brush panels and dock them where you like.',
      'Import Photoshop (.abr) and Procreate (.brushset) brushes (0.129.0).',
    ],
  },
];
