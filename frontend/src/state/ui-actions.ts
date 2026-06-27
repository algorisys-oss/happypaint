import { setTool, type Tool } from './tool-store';
import { setBrushPanelOpen, setLayersPanelOpen } from './ui-store';

/**
 * ui-actions — the replay side of the interaction track's `ui` entries. Each
 * recorded UI action (tool pick, panel toggle) maps to a real store setter, so
 * a replay re-creates the user's UI moves on the *actual* panels — menus open,
 * tools highlight — not a faked overlay.
 *
 * Only **pure UI state** is routed through here. Document mutations (blend mode,
 * opacity, layer props) stay in the command log so they're never applied twice.
 * The setters these call also record, but recording is off during replay, so
 * re-dispatching them is side-effect-free for the log.
 */
export function applyUiAction(action: string, payload: unknown): void {
  switch (action) {
    case 'tool.set':
      if (typeof payload === 'string') setTool(payload as Tool);
      break;
    case 'panel.layers':
      setLayersPanelOpen(!!payload);
      break;
    case 'panel.brush':
      setBrushPanelOpen(!!payload);
      break;
  }
}
