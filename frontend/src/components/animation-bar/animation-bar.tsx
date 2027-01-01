import { type Component, createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { keyTimes } from '../../engine/anim/motion';
import Play from 'lucide-solid/icons/play';
import Pause from 'lucide-solid/icons/pause';
import SkipBack from 'lucide-solid/icons/skip-back';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Plus from 'lucide-solid/icons/plus';
import X from 'lucide-solid/icons/x';
import EllipsisVertical from 'lucide-solid/icons/ellipsis-vertical';
import Layers2 from 'lucide-solid/icons/layers-2';
import Download from 'lucide-solid/icons/download';
import CheckSquare from 'lucide-solid/icons/square-check-big';
import Timer from 'lucide-solid/icons/timer';
import Scissors from 'lucide-solid/icons/scissors';
import BetweenHorizontalStart from 'lucide-solid/icons/between-horizontal-start';
import Copy from 'lucide-solid/icons/copy';
import Trash2 from 'lucide-solid/icons/trash-2';
import Flag from 'lucide-solid/icons/flag';
import Diamond from 'lucide-solid/icons/diamond';
import MotionPanel from './motion-panel';
import { trackTimelineTouch } from './key-actions';
import { motionTarget, selectedKeyTimes } from '../../state/animation-motion';
import {
  motionOnCanvas, setMotionDrag } from '../../state/animation-store';
import {
  addFrameAfterCurrent,
  addInbetweens,
  addMarkerAtPlayhead,
  animationState,
  buildFrameSource,
  clearMarkRange,
  currentFrame,
  deleteFrames,
  duplicateFrames,
  firstFrame,
  frames,
  gotoFrame,
  hasMarkRange,
  invertFrameSelection,
  isFrameSelected,
  convertToTracks,
  startTracks,
  hasPegs,
  inTracksMode,
  isOnionNeighbourMuted,
  MARKER_COLORS,
  onionGhosts,
  pegFor,
  resetAllPegs,
  resetPeg,
  ONION_AFTER,
  ONION_BEFORE,
  ONION_MAX,
  playRange,
  removeMarker,
  renameMarker,
  roleIds,
  selectAllFrames,
  selectedFrameIds,
  setAnimSettings,
  setAnimationEnabled,
  setFramesDuration,
  setMarkerColor,
  setMarkIn,
  setMarkOut,
  setPeg,
  setPegMode,
  setPegTarget,
  setPlaying,
  setSlot,
  splitFrames,
  setScrubbing,
  setSelectMode,
  tapFrame,
  toggleOnion,
  toggleOnionNeighbour,
  totalSlots,
} from '../../state/animation-store';
import { setTimelineMetric, settingsState } from '../../state/settings-store';
import { ANIM_EXT, exportAnimation, exportStandaloneHtml, type AnimFormat } from '../../storage/animation-export';
import { toolState } from '../../state/tool-store';
import { flashNotice } from '../../state/ui-store';
import { fallbackNote, saveRendered, type SaveFormat } from '../../storage/save-file';
import {
  deleteLayer,
  documentState,
  findLayerMeta,
  duplicateLayer,
  layerThumbnail,
  moveNodeTo,
  setActiveLayer,
  setNodeAnimMeta,
} from '../../state/document-store';
import { fitThumb } from '../../utils/thumb-fit';
import TrackGrid from './track-grid';
import './animation-bar.css';

/**
 * AnimationBar — Animation Assist timeline: a time-linear ruler you can scrub,
 * frame thumbnails (tap to select, drag to reorder, ⋯ menu for
 * duplicate/delete/hold/roles), a multi-frame selection with the retiming ops
 * (duration, split, in-betweens), role chips for background–foreground layers,
 * and the transport (play/pause, fps, loop). Frames are the document's
 * top-level layers, bottom of the stack = frame 1 (leftmost).
 *
 * The ruler is deliberately NOT aligned to the thumbnails: thumbnails are
 * fixed-width so a drawing stays recognisable, while the ruler is linear in
 * time so a held frame *looks* held. Two rows, two jobs.
 */

/** Frame-thumbnail box; the frame is fitted inside it at the document's aspect
 *  ratio, same as the layer panel (`fitThumb`). */
/** The Save dialog's file type for each animation export. */
const ANIM_SAVE_FORMAT: Record<AnimFormat | 'html', SaveFormat> = {
  gif: { description: 'GIF animation', mime: 'image/gif', ext: '.gif' },
  mp4: { description: 'MP4 video', mime: 'video/mp4', ext: '.mp4' },
  webm: { description: 'WebM video', mime: 'video/webm', ext: '.webm' },
  'png-zip': { description: 'ZIP of PNG frames', mime: 'application/zip', ext: '.zip' },
  html: { description: 'Web page', mime: 'text/html', ext: '.html' },
};

const THUMB_W = 56;
const THUMB_H = 42;
const thumbSize = () => fitThumb(THUMB_W, THUMB_H, documentState.docWidth, documentState.docHeight);

/** Durations offered by the timing menus, in timeline slots. */
const DURATIONS = [1, 2, 3, 4, 6, 8, 12];

const FrameThumb: Component<{ id: string }> = (props) => {
  let ref: HTMLCanvasElement | undefined;
  createEffect(() => {
    void documentState.contentVersion; // repaint when pixels change
    const { width, height } = thumbSize();
    const px = layerThumbnail(props.id, width, height);
    const ctx = ref?.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      if (px) ctx.putImageData(new ImageData(px, width, height), 0, 0);
    }
  });
  return (
    <canvas
      ref={ref}
      class="anim-bar__thumb-canvas"
      width={thumbSize().width}
      height={thumbSize().height}
    />
  );
};

/**
 * The time ruler: one cell per timeline slot, so a frame held for 4 slots is
 * four cells wide. Drag it to scrub. Cells flex to fill the bar and fall back
 * to a scrollable minimum when there are more slots than pixels.
 */
const Ruler: Component = () => {
  let el: HTMLDivElement | undefined;
  const slotAt = (clientX: number): number => {
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const per = el.scrollWidth / Math.max(1, totalSlots());
    return Math.floor((clientX - r.left + el.scrollLeft) / Math.max(1, per));
  };
  let scrubbing = false;
  const onDown = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    e.preventDefault();
    scrubbing = true;
    setScrubbing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    setSlot(slotAt(e.clientX));
  };
  const onMove = (e: PointerEvent) => {
    if (scrubbing) setSlot(slotAt(e.clientX));
  };
  const end = () => {
    scrubbing = false;
    setScrubbing(false);
  };
  /** Frame ordinal starting at each slot, or null mid-hold. */
  const startsAt = (slot: number): number | null => {
    const i = frames().findIndex((f) => f.firstSlot === slot);
    return i < 0 ? null : i + 1;
  };
  const markerAt = (slot: number) => animationState.markers.find((m) => m.slot === slot);
  return (
    <div
      class="anim-bar__ruler"
      ref={el}
      role="slider"
      aria-label="Timeline"
      aria-valuemin={1}
      aria-valuemax={totalSlots()}
      aria-valuenow={animationState.slot + 1}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <For each={Array.from({ length: totalSlots() }, (_, i) => i)}>
        {(slot) => (
          <span
            class="anim-bar__slot"
            classList={{
              'is-current': animationState.slot === slot,
              'is-frame-start': startsAt(slot) !== null,
              // Outside the mark-in/out range: dimmed, since playback skips it.
              'is-outside': hasMarkRange() && (slot < playRange().lo || slot > playRange().hi),
            }}
          >
            <Show when={startsAt(slot) !== null}>
              <span class="anim-bar__slot-num">{startsAt(slot)}</span>
            </Show>
            <Show when={markerAt(slot)}>
              {(m) => (
                <span
                  class="anim-bar__marker"
                  style={{ background: m().color }}
                  data-tip={`${m().name} — frame ${slot + 1}`}
                  aria-label={`Marker ${m().name}`}
                />
              )}
            </Show>
            <Show when={keyTimes(motionTarget()?.animMotion).includes(slot)}>
              <span class="anim-bar__key" classList={{ 'is-selected': selectedKeyTimes().includes(slot) }} data-testid={`anim-key-${slot}`} aria-label={`Motion key at frame ${slot + 1}`} />
            </Show>
          </span>
        )}
      </For>
    </div>
  );
};

/** '#rrggbb' for a normalised rgb triple (the ghost tint on a pip). */
const rgbToCss = (c: [number, number, number]): string =>
  `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;

/** How a frame reads on a button: its ordinal, e.g. "3". */
const frameLabel = (id: string): string => {
  const i = frames().findIndex((f) => f.id === id);
  return i < 0 ? '?' : String(i + 1);
};

/** Signed neighbour distances for the onion bar: −N … −1, +1 … +M. */
const onionDistances = (): number[] => {
  const { onionBefore, onionAfter } = animationState.settings;
  const out: number[] = [];
  for (let d = onionBefore; d >= 1; d--) out.push(-d);
  for (let d = 1; d <= onionAfter; d++) out.push(d);
  return out;
};

const AnimationBar: Component<{ docWidth: number; docHeight: number }> = (props) => {
  const [menuFor, setMenuFor] = createSignal<string | null>(null);
  const [onionOpen, setOnionOpen] = createSignal(false);
  const [exportOpen, setExportOpen] = createSignal(false);
  const [exporting, setExporting] = createSignal(0); // 0 = idle, else 1..100 %
  const [exportBg, setExportBg] = createSignal('transparent'); // 'transparent' | hex
  const [exportRangeOnly, setExportRangeOnly] = createSignal(false);
  const [menuPos, setMenuPos] = createSignal<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragId, setDragId] = createSignal<string | null>(null);
  // Select mode lives in the store: the strip and the track grid select the
  // same ids, so both surfaces have to see (and set) the same switch.
  const selectMode = () => animationState.selectMode;
  const [durationOpen, setDurationOpen] = createSignal(false);
  const [splitOpen, setSplitOpen] = createSignal(false);
  const [markersOpen, setMarkersOpen] = createSignal(false);
  const [motionOpen, setMotionOpen] = createSignal(false);
  let stripEl: HTMLDivElement | undefined;

  const activeVector = () => (documentState.activeLayerId ? findLayerMeta(documentState.activeLayerId)?.paths : undefined);

  // Close the frame menu on outside presses.
  const onOutside = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (!t.closest('.anim-bar__menu-wrap')) setMenuFor(null);
    if (!t.closest('.anim-bar__onion-wrap')) setOnionOpen(false);
    if (!t.closest('.anim-bar__export-wrap')) setExportOpen(false);
    if (!t.closest('.anim-bar__dur-wrap')) setDurationOpen(false);
    if (!t.closest('.anim-bar__split-wrap')) setSplitOpen(false);
    if (!t.closest('.anim-bar__markers-wrap')) setMarkersOpen(false);
    // Motion stays up while you scrub, step frames or pick a track: those are
    // how you get to the next pose. Only a press outside the bar closes it.
    // While Move on canvas or a route is on, the canvas drag IS the panel's work, so it
    // stays up until the mode is turned off.
    // Nor does picking the next shape to move, or grouping some (v0.276.0).
    const shapes = toolState.tool === 'vselect' && !!activeVector();
    if (!t.closest('.anim-bar') && !motionOnCanvas() && !shapes) setMotionOpen(false);
  };
  createEffect(() => {
    if (menuFor() || onionOpen() || exportOpen() || durationOpen() || splitOpen() || markersOpen() || motionOpen()) {
      document.addEventListener('pointerdown', onOutside);
    } else document.removeEventListener('pointerdown', onOutside);
  });
  onCleanup(() => document.removeEventListener('pointerdown', onOutside));
  let barEl: HTMLDivElement | undefined;
  onMount(() => {
    if (barEl) onCleanup(trackTimelineTouch(barEl));
  });
  // Undoing a paste that lengthened the timeline can leave the playhead past
  // the end. Checked after the edit is over: a step can shrink it in passing.
  createEffect(() => {
    const past = () => totalSlots() > 0 && animationState.slot >= totalSlots();
    if (past()) queueMicrotask(() => past() && setSlot(totalSlots() - 1));
  });

  const frameOrdinal = () => {
    const f = currentFrame();
    return f ? frames().findIndex((x) => x.id === f.id) + 1 : 0;
  };
  const selectFrame = (id: string) => {
    const f = frames().find((x) => x.id === id);
    if (!f) return;
    setSlot(f.firstSlot);
    setActiveLayer(id);
  };
  /** A tap on a thumbnail: pick the frame, or add it to the batch selection. */
  const onTapFrame = (id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    if (!tapFrame(id, e)) selectFrame(id);
  };
  /** Run a batch op and say so when some frames couldn't take part. */
  const runOp = (label: string, op: () => number, why: string) => {
    const asked = selectedFrameIds().length;
    const done = op();
    if (done === 0) flashNotice(`Nothing to ${label.toLowerCase()} — ${why}`);
    else if (done < asked) flashNotice(`${label}: ${done} of ${asked} — ${why}`);
    else flashNotice(`${label}: ${done} frame${done === 1 ? '' : 's'}`);
  };
  /** Readout in frames or seconds, per the timeline metric setting. */
  const readout = () => {
    if (settingsState.timelineMetric === 'seconds') {
      const fps = Math.max(1, animationState.settings.fps);
      return `${(animationState.slot / fps).toFixed(2)}s / ${(totalSlots() / fps).toFixed(2)}s`;
    }
    return `${frameOrdinal()}/${frames().length}`;
  };
  /** The node's index within the top-level layer list (moveNodeTo target). */
  const topIndex = (id: string) => documentState.layers.findIndex((n) => n.id === id);

  // ── Drag-to-reorder (pointer, >6px threshold; live adjacent swaps) ──
  let from: string | null = null;
  let startX = 0;
  let dragging = false;
  const onThumbDown = (id: string, e: PointerEvent & { currentTarget: HTMLElement }) => {
    e.preventDefault();
    from = id;
    startX = e.clientX;
    dragging = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onThumbMove = (e: PointerEvent) => {
    if (!from) return;
    if (!dragging && Math.abs(e.clientX - startX) > 6) {
      dragging = true;
      setDragId(from);
    }
    if (!dragging || !stripEl) return;
    for (const el of stripEl.querySelectorAll<HTMLElement>('[data-frame]')) {
      const r = el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right) {
        const overId = el.dataset.frame!;
        if (overId !== from) moveNodeTo(from, null, topIndex(overId));
        break;
      }
    }
  };
  const onThumbUp = (id: string, e?: PointerEvent) => {
    if (from && !dragging) {
      onTapFrame(id, {
        shiftKey: e?.shiftKey ?? false,
        ctrlKey: e?.ctrlKey ?? false,
        metaKey: e?.metaKey ?? false,
      });
    }
    from = null;
    dragging = false;
    setDragId(null);
  };

  const runExport = async (format: AnimFormat | 'html') => {
    setExportOpen(false);
    if (totalSlots() === 0) return;
    try {
      const name = (documentState.documentName || 'animation').replace(/[^\w\- ]+/g, '').trim() || 'animation';
      const ext = format === 'html' ? 'html' : ANIM_EXT[format];
      // Ask where first (the dialog needs the click), then render into it.
      const out = await saveRendered(`${name}.${ext}`, ANIM_SAVE_FORMAT[format], async () => {
        setExporting(1);
        const src = buildFrameSource(props.docWidth, props.docHeight, exportRangeOnly() && hasMarkRange());
        const onProgress = (done: number, total: number) => setExporting(Math.max(1, Math.round((done / total) * 100)));
        const opts = { fps: animationState.settings.fps, onProgress, background: exportBg() };
        return format === 'html'
          ? exportStandaloneHtml(src, { ...opts, title: name })
          : exportAnimation(src, format, opts);
      });
      if (out.kind === 'cancelled') return;
      flashNotice(
        fallbackNote(out) ?? (format === 'html' ? 'Exported standalone HTML' : `Exported ${format.toUpperCase()}`),
        out.kind === 'downloaded' && out.fallback ? 6000 : undefined,
      );
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(0);
    }
  };

  const holdOf = (id: string) => documentState.layers.find((n) => n.id === id)?.holdFrames ?? 1;
  const nameOf = (id: string) => documentState.layers.find((n) => n.id === id)?.name ?? '';

  return (
    <div class="anim-bar" ref={barEl} role="toolbar" aria-label="Animation">
      <Show when={totalSlots() > 0 && !inTracksMode()}>
        <Ruler />
      </Show>
      <Show when={inTracksMode()}>
        <TrackGrid />
      </Show>
      <div class="anim-bar__strip" ref={stripEl}>
        <For each={roleIds()}>
          {(id) => (
            <span
              class="anim-bar__role-chip"
              data-tip={`${nameOf(id)} — shows in every frame`}
            >
              {documentState.layers.find((n) => n.id === id)?.animRole === 'background' ? 'BG' : 'FG'}
              <button aria-label={`Clear role on ${nameOf(id)}`} onClick={() => setNodeAnimMeta(id, { animRole: null })}>
                <X size={9} />
              </button>
            </span>
          )}
        </For>
        <For each={frames()}>
          {(f, i) => (
            <span
              class="anim-bar__frame"
              classList={{
                'is-current': currentFrame()?.id === f.id,
                'is-dragging': dragId() === f.id,
                'is-selected': isFrameSelected(f.id),
              }}
              data-frame={f.id}
            >
              <span
                class="anim-bar__thumb"
                role="button"
                aria-label={`Frame ${i() + 1}`}
                aria-pressed={isFrameSelected(f.id)}
                onPointerDown={(e) => onThumbDown(f.id, e)}
                onPointerMove={onThumbMove}
                onPointerUp={(e) => onThumbUp(f.id, e)}
                onPointerCancel={() => onThumbUp('')}
              >
                <FrameThumb id={f.id} />
                <span class="anim-bar__num">{i() + 1}</span>
                <Show when={f.hold > 1}>
                  <span class="anim-bar__hold">×{f.hold}</span>
                </Show>
              </span>
              <Show when={currentFrame()?.id === f.id}>
                <span class="anim-bar__menu-wrap">
                  <button
                    class="anim-bar__frame-menu-btn"
                    aria-label={`Frame ${i() + 1} options`}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setMenuPos({ x: r.right, y: r.top });
                      setMenuFor(menuFor() === f.id ? null : f.id);
                    }}
                  >
                    <EllipsisVertical size={11} />
                  </button>
                  <Show when={menuFor() === f.id}>
                    <div
                      class="anim-bar__menu"
                      role="menu"
                      style={{ left: `${menuPos().x}px`, bottom: `${window.innerHeight - menuPos().y + 6}px` }}
                    >
                      <button role="menuitem" onClick={() => { duplicateLayer(f.id); setMenuFor(null); }}>
                        Duplicate frame
                      </button>
                      <Show when={!inTracksMode()}>
                        <button
                          role="menuitem"
                          data-tip="Make these frames one track, so you can add more rows beside it"
                          onClick={() => {
                            setMenuFor(null);
                            const why = convertToTracks();
                            flashNotice(why ?? 'Converted to a track');
                          }}
                        >
                          Convert to tracks…
                        </button>
                      </Show>
                      <button
                        role="menuitem"
                        onClick={() => {
                          setNodeAnimMeta(f.id, { holdFrames: holdOf(f.id) + 1 });
                        }}
                      >
                        Hold +1 (×{holdOf(f.id)})
                      </button>
                      <button
                        role="menuitem"
                        disabled={holdOf(f.id) <= 1}
                        onClick={() => setNodeAnimMeta(f.id, { holdFrames: holdOf(f.id) - 1 })}
                      >
                        Hold −1
                      </button>
                      <button role="menuitem" onClick={() => { setNodeAnimMeta(f.id, { animRole: 'background' }); setMenuFor(null); }}>
                        Use as background
                      </button>
                      <button role="menuitem" onClick={() => { setNodeAnimMeta(f.id, { animRole: 'foreground' }); setMenuFor(null); }}>
                        Use as foreground
                      </button>
                      <button
                        role="menuitem"
                        class="anim-bar__menu-danger"
                        disabled={frames().length <= 1}
                        onClick={() => {
                          deleteLayer(f.id);
                          setMenuFor(null);
                        }}
                      >
                        Delete frame
                      </button>
                    </div>
                  </Show>
                </span>
              </Show>
            </span>
          )}
        </For>
        <button
          class="button button--icon anim-bar__add"
          data-tip="Add frame after this one (N)"
          aria-label="Add frame"
          onClick={addFrameAfterCurrent}
        >
          <Plus size={14} />
        </button>
        <Show when={!inTracksMode()}>
          <button
            class="anim-bar__add-track"
            data-tip="Make these frames one track and add an empty track above, e.g. a clean pass over a rough one"
            onClick={() => flashNotice(startTracks() ?? 'Track added — draw on the new row')}
          >
            + Track
          </button>
        </Show>
      </div>

      <Show when={selectMode()}>
        <div class="anim-bar__ops" role="group" aria-label="Frame timing">
          <span class="anim-bar__ops-count">
            {animationState.selected.length > 0
              ? `${animationState.selected.length} selected`
              : 'Tap frames to select'}
          </span>
          <button class="anim-bar__ops-btn" onClick={selectAllFrames}>All</button>
          <button class="anim-bar__ops-btn" onClick={invertFrameSelection}>Invert</button>
          <span class="anim-bar__dur-wrap">
            <button
              class="anim-bar__ops-btn"
              data-tip="Hold the selected frames for N frames"
              onClick={() => setDurationOpen(!durationOpen())}
            >
              <Timer size={12} /> Duration
            </button>
            <Show when={durationOpen()}>
              <div class="anim-bar__pop" role="menu">
                <For each={DURATIONS}>
                  {(d) => (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setDurationOpen(false);
                        runOp('Duration', () => setFramesDuration(d), 'no frames selected');
                      }}
                    >
                      ×{d}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </span>
          <span class="anim-bar__split-wrap">
            <button
              class="anim-bar__ops-btn"
              data-tip="Cut held frames into sheets of N frames"
              onClick={() => setSplitOpen(!splitOpen())}
            >
              <Scissors size={12} /> Split
            </button>
            <Show when={splitOpen()}>
              <div class="anim-bar__pop" role="menu">
                <For each={DURATIONS.slice(0, 4)}>
                  {(d) => (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setSplitOpen(false);
                        runOp('Split', () => splitFrames(d), 'groups and frames already that short are skipped');
                      }}
                    >
                      into ×{d}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </span>
          <button
            class="anim-bar__ops-btn"
            data-tip="Add an empty frame after each selected frame"
            onClick={() => runOp('In-between', addInbetweens, 'no frames selected')}
          >
            <BetweenHorizontalStart size={12} /> In-between
          </button>
          <button class="anim-bar__ops-btn" data-tip="Duplicate with content" onClick={() => runOp('Duplicate', duplicateFrames, 'group frames are skipped')}>
            <Copy size={12} /> Duplicate
          </button>
          <button
            class="anim-bar__ops-btn anim-bar__ops-btn--danger"
            data-tip="Delete the selected frames"
            onClick={() => runOp('Delete', deleteFrames, 'the last frame is always kept')}
          >
            <Trash2 size={12} /> Delete
          </button>
          <button
            class="button button--icon anim-bar__ops-close"
            aria-label="Leave frame selection"
            data-tip="Done selecting"
            onClick={() => {
              setSelectMode(false);
            }}
          >
            <X size={13} />
          </button>
        </div>
      </Show>

      <div class="anim-bar__transport">
        <button class="button button--icon" data-tip="First frame (&lt;)" aria-label="First frame" onClick={firstFrame}>
          <SkipBack size={14} />
        </button>
        <button
          class="button button--icon"
          data-tip="Previous frame (,)"
          aria-label="Previous frame"
          onClick={() => gotoFrame(-1)}
        >
          <ChevronLeft size={14} />
        </button>
        <button
          class="button button--icon anim-bar__play"
          data-tip={animationState.playing ? 'Pause (K)' : 'Play (K)'}
          aria-label={animationState.playing ? 'Pause animation' : 'Play animation'}
          onClick={() => setPlaying()}
        >
          {animationState.playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button class="button button--icon" data-tip="Next frame (.)" aria-label="Next frame" onClick={() => gotoFrame(1)}>
          <ChevronRight size={14} />
        </button>
        <button
          class="anim-bar__readout"
          aria-live="polite"
          data-tip="Count in frames or seconds"
          aria-label={`Timeline metric: ${settingsState.timelineMetric}`}
          onClick={() => setTimelineMetric(settingsState.timelineMetric === 'frames' ? 'seconds' : 'frames')}
        >
          {readout()}
          <span class="anim-bar__slots"> · slot {animationState.slot + 1}/{totalSlots()}</span>
        </button>
        <button
          class="button button--icon"
          classList={{ 'is-active': selectMode() }}
          data-tip="Select frames (Shift/Ctrl-tap a thumbnail)"
          aria-label="Select frames"
          aria-pressed={selectMode()}
          onClick={() => setSelectMode(!selectMode())}
        >
          <CheckSquare size={14} />
        </button>
        <label class="anim-bar__field">
          FPS
          <input
            type="number"
            min="1"
            max="60"
            value={animationState.settings.fps}
            aria-label="Frames per second"
            onChange={(e) => setAnimSettings({ fps: Number(e.currentTarget.value) })}
          />
        </label>
        <span class="anim-bar__markers-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': markersOpen() || animationState.markers.length > 0 }}
            data-tip="Markers & play range (Shift+M adds one)"
            aria-label="Markers and play range"
            onClick={() => setMarkersOpen(!markersOpen())}
          >
            <Flag size={14} />
          </button>
          <Show when={markersOpen()}>
            <div class="anim-bar__markers" role="group" aria-label="Markers and play range">
              <div class="anim-bar__markers-row">
                <button class="anim-bar__ops-btn" onClick={addMarkerAtPlayhead}>
                  <Flag size={12} /> Add here
                </button>
                <button class="anim-bar__ops-btn" data-tip="Play from here" onClick={() => setMarkIn()}>
                  Mark in
                </button>
                <button class="anim-bar__ops-btn" data-tip="Play up to here" onClick={() => setMarkOut()}>
                  Mark out
                </button>
                <button class="anim-bar__ops-btn" disabled={!hasMarkRange()} onClick={clearMarkRange}>
                  Full range
                </button>
              </div>
              <p class="anim-bar__markers-range">
                {hasMarkRange()
                  ? `Playing frames ${playRange().lo + 1}–${playRange().hi + 1}`
                  : 'Playing the whole timeline'}
              </p>
              <Show
                when={animationState.markers.length > 0}
                fallback={<p class="anim-bar__markers-empty">No markers yet — mark your key poses.</p>}
              >
                <ul class="anim-bar__marker-list">
                  <For each={animationState.markers}>
                    {(m) => (
                      <li>
                        <button
                          class="anim-bar__marker-swatch"
                          style={{ background: m.color }}
                          data-tip="Next colour"
                          aria-label={`Colour of ${m.name}`}
                          onClick={() =>
                            setMarkerColor(
                              m.slot,
                              MARKER_COLORS[(MARKER_COLORS.indexOf(m.color) + 1) % MARKER_COLORS.length],
                            )
                          }
                        />
                        <input
                          class="anim-bar__marker-name"
                          value={m.name}
                          aria-label={`Name of marker at frame ${m.slot + 1}`}
                          onChange={(e) => renameMarker(m.slot, e.currentTarget.value.trim() || m.name)}
                        />
                        <button
                          class="anim-bar__ops-btn"
                          data-tip={`Go to frame ${m.slot + 1}`}
                          onClick={() => setSlot(m.slot)}
                        >
                          {m.slot + 1}
                        </button>
                        <button
                          class="anim-bar__ops-btn anim-bar__ops-btn--danger"
                          aria-label={`Delete marker ${m.name}`}
                          onClick={() => removeMarker(m.slot)}
                        >
                          <X size={11} />
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </Show>
        </span>
        <span class="anim-bar__motion-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': motionOpen() || !!motionTarget()?.animMotion }}
            data-tip="Motion: move, turn, scale or fade the track over time with keys"
            aria-label="Motion keyframes"
            aria-expanded={motionOpen()}
            data-testid="anim-motion-toggle"
            onClick={() => {
              if (motionOpen()) setMotionDrag(false);
              setMotionOpen(!motionOpen());
            }}
          >
            <Diamond size={14} />
          </button>
          <Show when={motionOpen()}>
            <MotionPanel />
          </Show>
        </span>
        <span class="anim-bar__onion-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': animationState.settings.onionEnabled }}
            data-tip="Onion skins (ghost frames) — O toggles"
            aria-label="Onion skin settings"
            onClick={() => setOnionOpen(!onionOpen())}
          >
            <Layers2 size={14} />
          </button>
          {/* Out of pegs is driven from this panel AND from canvas drags, so the
              panel stays up for as long as the mode is on — otherwise the first
              drag dismisses the controls you're using. */}
          <Show when={onionOpen() || animationState.pegMode}>
            <div class="anim-bar__onion" role="group" aria-label="Onion skin settings">
              <label class="anim-bar__onion-check">
                <input
                  type="checkbox"
                  checked={animationState.settings.onionEnabled}
                  aria-label="Onion skins on"
                  onChange={(e) => toggleOnion(e.currentTarget.checked)}
                />
                Onion skins (O)
              </label>
              <label>
                Before
                <input
                  type="number"
                  min="0"
                  max={ONION_MAX}
                  value={animationState.settings.onionBefore}
                  aria-label="Onion frames before"
                  onChange={(e) => setAnimSettings({ onionBefore: Number(e.currentTarget.value) })}
                />
              </label>
              <label>
                After
                <input
                  type="number"
                  min="0"
                  max={ONION_MAX}
                  value={animationState.settings.onionAfter}
                  aria-label="Onion frames after"
                  onChange={(e) => setAnimSettings({ onionAfter: Number(e.currentTarget.value) })}
                />
              </label>
              {/* The onion bar: one pip per neighbour, tap to mute just that
                  one — Callipeg's per-sheet toggles. */}
              <Show when={animationState.settings.onionBefore + animationState.settings.onionAfter > 0}>
                <div class="anim-bar__onion-bar" role="group" aria-label="Onion neighbours">
                  <For each={onionDistances()}>
                    {(d) => (
                      <button
                        class="anim-bar__onion-pip"
                        classList={{ 'is-muted': isOnionNeighbourMuted(d) }}
                        style={{
                          '--pip': animationState.settings.onionTint
                            ? d < 0
                              ? animationState.settings.onionColorBefore
                              : animationState.settings.onionColorAfter
                            : 'var(--fg-muted)',
                        }}
                        data-tip={`${isOnionNeighbourMuted(d) ? 'Show' : 'Hide'} the frame ${Math.abs(d)} ${d < 0 ? 'back' : 'ahead'}`}
                        aria-label={`Onion neighbour ${d}`}
                        aria-pressed={!isOnionNeighbourMuted(d)}
                        onClick={() => toggleOnionNeighbour(d)}
                      >
                        {d < 0 ? d : `+${d}`}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <label>
                Opacity
                <input
                  type="range"
                  min="5"
                  max="100"
                  value={Math.round(animationState.settings.onionOpacity * 100)}
                  aria-label="Onion opacity"
                  onInput={(e) => setAnimSettings({ onionOpacity: Number(e.currentTarget.value) / 100 })}
                />
              </label>
              <label class="anim-bar__onion-check">
                <input
                  type="checkbox"
                  checked={animationState.settings.onionTint}
                  aria-label="Tint onion skins"
                  onChange={(e) => setAnimSettings({ onionTint: e.currentTarget.checked })}
                />
                Tint (off = original colours)
              </label>
              <Show when={animationState.settings.onionTint}>
                <label>
                  Colours
                  <span class="anim-bar__onion-colors">
                    <input
                      type="color"
                      value={animationState.settings.onionColorBefore}
                      aria-label="Colour for previous frames"
                      data-tip="Previous frames"
                      onInput={(e) => setAnimSettings({ onionColorBefore: e.currentTarget.value })}
                    />
                    <input
                      type="color"
                      value={animationState.settings.onionColorAfter}
                      aria-label="Colour for next frames"
                      data-tip="Next frames"
                      onInput={(e) => setAnimSettings({ onionColorAfter: e.currentTarget.value })}
                    />
                    <button
                      class="anim-bar__ops-btn"
                      data-tip="Back to red / green"
                      onClick={() =>
                        setAnimSettings({ onionColorBefore: ONION_BEFORE, onionColorAfter: ONION_AFTER })
                      }
                    >
                      Reset
                    </button>
                  </span>
                </label>
              </Show>
              <label class="anim-bar__onion-check">
                <input
                  type="checkbox"
                  checked={animationState.settings.onionFront}
                  aria-label="Draw onion skins in front"
                  onChange={(e) => setAnimSettings({ onionFront: e.currentTarget.checked })}
                />
                Draw in front of the frame
              </label>
              <label class="anim-bar__onion-check">
                <input
                  type="checkbox"
                  checked={animationState.settings.onionHideWhileScrubbing}
                  aria-label="Hide onion skins while scrubbing"
                  onChange={(e) => setAnimSettings({ onionHideWhileScrubbing: e.currentTarget.checked })}
                />
                Hide while scrubbing
              </label>

              {/* Out of pegs: move a ghost without moving the drawing. */}
              <div class="anim-bar__pegs">
                <label class="anim-bar__onion-check">
                  <input
                    type="checkbox"
                    checked={animationState.pegMode}
                    aria-label="Out of pegs mode"
                    onChange={(e) => {
                      setPegMode(e.currentTarget.checked);
                      if (e.currentTarget.checked) {
                        const g = onionGhosts();
                        setPegTarget(g[0]?.id ?? null);
                        flashNotice('Out of pegs: drag the canvas to slide the ghost');
                      }
                    }}
                  />
                  Out of pegs (move ghosts)
                </label>
                <Show when={animationState.pegMode}>
                  <p class="anim-bar__markers-empty">
                    Drag the canvas to slide the chosen ghost. Your drawing stays put.
                  </p>
                  <div class="anim-bar__onion-bar" role="group" aria-label="Ghost to move">
                    <For each={onionGhosts()}>
                      {(g) => (
                        <button
                          class="anim-bar__onion-pip"
                          classList={{ 'is-peg-target': animationState.pegTarget === g.id }}
                          style={{ '--pip': g.tint ? rgbToCss(g.tint) : 'var(--fg-muted)' }}
                          aria-label={`Move ghost ${frameLabel(g.id)}`}
                          aria-pressed={animationState.pegTarget === g.id}
                          onClick={() => setPegTarget(g.id)}
                        >
                          {frameLabel(g.id)}
                          {pegFor(g.id) ? ' •' : ''}
                        </button>
                      )}
                    </For>
                  </div>
                  <Show when={animationState.pegTarget}>
                    {(id) => (
                      <>
                        <label>
                          Rotate
                          <input
                            type="range"
                            min="-45"
                            max="45"
                            step="1"
                            value={Math.round(((pegFor(id())?.rot ?? 0) * 180) / Math.PI)}
                            aria-label="Rotate the ghost"
                            onInput={(e) => setPeg(id(), { rot: (Number(e.currentTarget.value) * Math.PI) / 180 })}
                          />
                        </label>
                        <label>
                          Scale
                          <input
                            type="range"
                            min="50"
                            max="200"
                            step="1"
                            value={Math.round((pegFor(id())?.scale ?? 1) * 100)}
                            aria-label="Scale the ghost"
                            onInput={(e) => setPeg(id(), { scale: Number(e.currentTarget.value) / 100 })}
                          />
                        </label>
                        <div class="anim-bar__markers-row">
                          <button class="anim-bar__ops-btn" disabled={!pegFor(id())} onClick={() => resetPeg(id())}>
                            Reset this
                          </button>
                          <button class="anim-bar__ops-btn" disabled={!hasPegs()} onClick={resetAllPegs}>
                            Reset all
                          </button>
                        </div>
                      </>
                    )}
                  </Show>
                </Show>
              </div>
            </div>
          </Show>
        </span>
        <select
          class="anim-bar__loop"
          aria-label="Loop mode"
          value={animationState.settings.loop}
          onChange={(e) => setAnimSettings({ loop: e.currentTarget.value as 'loop' | 'pingpong' | 'once' })}
        >
          <option value="loop">Loop</option>
          <option value="pingpong">Ping-pong</option>
          <option value="once">Once</option>
        </select>
        <span class="anim-bar__export-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': exportOpen() }}
            data-tip="Export animation"
            aria-label="Export animation"
            disabled={exporting() > 0}
            onClick={() => setExportOpen(!exportOpen())}
          >
            <Download size={14} />
          </button>
          <Show when={exportOpen()}>
            <div class="anim-bar__export" role="menu">
              <div class="anim-bar__export-bg" onPointerDown={(e) => e.stopPropagation()}>
                <span>Background</span>
                <button
                  class="anim-bar__bg-opt"
                  classList={{ 'is-sel': exportBg() === 'transparent' }}
                  data-tip="Transparent (video falls back to white)"
                  aria-label="Transparent background"
                  onClick={() => setExportBg('transparent')}
                >
                  <span class="anim-bar__bg-checker" />
                </button>
                <button
                  class="anim-bar__bg-opt"
                  classList={{ 'is-sel': exportBg() === '#ffffff' }}
                  aria-label="White background"
                  onClick={() => setExportBg('#ffffff')}
                  style={{ background: '#fff' }}
                />
                <input
                  type="color"
                  class="anim-bar__bg-color"
                  classList={{ 'is-sel': exportBg().startsWith('#') && exportBg() !== '#ffffff' }}
                  value={exportBg().startsWith('#') ? exportBg() : '#1e1e1e'}
                  aria-label="Custom background colour"
                  onInput={(e) => setExportBg(e.currentTarget.value)}
                />
              </div>
              <Show when={hasMarkRange()}>
                <label class="anim-bar__export-range" onPointerDown={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={exportRangeOnly()}
                    aria-label="Export the marked range only"
                    onChange={(e) => setExportRangeOnly(e.currentTarget.checked)}
                  />
                  Marked range only ({playRange().lo + 1}–{playRange().hi + 1})
                </label>
              </Show>
              <button role="menuitem" onClick={() => runExport('gif')}>Animated GIF</button>
              <button role="menuitem" onClick={() => runExport('mp4')}>MP4 video</button>
              <button role="menuitem" onClick={() => runExport('webm')}>WebM video</button>
              <button role="menuitem" onClick={() => runExport('png-zip')}>PNG sequence (.zip)</button>
              <button role="menuitem" onClick={() => runExport('html')}>Standalone HTML player</button>
            </div>
          </Show>
          <Show when={exporting() > 0}>
            <span class="anim-bar__export-progress" aria-live="polite">{exporting()}%</span>
          </Show>
        </span>
        <button
          class="button button--icon"
          data-tip="Exit animation mode"
          aria-label="Exit animation mode"
          onClick={() => setAnimationEnabled(false)}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};

export default AnimationBar;
