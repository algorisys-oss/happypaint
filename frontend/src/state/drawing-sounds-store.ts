import { createSignal } from 'solid-js';
import { BRUSH_PRESETS } from '../engine/brush/brush-presets';
import { drawingSounds, type SoundFamily } from '../audio/drawing-sounds';

/**
 * Drawing sounds (v0.256.1) — the setting (Settings ▸ Brush ▸ Drawing
 * sounds): on/off, off by default, and a volume. Kept on this device
 * (localStorage); nothing goes into a drawing.
 */

const KEY = 'happypaint-drawing-sounds';

export interface DrawingSoundPrefs {
  on: boolean;
  /** 0..1 */
  volume: number;
}

export const DEFAULT_DRAWING_SOUNDS: DrawingSoundPrefs = { on: false, volume: 0.6 };

export function sanitizeDrawingSounds(v: unknown): DrawingSoundPrefs {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ...DEFAULT_DRAWING_SOUNDS };
  const o = v as Record<string, unknown>;
  const vol = typeof o.volume === 'number' && Number.isFinite(o.volume) ? Math.min(1, Math.max(0, o.volume)) : DEFAULT_DRAWING_SOUNDS.volume;
  return { on: o.on === true, volume: vol };
}

function read(): DrawingSoundPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return sanitizeDrawingSounds(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_DRAWING_SOUNDS };
  }
}

const [prefs, setPrefs] = createSignal<DrawingSoundPrefs>(read());
drawingSounds.setVolume(prefs().volume);

// Get audio ready on the first tap or key anywhere (a user gesture, which a
// browser needs before it plays sound), so the scratch synthesiser has
// loaded by the first stroke instead of that stroke using the plain voice.
if (typeof window !== 'undefined') {
  // Sounds already on: load the synthesiser now (the audio stays paused
  // until the first touch, which resumes it), so even the first stroke
  // after opening the editor scratches properly.
  if (prefs().on) drawingSounds.warm();
  const prime = () => {
    if (prefs().on) drawingSounds.warm();
  };
  window.addEventListener('pointerdown', prime, { capture: true, passive: true });
  window.addEventListener('keydown', prime, { capture: true, passive: true });
}

function save(next: DrawingSoundPrefs): void {
  setPrefs(next);
  drawingSounds.setVolume(next.volume);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full / unavailable: still works for this session
  }
}

export const drawingSoundPrefs = prefs;
export function setDrawingSoundsOn(on: boolean): void {
  save({ ...prefs(), on });
  if (on) drawingSounds.warm();
  else drawingSounds.end();
}
export function setDrawingSoundsVolume(volume: number): void {
  save({ ...prefs(), volume: Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : DEFAULT_DRAWING_SOUNDS.volume)) });
}

/**
 * Which sound a brush makes — only brushes whose real tool makes a sound:
 * pencils, charcoal and chalks, ink nibs, felt markers and the airbrush.
 * Digital brushes (Hard Round, effects, fills, screentone) stay silent, and
 * so do paint brushes and watercolour for now.
 */
const FAMILY = new Map<string, SoundFamily>();
const byCategory: Record<string, SoundFamily> = {
  Sketching: 'pencil',
  'Charcoal & Chalk': 'charcoal',
  Ink: 'ink',
  Airbrush: 'airbrush',
};
for (const p of BRUSH_PRESETS) {
  const f = byCategory[p.category];
  if (f) FAMILY.set(p.id, f);
}
FAMILY.delete('hard-round'); // a digital round, not a pencil
FAMILY.delete('sumi-e'); // a soft brush, not a nib
FAMILY.delete('brush-pen'); // a soft brush tip too: no nib to tick
for (const id of ['manga-g-pen', 'manga-maru-pen', 'manga-kabura-pen', 'manga-school-pen', 'manga-millipen']) {
  if (BRUSH_PRESETS.some((p) => p.id === id)) FAMILY.set(id, 'ink');
}
for (const id of ['marker', 'chisel-marker', 'twist-calligraphy']) {
  if (BRUSH_PRESETS.some((p) => p.id === id)) FAMILY.set(id, 'marker');
}

/** The sound this brush makes, or null for a silent one. */
export function soundFamilyOf(presetId: string): SoundFamily | null {
  return FAMILY.get(presetId) ?? null;
}

/** The sound a stroke starting now makes: null when sounds are off. */
export function strokeSound(presetId: string): SoundFamily | null {
  return prefs().on ? soundFamilyOf(presetId) : null;
}
