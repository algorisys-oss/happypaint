import type { BrushSettings } from '../brush/brush-presets';

/**
 * replay-brush — the brush a recorded stroke is replayed with.
 *
 * Since v0.204.17 a live stroke pins the stabilizer's string length to the zoom
 * it is drawn at (`stabilizer.viewScale`), and a recorded stroke carries that
 * value so it replays exactly. Recordings made before then don't carry it, and
 * their strokes were drawn with an effective value of 1; filling in the
 * *current* zoom instead changed the string length, so the replayed strokes
 * drifted from the original at any zoom but 100% (review follow-up N4).
 */
export function replayBrush(brush: BrushSettings): BrushSettings {
  const st = brush.stabilizer;
  if (!st?.enabled || st.viewScale !== undefined) return brush;
  return { ...brush, stabilizer: { ...st, viewScale: 1 } };
}
