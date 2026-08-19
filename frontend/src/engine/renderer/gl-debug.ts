/**
 * Dev-mode guard against **silently dropped WebGL draws**.
 *
 * WebGL does not throw. A draw the driver refuses — a texture/framebuffer
 * feedback loop, two sampler types on one unit, an incomplete framebuffer — sets
 * an error flag, renders nothing, and returns normally. Every value on the JS
 * side stays perfectly consistent: v0.164.1 shipped two bugs of exactly this
 * shape (see `docs/bugs/bug-fixes.md`), and in both of them the geometry maths,
 * the dirty bounds and the history snapshot were all correct while the pixels
 * simply never landed. One of the two logged nothing at all, in any browser.
 *
 * So: wrap the draw entry points in dev and ask the driver after each one. The
 * steady-state cost is a `getError()` per draw — a synchronous round-trip to the
 * GPU process, which is why this never runs in a production build. The expensive
 * part (capturing a stack to name the call site) happens only once an error has
 * actually been found, and each distinct site reports once and then just counts,
 * so a per-frame failure can't drown the console.
 *
 * Off automatically in production. `?glcheck=0` opts out in dev (if the
 * round-trips get in the way of a perf measurement); `?glcheck=1` opts *in* on a
 * production build, to diagnose a device you can't reproduce locally.
 */

const GL_ERROR_NAMES: Record<number, string> = {
  0x0500: 'INVALID_ENUM',
  0x0501: 'INVALID_VALUE',
  0x0502: 'INVALID_OPERATION',
  0x0505: 'OUT_OF_MEMORY',
  0x0506: 'INVALID_FRAMEBUFFER_OPERATION',
  0x9242: 'CONTEXT_LOST_WEBGL',
};

/** The draw calls worth guarding — the ones that put pixels somewhere. */
const DRAW_METHODS = [
  'drawArrays',
  'drawArraysInstanced',
  'drawElements',
  'drawElementsInstanced',
] as const;

export interface GlDrawError {
  /** Decoded `gl.getError()` value, e.g. `INVALID_OPERATION`. */
  error: string;
  /** Which draw entry point was refused. */
  method: string;
  /** Engine frames from the captured stack — the pass that owns the bad draw. */
  site: string;
  /** How many times this site has been refused (it reports only on the first). */
  count: number;
}

const errors = new Map<string, GlDrawError>();

/** Every distinct refused draw site seen so far, most-refused first. */
export function glDrawErrors(): GlDrawError[] {
  return [...errors.values()].sort((a, b) => b.count - a.count);
}

/** Forget everything recorded — lets a test assert on one interaction alone. */
export function resetGlDrawErrors(): void {
  errors.clear();
}

/**
 * Whether to install the guard. Dev by default, either way overridable by
 * `?glcheck=`, and never a hard failure if `location` is unavailable (worker,
 * test runner).
 */
export function glErrorAssertEnabled(): boolean {
  let flag: string | null = null;
  try {
    flag = new URLSearchParams(globalThis.location?.search ?? '').get('glcheck');
  } catch {
    flag = null;
  }
  if (flag === '0' || flag === 'off') return false;
  if (flag === '1' || flag === 'on') return true;
  return import.meta.env.DEV;
}

/**
 * Trim a captured stack to the frames that identify the offending pass. Drops
 * this module's own frames and keeps it short enough to read in a console line.
 */
function callSite(stack: string | undefined): string {
  if (!stack) return '(no stack)';
  const frames = stack
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('at ') && !l.includes('gl-debug'))
    .slice(0, 4)
    .map((l) => l.slice(3)) // the message supplies its own "at "
    // Strip the origin + query so the same site reads the same across reloads
    // (Vite appends a ?t= cache-buster that would otherwise split the key).
    .map((l) => l.replace(/https?:\/\/[^\s)]*?\/src\//g, '').replace(/\?t=\d+/g, ''));
  return frames.join(' ← ') || '(no engine frames)';
}

/**
 * Record one refused draw, keyed by (error, method, call site). Returns the entry
 * when this site is newly seen — the caller logs then and only then — or null for
 * a repeat, which is counted silently. Pure and GL-free, so it is unit-tested
 * directly; the wrapper below is the only thing that needs a real context.
 */
export function recordGlDrawError(
  code: number,
  method: string,
  stack: string | undefined,
): GlDrawError | null {
  const site = callSite(stack);
  const key = `${code}|${method}|${site}`;
  const seen = errors.get(key);
  if (seen) {
    seen.count += 1;
    return null;
  }
  const entry: GlDrawError = {
    error: GL_ERROR_NAMES[code] ?? `0x${code.toString(16)}`,
    method,
    site,
    count: 1,
  };
  errors.set(key, entry);
  return entry;
}

/**
 * Wrap `gl`'s draw calls so a refused draw is reported instead of vanishing.
 * Idempotent per context, and safe to call again after a context restore (the
 * restored context is a different object and gets its own wrappers).
 */
export function installGlErrorAssert(gl: WebGL2RenderingContext): void {
  if (!glErrorAssertEnabled()) return;
  const tagged = gl as WebGL2RenderingContext & { __glErrorAssert?: boolean };
  if (tagged.__glErrorAssert) return;
  tagged.__glErrorAssert = true;

  for (const method of DRAW_METHODS) {
    const original = gl[method] as (...args: unknown[]) => unknown;
    if (typeof original !== 'function') continue;
    (gl as unknown as Record<string, unknown>)[method] = function patched(
      this: WebGL2RenderingContext,
      ...args: unknown[]
    ) {
      const result = original.apply(this, args);
      const code = this.getError();
      if (code !== 0) {
        // A lost context reports on every draw and is already handled by the
        // engine's webglcontextlost path — don't bury the real signal under it.
        if (code === 0x9242) return result;
        const entry = recordGlDrawError(code, method, new Error().stack);
        if (entry) {
          // eslint-disable-next-line no-console
          console.error(
            `[gl] ${entry.error} — this ${method} drew NOTHING and did not throw.\n  at ${entry.site}\n` +
              '  Usual causes: sampling a texture that is also the bound framebuffer’s\n' +
              '  attachment (unbind it first), two sampler types sharing a texture unit\n' +
              '  (assign every sampler in the shader a unit), or an incomplete framebuffer.',
          );
        }
      }
      return result;
    };
  }

  // Let a browser-driven test read what the guard saw.
  (globalThis as unknown as Record<string, unknown>).__glDrawErrors = glDrawErrors;
}
