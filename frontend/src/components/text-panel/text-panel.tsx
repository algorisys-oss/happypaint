import { type Component, For, Show, createSignal } from 'solid-js';
import { createOutlinesHere } from '../../state/text-outlines-action';
import type { BalloonShape } from '../../engine/text/text-renderer';
import AlignCenter from 'lucide-solid/icons/text-align-center';
import AlignLeft from 'lucide-solid/icons/text-align-start';
import AlignRight from 'lucide-solid/icons/text-align-end';
import BoldIcon from 'lucide-solid/icons/bold';
import GripHorizontal from 'lucide-solid/icons/grip-horizontal';
import X from 'lucide-solid/icons/x';
import ItalicIcon from 'lucide-solid/icons/italic';
import UnderlineIcon from 'lucide-solid/icons/underline';
import Plus from 'lucide-solid/icons/plus';
import Trash2 from 'lucide-solid/icons/trash-2';
import {
  addFontFromFile,
  addFontFromUrl,
  allFonts,
  removeCustomFont,
  setBold,
  setFontFamily,
  setFontSize,
  setItalic,
  setLetterSpacing,
  setLineHeight,
  setOutlineColor,
  setOutlineWidth,
  setTextAlign,
  setTextBgColor,
  setTextBalloon,
  patchTextBalloon,
  setUnderline,
  textState,
} from '../../state/text-store';
import { setTextPanelOpen, toolState } from '../../state/tool-store';
import { findLayerMeta, updateTextObject } from '../../state/document-store';
import type { TextSpec } from '../../engine/text/text-renderer';
import type { PathVAlign } from '../../engine/text/text-on-path';
import { createFloatDrag } from '../../utils/float-drag';
import {
  applyPanelDrop,
  FLOAT_RESIZE,
  floatHome,
  panelDropPreview,
  panelSizeStyle,
  registerFloatPositioner,
  setDockPreview,
  setPanelSize,
} from '../../state/dock-store';
import { FloatResizeHandles } from '../dock/float-resize-handles';
import { floatDropClass, FloatCollapseButton, PinButton, floatCollapsedClass, onFloatTitleDblClick } from '../dock/float-collapse';
import { currentHex, setHex } from '../../state/color-store';
import './text-panel.css';

// Module scope, like every dockable panel: docking re-mounts the component
// and the drag has to outlive that.
let textPanelEl: HTMLElement | undefined;
export const setTextPanelEl = (el: HTMLElement): void => {
  textPanelEl = el;
};

const POS_KEY = 'happypaint:text-panel-pos';

/** Saved floating spot, or null = the default (centred above the bottom bar, in CSS). */
function loadPos(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { x: number; y: number };
      if (typeof p?.x === 'number' && typeof p?.y === 'number') return p;
    }
  } catch {
    /* non-fatal — the panel just opens at its default spot */
  }
  return null;
}

const [panelPos, setPanelPosSignal] = createSignal(loadPos());
function setPanelPos(p: { x: number; y: number }): void {
  setPanelPosSignal(p);
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(p));
  } catch {
    /* non-fatal */
  }
}
// A floating group dissolving down to this panel floats it where the group was.
registerFloatPositioner('text', (p) => setPanelPos(p));

export const textDrag = createFloatDrag(
  () => textPanelEl,
  (p) => {
    floatHome('text'); // leave a dock or a floating group first
    setPanelPos(p);
  },
  {
    onMove: (e) => setDockPreview(panelDropPreview(e, textPanelEl)),
    onDrop: (e) => {
      setDockPreview(null);
      applyPanelDrop('text', e, textPanelEl);
    },
  },
);

/**
 * TextPanelBody — the Text tool's options: font (built-in + custom), size,
 * weight/style, alignment, spacing, colours, balloon, outline, and custom-font
 * management (upload a file or load a web font by URL). Hosted by its own
 * floating window (shown under the Text tool) or, once docked, by a side dock
 * or panel group — where it stays shown under every tool (round 36).
 */
export const TextPanelBody: Component<{ docked?: boolean }> = (props) => {
  const [urlName, setUrlName] = createSignal('');
  const [url, setUrl] = createSignal('');

  const s = () => textState.style;
  /** The selected text object when it is type on a path (its path controls show). */
  const pathText = (): { layerId: string; index: number; spec: TextSpec } | null => {
    const sel = toolState.activeText;
    if (!sel) return null;
    const spec = findLayerMeta(sel.layerId)?.texts?.[sel.objIndex];
    return spec?.onPath ? { layerId: sel.layerId, index: sel.objIndex, spec } : null;
  };
  const patchPath = (patch: Partial<NonNullable<TextSpec['onPath']>> | null) => {
    const t = pathText();
    if (!t) return;
    const { onPath, ...rest } = t.spec;
    updateTextObject(t.layerId, t.index, patch ? { ...rest, onPath: { ...onPath!, ...patch } } : rest);
  };
  /**
   * The tail is stored as a point in the object's local space, but "which way
   * does it point" is the only thing an artist wants to set — so the control is
   * an angle and the distance is fixed at a readable multiple of the font size.
   * Dragging the tip directly is the natural next step (a handle beside the
   * shipped 'width' one), which is why the format keeps a point, not an angle.
   */
  const TAIL_REACH = 2.2;
  const tailAngle = () => {
    const t = s().balloon?.tail;
    if (!t) return 90;
    return ((Math.atan2(t.y, t.x) * 180) / Math.PI + 360) % 360;
  };
  const setTailFromAngle = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    const reach = s().fontSizePx * TAIL_REACH;
    patchTextBalloon({
      tail: { x: Math.cos(r) * reach, y: Math.sin(r) * reach, width: Math.max(8, s().fontSizePx * 0.5) },
    });
  };

  /**
   * Apply a background block. It clears any balloon, which draws on top of the
   * block and hid it — the Balloon menu already clears the block the other way.
   * Wired to `change` as well as `input`: accepting the colour the swatch
   * already shows fires only `change`, and was never applied (round 36).
   */
  const applyBg = (hex: string) => {
    if (s().balloon) setTextBalloon(undefined);
    if (s().bgColor !== hex) setTextBgColor(hex);
  };

  /** A typed number field: ignore the empty / partial states mid-typing
   *  instead of clamping them and rewriting what the artist is typing. */
  const typedNumber = (raw: string, set: (v: number) => void) => {
    const v = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(v)) set(v);
  };

  const pickFontFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.ttf,.otf,.woff,.woff2,font/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const added = await addFontFromFile(f);
      if (added) setFontFamily(added.family);
    };
    input.click();
  };

  const addUrlFont = async () => {
    const added = await addFontFromUrl(urlName(), url());
    if (added) {
      setFontFamily(added.family);
      setUrlName('');
      setUrl('');
    }
  };

  return (
    <>
      <div
        class="text-panel__title panel-title"
        onPointerDown={textDrag.down}
        onDblClick={onFloatTitleDblClick('text', () => !props.docked)}
      >
        <GripHorizontal size={15} class="text-panel__grip panel-title__grip" />
        <span class="panel-title__name">Text</span>
        <div class="text-panel__title-actions">
          <PinButton id="text" />
          <Show when={!props.docked}>
            <FloatCollapseButton id="text" />
          </Show>
          <button
            type="button"
            class="text-panel__close panel-title__close"
            aria-label="Close text options"
            title="Close (re-select the Text tool or View ▸ Text to reopen)"
            onClick={() => setTextPanelOpen(false)}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div class="text-panel__body" data-testid="text-panel-body">
        <label class="text-panel__row">
          <span class="text-panel__label">Font</span>
          <select
            class="brush-panel__select"
            value={s().fontFamily}
            onChange={(e) => setFontFamily(e.currentTarget.value)}
          >
            <For each={allFonts(s().fontFamily)}>{(f) => <option value={f.family}>{f.label}</option>}</For>
          </select>
        </label>

        <label class="text-panel__row">
          <span class="text-panel__label">Size</span>
          <input
            type="range"
            min="6"
            max="400"
            value={Math.round(s().fontSizePx)}
            onInput={(e) => setFontSize(Number(e.currentTarget.value))}
          />
          <input
            type="number"
            class="text-panel__num"
            min="6"
            max="1000"
            value={Math.round(s().fontSizePx)}
            onInput={(e) => setFontSize(Number(e.currentTarget.value))}
          />
        </label>

        <div class="text-panel__row">
          <span class="text-panel__label">Style</span>
          <div class="text-panel__btns">
            <button
              class="button button--icon"
              classList={{ 'is-active': s().bold }}
              data-tip="Bold"
              aria-label="Bold"
              onClick={() => setBold(!s().bold)}
            >
              <BoldIcon size={16} />
            </button>
            <button
              class="button button--icon"
              classList={{ 'is-active': s().italic }}
              data-tip="Italic"
              aria-label="Italic"
              onClick={() => setItalic(!s().italic)}
            >
              <ItalicIcon size={16} />
            </button>
            <button
              class="button button--icon"
              classList={{ 'is-active': !!s().underline }}
              data-tip="Underline"
              aria-label="Underline"
              onClick={() => setUnderline(!s().underline)}
            >
              <UnderlineIcon size={16} />
            </button>
            <span class="text-panel__spacer" />
            <span class="text-panel__btn-group">
              <button
                class="button button--icon"
                classList={{ 'is-active': s().align === 'left' }}
                aria-label="Align left"
                onClick={() => setTextAlign('left')}
              >
                <AlignLeft size={16} />
              </button>
              <button
                class="button button--icon"
                classList={{ 'is-active': s().align === 'center' }}
                aria-label="Align center"
                onClick={() => setTextAlign('center')}
              >
                <AlignCenter size={16} />
              </button>
              <button
                class="button button--icon"
                classList={{ 'is-active': s().align === 'right' }}
                aria-label="Align right"
                onClick={() => setTextAlign('right')}
              >
                <AlignRight size={16} />
              </button>
            </span>
          </div>
        </div>

        <label class="text-panel__row">
          <span class="text-panel__label">Line</span>
          <input
            type="range"
            min="50"
            max="300"
            value={Math.round(s().lineHeight * 100)}
            onInput={(e) => setLineHeight(Number(e.currentTarget.value) / 100)}
          />
          <input
            type="number"
            class="text-panel__num"
            min="0.5"
            max="3"
            step="0.05"
            aria-label="Line height"
            value={Math.round(s().lineHeight * 100) / 100}
            onInput={(e) => typedNumber(e.currentTarget.value, setLineHeight)}
          />
        </label>

        <label class="text-panel__row">
          <span class="text-panel__label">Spacing</span>
          <input
            type="range"
            min="-10"
            max="40"
            value={Math.round(s().letterSpacing)}
            onInput={(e) => setLetterSpacing(Number(e.currentTarget.value))}
          />
          {/* The field takes the store's full range; the slider keeps the common one. */}
          <input
            type="number"
            class="text-panel__num"
            min="-20"
            max="80"
            aria-label="Letter spacing"
            value={Math.round(s().letterSpacing)}
            onInput={(e) => typedNumber(e.currentTarget.value, setLetterSpacing)}
          />
        </label>

        <div class="text-panel__row" data-tip="Foreground (fill) and an optional background block behind the text.">
          <span class="text-panel__label">Colour</span>
          <input
            type="color"
            class="text-panel__color"
            value={currentHex()}
            onInput={(e) => setHex(e.currentTarget.value)}
            aria-label="Text colour (foreground)"
            data-tip="Foreground (fill)"
          />
          <span class="text-panel__color-sep">BG</span>
          <input
            type="color"
            class="text-panel__color"
            value={s().bgColor ?? '#ffeb3b'}
            onInput={(e) => applyBg(e.currentTarget.value)}
            onChange={(e) => applyBg(e.currentTarget.value)}
            aria-label="Text background colour"
            data-tip="Background block"
          />
          <button
            class="button button--ghost"
            classList={{ 'is-active': !s().bgColor }}
            aria-label="No text background (transparent)"
            onClick={() => setTextBgColor(undefined)}
          >
            None
          </button>
        </div>

        {/* Speech balloon (docs/manga-spec.md P3). Mutually exclusive with the
            background block in the UI — a balloon IS a background block with a
            shape — so picking one clears the other. */}
        <div class="text-panel__row" data-tip="Speech balloon around the text">
          <span class="text-panel__label">Balloon</span>
          <select
            value={s().balloon?.shape ?? 'none'}
            aria-label="Balloon shape"
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === 'none') setTextBalloon(undefined);
              else {
                setTextBgColor(undefined);
                patchTextBalloon({ shape: v as BalloonShape });
              }
            }}
          >
            <option value="none">None</option>
            <option value="oval">Speech</option>
            <option value="rounded">Rounded</option>
            <option value="burst">Shout</option>
            <option value="cloud">Thought</option>
          </select>
          <Show when={s().balloon}>
            <input
              type="color"
              class="text-panel__color"
              value={s().balloon?.fill ?? '#ffffff'}
              onInput={(e) => patchTextBalloon({ fill: e.currentTarget.value })}
              aria-label="Balloon fill colour"
              data-tip="Balloon fill"
            />
            <input
              type="color"
              class="text-panel__color"
              value={s().balloon?.stroke ?? '#000000'}
              onInput={(e) => patchTextBalloon({ stroke: e.currentTarget.value })}
              aria-label="Balloon outline colour"
              data-tip="Balloon outline"
            />
          </Show>
        </div>

        <Show when={s().balloon}>
          <label class="text-panel__row" data-tip="Tail direction — drag to point the balloon at whoever is speaking">
            <span class="text-panel__label">Tail</span>
            <input
              type="range"
              min="0"
              max="360"
              value={Math.round(tailAngle())}
              onInput={(e) => setTailFromAngle(Number(e.currentTarget.value))}
              aria-label="Balloon tail direction"
            />
            <button
              class="button button--ghost"
              classList={{ 'is-active': !s().balloon?.tail }}
              aria-label="No balloon tail"
              onClick={() => patchTextBalloon({ tail: undefined })}
            >
              None
            </button>
          </label>
        </Show>

        <Show when={pathText()}>
          {(t) => (
            <div class="text-panel__row" data-testid="text-path-row" data-tip="Type on a path: where the text starts along the path (or drag the round marker on the canvas)">
              <span class="text-panel__label">Path</span>
              <input
                type="range"
                min="0"
                max="100"
                aria-label="Start along path"
                data-testid="text-path-start"
                value={Math.round((t().spec.onPath!.start ?? 0) * 100)}
                onChange={(e) => patchPath({ start: Number(e.currentTarget.value) / 100 })}
              />
              <button
                type="button"
                class="button button--ghost"
                data-testid="text-path-flip"
                aria-pressed={!!t().spec.onPath!.flip}
                title="Run the text the other way, on the other side of the path"
                onClick={() => patchPath({ flip: !t().spec.onPath!.flip })}
              >
                Flip
              </button>
              <button
                type="button"
                class="button button--ghost"
                data-testid="text-path-release"
                title="Take the text off its path, back to plain text"
                onClick={() => patchPath(null)}
              >
                Release
              </button>
              <Show when={t().spec.onPath!.source}>
                <button
                  type="button"
                  class="button button--ghost"
                  data-testid="text-path-unlink"
                  title="The text follows its shape: editing or moving the shape moves the text. Unlink keeps a copy of the path, so the two can be edited apart"
                  onClick={() => patchPath({ source: undefined })}
                >
                  Unlink
                </button>
              </Show>
            </div>
          )}
        </Show>
        <Show when={pathText()}>
          {(t) => (
            <div class="text-panel__row" data-testid="text-path-row2" data-tip="Type on a path: where the text ends along the path (or drag the square end marker on the canvas), and which line of the type sits on the path">
              <span class="text-panel__label">End</span>
              <input
                type="range"
                min="0"
                max="100"
                aria-label="End along path"
                data-testid="text-path-end"
                value={Math.round((t().spec.onPath!.end ?? 1) * 100)}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value) / 100;
                  patchPath({ end: v >= 1 ? undefined : v });
                }}
              />
              <select
                aria-label="Align to path"
                data-testid="text-path-valign"
                title="Which line of the type sits on the path"
                value={t().spec.onPath!.valign ?? 'baseline'}
                onChange={(e) => {
                  const v = e.currentTarget.value as PathVAlign;
                  patchPath({ valign: v === 'baseline' ? undefined : v });
                }}
              >
                <option value="baseline">Baseline</option>
                <option value="ascender">Ascender</option>
                <option value="descender">Descender</option>
                <option value="center">Center</option>
              </select>
            </div>
          )}
        </Show>

        <Show when={toolState.activeText}>
          <div class="text-panel__row" data-tip="Turn the selected text into vector shapes you can reshape (Ctrl/⌘+Shift+O). Uses the font's own outlines where its file can be read, otherwise traces the drawn text. One undo brings the text back">
            <span class="text-panel__label">Shapes</span>
            <button type="button" class="button button--ghost" data-testid="text-create-outlines" onClick={() => void createOutlinesHere()}>
              Create outlines
            </button>
          </div>
        </Show>

        <label class="text-panel__row" data-tip="Outline (stroke) around the glyphs — width in px; 0 = none">
          <span class="text-panel__label">Outline</span>
          <input
            type="range"
            min="0"
            max="20"
            value={Math.round(s().outlineWidth ?? 0)}
            onInput={(e) => setOutlineWidth(Number(e.currentTarget.value))}
          />
          <input
            type="color"
            class="text-panel__color"
            value={s().outlineColor ?? '#000000'}
            onInput={(e) => setOutlineColor(e.currentTarget.value)}
            aria-label="Outline colour"
          />
        </label>

        <div class="text-panel__divider" />

        <div class="text-panel__row">
          <button class="button button--ghost text-panel__add" onClick={pickFontFile}>
            <Plus size={14} /> Upload font file
          </button>
        </div>
        <div class="text-panel__url">
          <input
            class="text-panel__input"
            placeholder="Font name"
            value={urlName()}
            onInput={(e) => setUrlName(e.currentTarget.value)}
          />
          <input
            class="text-panel__input"
            placeholder="Font / Google Fonts URL"
            value={url()}
            onInput={(e) => setUrl(e.currentTarget.value)}
          />
          <button class="button button--ghost" onClick={() => void addUrlFont()}>
            Add
          </button>
        </div>

        <Show when={textState.customFonts.length > 0}>
          <div class="text-panel__fonts">
            <For each={textState.customFonts}>
              {(f) => (
                <div class="text-panel__font">
                  <span style={{ 'font-family': f.family }}>{f.label}</span>
                  <button
                    class="button button--icon button--bare"
                    aria-label={`Remove ${f.label}`}
                    onClick={() => removeCustomFont(f.family)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>

        <p class="text-panel__hint">
          Click the canvas to place text. Esc cancels · ⌘/Ctrl+Enter commits. Re-edit
          by selecting a text layer and clicking with the Text tool.
        </p>
      </div>
    </>
  );
};

/** The floating window (placement 'home'/'float'); docked form lives in DockZone. */
const TextPanel: Component = () => (
  <div
    ref={setTextPanelEl}
    class="text-panel"
    data-float-panel="text"
    classList={{ 'text-panel--moved': !!panelPos(), ...floatCollapsedClass('text', true), ...floatDropClass('text') }}
    style={{
      ...(panelPos() ? { left: `${panelPos()!.x}px`, top: `${panelPos()!.y}px` } : {}),
      ...panelSizeStyle('text'),
    }}
    role="dialog"
    aria-label="Text options"
  >
    <TextPanelBody />
    <FloatResizeHandles
      getEl={() => textPanelEl}
      min={FLOAT_RESIZE.text.min}
      onResize={(r) => {
        setPanelPos({ x: r.x, y: r.y });
        setPanelSize('text', { w: r.w, h: r.h });
      }}
    />
  </div>
);

export default TextPanel;
