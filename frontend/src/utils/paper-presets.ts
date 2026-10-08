import type { PaperSettings } from '../engine/paint-engine';

/**
 * paper-presets — the document paper choices (wet-sim texture), shared by the
 * New-drawing dialog and Document properties (papers are changeable on
 * existing documents since v0.136.4). Scale enlarges the grain tile so each
 * pattern reads at painting size — at native 1× they all collapse into the
 * same per-pixel speckle (v0.136.2 lesson).
 *
 * These are the *defaults*; Document properties tunes `scale` per document
 * (`PAPER_SCALE_MIN`..`MAX`). They're picked so the blocked "valley" patches a
 * dry stroke leaves come out around 3-12 doc px — paper tooth, not blotches.
 * Shading with a pencil used to break into ~74 px white patches on Rough and
 * ~7 px on Canvas against Linen's 3 px, which is why only Linen looked right
 * (artist report). Rough needed a finer pattern as well as a smaller tile; see
 * `roughTooth` in brush-grain.ts.
 */

/** Bounds for the per-document Texture scale control. */
export const PAPER_SCALE_MIN = 0.25;
export const PAPER_SCALE_MAX = 4;

export interface PaperPreset {
  id: string;
  label: string;
  hint: string;
  paper?: PaperSettings;
  /** The sheet's colour (sRGB hex): New document sets the Background to it,
   *  and Document properties offers to apply it. Absent = no suggestion. */
  tint?: string;
  /** A classic (pre-v0.197.0) paper: still loads and renders, shown in the
   *  picker only while the document is on it. */
  legacy?: boolean;
}

// Procedural papers (v0.197.0, docs/procedural-papers-spec.md): sized in
// millimetres through the document DPI, so their Texture scale starts at 1.
// Colours and hints after the Watercolor Playground's paper list (MIT).
const physical = (kind: string, strength: number): PaperSettings => ({
  grainId: `paper-${kind}`, strength, scale: 1,
});

export const PAPER_PRESETS: PaperPreset[] = [
  { id: 'smooth', label: 'Smooth', hint: 'No tooth at all: a perfectly flat surface (the default)' },
  { id: 'cold', label: 'Cold Press', hint: 'Medium tooth, natural white: the all-round watercolour sheet', paper: physical('cold', 0.8), tint: '#f6f3ec' },
  { id: 'hot', label: 'Hot Press', hint: 'Pressed smooth and bright: crisp edges, little granulation', paper: physical('hot', 0.8), tint: '#f8f7f3' },
  { id: 'rough', label: 'Rough', hint: 'Deep, knobbly tooth: dry brush breaks up, pigment pools in the hollows', paper: physical('rough', 0.85), tint: '#f5f1e8' },
  { id: 'khadi', label: 'Khadi', hint: 'Handmade cotton rag: lumpy and cream, with raised fibres', paper: physical('khadi', 0.85), tint: '#efe7d6' },
  { id: 'washi', label: 'Washi', hint: 'Japanese kozo: smooth and cloudy, with long silky fibres', paper: physical('washi', 0.8), tint: '#f1ece0' },
  { id: 'laid', label: 'Laid', hint: 'Ingres-style laid lines, with chain lines every inch', paper: physical('laid', 0.8), tint: '#f2ebdb' },
  { id: 'canvas', label: 'Canvas', hint: 'Primed cotton canvas board: a fine plain weave', paper: physical('canvas', 0.3), tint: '#f3efe6' },
  { id: 'toned', label: 'Toned Sand', hint: 'Mi-Teintes-style honeycomb tooth on a warm tan sheet', paper: physical('toned', 0.55), tint: '#d9c8a6' },
  { id: 'kraft', label: 'Kraft', hint: 'Recycled brown kraft: smooth and streaky', paper: physical('kraft', 0.8), tint: '#b99872' },
  { id: 'student', label: 'Student', hint: 'Wood-pulp student paper: a regular machine-pressed texture', paper: physical('student', 0.45), tint: '#f7f7f4' },
  {
    id: 'linen', label: 'Linen',
    hint: 'Diagonal weave — finer than canvas',
    paper: { grainId: 'linen', strength: 0.7, scale: 2.6 },
  },
  // Classic papers: no longer offered, kept so older documents load as they were.
  {
    id: 'rough-classic', label: 'Rough (classic)', legacy: true,
    hint: 'The pre-0.197 cold-press tooth',
    paper: { grainId: 'rough-tooth', strength: 0.85, scale: 1 },
  },
  {
    id: 'fine-classic', label: 'Fine grain (classic)', legacy: true,
    hint: 'Light tooth — subtle, tight texture in washes',
    paper: { grainId: 'paper', strength: 0.6, scale: 0.8 },
  },
  {
    id: 'canvas-classic', label: 'Canvas (classic)', legacy: true,
    hint: 'The pre-0.197 woven cloth texture',
    paper: { grainId: 'canvas', strength: 0.75, scale: 1.3 },
  },
];

/** The picker's choices: everything current, plus a classic paper only while
 *  `currentId` is on it (so it stays selectable/visible, never offered). */
export function pickablePapers(currentId?: string): PaperPreset[] {
  return PAPER_PRESETS.filter((p) => !p.legacy || p.id === currentId);
}

/** Grain ids a preset used to ship with, so an older document still names its
 *  paper correctly instead of falling through to "Smooth". */
const LEGACY_GRAIN_IDS: Record<string, string> = { rough: 'rough-classic' };

/** Preset id for stored paper settings (matched by grainId; smooth = none). */
export function paperPresetId(paper: PaperSettings | undefined | null): string {
  if (!paper) return 'smooth';
  const byGrain = PAPER_PRESETS.find((p) => p.paper?.grainId === paper.grainId);
  return byGrain?.id ?? LEGACY_GRAIN_IDS[paper.grainId] ?? 'smooth';
}
