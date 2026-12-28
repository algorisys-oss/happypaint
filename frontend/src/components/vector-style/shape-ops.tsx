import Palette from 'lucide-solid/icons/palette';
import SwatchBook from 'lucide-solid/icons/swatch-book';
import Layers2 from 'lucide-solid/icons/layers-2';
import Move3d from 'lucide-solid/icons/move-3d';
import Repeat2 from 'lucide-solid/icons/repeat-2';
import MousePointer2 from 'lucide-solid/icons/mouse-pointer-2';
import { SAME_KINDS } from '../../engine/vector/select-same';
import { openTransformEach } from './transform-each-dialog';
import { setAppearancePanelOpen } from '../../state/appearance-store';
import { globalSwatches, setSwatchesPanelOpen } from '../../state/swatch-store';
import { LockBadge } from '../licence-dialog/lock-badge';
import { keyFor } from '../menu-bar/menu-model';
import { ArtBrushIcon, BlendIcon, PatternIcon, PuppetIcon, RepeatIcon } from '../toolbar/vector-icons';
import { type Component, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import SquareDashed from 'lucide-solid/icons/square-dashed';
import PenLine from 'lucide-solid/icons/pen-line';
import TypeIcon from 'lucide-solid/icons/type';
import Shapes from 'lucide-solid/icons/shapes';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Unlink from 'lucide-solid/icons/unlink';
import Stamp from 'lucide-solid/icons/stamp';
import GroupIcon from 'lucide-solid/icons/group';
import UngroupIcon from 'lucide-solid/icons/ungroup';
import Combine from 'lucide-solid/icons/combine';
import Crop from 'lucide-solid/icons/crop';
import Split from 'lucide-solid/icons/split';
import Spline from 'lucide-solid/icons/spline';
import SquareRoundCorner from 'lucide-solid/icons/square-round-corner';
import LinkIcon from 'lucide-solid/icons/link';
import { documentState } from '../../state/document-store';
import type { LayerMeta } from '../../engine/paint-engine';
import { symbolEntries } from '../../engine/vector/symbol-library';
import { setSymbolsPanelOpen, symbolLibrary } from '../../state/symbol-store';
import { openRecolorArtwork,
  AMOUNT_RANGE,
  amountDialog,
  amountFor,
  rememberAmount,
  setAmountDialog,
  offsetDialogOpen,
  offsetDistance,
  setOffsetDialogOpen,
  setOffsetDistance,
  setShapeMenuAt,
  shapeMenuAt,
} from '../../state/shape-ops-store';
import { vectorSelectionActions } from '../../state/vector-selection-store';
import { pushEscape } from '../../utils/escape-stack';

const ICON = 15;

/** The document's symbols: its library merged with the instances (v0.228.7). */
const docSymbols = () => {
  const out: LayerMeta[] = [];
  const walk = (ls: readonly LayerMeta[]) => {
    for (const l of ls) {
      out.push(l);
      if (l.children) walk(l.children);
    }
  };
  walk(documentState.layers);
  return symbolEntries(symbolLibrary(), out);
};
const MENU_W = 210;

/**
 * Select Shape's Path ▾ menu: Offset Path…, Outline Stroke, Type on Path and
 * symbols (new, redefine, break link, place), acting on the
 * selected shapes (docs/pro-vector-roadmap.md; geometry in
 * `engine/vector/offset.ts`). Same look as the Pen's path menu.
 */
export const ShapeOpsMenu: Component = () => {
  let el: HTMLDivElement | undefined;
  createEffect(() => {
    const at = shapeMenuAt();
    if (!at || !el) return;
    const w = el.offsetWidth || MENU_W;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - h - 8))}px`;
  });
  createEffect(() => {
    if (shapeMenuAt()) onCleanup(pushEscape(() => setShapeMenuAt(null)));
  });
  const run = (fn: () => void) => () => {
    setShapeMenuAt(null);
    fn();
  };
  return (
    <Portal>
      <Show when={shapeMenuAt()}>
        <div class="layer-menu__backdrop" onClick={() => setShapeMenuAt(null)} onContextMenu={(e) => (e.preventDefault(), setShapeMenuAt(null))}>
          <div ref={el} class="layer-menu path-menu" role="menu" aria-label="Shape path" style={{ width: `${MENU_W}px` }} onClick={(e) => e.stopPropagation()}>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-group" onClick={run(() => vectorSelectionActions()?.group())}>
              <GroupIcon size={ICON} /> Group <span class="layer-menu__hint">{keyFor('vector-group')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-ungroup" onClick={run(() => vectorSelectionActions()?.ungroup())}>
              <UngroupIcon size={ICON} /> Ungroup <span class="layer-menu__hint">{keyFor('vector-ungroup')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-clip" onClick={run(() => vectorSelectionActions()?.makeClip())}>
              <Crop size={ICON} /> Make Clipping Mask <span class="layer-menu__hint">{keyFor('vector-clip')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-release-clip" onClick={run(() => vectorSelectionActions()?.releaseClip())}>
              <Crop size={ICON} /> Release Clipping Mask <span class="layer-menu__hint">{keyFor('vector-release-clip')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-blend" onClick={run(() => vectorSelectionActions()?.makeBlend())}>
              <BlendIcon size={ICON} /> Make Blend <span class="layer-menu__hint">{keyFor('vector-blend')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-release-blend" onClick={run(() => vectorSelectionActions()?.blendCommand('release'))}>
              <BlendIcon size={ICON} /> Release Blend <span class="layer-menu__hint">{keyFor('vector-release-blend')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-expand-blend" onClick={run(() => vectorSelectionActions()?.blendCommand('expand'))}>
              <BlendIcon size={ICON} /> Expand Blend
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-art-brush" title="The selected shapes become a brush stretched once along a line" onClick={run(() => vectorSelectionActions()?.makeArtBrush('art'))}>
              <ArtBrushIcon size={ICON} /> New Art Brush
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-scatter-brush" title="The selected shapes become a brush that places copies along a line" onClick={run(() => vectorSelectionActions()?.makeArtBrush('scatter'))}>
              <ArtBrushIcon size={ICON} /> New Scatter Brush
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-pattern-brush" title="The selected shapes become a tile repeated along a line" onClick={run(() => vectorSelectionActions()?.makeArtBrush('pattern'))}>
              <ArtBrushIcon size={ICON} /> New Pattern Brush
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-new-pattern" title="The selected shapes become a fill pattern, tiled across a shape (Fill: Pattern)" onClick={run(() => vectorSelectionActions()?.makePattern())}>
              <PatternIcon size={ICON} /> New Pattern
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-repeat-radial" onClick={run(() => vectorSelectionActions()?.makeRepeat('radial'))}>
              <RepeatIcon size={ICON} /> Repeat: Radial
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-repeat-grid" onClick={run(() => vectorSelectionActions()?.makeRepeat('grid'))}>
              <RepeatIcon size={ICON} /> Repeat: Grid
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-repeat-mirror" onClick={run(() => vectorSelectionActions()?.makeRepeat('mirror'))}>
              <RepeatIcon size={ICON} /> Repeat: Mirror
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-release-repeat" onClick={run(() => vectorSelectionActions()?.repeatCommand('release'))}>
              <RepeatIcon size={ICON} /> Release Repeat
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-expand-repeat" onClick={run(() => vectorSelectionActions()?.repeatCommand('expand'))}>
              <RepeatIcon size={ICON} /> Expand Repeat
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-expand-puppet" onClick={run(() => vectorSelectionActions()?.puppetCommand('expand'))}>
              <PuppetIcon size={ICON} /> Expand Puppet Warp
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-compound" onClick={run(() => vectorSelectionActions()?.makeCompound())}>
              <Combine size={ICON} /> Make Compound Path <span class="layer-menu__hint">{keyFor('vector-compound')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-release-compound" onClick={run(() => vectorSelectionActions()?.releaseCompound())}>
              <Split size={ICON} /> Release Compound Path <span class="layer-menu__hint">{keyFor('vector-release-compound')}</span>
            </button>
            <div class="layer-menu__sep" role="separator" />
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-offset" onClick={run(() => setOffsetDialogOpen(true))}>
              <SquareDashed size={ICON} /> Offset Path… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-outline" onClick={run(() => vectorSelectionActions()?.outlineStroke())}>
              <PenLine size={ICON} /> Outline Stroke <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-simplify" onClick={run(() => setAmountDialog('simplify'))}>
              <Spline size={ICON} /> Simplify… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-round" onClick={run(() => setAmountDialog('round'))}>
              <SquareRoundCorner size={ICON} /> Round Corners… <LockBadge feature="vector-path-ops" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-join" onClick={run(() => vectorSelectionActions()?.join())}>
              <LinkIcon size={ICON} /> Join <span class="layer-menu__hint">{keyFor('vector-join')}</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-type-on-path" onClick={run(() => vectorSelectionActions()?.typeOnPath())}>
              <TypeIcon size={ICON} /> Type on Path <LockBadge feature="type-on-path" inline />
            </button>
            <div class="layer-menu__sep" role="separator" />
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-appearance" onClick={run(() => setAppearancePanelOpen(true))}>
              <Layers2 size={ICON} /> Appearance… <LockBadge feature="vector-appearance" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-expand-appearance" onClick={run(() => vectorSelectionActions()?.expandAppearance())}>
              <Layers2 size={ICON} /> Expand Appearance <LockBadge feature="vector-appearance" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-swatches-panel" onClick={run(() => setSwatchesPanelOpen(true))}>
              <SwatchBook size={ICON} /> Global Swatches… <span class="layer-menu__hint">{globalSwatches().length}</span> <LockBadge feature="vector-swatches" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-transform-each" onClick={run(() => openTransformEach())}>
              <Move3d size={ICON} /> Transform Each…
            </button>
            <div class="path-menu__same" role="group" aria-label="Select Same">
              <span class="path-menu__same-label"><MousePointer2 size={ICON} /> Select Same</span>
              <div class="path-menu__same-row">
                <For each={SAME_KINDS}>
                  {(k) => (
                    <button class="path-menu__chip" role="menuitem" data-testid={`shape-op-same-${k.kind}`} title={`Select the shapes with the same ${k.label.toLowerCase()}`} onClick={run(() => vectorSelectionActions()?.selectSame(k.kind))}>
                      {k.short}
                    </button>
                  )}
                </For>
              </div>
            </div>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-transform-again" onClick={run(() => vectorSelectionActions()?.transformAgain())}>
              <Repeat2 size={ICON} /> Transform Again <span class="layer-menu__hint">Ctrl + D</span>
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-recolor" onClick={run(() => openRecolorArtwork())}>
              <Palette size={ICON} /> Recolour Artwork… <LockBadge feature="vector-swatches" inline />
            </button>
            <div class="layer-menu__sep" role="separator" />
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-new-symbol" onClick={run(() => vectorSelectionActions()?.newSymbol())}>
              <Shapes size={ICON} /> New Symbol <LockBadge feature="vector-symbols" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-redefine-symbol" onClick={run(() => vectorSelectionActions()?.redefineSymbol())}>
              <RefreshCw size={ICON} /> Redefine Symbol <LockBadge feature="vector-symbols" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-break-symbol" onClick={run(() => vectorSelectionActions()?.breakSymbolLink())}>
              <Unlink size={ICON} /> Break Link to Symbol <LockBadge feature="vector-symbols" inline />
            </button>
            <button class="layer-menu__item" role="menuitem" data-testid="shape-op-symbols-panel" onClick={run(() => setSymbolsPanelOpen(true))}>
              <Shapes size={ICON} /> Symbols… <span class="layer-menu__hint">{docSymbols().length}</span>
            </button>
            <For each={docSymbols()}>
              {(sym) => (
                <button class="layer-menu__item" role="menuitem" data-testid={`shape-op-place-${sym.name.replace(/\s+/g, '-').toLowerCase()}`} onClick={run(() => vectorSelectionActions()?.placeSymbol(sym.id))}>
                  <Stamp size={ICON} /> Place {sym.name} <span class="layer-menu__hint">×{sym.instances}</span> <LockBadge feature="vector-symbols" inline />
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
    </Portal>
  );
};

/** Illustrator's Offset Path dialog: a distance (negative goes inward). */
export const OffsetPathDialog: Component = () => {
  const [text, setText] = createSignal('');
  createEffect(() => {
    if (!offsetDialogOpen()) return;
    setText(String(offsetDistance()));
    onCleanup(pushEscape(() => setOffsetDialogOpen(false)));
  });
  const value = () => Number(text());
  const valid = () => text().trim() !== '' && Number.isFinite(value()) && value() !== 0 && Math.abs(value()) <= 1000;
  const ok = () => {
    if (!valid()) return;
    setOffsetDistance(value());
    setOffsetDialogOpen(false);
    vectorSelectionActions()?.offsetPath(value());
  };
  return (
    <Show when={offsetDialogOpen()}>
      <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setOffsetDialogOpen(false)}>
        <div
          class="dialog dialog--compact"
          role="dialog"
          aria-label="Offset Path"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
              e.preventDefault();
              ok();
            }
          }}
        >
          <h2 class="dialog__title">Offset Path</h2>
          <label class="dialog__field">
            Offset (px) — negative goes inside
            <input
              type="number"
              step="1"
              data-testid="offset-distance"
              value={text()}
              ref={(i) => queueMicrotask(() => i.select())}
              onInput={(e) => setText(e.currentTarget.value)}
            />
          </label>
          <p class="dialog__hint">A new shape, this far outside each selected shape (inside, if negative), with round corners. The originals stay.</p>
          <div class="dialog__actions">
            <button class="button" onClick={() => setOffsetDialogOpen(false)}>
              Cancel
            </button>
            <button class="button button--primary" data-testid="offset-ok" disabled={!valid()} onClick={ok}>
              OK
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

const AMOUNT_TEXT = {
  simplify: {
    title: 'Simplify',
    label: 'Precision (px) — how far the outline may move',
    hint: 'Fewer points, the same outline to within this distance. Corners stay sharp; a shape that cannot get simpler is left as it is.',
  },
  round: {
    title: 'Round Corners',
    label: 'Radius (px)',
    hint: 'Every corner of the selected shapes becomes an arc of this radius. Where a side is too short, its two corners meet in the middle.',
  },
} as const;

/** Simplify… / Round Corners…: one amount in px, remembered (v0.242.0). */
export const PathAmountDialog: Component = () => {
  const [text, setText] = createSignal('');
  createEffect(() => {
    const cmd = amountDialog();
    if (!cmd) return;
    setText(String(amountFor(cmd)));
    onCleanup(pushEscape(() => setAmountDialog(null)));
  });
  const value = () => Number(text());
  const valid = () => {
    const cmd = amountDialog();
    if (!cmd || text().trim() === '' || !Number.isFinite(value())) return false;
    const [lo, hi] = AMOUNT_RANGE[cmd];
    return value() >= lo && value() <= hi;
  };
  const ok = () => {
    const cmd = amountDialog();
    if (!cmd || !valid()) return;
    rememberAmount(cmd, value());
    setAmountDialog(null);
    if (cmd === 'simplify') vectorSelectionActions()?.simplify(value());
    else vectorSelectionActions()?.roundCorners(value());
  };
  return (
    <Show when={amountDialog()}>
      {(cmd) => (
        <div class="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setAmountDialog(null)}>
          <div
            class="dialog dialog--compact"
            role="dialog"
            aria-label={AMOUNT_TEXT[cmd()].title}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
                e.preventDefault();
                ok();
              }
            }}
          >
            <h2 class="dialog__title">{AMOUNT_TEXT[cmd()].title}</h2>
            <label class="dialog__field">
              {AMOUNT_TEXT[cmd()].label}
              <input
                type="number"
                step={cmd() === 'simplify' ? '0.25' : '1'}
                min={AMOUNT_RANGE[cmd()][0]}
                max={AMOUNT_RANGE[cmd()][1]}
                data-testid="path-amount"
                value={text()}
                ref={(i) => queueMicrotask(() => i.select())}
                onInput={(e) => setText(e.currentTarget.value)}
              />
            </label>
            <p class="dialog__hint">{AMOUNT_TEXT[cmd()].hint}</p>
            <div class="dialog__actions">
              <button class="button" onClick={() => setAmountDialog(null)}>
                Cancel
              </button>
              <button class="button button--primary" data-testid="path-amount-ok" disabled={!valid()} onClick={ok}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
};
