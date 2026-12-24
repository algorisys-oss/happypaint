import { createGl, glContextSummary, liveGl, releaseGl } from '../engine/renderer/gl-contexts';
import { liveStallSummary } from './stall-monitor';
import { describeStorage, lastStorageReading } from '../storage/storage-health';
import { idbBytesMode } from '../storage/idb-bytes';

/** Storage as of the last check (after each save). */
function storageLine(): string {
  const r = lastStorageReading();
  const line = r ? `Storage: ${describeStorage(r)} · checked ${new Date(r.at).toISOString()}` : 'Storage: not checked yet this session';
  // This browser refused Blobs in IndexedDB, so drawings are kept as bytes
  // (idb-bytes.ts, v0.255.5) — WebKit in private browsing, Chrome on iPad.
  return idbBytesMode() ? `${line} · drawings stored as bytes (this browser cannot store Blobs)` : line;
}
/**
 * diagnostics (v0.241.13) — what a user can paste to us when something goes
 * wrong, instead of a screenshot of a stack trace (the iPad graphics error
 * of 2026-12-05 reached us as a few asset names).
 *
 * Two parts:
 * - a small health log of events that explain failures later — graphics
 *   reset, failed saves, memory warnings — kept in localStorage (it must
 *   outlive the reload that usually follows), 40 entries at most;
 * - `buildReport`: version, browser and engine, device, the GPU and its
 *   WebGL limits, the error and its stack, and the health log, as plain text.
 *
 * Nothing here sends anything anywhere: the user copies it and chooses to
 * share it. No drawing content and no document names go into it.
 */

const KEY = 'happypaint:health';
const MAX = 40;

export type HealthKind =
  | 'gl-context-lost'
  | 'gl-context-restored'
  | 'graphics-unavailable'
  | 'save-failed'
  | 'memory-over-budget'
  /** The page stopped responding while visible (v0.253.11, `stall-monitor`). */
  | 'stall'
  | 'error';

export interface HealthEntry {
  /** ISO time. */
  t: string;
  kind: HealthKind;
  detail?: string;
  /** The app version it happened on. */
  v: string;
  /** Repeats merged into this entry (v0.253.1): how many in all, and the
   *  time of the last. */
  n?: number;
  last?: string;
  /** The first graphics loss of a page load (v0.253.1): kept when the log is
   *  trimmed, so twenty failed retries cannot push the cause out. */
  first?: boolean;
}

/** How far back a repeat is looked for (the losses alternate kinds). */
const MERGE_BACK = 4;
/** Most pinned first-loss entries kept. */
const MAX_PINNED = 3;
let lossSeen = false;

/** The detail with its changing counters taken out, to spot a repeat. */
const sameKey = (e: Pick<HealthEntry, 'kind' | 'detail' | 'v'>): string =>
  `${e.v}|${e.kind}|${(e.detail ?? '').replace(/ · steps: .*$/, '').replace(/\(\d+ made, \d+ released\)/g, '').replace(/open \d+ s/g, '').replace(/\(\d+ ms\)/g, '')}`;

/**
 * The log with one more event (pure, for tests): a repeat of one of the last
 * few entries bumps its count instead of adding a line; trimming to `max`
 * keeps pinned entries (the first loss of a page load) and the newest.
 */
export function withEvent(list: HealthEntry[], e: HealthEntry, max = MAX): HealthEntry[] {
  const out = [...list];
  const key = sameKey(e);
  for (let i = out.length - 1; i >= Math.max(0, out.length - MERGE_BACK); i--) {
    if (!out[i].first && sameKey(out[i]) === key) {
      out[i] = { ...out[i], n: (out[i].n ?? 1) + 1, last: e.t };
      return out;
    }
  }
  out.push(e);
  if (out.length <= max) return out;
  const pinned = out.filter((x) => x.first).slice(-MAX_PINNED);
  const rest = out.filter((x) => !x.first).slice(-(max - pinned.length));
  const keep = new Set<HealthEntry>([...pinned, ...rest]);
  return out.filter((x) => keep.has(x));
}

const version = (): string => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev');

/** The log, oldest first (empty when storage is unavailable). */
export function healthLog(): HealthEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list.filter((e) => e && typeof e.kind === 'string') as HealthEntry[]) : [];
  } catch {
    return [];
  }
}

/** Note an event. Detail is trimmed; never pass drawing content or names. */
export function logHealth(kind: HealthKind, detail?: string): void {
  try {
    const first = kind === 'gl-context-lost' && !lossSeen;
    if (kind === 'gl-context-lost') lossSeen = true;
    const e: HealthEntry = { t: new Date().toISOString(), kind, v: version(), ...(detail ? { detail: String(detail).slice(0, kind === 'gl-context-lost' ? 1200 : 300) } : {}), ...(first ? { first: true } : {}) };
    localStorage.setItem(KEY, JSON.stringify(withEvent(healthLog(), e)));
  } catch {
    /* storage full or blocked: the log is best-effort */
  }
}

export function clearHealthLog(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* best-effort */
  }
}

/**
 * The graphics part of the report (v0.252.7). Reads the drawing's own context
 * when one is live, since that is the one that matters; only without one does
 * it make a probe context, and says so. A lost context answers every query
 * with null, so its capabilities are "unknown", never "no" (the v0.252.4
 * report said "Float colour targets: no" for a lost context).
 */
function gpuInfo(): string[] {
  const editor = liveGl('editor');
  if (editor) return [...describeGl(editor, "drawing's context"), `WebGL contexts: ${glContextSummary()}`];
  let probe: WebGL2RenderingContext | null = null;
  try {
    probe = createGl(document.createElement('canvas'), 'probe');
    if (!probe) return ['WebGL2: unavailable', `WebGL contexts: ${glContextSummary()}`];
    return [...describeGl(probe, 'probe context made for this report; no drawing open'), `WebGL contexts: ${glContextSummary()}`];
  } catch (err) {
    return [`WebGL2: probe failed (${err instanceof Error ? err.message : String(err)})`];
  } finally {
    releaseGl(probe);
  }
}

/**
 * Has the browser switched WebGL off for this page (v0.252.14)? After a
 * context loss, WebKit can keep WebGL disabled for the life of its GPU
 * process: every new context is born lost, so Reload and Try again only
 * fail again (iPad Pro report of 2026-12-20: the drawing's context and a
 * fresh 1×1 probe both lost, four contexts made in all). A fresh probe tells
 * the two cases apart: lost → graphics are off until the browser restarts.
 */
export function graphicsBlocked(): boolean {
  let probe: WebGL2RenderingContext | null = null;
  try {
    probe = createGl(document.createElement('canvas'), 'probe');
    return !probe || probe.isContextLost();
  } catch {
    return true;
  } finally {
    releaseGl(probe);
  }
}

/** What was going on when a context was lost (v0.252.14), for the health log. */
export interface LossContext {
  width?: number;
  height?: number;
  depth?: string;
  layers?: number;
  gpuBytes?: number;
  tool?: string;
  /** Seconds since the drawing opened. */
  openFor?: number;
  hidden?: boolean;
  contexts?: string;
  /** The last graphics steps before the loss (v0.253.2, `glTrail`). */
  trail?: string;
}

/** One line for the health log. Exported for tests. */
export function lossDetail(c: LossContext): string {
  const parts: string[] = [];
  if (c.width && c.height) parts.push(`${c.width}×${c.height}${c.depth ? ` ${c.depth}` : ''}`);
  if (c.layers !== undefined) parts.push(`${c.layers} layers`);
  if (c.gpuBytes !== undefined) parts.push(`~${Math.round(c.gpuBytes / 1048576)} MB GPU`);
  if (c.tool) parts.push(`tool ${c.tool}`);
  if (c.openFor !== undefined) parts.push(`open ${Math.round(c.openFor)} s`);
  if (c.hidden !== undefined) parts.push(c.hidden ? 'page hidden' : 'page visible');
  if (c.contexts) parts.push(`contexts: ${c.contexts}`);
  if (c.trail) parts.push(`steps: ${c.trail}`);
  return parts.join(' · ');
}

/** Lines describing one context. Exported for tests. */
export function describeGl(gl: WebGL2RenderingContext, source: string): string[] {
  if (gl.isContextLost()) {
    return [
      `WebGL2: LOST (${source})`,
      'GPU, max texture, float colour targets: unknown (a lost context reports nothing)',
    ];
  }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return [
    `WebGL2: ok (${source})`,
    `GPU: ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)} (${dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)})`,
    `Max texture: ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} · renderbuffer: ${gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)}`,
    `Float colour targets: ${gl.getExtension('EXT_color_buffer_float') ? 'yes' : 'no'}`,
  ];
}

/** WebKit underneath? (Every iPad / iPhone browser, and Safari.) */
function engineName(ua: string): string {
  if (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'WebKit';
  if (/CriOS|FxiOS|EdgiOS/.test(ua)) return 'WebKit (iOS/iPadOS browser)';
  if (/Firefox/.test(ua)) return 'Gecko';
  if (/Chrome|Chromium|Edg/.test(ua)) return 'Blink';
  return 'unknown';
}

/** A plain-text report for the user to copy (no drawing content). */
export function buildReport(err?: unknown): string {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  // iPadOS reports itself as a Mac; touch points give it away.
  const ipad = /Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1;
  const mem = (nav as Navigator & { deviceMemory?: number } | undefined)?.deviceMemory;
  const lines = [
    `HappyPaint ${version()} — diagnostic report ${new Date().toISOString()}`,
    `Page: ${location.pathname}${location.hash.replace(/[?].*$/, '')}`,
    // The desktop app on Windows runs in WebView2, whose user agent reads as Edge:
    // say plainly which app sent the report (Shriraj's v0.254.0 report was misread).
    `App: ${'__TAURI__' in globalThis ? 'desktop (Tauri)' : 'web'}`,
    `Browser: ${ua}`,
    `Engine: ${engineName(ua)}${ipad ? ' · iPad (reports as Mac)' : ''}`,
    `Screen: ${screen.width}×${screen.height} @${window.devicePixelRatio}x · window ${innerWidth}×${innerHeight}`,
    `Touch points: ${nav?.maxTouchPoints ?? 0}${mem ? ` · device memory ~${mem} GB` : ''}`,
    ...gpuInfo(),
    storageLine(),
  ];
  if (err !== undefined) {
    const e = err instanceof Error ? err : new Error(String(err));
    lines.push('', `Error: ${e.name}: ${e.message}`, e.stack ?? '(no stack)');
  }
  const st = liveStallSummary();
  if (st) {
    lines.push(
      st.count === 0
        ? 'Stalls this session: none'
        : `Stalls this session: ${st.count} · worst ${Math.round(st.worstMs)} ms during ${st.worstTags.length ? st.worstTags.join(', ') : 'nothing tagged'}`,
    );
  }
  const log = healthLog();
  lines.push('', `Health log (${log.length}):`);
  for (const h of log) {
    const times = h.n && h.n > 1 ? ` ×${h.n} (last ${h.last ?? '?'})` : '';
    lines.push(`  ${h.t} v${h.v} ${h.kind}${h.first ? ' [FIRST this load]' : ''}${times}${h.detail ? ` — ${h.detail}` : ''}`);
  }
  return lines.join('\n');
}

/** Copy `text` to the clipboard; falls back to a selected textarea. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
