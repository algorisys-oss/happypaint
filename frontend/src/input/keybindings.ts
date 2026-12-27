/**
 * Keybinding registry — the single source of truth for configurable keyboard
 * shortcuts. Each action has a stable id, a label, a category (for grouping in
 * the settings UI) and one or more *default* key combos. The settings store
 * layers user overrides on top (see settings-store.ts), and the canvas keyboard
 * handler dispatches by resolving an event to an action id via `comboToActions`.
 *
 * Combo string format: lower-cased, modifiers first in a fixed order
 * (`ctrl+alt+shift+key`). `ctrl` also matches the Mac Cmd key so one binding
 * works cross-platform. Printable shifted symbols ('?', '+', '{') keep the
 * symbol and drop the redundant `shift` modifier; letters/digits keep `shift`.
 *
 * Not every shortcut is configurable yet — selection / clipboard / transform
 * combos stay hard-wired in the canvas for now and can graduate here later
 * (that's the "enhance later" seam).
 */

export type ActionId =
  | 'doc-next-tab'
  | 'doc-prev-tab'
  | 'tool-brush'
  | 'tool-eraser'
  | 'tool-fill'
  | 'tool-eyedropper'
  | 'tool-move'
  | 'tool-pan'
  | 'tool-smudge'
  | 'tool-mixer'
  | 'tool-text'
  | 'tool-pen'
  | 'tool-shape'
  | 'tool-pencil'
  | 'tool-vselect'
  | 'tool-artboard'
  | 'tool-select-rect'
  | 'tool-select-lasso'
  | 'tool-select-wand'
  | 'brush-size-down'
  | 'brush-size-up'
  | 'brush-angle-down'
  | 'brush-angle-up'
  | 'toggle-fill-shape'
  | 'color-swap'
  | 'color-reset'
  | 'dip-ink'
  | 'fill-foreground'
  | 'fill-background'
  | 'toggle-symmetry'
  | 'toggle-symmetry-move-axis'
  | 'toggle-perspective-edit'
  | 'toggle-rulers'
  | 'toggle-guides-edit'
  | 'toggle-smart-guides'
  | 'create-outlines'
  | 'vector-group'
  | 'vector-ungroup'
  | 'vector-compound'
  | 'vector-join'
  | 'vector-cut'
  | 'vector-width'
  | 'vector-clip'
  | 'vector-release-clip'
  | 'vector-blend'
  | 'vector-release-blend'
  | 'vector-release-compound'
  | 'toggle-measure'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'zoom-100'
  | 'rotate-left'
  | 'rotate-right'
  | 'rotate-reset'
  | 'flip-horizontal'
  | 'flip-vertical'
  | 'toggle-layers-panel'
  | 'toggle-brush-panel'
  | 'toggle-reference'
  | 'toggle-help'
  | 'toggle-settings'
  | 'toggle-command-palette'
  | 'anim-toggle'
  | 'anim-play-pause'
  | 'anim-prev-frame'
  | 'anim-next-frame'
  | 'anim-first-frame'
  | 'anim-last-frame'
  | 'anim-add-frame'
  | 'anim-toggle-onion'
  | 'anim-add-marker'
  | 'anim-prev-marker'
  | 'anim-next-marker'
  | 'anim-mark-in'
  | 'anim-mark-out';

export interface KeyAction {
  id: ActionId;
  label: string;
  category: 'Tools' | 'Brush' | 'View' | 'Animation' | 'Documents';
  /** Default combos; the first is shown as the primary binding in the UI. */
  defaults: string[];
}

export const KEY_ACTIONS: KeyAction[] = [
  { id: 'tool-brush', label: 'Brush', category: 'Tools', defaults: ['b'] },
  { id: 'tool-eraser', label: 'Eraser', category: 'Tools', defaults: ['e'] },
  { id: 'tool-fill', label: 'Fill (bucket)', category: 'Tools', defaults: ['g'] },
  // Photoshop/Krita muscle memory. Alt+drag stays the transient eyedropper from
  // any tool; this latches it so a tablet user never needs a modifier key.
  { id: 'tool-eyedropper', label: 'Eyedropper (colour picker)', category: 'Tools', defaults: ['i'] },
  // Ctrl/Cmd+T is the transform muscle memory everywhere else, so it's bound —
  // but browsers reserve it for "new tab" and a page cannot preventDefault it.
  // It therefore only reaches us in the installed PWA / desktop build, which is
  // why `v` stays the primary binding and the one the help lists first.
  // On a vector layer `v` picks Select Shape instead (Illustrator/Affinity/Figma),
  // unless several layers are picked; Ctrl/Cmd+T always transforms (v0.259.2).
  { id: 'tool-move', label: 'Move / transform (Select shape on a vector layer)', category: 'Tools', defaults: ['v', 'ctrl+t'] },
  { id: 'tool-pan', label: 'Pan (hand) — hold Space for a temporary pan', category: 'Tools', defaults: ['h'] },
  { id: 'tool-smudge', label: 'Smudge', category: 'Tools', defaults: ['s'] },
  // Shift+B: Photoshop cycles its brush group (Brush → Pencil → Mixer) there.
  { id: 'tool-mixer', label: 'Mixer brush', category: 'Tools', defaults: ['shift+b'] },
  { id: 'tool-text', label: 'Text', category: 'Tools', defaults: ['t'] },
  { id: 'tool-pen', label: 'Pen (vector path)', category: 'Tools', defaults: ['p'] },
  // 'u' is Photoshop's shape-tool key, and it was free.
  { id: 'tool-shape', label: 'Shape (line / ellipse / rect / polygon)', category: 'Tools', defaults: ['u'] },
  { id: 'tool-pencil', label: 'Pencil — freehand into an editable path (Shape tool, vector layers)', category: 'Tools', defaults: ['shift+n'] },
  // 'a' is Illustrator's Direct Selection key, and it was free.
  { id: 'tool-vselect', label: 'Direct select (vector layers; again: Select shape)', category: 'Tools', defaults: ['a'] },
  // Illustrator's Shift+O is Animation's mark-out here; Shift+C sits by Photoshop's crop key.
  { id: 'tool-artboard', label: 'Artboard', category: 'Tools', defaults: ['shift+c'] },
  { id: 'tool-select-rect', label: 'Rectangle select', category: 'Tools', defaults: ['m'] },
  { id: 'tool-select-lasso', label: 'Lasso select', category: 'Tools', defaults: ['l'] },
  { id: 'tool-select-wand', label: 'Magic wand select', category: 'Tools', defaults: ['w'] },
  // Ctrl/Cmd+Tab and Ctrl+W belong to the browser outside the installed app, so
  // the defaults deliberately avoid them. Rebindable like everything else.
  {
    id: 'doc-next-tab',
    label: 'Next open drawing',
    category: 'Documents',
    defaults: ['ctrl+alt+arrowright'],
  },
  {
    id: 'doc-prev-tab',
    label: 'Previous open drawing',
    category: 'Documents',
    defaults: ['ctrl+alt+arrowleft'],
  },
  { id: 'brush-size-down', label: 'Brush size down', category: 'Brush', defaults: ['['] },
  { id: 'brush-size-up', label: 'Brush size up', category: 'Brush', defaults: [']'] },
  // Shift+[ / Shift+] arrive as '{' / '}' on a US layout (eventToCombo keeps the
  // symbol). Down turns the nib clockwise, up counter-clockwise, matching the
  // Angle slider's Photoshop convention.
  { id: 'brush-angle-down', label: 'Brush angle −15°', category: 'Brush', defaults: ['{'] },
  { id: 'brush-angle-up', label: 'Brush angle +15°', category: 'Brush', defaults: ['}'] },
  { id: 'toggle-fill-shape', label: 'Fill mode (silhouette)', category: 'Brush', defaults: ['f'] },
  // Photoshop/Krita: X swaps the pair, D resets it to black-on-white. Both keys
  // were free (only ctrl+x / ctrl+d were taken, by cut and deselect).
  { id: 'color-swap', label: 'Swap foreground / background colour', category: 'Brush', defaults: ['x'] },
  { id: 'color-reset', label: 'Reset colours to black & white', category: 'Brush', defaults: ['d'] },
  // Q for quill: refill the nib in dip-ink mode (D was taken by colour reset).
  { id: 'dip-ink', label: 'Dip the pen (dip-ink mode)', category: 'Brush', defaults: ['q'] },
  // Photoshop's Edit ▸ Fill shortcuts. They fill the selection, or the whole
  // layer when there isn't one, at full opacity.
  { id: 'fill-foreground', label: 'Fill with the foreground colour', category: 'Brush', defaults: ['alt+backspace'] },
  { id: 'fill-background', label: 'Fill with the background colour', category: 'Brush', defaults: ['ctrl+backspace'] },
  { id: 'zoom-in', label: 'Zoom in', category: 'View', defaults: ['=', '+'] },
  { id: 'zoom-out', label: 'Zoom out', category: 'View', defaults: ['-'] },
  { id: 'zoom-fit', label: 'Fit to screen', category: 'View', defaults: ['0'] },
  { id: 'zoom-100', label: 'Zoom 100%', category: 'View', defaults: ['1'] },
  { id: 'rotate-left', label: 'Rotate canvas left 15°', category: 'View', defaults: ['ctrl+['] },
  { id: 'rotate-right', label: 'Rotate canvas right 15°', category: 'View', defaults: ['ctrl+]'] },
  { id: 'toggle-symmetry', label: 'Symmetry on/off', category: 'View', defaults: ['y'] },
  { id: 'toggle-symmetry-move-axis', label: 'Move symmetry axis', category: 'View', defaults: ['shift+y'] },
  { id: 'toggle-perspective-edit', label: 'Edit perspective points', category: 'View', defaults: ['shift+p'] },
  { id: 'toggle-rulers', label: 'Rulers on/off', category: 'View', defaults: ['shift+r'] },
  { id: 'toggle-guides-edit', label: 'Edit guides (draw / move / angle)', category: 'View', defaults: ['shift+g'] },
  // Illustrator's key for the same thing.
  // Illustrator's key for Create Outlines.
  // Illustrator's keys. They act on shapes selected with Select Shape.
  { id: 'vector-group', label: 'Group shapes', category: 'Tools', defaults: ['ctrl+g'] },
  { id: 'vector-ungroup', label: 'Ungroup shapes', category: 'Tools', defaults: ['ctrl+shift+g'] },
  // Illustrator's keys; a browser tab may keep Ctrl/⌘+digits for switching
  // tabs (the desktop app gets them; the Path ▾ menu always works).
  { id: 'vector-clip', label: 'Make clipping mask', category: 'Tools', defaults: ['ctrl+7'] },
  { id: 'vector-release-clip', label: 'Release clipping mask', category: 'Tools', defaults: ['ctrl+alt+7'] },
  // Illustrator's Object › Blend keys (v0.262.0).
  { id: 'vector-blend', label: 'Make blend', category: 'Tools', defaults: ['ctrl+alt+b'] },
  { id: 'vector-release-blend', label: 'Release blend', category: 'Tools', defaults: ['ctrl+alt+shift+b'] },
  { id: 'vector-compound', label: 'Make compound path', category: 'Tools', defaults: ['ctrl+8'] },
  // Illustrator's Ctrl/⌘+J is Copy to new layer here (Photoshop's key), so
  // Join takes Ctrl/⌘+Alt+J (free; Illustrator's Average, not built yet).
  { id: 'vector-join', label: 'Join paths (close one, or join two)', category: 'Tools', defaults: ['ctrl+alt+j'] },
  { id: 'vector-cut', label: 'Cut paths (Scissors: click an outline · Knife: drag across shapes)', category: 'Tools', defaults: ['c'] },
  { id: 'vector-width', label: 'Width (drag on a plain stroke to vary its width)', category: 'Tools', defaults: ['shift+w'] },
  { id: 'vector-release-compound', label: 'Release compound path', category: 'Tools', defaults: ['ctrl+alt+shift+8'] },
  { id: 'create-outlines', label: 'Create outlines (text → vector shapes)', category: 'Tools', defaults: ['ctrl+shift+o'] },
  { id: 'toggle-smart-guides', label: 'Smart guides (snap shapes to each other)', category: 'View', defaults: ['ctrl+u'] },
  { id: 'toggle-measure', label: 'Measure (distance & angle)', category: 'View', defaults: ['shift+d'] },
  { id: 'rotate-reset', label: 'Reset canvas rotation', category: 'View', defaults: ['5'] },
  // Mirror canvas (v0.240.5). Krita's M is Rectangle select here, so Shift+H /
  // Shift+V (horizontal / vertical), both free.
  { id: 'flip-horizontal', label: 'Flip canvas horizontally (mirror view)', category: 'View', defaults: ['shift+h'] },
  { id: 'flip-vertical', label: 'Flip canvas vertically (mirror view)', category: 'View', defaults: ['shift+v'] },
  { id: 'toggle-layers-panel', label: 'Layers panel', category: 'View', defaults: ['alt+l'] },
  { id: 'toggle-brush-panel', label: 'Brush settings panel', category: 'View', defaults: ['alt+b'] },
  { id: 'toggle-reference', label: 'Reference window', category: 'View', defaults: ['alt+r'] },
  { id: 'toggle-help', label: 'Shortcuts & gestures', category: 'View', defaults: ['?'] },
  // Ctrl/Cmd+, is the Preferences chord everywhere else (VS Code, Chrome,
  // every macOS app), and nothing in the app wants it — a bare ',' stays
  // 'flip back a frame'.
  { id: 'toggle-settings', label: 'Settings', category: 'View', defaults: ['ctrl+,'] },
  {
    id: 'toggle-command-palette',
    label: 'Command palette (search tools & commands)',
    category: 'View',
    defaults: ['ctrl+k'],
  },
  // Animation — flipping between frames is the motion an animator repeats all
  // day, so it gets the two keys next to each other. Space is already the
  // temporary-pan hold, hence K (video-editor muscle memory) for play/pause.
  { id: 'anim-toggle', label: 'Animation mode on/off', category: 'Animation', defaults: ['shift+a'] },
  { id: 'anim-play-pause', label: 'Play / pause', category: 'Animation', defaults: ['k'] },
  { id: 'anim-prev-frame', label: 'Previous frame (flip back)', category: 'Animation', defaults: [','] },
  { id: 'anim-next-frame', label: 'Next frame (flip forward)', category: 'Animation', defaults: ['.'] },
  // Shifted punctuation arrives as the symbol itself ('<'), not shift+',' —
  // eventToCombo drops the redundant modifier.
  { id: 'anim-first-frame', label: 'First frame', category: 'Animation', defaults: ['<'] },
  { id: 'anim-last-frame', label: 'Last frame', category: 'Animation', defaults: ['>'] },
  { id: 'anim-add-frame', label: 'Add frame after the current one', category: 'Animation', defaults: ['n'] },
  { id: 'anim-toggle-onion', label: 'Onion skins on/off', category: 'Animation', defaults: ['o'] },
  { id: 'anim-add-marker', label: 'Add a marker here', category: 'Animation', defaults: ['shift+m'] },
  { id: 'anim-prev-marker', label: 'Previous marker', category: 'Animation', defaults: ['alt+,'] },
  { id: 'anim-next-marker', label: 'Next marker', category: 'Animation', defaults: ['alt+.'] },
  { id: 'anim-mark-in', label: 'Play range: mark in', category: 'Animation', defaults: ['shift+i'] },
  { id: 'anim-mark-out', label: 'Play range: mark out', category: 'Animation', defaults: ['shift+o'] },
];

export const ACTION_BY_ID: Record<ActionId, KeyAction> = Object.fromEntries(
  KEY_ACTIONS.map((a) => [a.id, a]),
) as Record<ActionId, KeyAction>;

/** Normalise a KeyboardEvent into a canonical combo string. */
export function eventToCombo(e: KeyboardEvent): string {
  let key = e.key;
  if (key === ' ') key = 'space';
  // Single printable symbols (e.g. '?', '+', '{') already encode shift.
  const printableSymbol = key.length === 1 && !/[a-z0-9]/i.test(key);
  key = key.toLowerCase();

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey && !printableSymbol) parts.push('shift');
  parts.push(key);
  return parts.join('+');
}

/**
 * The browser's own page-zoom keys (Ctrl/Cmd with = + - 0), resolved to canvas
 * zoom. Tablet express keys send exactly these, so left alone they zoom the
 * whole app instead of the canvas. Matched by `key` first, then `code`, so
 * Shift (+, _) and numpad variants hit, and layouts that put = elsewhere too.
 * Not configurable: these must never fall through to the browser.
 */
export function browserZoomAction(e: KeyboardEvent): ActionId | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === '=' || e.key === '+') return 'zoom-in';
  if (e.key === '-' || e.key === '_') return 'zoom-out';
  if (e.key === '0') return 'zoom-fit';
  switch (e.code) {
    case 'Equal':
    case 'NumpadAdd':
      return 'zoom-in';
    case 'Minus':
    case 'NumpadSubtract':
      return 'zoom-out';
    case 'Digit0':
    case 'Numpad0':
      return 'zoom-fit';
  }
  return null;
}

/** Pretty label for a combo (for display): "ctrl+[" → "Ctrl + [". */
export function formatCombo(combo: string): string {
  return combo
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'alt') return 'Alt';
      if (p === 'shift') return 'Shift';
      if (p === 'space') return 'Space';
      if (p.length === 1) return p.toUpperCase();
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(' + ');
}
