import { type Component, createResource, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import Play from 'lucide-solid/icons/play';
import Video from 'lucide-solid/icons/video';
import Film from 'lucide-solid/icons/film';
import ImagePlay from 'lucide-solid/icons/image-play';
import MonitorPlay from 'lucide-solid/icons/monitor-play';
import Download from 'lucide-solid/icons/download';
import Trash2 from 'lucide-solid/icons/trash-2';
import {
  deleteRecording,
  getRecording,
  getScreenVideo,
  listRecordings,
  type RecordingMeta,
} from '../../storage/recording-db';
import { encodeRecording, RECORDING_EXT } from '../../storage/recording-file';
import { replayExportVideo, replayPlay, setReplayListOpen } from '../../state/replay-store';
import { pushEscape } from '../../utils/escape-stack';
import { fallbackNote, saveRendered } from '../../storage/save-file';
import { flashNotice } from '../../state/ui-store';

/** File extension for a screencast blob's mime type. */
const screenExt = (mime?: string) => (mime && mime.includes('mp4') ? 'mp4' : 'webm');

/** Replays — list saved recordings with Play / Download / Delete. */
const RecordingsDialog: Component = () => {
  const [recs, { refetch }] = createResource(() => listRecordings());
  // In-dialog player for `screen` (screencast) recordings.
  const [videoUrl, setVideoUrl] = createSignal<string | null>(null);
  const closeVideo = () => {
    const url = videoUrl();
    if (url) URL.revokeObjectURL(url);
    setVideoUrl(null);
  };
  onMount(() => onCleanup(pushEscape(() => (videoUrl() ? closeVideo() : setReplayListOpen(false)))));
  onCleanup(closeVideo);

  const playScreen = async (m: RecordingMeta) => {
    const blob = await getScreenVideo(m.id);
    if (!blob) return;
    closeVideo();
    setVideoUrl(URL.createObjectURL(blob));
  };
  /** Save a recording to disk, asking where (storage/save-file). */
  const download = async (m: RecordingMeta) => {
    const screen = m.kind === 'screen';
    const ext = screen ? `.${screenExt(m.mime)}` : RECORDING_EXT;
    const format = screen
      ? { description: 'Screen recording', mime: `video/${screenExt(m.mime)}` /* no codecs=… — the picker rejects parameters */, ext }
      : { description: 'HappyPaint recording', mime: 'application/octet-stream', ext };
    const out = await saveRendered(`${m.name}${ext}`, format, async () => {
      if (screen) return getScreenVideo(m.id);
      const rec = await getRecording(m.id);
      return rec ? encodeRecording(rec) : null;
    });
    const note = fallbackNote(out);
    if (note) flashNotice(note, 6000);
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
                      <Show
                        when={m.kind === 'screen'}
                        fallback={`${m.commandCount} steps · ${secs(m.durationMs)}`}
                      >
                        Screen capture · full UI video
                      </Show>
                    </span>
                  </div>
                  <div class="replays__actions">
                    <Show
                      when={m.kind === 'screen'}
                      fallback={
                        <>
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
                        </>
                      }
                    >
                      <button
                        class="button button--icon"
                        data-tip="Play screencast"
                        aria-label="Play screencast"
                        onClick={() => void playScreen(m)}
                      >
                        <MonitorPlay size={16} />
                      </button>
                    </Show>
                    <button
                      class="button button--icon"
                      data-tip={m.kind === 'screen' ? 'Download video' : 'Download .happypaint-rec'}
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
      <Show when={videoUrl()}>
        <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeVideo()}>
          <div class="dialog" role="dialog" aria-label="Screencast playback">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video class="replays__video" src={videoUrl()!} controls autoplay />
            <div class="dialog__actions">
              <button class="button button--primary" onClick={closeVideo}>
                Close
              </button>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
};

export default RecordingsDialog;
