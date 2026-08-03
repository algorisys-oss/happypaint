import type { StoredWorkspace } from '../storage/document-db';

/**
 * last-used — app-level "pick up where you left off" for NEW documents.
 *
 * Per-document workspace restore (v0.131.0) covers reopening a document; this
 * covers *creating* one: the tool, brush (full settings snapshot, same
 * rationale as the per-doc form — survives a deleted custom brush) and colour
 * you last painted with become the starting state of the next new document,
 * across reloads. Deliberately excludes viewport and layer id — those are
 * meaningless outside their document. localStorage, best-effort (private
 * mode / quota failures fall back to the built-in defaults).
 */

const KEY = 'happypaint:last-used';

export type LastUsed = Pick<
  StoredWorkspace,
  'tool' | 'brush' | 'colorHex' | 'sizeByTool' | 'opacityByTool' | 'brushByTool'
>;

/** Persist the app-level last-used slice of a workspace snapshot. */
export function saveLastUsed(ws: StoredWorkspace): void {
  try {
    const slice: LastUsed = {
      tool: ws.tool,
      brush: ws.brush,
      colorHex: ws.colorHex,
      // Per-tool brush memory carries to a NEW document too — the eraser you
      // sized up (and chose) stays that way, same as the brush in your hand.
      sizeByTool: ws.sizeByTool,
      opacityByTool: ws.opacityByTool,
      brushByTool: ws.brushByTool,
    };
    localStorage.setItem(KEY, JSON.stringify(slice));
  } catch {
    // Best-effort — never let a storage failure interrupt painting.
  }
}

/** The last-used defaults for a document without its own workspace, or null. */
export function loadLastUsed(): LastUsed | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as LastUsed;
    return typeof v === 'object' && v !== null ? v : null;
  } catch {
    return null;
  }
}
