import { createStore } from 'solid-js/store';

/**
 * recording-store — UI-facing state for recording mode (the engine owns the
 * actual command log). The canvas registers a toggle that starts/stops the
 * engine recorder and persists on stop; the header button reads this state.
 */

const [state, setState] = createStore<{
  recording: boolean;
  count: number;
  /** Full-UI screencast capture (getDisplayMedia) in progress. */
  screenCapturing: boolean;
}>({
  recording: false,
  count: 0,
  screenCapturing: false,
});

export const recordingState = state;

export function setRecording(recording: boolean, count = 0): void {
  setState({ recording, count });
}

export function setRecordingCount(count: number): void {
  setState('count', count);
}

export function setScreenCapturing(on: boolean): void {
  setState('screenCapturing', on);
}

let toggle: (() => void) | null = null;
export function registerRecordingToggle(fn: (() => void) | null): void {
  toggle = fn;
}

/** Start or stop recording (the canvas-registered handler does the real work). */
export function toggleRecording(): void {
  toggle?.();
}

let screenToggle: (() => void) | null = null;
export function registerScreenCaptureToggle(fn: (() => void) | null): void {
  screenToggle = fn;
}

/** Start or stop a full-UI screencast capture. */
export function toggleScreenCapture(): void {
  screenToggle?.();
}

/**
 * UI-action recorder bridge. Store setters call `recordUiAction` when the user
 * picks a tool / toggles a panel; the canvas registers a sink that forwards to
 * the engine's interaction track. Decoupled this way so stores never import the
 * engine. No-op (and zero cost) when nothing is recording.
 */
let uiRecorder: ((action: string, payload: unknown) => void) | null = null;
export function registerUiActionRecorder(
  fn: ((action: string, payload: unknown) => void) | null,
): void {
  uiRecorder = fn;
}

export function recordUiAction(action: string, payload: unknown): void {
  uiRecorder?.(action, payload);
}
