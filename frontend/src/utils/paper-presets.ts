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
}

export const PAPER_PRESETS: PaperPreset[] = [
  { id: 'smooth', label: 'Smooth', hint: 'Hot-press: washes spread evenly (the default)' },
  {
    id: 'rough', label: 'Rough',
    hint: 'Cold-press: broad ragged blooms, strong granulation',
    paper: { grainId: 'rough-tooth', strength: 0.85, scale: 1 },
  },
  {
    id: 'paper', label: 'Fine grain',
    hint: 'Light tooth — subtle, tight texture in washes',
    paper: { grainId: 'paper', strength: 0.6, scale: 0.8 },
  },
  {
    id: 'canvas', label: 'Canvas',
    hint: 'Woven cloth texture shows through wet paint',
    paper: { grainId: 'canvas', strength: 0.75, scale: 1.3 },
  },
  {
    id: 'linen', label: 'Linen',
    hint: 'Diagonal weave — finer than canvas',
    paper: { grainId: 'linen', strength: 0.7, scale: 2.6 },
  },
];

/** Grain ids a preset used to ship with, so an older document still names its
 *  paper correctly instead of falling through to "Smooth". */
const LEGACY_GRAIN_IDS: Record<string, string> = { rough: 'rough' };

/** Preset id for stored paper settings (matched by grainId; smooth = none). */
export function paperPresetId(paper: PaperSettings | undefined | null): string {
  if (!paper) return 'smooth';
  const byGrain = PAPER_PRESETS.find((p) => p.paper?.grainId === paper.grainId);
  return byGrain?.id ?? LEGACY_GRAIN_IDS[paper.grainId] ?? 'smooth';
}
