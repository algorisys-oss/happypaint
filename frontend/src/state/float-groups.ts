import type { DockPanelId, Placement } from './dock-store';

/**
 * float-groups — floating panels docked into each other (artist feedback
 * round 23 item 5, v0.190.0). Drop a floating panel on another floating
 * panel's title bar and they become ONE floating window with a tab per panel,
 * the way the side docks already share a tab strip.
 *
 * Pure reducers over `{placements, groups}`, so the rules are testable without
 * a DOM or a store: dock-store applies them, the canvas and panels sit around.
 *
 * The group owns its window: position, size and fold. A member's own saved
 * floating position is left alone while it is grouped, so tearing it out puts
 * it wherever it is dropped and its old position is still there for next time.
 */

export interface FloatGroup {
  x: number;
  y: number;
  /** Size the artist dragged it to; absent = the members' natural size. */
  w?: number;
  h?: number;
  /** Tab order. */
  members: DockPanelId[];
  /** The tab showing (may be closed: see `activeGroupTab`). */
  active: DockPanelId | null;
  /** Folded to its tab strip. */
  collapsed: boolean;
}

export type Groups = Record<string, FloatGroup>;

export interface GroupState {
  placements: Record<DockPanelId, Placement>;
  groups: Groups;
}

export type GroupTarget = { panel: DockPanelId; rect: { x: number; y: number; w: number; h: number } } | { group: string };

const clone = (s: GroupState): GroupState => JSON.parse(JSON.stringify(s)) as GroupState;

const groupOf = (s: GroupState, id: DockPanelId): string | null => {
  const p = s.placements[id];
  return p && p.kind === 'group' && s.groups[p.group] ? p.group : null;
};

/**
 * `dragged` joins `target`. A lone floating panel as the target starts a new
 * group where that panel is (its rect becomes the group's), with the dropped
 * panel showing. A grouped panel as the target means its group. Joining
 * yourself, or a group you are already in, changes nothing.
 */
export function joinGroup(s: GroupState, dragged: DockPanelId, target: GroupTarget, newId: () => string): GroupState {
  let gid = 'group' in target ? target.group : groupOf(s, target.panel);
  if ('panel' in target && target.panel === dragged) return s;
  if (gid !== null && !s.groups[gid]) return s;
  if (gid !== null && s.groups[gid].members.includes(dragged)) return s;
  const out = clone(s);
  if (gid === null && 'panel' in target) {
    gid = newId();
    const r = target.rect;
    out.groups[gid] = { x: r.x, y: r.y, w: r.w, h: r.h, members: [target.panel], active: target.panel, collapsed: false };
    out.placements[target.panel] = { kind: 'group', group: gid };
  }
  const g = out.groups[gid!];
  g.members.push(dragged);
  g.active = dragged;
  out.placements[dragged] = { kind: 'group', group: gid! };
  return out;
}

/**
 * `id` leaves its group (it is being torn out). Its placement becomes 'home'
 * for the caller to replace with where it actually goes. Fewer than two
 * members left dissolves the group: the survivor goes 'home' too and is
 * reported with the group's rect, so it can float exactly where the group was.
 */
export function leaveGroup(
  s: GroupState,
  id: DockPanelId,
): { state: GroupState; dissolved: { survivor: DockPanelId; rect: { x: number; y: number; w?: number; h?: number } } | null } {
  const gid = groupOf(s, id);
  if (gid === null) return { state: s, dissolved: null };
  const out = clone(s);
  const g = out.groups[gid];
  g.members = g.members.filter((m) => m !== id);
  if (g.active === id) g.active = g.members[0] ?? null;
  out.placements[id] = { kind: 'home' };
  if (g.members.length >= 2) return { state: out, dissolved: null };
  delete out.groups[gid];
  const survivor = g.members[0];
  if (!survivor) return { state: out, dissolved: null };
  out.placements[survivor] = { kind: 'home' };
  const rect: { x: number; y: number; w?: number; h?: number } = { x: g.x, y: g.y };
  if (g.w !== undefined) rect.w = g.w;
  if (g.h !== undefined) rect.h = g.h;
  return { state: out, dissolved: { survivor, rect } };
}

/** The tab to show: the stored one while it is open, else the first open
 *  member (a closed tab keeps its place in the group). Null = none open. */
export function activeGroupTab(g: FloatGroup, openIds: readonly DockPanelId[]): DockPanelId | null {
  if (g.active && openIds.includes(g.active) && g.members.includes(g.active)) return g.active;
  return g.members.find((m) => openIds.includes(m)) ?? null;
}

/**
 * Make a layout read back from storage consistent: members must be known,
 * unique, and point back at their group; a group needs two of them; a
 * placement naming a group that isn't there goes home.
 */
export function repairGroups(s: GroupState): GroupState {
  const out = clone(s);
  const known = new Set(Object.keys(out.placements));
  for (const [gid, g] of Object.entries(out.groups)) {
    const seen = new Set<string>();
    g.members = g.members.filter((m) => {
      if (!known.has(m) || seen.has(m)) return false;
      seen.add(m);
      const p = out.placements[m];
      return p.kind === 'group' && p.group === gid;
    });
    if (g.members.length < 2) {
      for (const m of g.members) out.placements[m] = { kind: 'home' };
      delete out.groups[gid];
      continue;
    }
    if (!g.active || !g.members.includes(g.active)) g.active = g.members[0];
  }
  for (const id of Object.keys(out.placements) as DockPanelId[]) {
    const p = out.placements[id];
    if (p.kind === 'group' && !out.groups[p.group]) out.placements[id] = { kind: 'home' };
  }
  return out;
}

/** Which drop target (title bar / tab strip) a point is over. Later targets
 *  win: they are drawn on top. */
export function floatTargetAt(
  x: number,
  y: number,
  targets: readonly { key: string; rect: { left: number; top: number; right: number; bottom: number } }[],
): string | null {
  let hit: string | null = null;
  for (const t of targets) {
    if (x >= t.rect.left && x <= t.rect.right && y >= t.rect.top && y <= t.rect.bottom) hit = t.key;
  }
  return hit;
}
