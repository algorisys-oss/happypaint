import type { PaperSettings } from '../engine/paint-engine';

/**
 * paper-presets — the document paper choices (wet-sim texture), shared by the
 * New-drawing dialog and Document properties (papers are changeable on
 * existing documents since v0.136.4). Scale enlarges the grain tile so each
 * pattern reads at painting size — at native 1× they all collapse into the
 * same per-pixel speckle (v0.136.2 lesson).
 */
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
    paper: { grainId: 'rough', strength: 0.85, scale: 2.2 },
  },
  {
    id: 'paper', label: 'Fine grain',
    hint: 'Light tooth — subtle, tight texture in washes',
    paper: { grainId: 'paper', strength: 0.6, scale: 1.2 },
  },
  {
    id: 'canvas', label: 'Canvas',
    hint: 'Woven cloth texture shows through wet paint',
    paper: { grainId: 'canvas', strength: 0.75, scale: 3.2 },
  },
  {
    id: 'linen', label: 'Linen',
    hint: 'Diagonal weave — finer than canvas',
    paper: { grainId: 'linen', strength: 0.7, scale: 2.6 },
  },
];

/** Preset id for stored paper settings (matched by grainId; smooth = none). */
export function paperPresetId(paper: PaperSettings | undefined | null): string {
  if (!paper) return 'smooth';
  return PAPER_PRESETS.find((p) => p.paper?.grainId === paper.grainId)?.id ?? 'smooth';
}
