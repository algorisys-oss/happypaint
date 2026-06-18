import { createStore } from 'solid-js/store';

/**
 * recording-store — UI-facing state for recording mode (the engine owns the
 * actual command log). The canvas registers a toggle that starts/stops the
 * engine recorder and persists on stop; the header button reads this state.
 */

const [state, setState] = createStore<{ recording: boolean; count: number }>({
  recording: false,
  count: 0,
});

export const recordingState = state;

export function setRecording(recording: boolean, count = 0): void {
  setState({ recording, count });
}

export function setRecordingCount(count: number): void {
  setState('count', count);
}

let toggle: (() => void) | null = null;
export function registerRecordingToggle(fn: (() => void) | null): void {
  toggle = fn;
}

/** Start or stop recording (the canvas-registered handler does the real work). */
export function toggleRecording(): void {
  toggle?.();
}
