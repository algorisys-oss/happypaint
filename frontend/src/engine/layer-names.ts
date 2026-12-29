/**
 * layer-names — default names for new layers and groups (v0.271.2).
 *
 * The next number is one past the highest "<prefix> N" already in the
 * drawing. A counter per session repeated names: it started again at 1 on
 * every page load, so a reopened drawing with Layer 1–5 got a second
 * "Layer 2" (bug report 2026-12-30). Panels already worked this way
 * (`nextPanelName`). Pure, no imports: testable without a GL context.
 */
export function nextNumberedName(prefix: string, names: Iterable<string>): string {
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`);
  let n = 0;
  for (const name of names) {
    const m = re.exec(name);
    if (!m) continue;
    const v = Number(m[1]);
    // A number too big to count past exactly is ignored, not trusted.
    if (Number.isSafeInteger(v) && v < Number.MAX_SAFE_INTEGER) n = Math.max(n, v);
  }
  return `${prefix} ${n + 1}`;
}
