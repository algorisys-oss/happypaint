/**
 * gl-trail (v0.253.2) — the last graphics steps before a context loss.
 *
 * iPad reports showed WHEN the drawing's WebGL context was lost and how big
 * the drawing was, but not WHAT the GPU was doing: an 8-bit drawing using
 * ~82 MB was lost 68 s into painting with RGBA Oil (2026-12-21). This keeps a
 * short ring of named steps (stroke, relief stamp, frame, large texture
 * allocations, read-backs) that the loss handler writes into the health log.
 *
 * Cheap by design: a step that repeats one of the last few merges into it
 * (a count and the newest time), so a stroke's hundreds of frames and dabs
 * take three entries, not three hundred. No drawing content, only names and
 * sizes.
 */

interface Step {
  /** performance.now() of the newest occurrence. */
  t: number;
  s: string;
  n: number;
}

const MAX_STEPS = 16;
/** How far back a repeat merges (frame / stamp / move interleave). */
const MERGE_BACK = 4;
const steps: Step[] = [];

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Note a step. */
export function glStep(s: string, t = now()): void {
  for (let i = steps.length - 1; i >= Math.max(0, steps.length - MERGE_BACK); i--) {
    if (steps[i].s === s) {
      const [hit] = steps.splice(i, 1);
      hit.n++;
      hit.t = t;
      steps.push(hit);
      return;
    }
  }
  steps.push({ t, s, n: 1 });
  if (steps.length > MAX_STEPS) steps.shift();
}

/** The newest `keep` steps, oldest first, with their age: "stroke … −2.1s". */
export function glTrail(at = now(), keep = 12): string {
  return steps
    .slice(-keep)
    .map((x) => `${x.s}${x.n > 1 ? ` ×${x.n}` : ''} ${((x.t - at) / 1000).toFixed(1)}s`)
    .join(' › ');
}

/** Empty the trail (tests). */
export function resetGlTrail(): void {
  steps.length = 0;
}

const FORMATS: Record<number, string> = {
  0x1908: 'RGBA',
  0x8058: 'RGBA8',
  0x881a: 'RGBA16F',
  0x8814: 'RGBA32F',
  0x8229: 'R8',
  0x822d: 'R16F',
  0x822e: 'R32F',
  0x8c43: 'SRGB8_A8',
};
const TYPES: Record<number, string> = { 0x1401: 'u8', 0x140b: 'f16', 0x1406: 'f32' };
/** Allocations and read-backs smaller than this are not worth a line. */
const BIG = 256 * 256;

/**
 * Record the context's large texture allocations and pixel read-backs
 * (the operations most likely to strain a mobile GPU). Wraps the methods on
 * this one context object only.
 */
export function traceGl(gl: WebGL2RenderingContext): void {
  try {
    // Call the method the PROTOTYPE holds at call time, not one saved now:
    // a later prototype patch (the browser tests count read-backs that way)
    // must still see every call. Falls back to the saved one for a plain
    // object (unit tests).
    const proto = Object.getPrototypeOf(gl) as Record<string, unknown> | null;
    const live = <T>(name: string, saved: T): T => ((proto && typeof proto[name] === 'function' ? proto[name] : saved) as T);
    const tex = gl.texImage2D;
    gl.texImage2D = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      if (a.length >= 8 && typeof a[3] === 'number' && typeof a[4] === 'number' && a[3] * a[4] >= BIG)
        glStep(`tex ${a[3]}×${a[4]} ${FORMATS[a[2] as number] ?? a[2]}`);
      return (live('texImage2D', tex) as (...x: unknown[]) => void).apply(this, a);
    } as typeof gl.texImage2D;
    const store = gl.texStorage2D;
    gl.texStorage2D = function (this: WebGL2RenderingContext, target, levels, fmt, w, h) {
      if (w * h >= BIG) glStep(`tex ${w}×${h} ${FORMATS[fmt] ?? fmt}`);
      return live('texStorage2D', store).call(this, target, levels, fmt, w, h);
    };
    const read = gl.readPixels;
    gl.readPixels = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      const w = a[2] as number;
      const h = a[3] as number;
      if (w * h >= BIG) glStep(`read ${w}×${h} ${TYPES[a[5] as number] ?? a[5]}`);
      return (live('readPixels', read) as (...x: unknown[]) => void).apply(this, a);
    } as typeof gl.readPixels;
  } catch {
    /* a frozen or odd context object: the trail is best-effort */
  }
}
