/**
 * font-axes — the variation-axis values the browser draws text at, so a
 * variable font's outlines (Create Outlines, PDF text) are the instance the
 * canvas used, not the font's default (v0.241.18).
 */

export type FontAxes = Record<string, { min: number; default: number; max: number }>;

/**
 * `wght` from the weight we ask for (400 / 700); `opsz` from the size in
 * CSS px (`font-optical-sizing: auto`; measured in Chrome: at 20 px, outlines
 * from opsz 20 miss 2–3 % of the drawn ink, from 14 or 15 (pt) 12–19 %);
 * `ital` from italic (CSS Fonts 4; no test font has the axis); `wdth` at
 * 100 % (we never set `font-stretch`). Each is clamped to its axis; other
 * axes keep their defaults, as the browser leaves them. Null when nothing
 * differs from the font's defaults (use the font as it is).
 */
export function browserAxes(axes: FontAxes, piece: { bold: boolean; italic: boolean; size: number }): Record<string, number> | null {
  const want: Record<string, number> = {};
  if (axes.wght) want.wght = piece.bold ? 700 : 400;
  if (axes.opsz) want.opsz = piece.size;
  if (axes.ital) want.ital = piece.italic ? 1 : 0;
  if (axes.wdth) want.wdth = 100;
  let differs = false;
  for (const [tag, v] of Object.entries(want)) {
    const a = axes[tag];
    want[tag] = Math.max(a.min, Math.min(a.max, v));
    if (want[tag] !== a.default) differs = true;
  }
  return differs ? want : null;
}
