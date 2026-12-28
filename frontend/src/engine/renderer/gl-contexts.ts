/**
 * gl-contexts — every WebGL2 context the app makes goes through here, so each
 * one is counted and every one is released (v0.252.7).
 *
 * Browsers cap the live WebGL contexts a page may hold (WebKit's limit is
 * commonly cited as 16). Past the cap the OLDEST is lost, and that can be the
 * drawing's own context. A context whose owner drops it is not freed until
 * garbage collection, which a page under that cap may never reach. Through
 * v0.252.6 the brush-settings preview made a new context on every open of the
 * panel and never released it, and a colour-space check kept one for the
 * page's life. iPads of every size lost the drawing's context (user reports,
 * 2026-12-18/19).
 *
 * So: `createGl` instead of `canvas.getContext('webgl2')`, and `releaseGl`
 * (which calls WEBGL_lose_context.loseContext) when the owner is done.
 * `glContextStats` feeds the diagnostic report and the browser test.
 * `src/engine/renderer/gl-contexts.test.ts` fails if any other file calls
 * getContext('webgl2') directly.
 */

import { traceGl } from './gl-trail';

/** Who holds a context — for the report and the leak test. */
export type GlOwner =
  | 'editor'
  | 'offscreen-engine'
  | 'brush-preview'
  | 'brush-try'
  | 'brush-thumbnails'
  | 'probe';

const OWNERS: GlOwner[] = ['editor', 'offscreen-engine', 'brush-preview', 'brush-try', 'brush-thumbnails', 'probe'];

const live = new Map<WebGL2RenderingContext, GlOwner>();
/** Which canvas each live context belongs to, for `releaseGlOf`. */
const byCanvas = new WeakMap<object, WebGL2RenderingContext>();
const created = new Map<GlOwner, number>();
const released = new Map<GlOwner, number>();
/** Contexts given back on purpose (v0.253.3): their loss event is ours. */
const onPurpose = new WeakSet<object>();
/** Waiting for the drawing's context to be given back (`whenEditorReleased`). */
const editorWaiters = new Set<() => void>();

interface CanvasLike {
  getContext(id: 'webgl2', attrs?: WebGLContextAttributes): unknown;
}

/**
 * The canvas's WebGL2 context, counted under `owner`. Null when the browser
 * has no WebGL2 (or refuses one). Asking again for the same canvas returns the
 * same context and does not count it twice.
 */
export function createGl(canvas: CanvasLike, owner: GlOwner, attrs?: WebGLContextAttributes): WebGL2RenderingContext | null {
  // No depth or stencil buffer unless asked for (v0.252.10). WebGL gives
  // both by default, and with antialias the depth buffer is multisampled:
  // 4 samples x 4 bytes a pixel on the drawing's canvas, up to ~90 MB on a
  // 13" iPad. Nothing here draws with depth or stencil (the test checks).
  const gl = canvas.getContext('webgl2', { depth: false, stencil: false, ...attrs }) as WebGL2RenderingContext | null;
  if (gl && !live.has(gl)) {
    live.set(gl, owner);
    byCanvas.set(canvas, gl);
    created.set(owner, (created.get(owner) ?? 0) + 1);
    if (owner === 'editor') traceGl(gl);
  }
  return gl;
}

/**
 * Give the context back to the browser now, rather than whenever garbage
 * collection gets to it. Safe to call twice, and on a lost context. Delete the
 * owner's GL objects first: after this every GL call is a no-op.
 */
export function releaseGl(gl: WebGL2RenderingContext | null | undefined): void {
  if (!gl) return;
  const owner = live.get(gl);
  if (!owner) return;
  live.delete(gl);
  onPurpose.add(gl);
  released.set(owner, (released.get(owner) ?? 0) + 1);
  try {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // Already lost, or the extension is missing: nothing more to free.
  }
  if (owner === 'editor' && !liveGl('editor')) {
    const waiting = [...editorWaiters];
    editorWaiters.clear();
    for (const w of waiting) w();
  }
}

/**
 * Resolves once no drawing holds a context (v0.267.0), or after `timeoutMs`
 * whatever happens. A drawing that closes keeps its textures until its last
 * save has read them, and that takes seconds for float tiles on an iPad; the
 * next drawing building its own in the meantime put both on the GPU at once,
 * and the device reset graphics (iPad Pro report, 2026-12-28: 22 layers of
 * 16-bit float, lost "open 0 s" into the next drawing).
 */
export function whenEditorReleased(timeoutMs: number): Promise<void> {
  if (!liveGl('editor')) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      editorWaiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    editorWaiters.add(done);
  });
}

/**
 * Release whatever live context `canvas` holds. For a constructor that threw
 * after making its context (born lost, a shader the GPU refused): the caller
 * never got an object whose dispose would have freed it.
 */
export function releaseGlOf(canvas: object): void {
  releaseGl(byCanvas.get(canvas));
}

/** The context `canvas` holds (live, lost or released), without making one. */
export function glOf(canvas: object): WebGL2RenderingContext | null {
  return byCanvas.get(canvas) ?? null;
}

/**
 * Was `canvas`'s context released by the app (v0.253.3)? releaseGl calls
 * loseContext, which fires the same webglcontextlost event as a real loss:
 * the editor closing was logged as "0 layers · open 0 s" losses.
 */
export function releasedOnPurpose(canvas: object): boolean {
  const gl = byCanvas.get(canvas);
  return !!gl && onPurpose.has(gl);
}

/** The first live context of `owner` (the report reads the editor's). */
export function liveGl(owner: GlOwner): WebGL2RenderingContext | null {
  for (const [gl, o] of live) if (o === owner) return gl;
  return null;
}

export interface GlContextStats {
  live: Record<GlOwner, number>;
  created: Record<GlOwner, number>;
  released: Record<GlOwner, number>;
  liveTotal: number;
}

export function glContextStats(): GlContextStats {
  const zero = () => Object.fromEntries(OWNERS.map((o) => [o, 0])) as Record<GlOwner, number>;
  const s: GlContextStats = { live: zero(), created: zero(), released: zero(), liveTotal: live.size };
  for (const o of live.values()) s.live[o]++;
  for (const [o, n] of created) s.created[o] = n;
  for (const [o, n] of released) s.released[o] = n;
  return s;
}

/** One line for the diagnostic report: "editor 1 · brush-thumbnails 1 (3 made, 1 released)". */
export function glContextSummary(): string {
  const s = glContextStats();
  const parts = OWNERS.filter((o) => s.live[o] > 0).map((o) => `${o} ${s.live[o]}`);
  const made = OWNERS.reduce((n, o) => n + s.created[o], 0);
  const freed = OWNERS.reduce((n, o) => n + s.released[o], 0);
  return `${parts.join(' · ') || 'none'} (${made} made, ${freed} released)`;
}

/** Tests only: forget every count. */
export function resetGlContextsForTest(): void {
  live.clear();
  editorWaiters.clear();
  created.clear();
  released.clear();
}
