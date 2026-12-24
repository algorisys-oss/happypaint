/**
 * gl-utils — small WebGL2 helpers shared by the engine.
 * No app logic here; just defensive wrappers that throw with useful messages
 * instead of silently returning null.
 */

/**
 * The GPU context is gone (v0.241.11): the device reclaimed graphics memory
 * (iPadOS does this under pressure, in every iPad browser — they all run
 * WebKit), or too many drawings held contexts. Every create call then returns
 * null. The error screen explains it in plain words instead of showing
 * "gl.createShader returned null".
 */
export class GraphicsLostError extends Error {
  constructor(what: string) {
    super(`Graphics unavailable: the device reset its WebGL graphics (${what})`);
    this.name = 'GraphicsLostError';
  }
}

/** Is `err` a lost-graphics failure (by class, or by its message from an older chunk)? */
export function isGraphicsLost(err: unknown): boolean {
  if (err instanceof GraphicsLostError) return true;
  const m = err instanceof Error ? err.message : String(err);
  return /Graphics unavailable|returned null|context lost/i.test(m);
}

export function createShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    if (gl.isContextLost()) throw new GraphicsLostError('context lost while compiling');
    throw new Error('gl.createShader returned null');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${info ?? 'unknown error'}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
  /**
   * Optional attribute → location bindings, applied before linking. Pass these
   * when several programs share one VAO so a given attribute lives at the same
   * location in every program (the spec doesn't otherwise guarantee it).
   */
  attribLocations?: Record<string, number>,
): WebGLProgram {
  const vs = createShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    if (gl.isContextLost()) throw new GraphicsLostError('context lost while linking');
    throw new Error('gl.createProgram returned null');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  if (attribLocations) {
    for (const [name, loc] of Object.entries(attribLocations)) {
      gl.bindAttribLocation(program, loc, name);
    }
  }
  gl.linkProgram(program);
  // Shaders are owned by the program after linking.
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Program link failed: ${info ?? 'unknown error'}`);
  }
  return program;
}

/**
 * Per-document bit depth the artist picks at New-Document time (Krita-style).
 * The web has no practical filterable/blendable 16-bit *integer* format, so we
 * offer 8-bit + the two float depths only.
 */
export type ColorDepth = '8-bit' | '16-bit-float' | '32-bit-float';

/** Depth used when none is stored (preserves the pre-selector 16-bit behavior). */
export const DEFAULT_COLOR_DEPTH: ColorDepth = '16-bit-float';

/**
 * Color-buffer pixel format for the engine's RGBA layer/scratch/stroke textures.
 * `configureColorFormat` picks it from the document's requested `ColorDepth`,
 * downgrading where the GPU can't render/filter that format. Per-context (a
 * WeakMap) so an offscreen preview/thumbnail context stays independent.
 */
export interface ColorFormat {
  /** Texture internal format (gl.RGBA8 | gl.RGBA16F | gl.RGBA32F). */
  internalFormat: number;
  /** Upload/readback pixel type (gl.UNSIGNED_BYTE | gl.HALF_FLOAT | gl.FLOAT). */
  type: number;
  /** True when a float format is active (drives the float readback paths). */
  float: boolean;
  /** The *effective* depth after any GPU-capability downgrade. */
  depth: ColorDepth;
}

const colorFormats = new WeakMap<WebGL2RenderingContext, ColorFormat>();

function colorFormatFor(gl: WebGL2RenderingContext): ColorFormat {
  return (
    colorFormats.get(gl) ?? {
      internalFormat: gl.RGBA8,
      type: gl.UNSIGNED_BYTE,
      float: false,
      depth: '8-bit',
    }
  );
}

/**
 * Select this context's color-texture format for the requested document depth,
 * downgrading gracefully where the GPU can't support it. Call once, before
 * creating any color texture. Returns the *effective* format (the caller can
 * compare `.depth` to the request to tell the user about a downgrade).
 *
 * Rendering to float needs EXT_color_buffer_float (RGBA16F + RGBA32F). Smooth
 * (LINEAR) sampling of a 32-bit-float texture additionally needs
 * OES_texture_float_linear (16F linear filtering is core in WebGL2); without it
 * we drop 32F → 16F rather than fall back to blocky NEAREST sampling.
 */
export function configureColorFormat(
  gl: WebGL2RenderingContext,
  requested: ColorDepth = DEFAULT_COLOR_DEPTH,
): ColorFormat {
  const rgba8: ColorFormat = {
    internalFormat: gl.RGBA8,
    type: gl.UNSIGNED_BYTE,
    float: false,
    depth: '8-bit',
  };
  let fmt = rgba8;
  if (requested !== '8-bit') {
    const canFloat = !!gl.getExtension('EXT_color_buffer_float');
    const canFilterFloat32 = !!gl.getExtension('OES_texture_float_linear');
    if (requested === '32-bit-float' && canFloat && canFilterFloat32) {
      fmt = { internalFormat: gl.RGBA32F, type: gl.FLOAT, float: true, depth: '32-bit-float' };
    } else if (canFloat) {
      // 16-bit float — also the graceful landing spot for 32F when float-linear
      // filtering is unavailable.
      fmt = { internalFormat: gl.RGBA16F, type: gl.HALF_FLOAT, float: true, depth: '16-bit-float' };
    }
    // else: no renderable float at all → stay on RGBA8 (fmt already rgba8).
  }
  colorFormats.set(gl, fmt);
  return fmt;
}

/** True if this context's color textures are float (callers pick float readback). */
export function isFloatColor(gl: WebGL2RenderingContext): boolean {
  return colorFormatFor(gl).float;
}

/**
 * The format for a live stroke's buffer when the drawing itself is 8-bit
 * (v0.255.3): RGBA16F, so dabs of a low flow build up without being rounded
 * to 1/255 after each one — on RGBA8 a soft airbrush held in place stepped in
 * bands up to 13 px wide (14 tones over 103 px; 104 on a float drawing). Null
 * where the drawing is already float (its own format is precise) or the GPU
 * can't render to float (then the stroke stays 8-bit, as before).
 */
export function preciseStrokeFormat(gl: WebGL2RenderingContext): ColorFormat | null {
  if (colorFormatFor(gl).float) return null;
  if (!gl.getExtension('EXT_color_buffer_float')) return null;
  return { internalFormat: gl.RGBA16F, type: gl.HALF_FLOAT, float: true, depth: '16-bit-float' };
}

/** This context's color format (for upload sites that pass internalFormat/type). */
export function colorFormatOf(gl: WebGL2RenderingContext): ColorFormat {
  return colorFormatFor(gl);
}

/**
 * Document display colour space (working/output gamut). Compositing stays sRGB
 * internally; 'display-p3' only tags the display canvas + re-encodes on present.
 */
export type ColorSpace = 'srgb' | 'display-p3';

/** Colour space used when none is stored (the long-standing sRGB behaviour). */
export const DEFAULT_COLOR_SPACE: ColorSpace = 'srgb';

/**
 * Put the context's default framebuffer in the requested colour space, returning
 * the *effective* space — falls back to 'srgb' where the browser/GPU can't tag
 * the drawing buffer Display-P3 (so the caller can tell the user about a
 * downgrade, mirroring the depth path). Safe to call repeatedly (context restore).
 */
export function applyColorSpace(gl: WebGL2RenderingContext, requested: ColorSpace): ColorSpace {
  const ctx = gl as unknown as { drawingBufferColorSpace?: string };
  if (!('drawingBufferColorSpace' in ctx)) return 'srgb';
  try {
    ctx.drawingBufferColorSpace = requested;
    return ctx.drawingBufferColorSpace === 'display-p3' ? 'display-p3' : 'srgb';
  } catch {
    return 'srgb';
  }
}

/**
 * Framebuffer completeness depends only on the attachment's format (and that
 * it is not empty), so it is checked once per format per context (per
 * (format, size) until 2026-12-11). checkFramebufferStatus
 * makes the CPU wait for the GPU: once per layer it cost 3.3 s opening a
 * 50-layer drawing and ~130 ms per Add layer on a busy 2048² canvas
 * (2026-10-10). createTexture records what it made; createFramebuffer skips
 * the check for a combination it has already seen complete.
 */
const textureKeys = new WeakMap<WebGLTexture, string>();
const completeKeys = new WeakMap<WebGL2RenderingContext, Set<string>>();

/** Create an RGBA color texture sized width×height (format per configureColorFormat, or `format`). */
export function createTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  format?: ColorFormat,
): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) throw new Error('gl.createTexture returned null');
  const fmt = format ?? colorFormatFor(gl);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internalFormat, width, height, 0, gl.RGBA, fmt.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  textureKeys.set(texture, `${fmt.internalFormat}:${width}x${height}`);
  return texture;
}

/** Size of a texture made by `createTexture` (null for any other texture). */
export function textureSize(texture: WebGLTexture): { width: number; height: number } | null {
  const key = textureKeys.get(texture);
  const m = key ? /:(\d+)x(\d+)$/.exec(key) : null;
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/** Create a framebuffer that renders into the given texture. */
export function createFramebuffer(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
): WebGLFramebuffer {
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error('gl.createFramebuffer returned null');
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  // One colour texture is complete iff its format is colour-renderable and it
  // is not empty, so one check per FORMAT is enough (2026-12-11). Keyed by
  // size before, every stroke-end undo copy (a new size each time) asked the
  // driver, a round trip that waited ~74 ms for the strokes in flight.
  const sized = textureKeys.get(texture);
  const key = sized && !/:0x|x0$/.test(sized) ? sized.slice(0, sized.indexOf(':')) : undefined;
  let seen = completeKeys.get(gl);
  if (key && seen?.has(key)) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return framebuffer;
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    throw new Error(`Framebuffer incomplete: 0x${status.toString(16)}`);
  }
  if (key) {
    if (!seen) completeKeys.set(gl, (seen = new Set()));
    seen.add(key);
  }
  return framebuffer;
}
