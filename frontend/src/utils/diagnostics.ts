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
  | 'error';

export interface HealthEntry {
  /** ISO time. */
  t: string;
  kind: HealthKind;
  detail?: string;
  /** The app version it happened on. */
  v: string;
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
    const list = healthLog();
    list.push({ t: new Date().toISOString(), kind, v: version(), ...(detail ? { detail: String(detail).slice(0, 300) } : {}) });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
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

/** The GPU as WebGL reports it, from a throwaway context (released at once). */
function gpuInfo(): string[] {
  const out: string[] = [];
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return ['WebGL2: unavailable'];
    if (gl.isContextLost()) out.push('WebGL2: context lost at creation');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    out.push(`GPU: ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)} (${dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)})`);
    out.push(`Max texture: ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} · renderbuffer: ${gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)}`);
    out.push(`Float colour targets: ${gl.getExtension('EXT_color_buffer_float') ? 'yes' : 'no'}`);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (err) {
    out.push(`WebGL2: probe failed (${err instanceof Error ? err.message : String(err)})`);
  }
  return out;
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
    `Browser: ${ua}`,
    `Engine: ${engineName(ua)}${ipad ? ' · iPad (reports as Mac)' : ''}`,
    `Screen: ${screen.width}×${screen.height} @${window.devicePixelRatio}x · window ${innerWidth}×${innerHeight}`,
    `Touch points: ${nav?.maxTouchPoints ?? 0}${mem ? ` · device memory ~${mem} GB` : ''}`,
    ...gpuInfo(),
  ];
  if (err !== undefined) {
    const e = err instanceof Error ? err : new Error(String(err));
    lines.push('', `Error: ${e.name}: ${e.message}`, e.stack ?? '(no stack)');
  }
  const log = healthLog();
  lines.push('', `Health log (${log.length}):`);
  for (const h of log) lines.push(`  ${h.t} v${h.v} ${h.kind}${h.detail ? ` — ${h.detail}` : ''}`);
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
