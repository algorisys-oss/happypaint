import { type Component, Show } from 'solid-js';
import Play from 'lucide-solid/icons/play';
import Pause from 'lucide-solid/icons/pause';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import GitBranch from 'lucide-solid/icons/git-branch';
import X from 'lucide-solid/icons/x';
import {
  replayBranch,
  replayCancelExport,
  replayExit,
  replayPause,
  replayRestart,
  replayResume,
  replaySeek,
  replaySetSpeed,
  replayState,
} from '../../state/replay-store';

const SPEEDS = [1, 2, 4, 8, 16];

/** Floating transport shown while a replay is playing. */
const ReplayBar: Component = () => {
  const secs = (ms: number) => Math.round(ms / 1000);
  const finished = () =>
    !replayState.playing && replayState.total > 0 && replayState.index >= replayState.total;

  return (
    <>
      <Show when={replayState.exporting}>
        <div class="replay-bar" role="status" aria-label="Exporting video">
          <span class="replay-bar__time">Exporting video…</span>
          <div class="replay-bar__track">
            <div class="replay-bar__fill" style={{ width: `${Math.round(replayState.exportPct * 100)}%` }} />
          </div>
          <span class="replay-bar__time">{Math.round(replayState.exportPct * 100)}%</span>
          <button class="button button--icon" aria-label="Cancel export" onClick={() => replayCancelExport()}>
            <X size={16} />
          </button>
        </div>
      </Show>
      <Show when={replayState.active && !replayState.exporting}>
        <div class="replay-bar" role="group" aria-label="Replay controls">
        <button
          class="button button--icon"
          aria-label={finished() ? 'Replay again' : replayState.playing ? 'Pause' : 'Play'}
          onClick={() =>
            finished() ? replayRestart() : replayState.playing ? replayPause() : replayResume()
          }
        >
          {finished() ? (
            <RotateCcw size={16} />
          ) : replayState.playing ? (
            <Pause size={16} />
          ) : (
            <Play size={16} />
          )}
        </button>
        <input
          class="replay-bar__scrub"
          type="range"
          min="0"
          max={Math.max(1, replayState.durationMs)}
          step="1"
          value={replayState.elapsedMs}
          aria-label="Seek"
          onInput={(e) => replaySeek(Number(e.currentTarget.value))}
        />
        <span class="replay-bar__time">
          {secs(replayState.elapsedMs)}s / {secs(replayState.durationMs)}s
        </span>
        <select
          class="replay-bar__speed"
          aria-label="Playback speed"
          value={String(replayState.speed)}
          onChange={(e) => replaySetSpeed(Number(e.currentTarget.value))}
        >
          {SPEEDS.map((s) => (
            <option value={String(s)}>{s}×</option>
          ))}
        </select>
        <button
          class="button button--icon"
          data-tip="Branch: save this point as a new document & open it"
          aria-label="Branch to a new document"
          onClick={() => replayBranch()}
        >
          <GitBranch size={16} />
        </button>
        <button class="button button--icon" aria-label="Exit replay" onClick={() => replayExit()}>
          <X size={16} />
        </button>
        </div>
      </Show>
    </>
  );
};

export default ReplayBar;
