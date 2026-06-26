import { type Component, createResource, For, onCleanup, onMount, Show } from 'solid-js';
import Play from 'lucide-solid/icons/play';
import Video from 'lucide-solid/icons/video';
import Film from 'lucide-solid/icons/film';
import ImagePlay from 'lucide-solid/icons/image-play';
import Download from 'lucide-solid/icons/download';
import Trash2 from 'lucide-solid/icons/trash-2';
import {
  deleteRecording,
  getRecording,
  listRecordings,
  type RecordingMeta,
} from '../../storage/recording-db';
import { encodeRecording, RECORDING_EXT } from '../../storage/recording-file';
import { replayExportVideo, replayPlay, setReplayListOpen } from '../../state/replay-store';
import { pushEscape } from '../../utils/escape-stack';

/** Replays — list saved recordings with Play / Download / Delete. */
const RecordingsDialog: Component = () => {
  const [recs, { refetch }] = createResource(() => listRecordings());
  onMount(() => onCleanup(pushEscape(() => setReplayListOpen(false))));

  const download = async (m: RecordingMeta) => {
    const rec = await getRecording(m.id);
    if (!rec) return;
    const url = URL.createObjectURL(await encodeRecording(rec));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${m.name}${RECORDING_EXT}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const remove = async (m: RecordingMeta) => {
    await deleteRecording(m.id);
    void refetch();
  };
  const secs = (ms: number) => `${Math.max(1, Math.round(ms / 1000))}s`;

  return (
    <div
      class="dialog-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && setReplayListOpen(false)}
    >
      <div class="dialog" role="dialog" aria-label="Replays">
        <h2 class="dialog__title">Replays</h2>
        <Show
          when={recs() && recs()!.length > 0}
          fallback={
            <p class="replays__empty">
              No recordings yet. Hit the red ● record button, draw, then stop —
              your recording appears here to replay or download.
            </p>
          }
        >
          <ul class="replays__list">
            <For each={recs()}>
              {(m) => (
                <li class="replays__item">
                  <div class="replays__info">
                    <strong>{m.name}</strong>
                    <span>
                      {m.commandCount} steps · {secs(m.durationMs)}
                    </span>
                  </div>
                  <div class="replays__actions">
                    <button
                      class="button button--icon"
                      data-tip="Play"
                      aria-label="Play recording"
                      onClick={() => {
                        setReplayListOpen(false);
                        replayPlay(m);
                      }}
                    >
                      <Play size={16} />
                    </button>
                    <button
                      class="button button--icon replays__export-primary"
                      data-tip="Export time-lapse MP4 (recommended)"
                      aria-label="Export MP4"
                      onClick={() => {
                        setReplayListOpen(false);
                        replayExportVideo(m, 'mp4');
                      }}
                    >
                      <Video size={16} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Export time-lapse WebM"
                      aria-label="Export WebM"
                      onClick={() => {
                        setReplayListOpen(false);
                        replayExportVideo(m, 'webm');
                      }}
                    >
                      <Film size={16} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Export animated GIF"
                      aria-label="Export GIF"
                      onClick={() => {
                        setReplayListOpen(false);
                        replayExportVideo(m, 'gif');
                      }}
                    >
                      <ImagePlay size={16} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Download .happypaint-rec"
                      aria-label="Download recording"
                      onClick={() => void download(m)}
                    >
                      <Download size={16} />
                    </button>
                    <button
                      class="button button--icon"
                      data-tip="Delete"
                      aria-label="Delete recording"
                      onClick={() => void remove(m)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div class="dialog__actions">
          <button class="button button--primary" onClick={() => setReplayListOpen(false)}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default RecordingsDialog;
