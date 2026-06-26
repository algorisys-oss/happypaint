import { createStore } from 'solid-js/store';
import type { RecordingMeta } from '../storage/recording-db';

/**
 * replay-store — UI state for the recordings list + in-app replay player. The
 * canvas registers a controller that does the real work (load a recording's
 * start state, step the command log, restore the user's document on exit).
 */

interface ReplayState {
  /** Recordings list modal open. */
  listOpen: boolean;
  /** The recording currently being replayed (null = not replaying). */
  active: RecordingMeta | null;
  playing: boolean;
  /** Command cursor / total, and elapsed / duration (ms) for the timeline. */
  index: number;
  total: number;
  elapsedMs: number;
  durationMs: number;
  /** Playback speed multiplier. */
  speed: number;
  /** Video export in progress + its 0..1 progress. */
  exporting: boolean;
  exportPct: number;
}

const [state, setState] = createStore<ReplayState>({
  listOpen: false,
  active: null,
  playing: false,
  index: 0,
  total: 0,
  elapsedMs: 0,
  durationMs: 0,
  speed: 4,
  exporting: false,
  exportPct: 0,
});

export const replayState = state;

export function setReplayListOpen(open: boolean): void {
  setState('listOpen', open);
}

export function patchReplay(patch: Partial<ReplayState>): void {
  setState(patch);
}

export interface ReplayController {
  play: (meta: RecordingMeta) => void;
  pause: () => void;
  resume: () => void;
  setSpeed: (speed: number) => void;
  seek: (ms: number) => void;
  restart: () => void;
  branch: () => void;
  exit: () => void;
  exportVideo: (meta: RecordingMeta, format: 'webm' | 'mp4' | 'gif') => void;
  cancelExport: () => void;
}

let ctrl: ReplayController | null = null;
export function registerReplayController(c: ReplayController | null): void {
  ctrl = c;
}

export const replayPlay = (m: RecordingMeta): void => ctrl?.play(m);
export const replayPause = (): void => ctrl?.pause();
export const replayResume = (): void => ctrl?.resume();
export const replaySetSpeed = (s: number): void => ctrl?.setSpeed(s);
export const replaySeek = (ms: number): void => ctrl?.seek(ms);
export const replayRestart = (): void => ctrl?.restart();
export const replayBranch = (): void => ctrl?.branch();
export const replayExit = (): void => ctrl?.exit();
export const replayExportVideo = (m: RecordingMeta, format: 'webm' | 'mp4' | 'gif'): void =>
  ctrl?.exportVideo(m, format);
export const replayCancelExport = (): void => ctrl?.cancelExport();
