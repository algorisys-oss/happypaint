import { type Component, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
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
import {
  animationState,
  buildFrameSource,
  currentFrame,
  frames,
  roleIds,
  setAnimSettings,
  setAnimationEnabled,
  setPlaying,
  setSlot,
  totalSlots,
} from '../../state/animation-store';
import { ANIM_EXT, exportAnimation, exportStandaloneHtml, type AnimFormat } from '../../storage/animation-export';
import { flashNotice } from '../../state/ui-store';
import {
  addLayer,
  deleteLayer,
  documentState,
  duplicateLayer,
  layerThumbnail,
  moveNodeTo,
  setActiveLayer,
  setNodeAnimMeta,
} from '../../state/document-store';
import './animation-bar.css';

/**
 * AnimationBar — Animation Assist timeline (P2): frame thumbnails (tap to
 * select, drag to reorder, ⋯ menu for duplicate/delete/hold/roles), role
 * chips for background–foreground layers, add-frame, and the transport
 * (play/pause, fps, loop). Frames are the document's top-level layers,
 * bottom of the stack = frame 1 (leftmost).
 */

const THUMB_W = 56;
const THUMB_H = 42;

const FrameThumb: Component<{ id: string }> = (props) => {
  let ref: HTMLCanvasElement | undefined;
  createEffect(() => {
    void documentState.contentVersion; // repaint when pixels change
    const px = layerThumbnail(props.id, THUMB_W, THUMB_H);
    const ctx = ref?.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, THUMB_W, THUMB_H);
      if (px) ctx.putImageData(new ImageData(px, THUMB_W, THUMB_H), 0, 0);
    }
  });
  return <canvas ref={ref} class="anim-bar__thumb-canvas" width={THUMB_W} height={THUMB_H} />;
};

const AnimationBar: Component<{ docWidth: number; docHeight: number }> = (props) => {
  const [menuFor, setMenuFor] = createSignal<string | null>(null);
  const [onionOpen, setOnionOpen] = createSignal(false);
  const [exportOpen, setExportOpen] = createSignal(false);
  const [exporting, setExporting] = createSignal(0); // 0 = idle, else 1..100 %
  const [exportBg, setExportBg] = createSignal('transparent'); // 'transparent' | hex
  const [menuPos, setMenuPos] = createSignal<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragId, setDragId] = createSignal<string | null>(null);
  let stripEl: HTMLDivElement | undefined;

  // Close the frame menu on outside presses.
  const onOutside = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (!t.closest('.anim-bar__menu-wrap')) setMenuFor(null);
    if (!t.closest('.anim-bar__onion-wrap')) setOnionOpen(false);
    if (!t.closest('.anim-bar__export-wrap')) setExportOpen(false);
  };
  createEffect(() => {
    if (menuFor() || onionOpen() || exportOpen()) document.addEventListener('pointerdown', onOutside);
    else document.removeEventListener('pointerdown', onOutside);
  });
  onCleanup(() => document.removeEventListener('pointerdown', onOutside));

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
  const gotoFrame = (delta: number) => {
    const fs = frames();
    if (fs.length === 0) return;
    const idx = Math.max(0, Math.min(fs.length - 1, frameOrdinal() - 1 + delta));
    selectFrame(fs[idx].id);
  };
  const addFrame = () => {
    const fs = frames();
    if (fs.length > 0) setActiveLayer(fs[fs.length - 1].id); // append after the last frame
    addLayer();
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
  const onThumbUp = (id: string) => {
    if (from && !dragging) selectFrame(id);
    from = null;
    dragging = false;
    setDragId(null);
  };

  const runExport = async (format: AnimFormat | 'html') => {
    setExportOpen(false);
    if (totalSlots() === 0) return;
    setExporting(1);
    try {
      const name = (documentState.documentName || 'animation').replace(/[^\w\- ]+/g, '').trim() || 'animation';
      const src = buildFrameSource(props.docWidth, props.docHeight);
      const onProgress = (done: number, total: number) => setExporting(Math.max(1, Math.round((done / total) * 100)));
      const opts = { fps: animationState.settings.fps, onProgress, background: exportBg() };
      const blob =
        format === 'html'
          ? await exportStandaloneHtml(src, { ...opts, title: name })
          : await exportAnimation(src, format, opts);
      const ext = format === 'html' ? 'html' : ANIM_EXT[format];
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.${ext}`;
      a.click();
      URL.revokeObjectURL(a.href);
      flashNotice(format === 'html' ? 'Exported standalone HTML' : `Exported ${format.toUpperCase()}`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(0);
    }
  };

  const holdOf = (id: string) => documentState.layers.find((n) => n.id === id)?.holdFrames ?? 1;
  const nameOf = (id: string) => documentState.layers.find((n) => n.id === id)?.name ?? '';

  return (
    <div class="anim-bar" role="toolbar" aria-label="Animation">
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
              }}
              data-frame={f.id}
            >
              <span
                class="anim-bar__thumb"
                role="button"
                aria-label={`Frame ${i() + 1}`}
                onPointerDown={(e) => onThumbDown(f.id, e)}
                onPointerMove={onThumbMove}
                onPointerUp={() => onThumbUp(f.id)}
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
        <button class="button button--icon anim-bar__add" data-tip="Add frame" aria-label="Add frame" onClick={addFrame}>
          <Plus size={14} />
        </button>
      </div>

      <div class="anim-bar__transport">
        <button
          class="button button--icon"
          data-tip="First frame"
          aria-label="First frame"
          onClick={() => {
            setSlot(0);
            const f = currentFrame();
            if (f) setActiveLayer(f.id);
          }}
        >
          <SkipBack size={14} />
        </button>
        <button class="button button--icon" data-tip="Previous frame" aria-label="Previous frame" onClick={() => gotoFrame(-1)}>
          <ChevronLeft size={14} />
        </button>
        <button
          class="button button--icon anim-bar__play"
          data-tip={animationState.playing ? 'Pause' : 'Play'}
          aria-label={animationState.playing ? 'Pause animation' : 'Play animation'}
          onClick={() => setPlaying()}
        >
          {animationState.playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button class="button button--icon" data-tip="Next frame" aria-label="Next frame" onClick={() => gotoFrame(1)}>
          <ChevronRight size={14} />
        </button>
        <span class="anim-bar__readout" aria-live="polite">
          {frameOrdinal()}/{frames().length}
          <span class="anim-bar__slots"> · slot {animationState.slot + 1}/{totalSlots()}</span>
        </span>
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
        <span class="anim-bar__onion-wrap">
          <button
            class="button button--icon"
            classList={{ 'is-active': onionOpen() }}
            data-tip="Onion skins (ghost frames)"
            aria-label="Onion skin settings"
            onClick={() => setOnionOpen(!onionOpen())}
          >
            <Layers2 size={14} />
          </button>
          <Show when={onionOpen()}>
            <div class="anim-bar__onion" role="group" aria-label="Onion skin settings">
              <label>
                Before
                <input
                  type="number"
                  min="0"
                  max="5"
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
                  max="5"
                  value={animationState.settings.onionAfter}
                  aria-label="Onion frames after"
                  onChange={(e) => setAnimSettings({ onionAfter: Number(e.currentTarget.value) })}
                />
              </label>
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
                Tint (red ← · → green)
              </label>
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
