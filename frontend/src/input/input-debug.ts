/**
 * input-debug — on-screen pointer event log for diagnosing device-specific
 * input bugs (e.g. iPadOS Safari dropping events on fast Apple Pencil taps).
 * Enable by opening the app with ?debug in the query string:
 *   https://…/happypaint/?debug#/editor/…
 */

const MAX_LINES = 26;

export interface InputDebug {
  log(line: string): void;
  dispose(): void;
}

export function createInputDebug(): InputDebug | null {
  if (!new URLSearchParams(window.location.search).has('debug')) return null;

  const el = document.createElement('div');
  el.style.cssText = [
    'position:fixed',
    'left:4px',
    'bottom:4px',
    'z-index:9999',
    'max-width:70vw',
    'padding:4px 6px',
    'background:rgba(0,0,0,0.75)',
    'color:#9f9',
    'font:10px/1.35 ui-monospace,Menlo,monospace',
    'white-space:pre',
    'pointer-events:none',
    'border-radius:6px',
  ].join(';');
  document.body.appendChild(el);

  const lines: string[] = [];
  return {
    log(line: string) {
      lines.push(line);
      if (lines.length > MAX_LINES) lines.shift();
      el.textContent = lines.join('\n');
    },
    dispose() {
      el.remove();
    },
  };
}
