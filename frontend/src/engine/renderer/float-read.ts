import { colorFormatOf } from './gl-utils';

/**
 * float-read (v0.253.3) — read 16-bit float targets back in their own
 * format.
 *
 * iPad report of 2026-12-21: the drawing's graphics died silently right
 * after an autosave that read the oil relief and the float layers back as
 * 32-bit floats (readPixels FLOAT from RGBA16F targets, whole-layer strips).
 * The GPU has to convert every value for such a read; its own format for an
 * RGBA16F target is half-float (IMPLEMENTATION_COLOR_READ_TYPE), which is a
 * straight copy at half the bytes. We read half-floats and widen them on the
 * CPU. f16 → f32 is exact, so the values are identical to a FLOAT read.
 *
 * RGBA32F targets (32-bit drawings) keep reading FLOAT, their own format.
 *
 * Undo snapshots (pixel-pack buffers, read between strokes) keep FLOAT: the
 * CPU widening costs ~23 ms per 11 MB buffer, which slowed their settling
 * enough that quick strokes hit the pending cap and the stroke end waited
 * (async-history test). The iPad trail pointed at the autosave's direct
 * reads, which are what this covers. Native Float16Array was slower than
 * the table (36–93 ms for the same buffer).
 */

/** Read 16-bit float targets as half-floats (tests turn it off to compare). */
export const floatReads = { half: true };

let lut: Float32Array | null = null;
/** Every f16 bit pattern as an f32 (256 KB, built once). */
function table(): Float32Array {
  if (lut) return lut;
  lut = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) lut[h] = halfToFloat(h);
  return lut;
}

/** One IEEE-754 binary16 value as a number (exact). */
export function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const frac = h & 0x3ff;
  if (exp === 0) return sign * frac * 2 ** -24; // zero and subnormals
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * (1 + frac / 1024) * 2 ** (exp - 15);
}

/** Widen half-floats into `dst` (same length). */
export function widenHalf(src: Uint16Array, dst: Float32Array): void {
  const t = table();
  for (let i = 0; i < src.length; i++) dst[i] = t[src[i]];
}

/** Contexts whose RGBA16F targets read natively as RGBA half-float. */
const halfOk = new WeakMap<object, boolean>();

/**
 * Ask the GPU once, at engine start (and after a context restore), whether
 * an RGBA16F target reads natively as RGBA half-float. Never per read: in
 * Chrome every getParameter is a round trip that waits for all queued GPU
 * work, and the stroke's end must wait on nothing (async-history test; the
 * first v0.253.3 suite caught a per-read query at 23–46 ms a stroke).
 */
export function primeFloatReads(gl: WebGL2RenderingContext): void {
  let ok = false;
  try {
    const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (tex && fb) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 1, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      ok =
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE &&
        gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.HALF_FLOAT &&
        gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RGBA;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
  } catch {
    ok = false;
  }
  halfOk.set(gl, ok);
}

/** Tests: say what the probe would have found. */
export function markHalfReadable(gl: object, ok: boolean): void {
  halfOk.set(gl, ok);
}

/**
 * Read a target of `internalFormat` (default: the drawing's colour format)
 * as half-floats? Only RGBA16F, and only once `primeFloatReads` found it
 * native. Asks the GPU nothing.
 */
export function readsHalf(gl: WebGL2RenderingContext, internalFormat = colorFormatOf(gl).internalFormat): boolean {
  return floatReads.half && internalFormat === gl.RGBA16F && halfOk.get(gl) === true;
}

/**
 * readPixels(RGBA, FLOAT) of the bound read framebuffer into `out`, read as
 * half-floats where that is the target's own format. Same values either way.
 */
export function readFloat(
  gl: WebGL2RenderingContext,
  x: number,
  y: number,
  w: number,
  h: number,
  out: Float32Array,
  internalFormat = colorFormatOf(gl).internalFormat,
): void {
  if (readsHalf(gl, internalFormat)) {
    const raw = new Uint16Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.HALF_FLOAT, raw);
    widenHalf(raw, out);
    return;
  }
  gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, out);
}
