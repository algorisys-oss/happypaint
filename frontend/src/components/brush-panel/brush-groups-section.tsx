import type { Component, JSX } from 'solid-js';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import ArrowDown from 'lucide-solid/icons/arrow-down';
import ArrowLeft from 'lucide-solid/icons/arrow-left';
import ArrowRight from 'lucide-solid/icons/arrow-right';
import ArrowUp from 'lucide-solid/icons/arrow-up';
import Check from 'lucide-solid/icons/check';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import Download from 'lucide-solid/icons/download';
import FolderInput from 'lucide-solid/icons/folder-input';
import FolderPlus from 'lucide-solid/icons/folder-plus';
import MoreHorizontal from 'lucide-solid/icons/ellipsis';
import Pencil from 'lucide-solid/icons/pencil';
import Trash2 from 'lucide-solid/icons/trash-2';
import X from 'lucide-solid/icons/x';
import { BRUSH_PRESETS, type BrushSettings } from '../../engine/brush/brush-presets';
import {
  addBrushToGroup,
  brushGroups,
  createBrushGroup,
  deleteBrushGroup,
  moveBrushGroup,
  moveBrushToGroup,
  removeBrushFromGroup,
  renameBrushGroup,
  type BrushGroup,
} from '../../state/brush-groups';
import { applyBrush, brushState, setPreset } from '../../state/brush-store';
import { customBrushes } from '../../state/custom-brushes';
import { isSectionCollapsed, noteRecentBrush, toggleSectionCollapsed } from '../../state/brush-library-prefs';
import { toolState } from '../../state/tool-store';
import { flashNotice } from '../../state/ui-store';
import { brushLibCurrentStage } from './brush-lib-stage';
import { settingsState } from '../../state/settings-store';
import { pushEscape } from '../../utils/escape-stack';
import { brushThumbnail } from './brush-thumbnail';
import { deleteSavedBrush, exportSavedBrush } from './export-brush';
import { cancelPenScroll, penScrolls } from '../../input/pen-scroll';

/**
 * Brush groups in the library (artist feedback round 15): the user's own
 * sections above the built-in categories, plus the two ways to fill and order
 * them that every brush tile in the library shares.
 *
 * - **Drag** a tile onto a group to add it (from a category or saved brushes)
 *   or to move it (from another group); drop between a group's tiles to place
 *   it. Mouse and pen start past a 6px threshold; touch needs a 350ms
 *   long-press, because a plain touch drag in this list has to keep scrolling.
 * - **The ⋯ on each tile** does the same without a drag — add to / remove from
 *   any group, a new group seeded with the brush, and in a group, move earlier
 *   / later / to another group. It is the path on a device where a long-press
 *   is awkward and the one screen readers get.
 */

// ── Brush lookup ─────────────────────────────────────────────────────────────

export interface GroupableBrush {
  id: string;
  name: string;
  settings: BrushSettings;
  pick: () => void;
}

/** A group id resolved to a built-in preset or a saved brush; null if gone. */
export function resolveBrush(id: string): GroupableBrush | null {
  const preset = BRUSH_PRESETS.find((p) => p.id === id);
  if (preset) return { id, name: preset.name, settings: preset, pick: () => setPreset(id) };
  const custom = customBrushes().find((b) => b.id === id);
  if (custom) return { id, name: custom.name, settings: custom, pick: () => applyBrush(custom) };
  return null;
}

// ── Drag (module scope: one drag at a time, across every grid) ──────────────

interface DragState {
  brushId: string;
  name: string;
  fromGroup: string | null;
  x: number;
  y: number;
}
interface DropTarget {
  groupId: string;
  index: number;
}

const [drag, setDrag] = createSignal<DragState | null>(null);
const [dropTarget, setDropTarget] = createSignal<DropTarget | null>(null);
/** Swallows the click that follows a drop, so a drag never also picks the brush. */
let suppressClickUntil = 0;

/**
 * Where a drop at (x, y) lands. Tiles carry `data-drop-idx`: the pointer's
 * half of the tile picks before/after it (the grid flows in rows, so left/right
 * halves, not top/bottom). A group's grid itself answers "append" for its
 * empty space and for an empty group.
 */
function hitDropTarget(x: number, y: number): DropTarget | null {
  const inside = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop-idx]'))) {
    const r = el.getBoundingClientRect();
    if (!inside(r)) continue;
    const i = Number(el.dataset.dropIdx);
    return { groupId: el.dataset.dropGroup!, index: x > r.left + r.width / 2 ? i + 1 : i };
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop-append]'))) {
    if (!inside(el.getBoundingClientRect())) continue;
    const group = brushGroups().find((g) => g.id === el.dataset.dropAppend);
    if (group) return { groupId: group.id, index: group.brushIds.length };
  }
  return null;
}

/** Nudge the scrolling library when a drag hugs its top or bottom edge. */
function autoScroll(scroller: HTMLElement | null, y: number): void {
  if (!scroller) return;
  const r = scroller.getBoundingClientRect();
  if (y < r.top + 36) scroller.scrollTop -= 12;
  else if (y > r.bottom - 36) scroller.scrollTop += 12;
}

function finishDrop(d: DragState, t: DropTarget | null): void {
  if (!t) return;
  const target = brushGroups().find((g) => g.id === t.groupId);
  if (!target) return;
  if (d.fromGroup) {
    moveBrushToGroup(d.fromGroup, d.brushId, t.groupId, t.index);
  } else if (target.brushIds.includes(d.brushId)) {
    flashNotice(`${d.name} is already in ${target.name}`);
  } else {
    addBrushToGroup(t.groupId, d.brushId, t.index);
    flashNotice(`Added ${d.name} to ${target.name}`);
  }
}

/**
 * Pointer handlers that make a tile draggable. Nothing is prevented on
 * pointer-down, so a tap is still a click and a touch swipe still scrolls; the
 * drag only claims the gesture once it has started.
 */
function tileDragHandlers(brushId: () => string, name: () => string, fromGroup: string | null) {
  return (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (e.button !== 0 || drag()) return;
    if ((e.target as HTMLElement).closest('.brush-lib__tile-menu')) return;
    const el = e.currentTarget;
    const scroller = el.closest<HTMLElement>('.brush-lib--float > .brush-lib__scroll, .brush-lib');
    const id = e.pointerId;
    const start = { x: e.clientX, y: e.clientY };
    // A pen that scrolls lists (input/pen-scroll.ts) follows the touch rule
    // too: moving scrolls, a long-press picks the tile up.
    const touch = e.pointerType === 'touch' || (e.pointerType === 'pen' && penScrolls());
    let last = start;
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    let cancelOnEscape: (() => void) | undefined;
    const begin = () => {
      started = true;
      cancelPenScroll(); // the long-press is a drag now, not the start of a scroll
      cancelOnEscape = pushEscape(() => cleanup());
      setDrag({ brushId: brushId(), name: name(), fromGroup, x: last.x, y: last.y });
      setDropTarget(hitDropTarget(last.x, last.y));
      navigator.vibrate?.(8);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      last = { x: ev.clientX, y: ev.clientY };
      const dist = Math.hypot(last.x - start.x, last.y - start.y);
      if (!started) {
        if (touch) {
          if (dist > 8) cleanup(); // moved before the long-press: it's a scroll
        } else if (dist > 6) {
          begin();
        }
        return;
      }
      setDrag((d) => (d ? { ...d, x: last.x, y: last.y } : d));
      setDropTarget(hitDropTarget(last.x, last.y));
      autoScroll(scroller, last.y);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const d = drag();
      if (started && d && ev.type === 'pointerup') {
        finishDrop(d, hitDropTarget(ev.clientX, ev.clientY));
        suppressClickUntil = performance.now() + 150; // the synthetic click lands within a frame of the drop
      }
      cleanup();
    };
    function cleanup() {
      clearTimeout(timer);
      cancelOnEscape?.();
      cancelOnEscape = undefined;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (started) {
        setDrag(null);
        setDropTarget(null);
      }
    }

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    if (touch) timer = setTimeout(begin, 350);
  };
}

/**
 * Once a touch drag has begun, stop the list from also scrolling under it.
 * This has to be a non-passive listener on the tile itself, attached up front:
 * the browser settles whether a touch sequence may scroll when it starts, so
 * a listener added once the long-press fires is too late to cancel anything
 * (and Solid's delegated handlers sit on `document`, which Chrome makes
 * passive).
 */
const blockScrollWhileDragging = (el: HTMLElement): void => {
  el.addEventListener(
    'touchmove',
    (te) => {
      if (drag() && te.cancelable) te.preventDefault();
    },
    { passive: false },
  );
};

/** The floating label that follows a drag. Mount once per library host. */
export const BrushDragGhost: Component = () => (
  <Portal>
    <Show when={drag()}>
      {(d) => (
        <div class="brush-drag-ghost" style={{ left: `${d().x + 14}px`, top: `${d().y + 14}px` }}>
          {d().name}
          <span class="brush-drag-ghost__hint">
            {dropTarget()
              ? `${d().fromGroup ? 'Move to' : 'Add to'} ${brushGroups().find((g) => g.id === dropTarget()!.groupId)?.name ?? ''}`
              : 'Drop on a group'}
          </span>
        </div>
      )}
    </Show>
  </Portal>
);

// ── Menus ────────────────────────────────────────────────────────────────────

type MenuState =
  | { kind: 'tile'; brushId: string; name: string; groupId: string | null; x: number; y: number }
  | { kind: 'group'; groupId: string; x: number; y: number };

const [menu, setMenu] = createSignal<MenuState | null>(null);
const [renaming, setRenaming] = createSignal<string | null>(null);
const MENU_W = 210;

type MenuSpec = MenuState extends infer M ? (M extends MenuState ? Omit<M, 'x' | 'y'> : never) : never;

const openMenuFrom = (btn: HTMLElement, m: MenuSpec): void => {
  const r = btn.getBoundingClientRect();
  setMenu({ ...m, x: r.right - MENU_W, y: r.bottom + 4 } as MenuState);
};

const Item: Component<{ icon: JSX.Element; label: string; danger?: boolean; disabled?: boolean; onSelect: () => void }> = (
  props,
) => (
  <button
    class="layer-menu__item"
    classList={{ 'layer-menu__item--danger': props.danger }}
    disabled={props.disabled}
    onClick={() => {
      props.onSelect();
      setMenu(null);
    }}
  >
    {props.icon}
    {props.label}
  </button>
);

const TileMenuItems: Component<{ m: Extract<MenuState, { kind: 'tile' }> }> = (props) => {
  const group = () => brushGroups().find((g) => g.id === props.m.groupId) ?? null;
  const index = () => group()?.brushIds.indexOf(props.m.brushId) ?? -1;
  const others = () => brushGroups().filter((g) => g.id !== props.m.groupId);
  /** A brush the user saved or imported: it can be exported and deleted. */
  const saved = () => customBrushes().find((b) => b.id === props.m.brushId) ?? null;
  return (
    <>
      <Show when={group()}>
        {(g) => (
          <>
            <Item
              icon={<ArrowLeft size={14} />}
              label="Move earlier"
              disabled={index() <= 0}
              onSelect={() => moveBrushToGroup(g().id, props.m.brushId, g().id, index() - 1)}
            />
            <Item
              icon={<ArrowRight size={14} />}
              label="Move later"
              disabled={index() >= g().brushIds.length - 1}
              onSelect={() => moveBrushToGroup(g().id, props.m.brushId, g().id, index() + 2)}
            />
            <For each={others()}>
              {(o) => (
                <Item
                  icon={<FolderInput size={14} />}
                  label={`Move to ${o.name}`}
                  onSelect={() => moveBrushToGroup(g().id, props.m.brushId, o.id, o.brushIds.length)}
                />
              )}
            </For>
            <Item
              icon={<X size={14} />}
              label={`Remove from ${g().name}`}
              danger
              onSelect={() => removeBrushFromGroup(g().id, props.m.brushId)}
            />
            <div class="layer-menu__sep" />
          </>
        )}
      </Show>
      <Show when={!group()}>
        {/* Toggles: a tick means the brush is already in that group, and
            picking it again takes it out — no separate "remove" list. */}
        <For each={brushGroups()}>
          {(o) => {
            const inIt = () => o.brushIds.includes(props.m.brushId);
            return (
              <Item
                icon={inIt() ? <Check size={14} /> : <span class="brush-menu__blank" />}
                label={inIt() ? `In ${o.name}` : `Add to ${o.name}`}
                onSelect={() =>
                  inIt() ? removeBrushFromGroup(o.id, props.m.brushId) : addBrushToGroup(o.id, props.m.brushId)
                }
              />
            );
          }}
        </For>
      </Show>
      <Item
        icon={<FolderPlus size={14} />}
        label="New group with this brush"
        onSelect={() => setRenaming(createBrushGroup('New group', [props.m.brushId]))}
      />
      {/* Round 53: on the tile these two buttons left a saved brush no room
          for its name; here they also reach it inside a group. */}
      <Show when={saved()}>
        {(b) => (
          <>
            <div class="layer-menu__sep" />
            <Item icon={<Download size={14} />} label="Export" onSelect={() => void exportSavedBrush(b())} />
            <Item icon={<Trash2 size={14} />} label="Delete" danger onSelect={() => void deleteSavedBrush(b())} />
          </>
        )}
      </Show>
    </>
  );
};

const GroupMenuItems: Component<{ m: Extract<MenuState, { kind: 'group' }> }> = (props) => {
  const i = () => brushGroups().findIndex((g) => g.id === props.m.groupId);
  const group = () => brushGroups()[i()];
  return (
    <Show when={group()}>
      {(g) => (
        <>
          <Item icon={<Pencil size={14} />} label="Rename" onSelect={() => setRenaming(g().id)} />
          <Item icon={<ArrowUp size={14} />} label="Move group up" disabled={i() <= 0} onSelect={() => moveBrushGroup(g().id, -1)} />
          <Item
            icon={<ArrowDown size={14} />}
            label="Move group down"
            disabled={i() >= brushGroups().length - 1}
            onSelect={() => moveBrushGroup(g().id, 1)}
          />
          <div class="layer-menu__sep" />
          {/* Only the grouping goes — every brush in it stays in the library. */}
          <Item icon={<Trash2 size={14} />} label="Delete group" danger onSelect={() => deleteBrushGroup(g().id)} />
        </>
      )}
    </Show>
  );
};

/** The tile / group menu. Mount once per library host (it portals out). */
export const BrushGroupMenu: Component = () => {
  createEffect(() => {
    if (menu()) onCleanup(pushEscape(() => setMenu(null)));
  });
  return (
    <Portal>
      <Show when={menu()}>
        {(m) => {
          let el: HTMLDivElement | undefined;
          createEffect(() => {
            const { x, y } = m();
            if (!el) return;
            el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
            el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`;
          });
          return (
            <div class="brush-menu__backdrop" onClick={() => setMenu(null)}>
              <div
                ref={el}
                class="layer-menu"
                role="menu"
                style={{ width: `${MENU_W}px` }}
                onClick={(e) => e.stopPropagation()}
              >
                {(() => {
                  const cur = m();
                  return cur.kind === 'tile' ? <TileMenuItems m={cur} /> : <GroupMenuItems m={cur} />;
                })()}
              </div>
            </div>
          );
        }}
      </Show>
    </Portal>
  );
};

// ── Tiles ────────────────────────────────────────────────────────────────────

/**
 * One brush in any library grid. `groupId`/`index` mark a tile that lives in a
 * group (a drop target, and its menu offers move/remove); without them the
 * tile is a drag *source* only.
 */
export const BrushTile: Component<{
  id: string;
  name: string;
  settings: BrushSettings;
  onPick: () => void;
  groupId?: string;
  index?: number;
  custom?: boolean;
}> = (props) => {
  const thumb = brushThumbnail(props.id, props.settings);
  const onDown = tileDragHandlers(() => props.id, () => props.name, props.groupId ?? null);
  const dropMark = () => {
    const t = dropTarget();
    if (!t || props.groupId === undefined || t.groupId !== props.groupId) return null;
    if (t.index === props.index) return 'before';
    if (t.index === (props.index ?? -2) + 1) return 'after';
    return null;
  };
  return (
    <div
      class="brush-lib__tile"
      classList={{
        'brush-lib__tile--custom': props.custom,
        'is-dragging': drag()?.brushId === props.id && drag()?.fromGroup === (props.groupId ?? null),
        'is-drop-before': dropMark() === 'before',
        'is-drop-after': dropMark() === 'after',
      }}
      data-drop-group={props.groupId}
      data-drop-idx={props.groupId !== undefined ? props.index : undefined}
      ref={blockScrollWhileDragging}
      onPointerDown={onDown}
    >
      <button
        class="brush-lib__item"
        classList={{ 'is-active': brushState.presetId === props.id }}
        aria-label={props.name}
        // Preview only (a narrow panel): the name is the tooltip (v0.258.4).
        data-tip={brushLibCurrentStage() === 'icons' || settingsState.brushLibView === 'compact' ? props.name : undefined}
        onClick={(e) => {
          if (performance.now() < suppressClickUntil) return;
          noteRecentBrush(toolState.tool, props.id);
          // A finger has no hover: say which brush it was.
          if (brushLibCurrentStage() === 'icons' && (e as MouseEvent & { pointerType?: string }).pointerType === 'touch') flashNotice(props.name, 1200);
          props.onPick();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (drag()) return; // a touch long-press that has already become a drag
          setMenu({ kind: 'tile', brushId: props.id, name: props.name, groupId: props.groupId ?? null, x: e.clientX, y: e.clientY });
        }}
      >
        <Show when={thumb}>
          <img class="brush-lib__thumb" src={thumb!} alt="" draggable={false} />
        </Show>
        <span class="brush-lib__item-name">{props.name}</span>
      </button>
      <button
        class="brush-lib__tile-menu"
        aria-label={`${props.name} options`}
        data-tip={props.groupId ? 'Move or remove' : props.custom ? 'Group, export or delete' : 'Add to a group'}
        onClick={(e) =>
          openMenuFrom(e.currentTarget, { kind: 'tile', brushId: props.id, name: props.name, groupId: props.groupId ?? null })
        }
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
};

// ── Collapsible section headers (artist feedback round 34) ─────────────────

/**
 * The fold chevron every library section header carries. Searching shows
 * every match regardless, so a folded section never hides a search hit.
 */
export const SectionFold: Component<{ key: string; label: string }> = (props) => (
  <button
    class="brush-lib__fold"
    classList={{ 'is-collapsed': isSectionCollapsed(props.key) }}
    aria-expanded={!isSectionCollapsed(props.key)}
    aria-label={`${isSectionCollapsed(props.key) ? 'Expand' : 'Collapse'} ${props.label}`}
    onClick={() => toggleSectionCollapsed(props.key)}
  >
    <ChevronDown size={14} />
  </button>
);

/** A plain section header (category, My brushes, Recent): the whole row folds. */
export const SectionHead: Component<{ key: string; label: string }> = (props) => (
  <button
    class="brush-lib__section brush-lib__section--fold"
    classList={{ 'is-collapsed': isSectionCollapsed(props.key) }}
    aria-expanded={!isSectionCollapsed(props.key)}
    onClick={() => toggleSectionCollapsed(props.key)}
  >
    <ChevronDown size={14} class="brush-lib__fold-icon" />
    {props.label}
  </button>
);

/** Whether a section's grid shows: folded sections open while searching. */
export const sectionOpen = (key: string, searching: boolean): boolean => searching || !isSectionCollapsed(key);

// ── The groups section ───────────────────────────────────────────────────────

const GroupHeader: Component<{ group: BrushGroup; count: number }> = (props) => {
  let input: HTMLInputElement | undefined;
  createEffect(() => {
    if (renaming() === props.group.id) setTimeout(() => input?.select(), 0);
  });
  // Escape unmounts the input, and that removal can fire a blur — which must
  // not save the name you just backed out of.
  let cancelled = false;
  const commit = () => {
    if (input && !cancelled) renameBrushGroup(props.group.id, input.value);
    cancelled = false;
    setRenaming(null);
  };
  return (
    <div class="brush-lib__section brush-group__head">
      <SectionFold key={`group:${props.group.id}`} label={props.group.name} />
      <Show
        when={renaming() === props.group.id}
        fallback={
          <span class="brush-group__name" onDblClick={() => setRenaming(props.group.id)}>
            {props.group.name}
          </span>
        }
      >
        <input
          ref={input}
          class="brush-group__rename"
          value={props.group.name}
          aria-label="Group name"
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') {
              e.stopPropagation();
              cancelled = true;
              setRenaming(null);
            }
          }}
        />
      </Show>
      <span class="brush-group__count">{props.count}</span>
      <button
        class="brush-group__menu"
        aria-label={`${props.group.name} group options`}
        data-tip="Rename, reorder or delete this group"
        onClick={(e) => openMenuFrom(e.currentTarget, { kind: 'group', groupId: props.group.id })}
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
};

export const BrushGroupsSection: Component<{
  matches: (name: string) => boolean;
  searching: boolean;
  onPicked: () => void;
}> = (props) => (
  <div class="brush-groups">
    <For each={brushGroups()}>
      {(group) => {
        const tiles = () =>
          group.brushIds
            .map((id, index) => ({ brush: resolveBrush(id), index }))
            .filter((t): t is { brush: GroupableBrush; index: number } => !!t.brush && props.matches(t.brush.name));
        const isTarget = () => dropTarget()?.groupId === group.id;
        return (
          <Show when={!props.searching || tiles().length > 0}>
            <GroupHeader group={group} count={group.brushIds.length} />
            <Show when={sectionOpen(`group:${group.id}`, props.searching)}>
            <div
              class="brush-lib__grid brush-group__grid"
              classList={{ 'is-drop-target': isTarget(), 'is-drag-live': !!drag() }}
              data-drop-append={group.id}
            >
              <For each={tiles()}>
                {(t) => (
                  <BrushTile
                    id={t.brush.id}
                    name={t.brush.name}
                    settings={t.brush.settings}
                    groupId={group.id}
                    index={t.index}
                    onPick={() => {
                      t.brush.pick();
                      props.onPicked();
                    }}
                  />
                )}
              </For>
              <Show when={group.brushIds.length === 0}>
                <div class="brush-group__empty">Drag brushes here, or use ⋯ on any brush</div>
              </Show>
            </div>
            </Show>
          </Show>
        );
      }}
    </For>
    <Show when={!props.searching}>
      <button class="brush-group__new" onClick={() => setRenaming(createBrushGroup('New group'))}>
        <FolderPlus size={14} /> New brush group
      </button>
    </Show>
  </div>
);
