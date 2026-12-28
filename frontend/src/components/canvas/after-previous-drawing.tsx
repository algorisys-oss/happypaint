import { createSignal, onCleanup, type ParentComponent, Show } from 'solid-js';
import { liveGl, whenEditorReleased } from '../../engine/renderer/gl-contexts';
import { gpuProfile } from '../../engine/renderer/gpu-profile';

/** Longest the next drawing waits for the last one's final save. */
const MAX_WAIT_MS = 20000;

/**
 * Shows its children (the drawing's canvas) once the drawing before it has
 * given its graphics back (v0.267.0). A closing drawing keeps its textures
 * until its last save has read them; on an iPad, building the next drawing's
 * textures alongside put both on the GPU at once and the device reset
 * graphics. Phones and tablets (`gpuProfile.holdMemory`) wait; desktops,
 * with memory to spare, open the next drawing straight away as before.
 */
export const AfterPreviousDrawing: ParentComponent = (props) => {
  const wait = gpuProfile.holdMemory && !!liveGl('editor');
  const [ready, setReady] = createSignal(!wait);
  if (wait) {
    let alive = true;
    onCleanup(() => {
      alive = false;
    });
    void whenEditorReleased(MAX_WAIT_MS).then(() => {
      if (alive) setReady(true);
    });
  }
  return (
    <Show
      when={ready()}
      fallback={
        <p class="editor__handoff" data-testid="drawing-handoff" role="status">
          Saving the last drawing…
        </p>
      }
    >
      {props.children}
    </Show>
  );
};
