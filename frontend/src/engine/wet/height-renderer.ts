import { readFloat } from '../renderer/float-read';
import { glStep } from '../renderer/gl-trail';
import { createProgram } from '../renderer/gl-utils';

/**
 * HeightRenderer — wet-engine Phase 3 (docs/wet-engine-spec.md): the impasto
 * height field. Thick brushes stamp paint **height** into a doc-sized
 * RGBA16F texture (R = height); the compositor shades the owning layer's
 * pixels with a normal-from-height relief light, so thick strokes catch
 * light along their ridges like real oil paint.
 *
 * Per-layer since v0.133.6 (was document-level): relief must never light
 * pixels the stroke's layer doesn't own — the doc-level field leaked the
 * emboss onto the layers below (and it survived undo/erase/hide/delete of
 * the paint). Keyed by layer id; merged additively on merge-down, copied on
 * duplicate, released with the layer. The compositor gates shading by the
 * layer's own alpha, but that does NOT make height left under removed paint
 * harmless: paint there again and the old ridges light the new paint (the
 * "ghost impasto" of artist feedback rounds 7 and 30). So every op that takes
 * paint away must take its relief too: erase strokes carve it, clears mask or
 * release it, and painting ops record it for undo via {@link HeightRenderer.snapshot}.
 *
 * Persisted since v0.143.0: `readField`/`uploadField` round-trip the field
 * through a packed height PNG (see `height-codec.ts`) so impasto relief
 * survives reload, in both the IndexedDB session and the `.happypaint` file.
 */

const HEIGHT_VERT = `#version 300 es
in vec2 a_corner;              // unit quad
in vec4 a_dab;                 // cx, cy (doc px), radius, amount
uniform vec2 u_docSize;
out vec2 v_local;
out float v_amount;
void main() {
  v_local = a_corner;
  v_amount = a_dab.w;
  vec2 pos = a_dab.xy + a_corner * a_dab.z;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEIGHT_FRAG = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_amount;
out vec4 outColor;
void main() {
  float d = length(v_local);
  // Bristly dome: full height through the body, quick falloff at the rim —
  // ridges form where strokes overlap and along their edges.
  float cov = (1.0 - smoothstep(0.5, 1.0, d)) * v_amount;
  outColor = vec4(cov, 0.0, 0.0, 0.0); // additive build-up
}`;

// Blend pass (v0.156.0): a blender drags wet paint across the surface — it
// levels the ridges it passes over without wiping them flat. Each dab mixes the
// field toward its local 5-tap average and takes a little off the top, weighted
// by the dab's own coverage, reading a scratch copy so the source is stable.
// `u_flatten` is how much of the height the pass removes at full coverage; the
// smoothing is what keeps the *texture* (Rebelle's blend brush "removes some of
// the impasto while still keeping some texture" — the artist's description).
const SMOOTH_VERT = `#version 300 es
in vec2 a_corner;
in vec4 a_dab;                 // cx, cy (doc px), radius, amount
uniform vec2 u_docSize;
out vec2 v_local;
out vec2 v_uv;
out float v_amount;
void main() {
  v_local = a_corner;
  v_amount = a_dab.w;
  vec2 pos = a_dab.xy + a_corner * a_dab.z;
  v_uv = pos / u_docSize;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const SMOOTH_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;       // scratch copy of the field
uniform vec2 u_texel;          // 1 / doc size
uniform float u_flatten;       // 0..1 height removed at full dab weight
in vec2 v_local;
in vec2 v_uv;
in float v_amount;
out vec4 outColor;
void main() {
  float c = texture(u_src, v_uv).r;
  float l = texture(u_src, v_uv - vec2(u_texel.x, 0.0)).r;
  float r = texture(u_src, v_uv + vec2(u_texel.x, 0.0)).r;
  float u = texture(u_src, v_uv - vec2(0.0, u_texel.y)).r;
  float d = texture(u_src, v_uv + vec2(0.0, u_texel.y)).r;
  float avg = (c + l + r + u + d) * 0.2;
  float k = clamp((1.0 - smoothstep(0.35, 1.0, length(v_local))) * v_amount, 0.0, 1.0);
  outColor = vec4(mix(c, avg * (1.0 - u_flatten), k), 0.0, 0.0, 0.0);
}`;

// Fullscreen additive copy — merge-down / duplicate move height across fields.
const COPY_VERT = `#version 300 es
layout(location = 0) in vec2 a_corner;
out vec2 v_uv;
void main() {
  v_uv = a_corner * 0.5 + 0.5;
  gl_Position = vec4(a_corner, 0.0, 1.0);
}`;

const COPY_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_src, v_uv);
}`;

// Move/scale/rotate/distort the field: the unit quad is mapped through the same
// homography the compositor uses for the pixels (affine matrix, or a 4-corner
// projective quad for distort/warp cells). Raw R passthrough — NO colour
// processing (a dedicated program so no stray relief/proof/grayscale uniform can
// corrupt the height, which reusing the compositor's colour program did).
const XFORM_VERT = `#version 300 es
in vec2 a_pos;               // unit quad (0,0)..(1,1)
uniform mat3 u_matrix;       // unit square -> clip space
uniform vec4 u_uvRect;       // source region in the field: (x, y, w, h)
out vec2 v_uv;
void main() {
  v_uv = u_uvRect.xy + a_pos * u_uvRect.zw;
  vec3 p = u_matrix * vec3(a_pos, 1.0);
  gl_Position = vec4(p.xy, 0.0, p.z);
}`;

const XFORM_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_src, v_uv); // raw height passthrough
}`;

// Clear relief under a selection: output the mask's coverage so a
// blendFunc(ZERO, ONE_MINUS_SRC_COLOR) multiplies the field by (1 − mask).
const MASKCLEAR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_mask;
in vec2 v_uv;
out vec4 outColor;
void main() {
  float m = texture(u_mask, v_uv).r;
  outColor = vec4(m);
}`;

// Carve relief the eraser lifted: read the flattened erase stroke's ALPHA (its
// coverage — the stroke buffer is premultiplied, so alpha is how much paint the
// stroke took off) scaled by the stroke opacity, and let the same
// blendFunc(ZERO, ONE_MINUS_SRC_COLOR) multiply the field by (1 − coverage).
const ERASE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform float u_amount;   // stroke opacity
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = vec4(clamp(texture(u_src, v_uv).a * u_amount, 0.0, 1.0));
}`;

// Keep relief only where the layer has paint: 1 where its alpha is non-zero, 0
// elsewhere, multiplied in with blendFunc(ZERO, SRC_COLOR).
const PAINTED_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = vec4(step(0.5 / 255.0, texture(u_src, v_uv).a));
}`;

// Split the field by a selection for a masked transform: field × mask (the part
// that travels) or field × (1 − mask) (the stationary remainder).
const MASKMUL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform float u_invert;   // 0 → × mask, 1 → × (1 − mask)
in vec2 v_uv;
out vec4 outColor;
void main() {
  float m = texture(u_mask, v_uv).r;
  outColor = texture(u_src, v_uv) * (u_invert > 0.5 ? (1.0 - m) : m);
}`;

/** A region of the field, in document pixels (matches the engine's `Rect`). */
export interface FieldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HeightDab {
  x: number;
  y: number;
  radius: number;
  amount: number;
}

export interface HeightField {
  texture: WebGLTexture;
  width: number;
  height: number;
}

interface Field {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

/**
 * A pre-op copy of one layer's field, plus the box the op has stamped or
 * levelled since. Opaque to callers: take it with {@link HeightRenderer.takeSnapshot}
 * (for the undo entry) or {@link HeightRenderer.restoreSnapshot} (op cancelled).
 */
export interface HeightSnapshot {
  readonly layerId: string;
}

interface Snap extends HeightSnapshot {
  /** The field as it was; null = the layer had none (all zero). */
  copy: Field | null;
  box: { x0: number; y0: number; x1: number; y1: number } | null;
}

export class HeightRenderer {
  private readonly gl: WebGL2RenderingContext;
  readonly supported: boolean;
  private program!: WebGLProgram;
  private uDocSize: WebGLUniformLocation | null = null;
  private smoothProgram!: WebGLProgram;
  private smoothVao!: WebGLVertexArrayObject;
  private uSmoothDocSize: WebGLUniformLocation | null = null;
  private uSmoothTexel: WebGLUniformLocation | null = null;
  private uSmoothFlatten: WebGLUniformLocation | null = null;
  /** Scratch copy the blend pass reads while it writes the field (lazily made). */
  private smoothScratch: Field | null = null;
  private copyProgram!: WebGLProgram;
  private xformProgram!: WebGLProgram;
  private uXformMatrix: WebGLUniformLocation | null = null;
  private uXformUvRect: WebGLUniformLocation | null = null;
  private maskClearProgram!: WebGLProgram;
  private eraseProgram!: WebGLProgram;
  private paintedProgram!: WebGLProgram;
  private uEraseAmount: WebGLUniformLocation | null = null;
  private maskMulProgram!: WebGLProgram;
  private uMaskMulInvert: WebGLUniformLocation | null = null;
  private vao!: WebGLVertexArrayObject;
  private copyVao!: WebGLVertexArrayObject;
  private xformVao!: WebGLVertexArrayObject;
  private dabBuffer!: WebGLBuffer;
  /** One height field per layer id (doc-sized; lazily allocated). */
  private fields = new Map<string, Field>();
  /** Transform-preview scratch, keyed by layer id: the pre-transform snapshot of
   *  each field being moved, kept stable so every preview frame can re-draw the
   *  live field from it. Non-empty only between beginFieldTransform and
   *  endFieldTransform. Several entries at once ⇒ a multi-layer transform; they
   *  all move through the SAME cells, since one gesture drives them all. */
  private xforms = new Map<string, {
    /** Full pre-transform field — restores the layer on cancel. */
    snapshot: Field;
    /** The part that travels with the transform (= snapshot × selection mask, or
     *  === snapshot for a whole-layer move). */
    moving: Field;
    /** The stationary remainder under a selection (= snapshot × (1 − mask)); null
     *  for a whole-layer move. */
    rest: Field | null;
  }>();
  /** Bumped whenever a field's contents change (stamp/merge/copy). Lets the
   *  save layer cache an encoded height PNG and skip re-encoding when nothing
   *  moved since the last save. */
  private versions = new Map<string, number>();
  /** Where each field changed since the save last read it (see bump). */
  private changed = new Map<string, FieldRect | 'all'>();
  /** Open snapshots (painting ops in progress); a field reused between them. */
  private snaps = new Set<Snap>();
  private spare: Field | null = null;
  private width = 0;
  private height = 0;

  private static readonly DAB_FLOATS = 4;
  private static readonly DAB_BATCH = 256;
  private dabData = new Float32Array(HeightRenderer.DAB_BATCH * HeightRenderer.DAB_FLOATS);

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.supported = !!gl.getExtension('EXT_color_buffer_float');
    if (!this.supported) return;
    this.program = createProgram(gl, HEIGHT_VERT, HEIGHT_FRAG);
    this.uDocSize = gl.getUniformLocation(this.program, 'u_docSize');
    this.copyProgram = createProgram(gl, COPY_VERT, COPY_FRAG);
    this.xformProgram = createProgram(gl, XFORM_VERT, XFORM_FRAG);
    this.uXformMatrix = gl.getUniformLocation(this.xformProgram, 'u_matrix');
    this.uXformUvRect = gl.getUniformLocation(this.xformProgram, 'u_uvRect');
    this.maskClearProgram = createProgram(gl, COPY_VERT, MASKCLEAR_FRAG);
    this.eraseProgram = createProgram(gl, COPY_VERT, ERASE_FRAG);
    this.uEraseAmount = gl.getUniformLocation(this.eraseProgram, 'u_amount');
    this.paintedProgram = createProgram(gl, COPY_VERT, PAINTED_FRAG);
    this.maskMulProgram = createProgram(gl, COPY_VERT, MASKMUL_FRAG);
    this.uMaskMulInvert = gl.getUniformLocation(this.maskMulProgram, 'u_invert');
    gl.useProgram(this.maskMulProgram);
    gl.uniform1i(gl.getUniformLocation(this.maskMulProgram, 'u_src'), 0);
    gl.uniform1i(gl.getUniformLocation(this.maskMulProgram, 'u_mask'), 1);
    gl.useProgram(null);
    this.smoothProgram = createProgram(gl, SMOOTH_VERT, SMOOTH_FRAG);
    this.uSmoothDocSize = gl.getUniformLocation(this.smoothProgram, 'u_docSize');
    this.uSmoothTexel = gl.getUniformLocation(this.smoothProgram, 'u_texel');
    this.uSmoothFlatten = gl.getUniformLocation(this.smoothProgram, 'u_flatten');
    const vao = gl.createVertexArray();
    const copyVao = gl.createVertexArray();
    const xformVao = gl.createVertexArray();
    const smoothVao = gl.createVertexArray();
    const dabBuffer = gl.createBuffer();
    const cornerBuf = gl.createBuffer();
    const unitQuadBuf = gl.createBuffer();
    if (!vao || !copyVao || !xformVao || !smoothVao || !dabBuffer || !cornerBuf || !unitQuadBuf)
      throw new Error('height buffers failed');
    this.smoothVao = smoothVao;
    this.vao = vao;
    this.copyVao = copyVao;
    this.xformVao = xformVao;
    this.dabBuffer = dabBuffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const cornerLoc = gl.getAttribLocation(this.program, 'a_corner');
    gl.enableVertexAttribArray(cornerLoc);
    gl.vertexAttribPointer(cornerLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.dabData.byteLength, gl.DYNAMIC_DRAW);
    const dabLoc = gl.getAttribLocation(this.program, 'a_dab');
    gl.enableVertexAttribArray(dabLoc);
    gl.vertexAttribPointer(dabLoc, 4, gl.FLOAT, false, HeightRenderer.DAB_FLOATS * 4, 0);
    gl.vertexAttribDivisor(dabLoc, 1);
    // Blend pass: same instanced dab layout as the stamp pass, own program.
    gl.bindVertexArray(smoothVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    const smoothCorner = gl.getAttribLocation(this.smoothProgram, 'a_corner');
    gl.enableVertexAttribArray(smoothCorner);
    gl.vertexAttribPointer(smoothCorner, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, dabBuffer);
    const smoothDab = gl.getAttribLocation(this.smoothProgram, 'a_dab');
    gl.enableVertexAttribArray(smoothDab);
    gl.vertexAttribPointer(smoothDab, 4, gl.FLOAT, false, HeightRenderer.DAB_FLOATS * 4, 0);
    gl.vertexAttribDivisor(smoothDab, 1);
    gl.bindVertexArray(copyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    const copyCorner = gl.getAttribLocation(this.copyProgram, 'a_corner');
    gl.enableVertexAttribArray(copyCorner);
    gl.vertexAttribPointer(copyCorner, 2, gl.FLOAT, false, 0, 0);
    // Transform quad: unit square (0,0)..(1,1) so u_matrix maps it to the dest.
    gl.bindVertexArray(xformVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, unitQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const xformPos = gl.getAttribLocation(this.xformProgram, 'a_pos');
    gl.enableVertexAttribArray(xformPos);
    gl.vertexAttribPointer(xformPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** True when any layer carries impasto height. */
  get active(): boolean {
    return this.fields.size > 0;
  }

  /** The layer's height field, or null if it has none. */
  get(layerId: string): HeightField | null {
    const f = this.fields.get(layerId);
    return f ? { texture: f.tex, width: this.width, height: this.height } : null;
  }

  /** Change counter for a layer's field (0 = no field). Save-cache key. */
  version(layerId: string): number {
    return this.versions.get(layerId) ?? 0;
  }

  /**
   * Record a change to a layer's field: a new version, and where it landed —
   * `rect` in field pixels, or everywhere. The save reads back only what
   * changed (review F14); a change of unknown extent costs one full read.
   */
  private bump(layerId: string, rect: FieldRect | null = null): void {
    this.versions.set(layerId, (this.versions.get(layerId) ?? 0) + 1);
    const prev = this.changed.get(layerId);
    const r = rect && this.width && this.height ? clampRect(rect, this.width, this.height) : null;
    if (prev === 'all' || (rect && !r && prev)) return;
    if (!rect) this.changed.set(layerId, 'all');
    else if (!r) return; // entirely off the field: nothing changed
    else this.changed.set(layerId, prev ? unionRect(prev, r) : r);
  }

  /**
   * Where a layer's field changed since this was last asked, and forget it:
   * a rect, `'all'`, or null for no change. The save calls it once per read.
   */
  takeChanged(layerId: string): FieldRect | 'all' | null {
    const c = this.changed.get(layerId) ?? null;
    this.changed.delete(layerId);
    return c;
  }

  /**
   * Read a layer's height field back as its R channel (length width·height), or
   * null if it has no field / reads aren't supported. Used to persist relief.
   */
  readField(layerId: string): Float32Array | null {
    const f = this.fields.get(layerId);
    if (!f || !this.width || !this.height) return null;
    const gl = this.gl;
    const rgba = new Float32Array(this.width * this.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
    readFloat(gl, 0, 0, this.width, this.height, rgba, gl.RGBA16F);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.getError() !== gl.NO_ERROR) return null; // float readback unsupported
    const out = new Float32Array(this.width * this.height);
    for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
    return out;
  }

  /**
   * Restore a layer's height field from a persisted R channel (length w·h).
   * Allocates the field at the document size; a size mismatch is ignored (the
   * relief just stays flat rather than smearing a stale field).
   */
  uploadField(layerId: string, width: number, height: number, r: Float32Array): void {
    if (!this.supported || r.length < width * height) return;
    if (!this.ensure(layerId, width, height)) return;
    const f = this.fields.get(layerId);
    if (!f) return;
    const gl = this.gl;
    const rgba = new Float32Array(width * height * 4);
    for (let i = 0; i < r.length; i++) rgba[i * 4] = r[i];
    gl.bindTexture(gl.TEXTURE_2D, f.tex);
    // Into the storage `ensure` just made, not a second texImage2D: that
    // re-specifies the texture, a second page-size allocation per relief
    // layer on open (v0.253.5, renderer/gpu-profile.ts).
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, rgba);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.bump(layerId);
  }

  /**
   * Lazily allocate the layer's height field at the document size. A doc-size
   * change invalidates every field (height is in doc pixels).
   */
  ensure(layerId: string, width: number, height: number): boolean {
    if (!this.supported) return false;
    if (this.width !== width || this.height !== height) {
      this.releaseAll();
      this.width = width;
      this.height = height;
    }
    if (this.fields.has(layerId)) return true;
    const field = this.allocField();
    if (!field) return false;
    this.fields.set(layerId, field);
    return true;
  }

  /** Drop every field if the document size changed (called per frame). */
  prune(width: number, height: number): void {
    if (this.fields.size > 0 && (this.width !== width || this.height !== height)) {
      this.releaseAll();
    }
  }

  private allocField(): Field | null {
    glStep('relief-alloc');
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.width, this.height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fbo = gl.createFramebuffer();
    if (!fbo) {
      gl.deleteTexture(tex);
      return null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo };
  }

  /** Additively stamp height dabs into the layer's field. */
  stamp(layerId: string, dabs: HeightDab[]): void {
    const field = this.fields.get(layerId);
    if (!field || dabs.length === 0) return;
    glStep('relief-stamp');
    this.touch(layerId, dabs);
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, field.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.program);
    gl.uniform2f(this.uDocSize, this.width, this.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.vao);
    for (let start = 0; start < dabs.length; start += HeightRenderer.DAB_BATCH) {
      const n = Math.min(HeightRenderer.DAB_BATCH, dabs.length - start);
      for (let i = 0; i < n; i++) {
        const d = dabs[start + i];
        const o = i * HeightRenderer.DAB_FLOATS;
        this.dabData[o] = d.x;
        this.dabData[o + 1] = d.y;
        this.dabData[o + 2] = d.radius;
        this.dabData[o + 3] = d.amount;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * HeightRenderer.DAB_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(layerId, dabsRect(dabs));
  }

  /**
   * Blend pass: level (and slightly lower) the relief under `dabs` instead of
   * building it up — what a blender does to wet paint. `flatten` 0..1 is how
   * much height a full-weight dab takes off; the rest is smoothing, which is
   * what preserves the texture while softening the ridge.
   *
   * A no-op on a layer with no relief. Reads a scratch copy of the touched
   * region so the 5-tap average sees a stable source; dabs inside one call read
   * the same copy, so heavy overlap within a single batch levels slightly less
   * than dab-by-dab would — invisible over a stroke's worth of passes.
   */
  smooth(layerId: string, dabs: HeightDab[], flatten: number): void {
    const field = this.fields.get(layerId);
    if (!field || dabs.length === 0 || !this.width || !this.height) return;
    if (!this.smoothScratch) {
      this.smoothScratch = this.allocField();
      if (!this.smoothScratch) return;
    }
    const scratch = this.smoothScratch;
    const gl = this.gl;
    // Copy just the dabs' bounding box — a full-document copy per pointer move
    // would cost more bandwidth than the whole stroke.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of dabs) {
      minX = Math.min(minX, d.x - d.radius - 1);
      minY = Math.min(minY, d.y - d.radius - 1);
      maxX = Math.max(maxX, d.x + d.radius + 1);
      maxY = Math.max(maxY, d.y + d.radius + 1);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(this.width, Math.ceil(maxX));
    const y1 = Math.min(this.height, Math.ceil(maxY));
    if (x1 <= x0 || y1 <= y0) return;
    this.touch(layerId, dabs);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, field.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scratch.fbo);
    gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    gl.bindFramebuffer(gl.FRAMEBUFFER, field.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.smoothProgram);
    gl.uniform2f(this.uSmoothDocSize, this.width, this.height);
    gl.uniform2f(this.uSmoothTexel, 1 / this.width, 1 / this.height);
    gl.uniform1f(this.uSmoothFlatten, Math.min(1, Math.max(0, flatten)));
    gl.uniform1i(gl.getUniformLocation(this.smoothProgram, 'u_src'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scratch.tex);
    gl.disable(gl.BLEND); // the pass writes the mixed height, it doesn't accumulate
    gl.bindVertexArray(this.smoothVao);
    for (let start = 0; start < dabs.length; start += HeightRenderer.DAB_BATCH) {
      const n = Math.min(HeightRenderer.DAB_BATCH, dabs.length - start);
      for (let i = 0; i < n; i++) {
        const d = dabs[start + i];
        const o = i * HeightRenderer.DAB_FLOATS;
        this.dabData[o] = d.x;
        this.dabData[o + 1] = d.y;
        this.dabData[o + 2] = d.radius;
        this.dabData[o + 3] = d.amount;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dabBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dabData.subarray(0, n * HeightRenderer.DAB_FLOATS));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(layerId, dabsRect(dabs));
  }

  /** Additively draw `from`'s height into `to`'s field (allocating it). */
  private addInto(from: Field, toId: string): void {
    if (!this.fields.has(toId)) {
      const field = this.allocField();
      if (!field) return;
      this.fields.set(toId, field);
    }
    const gl = this.gl;
    const to = this.fields.get(toId)!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.copyProgram);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(toId);
  }

  /** Merge-down: fold `fromId`'s height into `intoId`'s, then drop `fromId`. */
  merge(fromId: string, intoId: string): void {
    const from = this.fields.get(fromId);
    if (!from) return;
    this.addInto(from, intoId);
    this.release(fromId);
  }

  /** Duplicate-layer: copy `fromId`'s height to `toId`. */
  copy(fromId: string, toId: string): void {
    const from = this.fields.get(fromId);
    if (!from || fromId === toId) return;
    this.addInto(from, toId);
  }

  // ── Move/Transform preview ──
  //
  // The impasto height field must follow the layer's pixels through a
  // move/scale/rotate/distort, or the relief lighting drifts off the paint
  // (scaled paint lands where the field is flat, so it reads as un-embossed).
  // Lifecycle mirrors the pixel transform in paint-engine: snapshot at begin
  // ({@link beginFieldTransform}), clear+re-draw the live field each preview
  // frame from the caller's transform cells ({@link redrawFieldTransform}), keep
  // on commit / restore on cancel ({@link endFieldTransform}). A dedicated raw-R
  // shader is used — NOT the colour compositor, whose relief/proof/grayscale
  // uniforms corrupted the height when it was (briefly) reused.

  /** Straight (non-blended) copy of `fromTex` over the whole `toFbo`. */
  private straightCopy(fromTex: WebGLTexture, toFbo: WebGLFramebuffer): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, toFbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.copyProgram);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fromTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Write `src × mask` (invert 0) or `src × (1 − mask)` (invert 1) into `dst`. */
  private splitMul(srcTex: WebGLTexture, mask: WebGLTexture, invert: number, dstFbo: WebGLFramebuffer): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.maskMulProgram);
    gl.uniform1f(this.uMaskMulInvert, invert);
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Begin a transform preview on a layer's height field. Snapshots the current
   * field so each preview frame can re-draw the live field from it. When a
   * selection `mask` is given, the field is split into the moving part
   * (field × mask) and the stationary remainder (field × (1 − mask)), matching
   * the pixel split — so transforming a selection only moves its relief. Returns
   * true when a field was captured (false = layer has none / a transform active).
   */
  beginFieldTransform(layerId: string, mask?: WebGLTexture | null): boolean {
    const live = this.fields.get(layerId);
    if (!live || this.xforms.has(layerId)) return false;
    const snapshot = this.allocField();
    if (!snapshot) return false;
    this.straightCopy(live.tex, snapshot.fbo);
    let moving = snapshot;
    let rest: Field | null = null;
    if (mask) {
      const mv = this.allocField();
      const rs = this.allocField();
      if (mv && rs) {
        this.splitMul(snapshot.tex, mask, 0, mv.fbo); // field × mask (travels)
        this.splitMul(snapshot.tex, mask, 1, rs.fbo); // field × (1 − mask) (stays)
        moving = mv;
        rest = rs;
      } else {
        // Alloc failed → fall back to a whole-field move (rest stays null).
        if (mv) this.freeField(mv);
        if (rs) this.freeField(rs);
      }
    }
    this.xforms.set(layerId, { snapshot, moving, rest });
    return true;
  }

  /**
   * Re-draw the live field from the snapshot through the given transform `cells`
   * (each: a unit-square→clip homography + the source region uvRect). One cell
   * for an affine/distort move; a grid of cells for a mesh warp. The stationary
   * remainder (if a selection split) is laid down first, then the moving part is
   * drawn additively through the cells. Clears first, so uncovered pixels go flat
   * exactly like the transformed pixels' transparency.
   */
  redrawFieldTransform(cells: { matrix: Float32Array; uvRect: readonly [number, number, number, number] }[]): void {
    for (const [id, x] of this.xforms) this.redrawOneField(id, x, cells);
  }

  private redrawOneField(
    id: string,
    x: { snapshot: Field; moving: Field; rest: Field | null },
    cells: { matrix: Float32Array; uvRect: readonly [number, number, number, number] }[],
  ): void {
    const live = this.fields.get(id);
    if (!live) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, live.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE); // additive: rest + moving reconstruct the field
    // Stationary remainder (selection's unselected relief) at identity.
    if (x.rest) {
      gl.useProgram(this.copyProgram);
      gl.bindVertexArray(this.copyVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, x.rest.tex);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // Moving part through the transform cells.
    gl.useProgram(this.xformProgram);
    gl.bindVertexArray(this.xformVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, x.moving.tex);
    for (const cell of cells) {
      gl.uniformMatrix3fv(this.uXformMatrix, false, cell.matrix);
      gl.uniform4f(this.uXformUvRect, cell.uvRect[0], cell.uvRect[1], cell.uvRect[2], cell.uvRect[3]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(id);
  }

  /**
   * Finish a transform preview. On commit the live field keeps whatever the
   * preview last drew (the moved height); on cancel it's restored from the
   * snapshot. Frees the scratch fields either way.
   */
  endFieldTransform(commit: boolean): void {
    if (this.xforms.size === 0) return;
    const entries = [...this.xforms];
    this.xforms.clear();
    for (const [id, x] of entries) {
      const live = this.fields.get(id);
      if (!commit && live) this.straightCopy(x.snapshot.tex, live.fbo);
      this.freeField(x.snapshot);
      if (x.moving !== x.snapshot) this.freeField(x.moving);
      if (x.rest) this.freeField(x.rest);
      if (commit) this.bump(id);
    }
  }

  private freeField(f: Field): void {
    this.gl.deleteFramebuffer(f.fbo);
    this.gl.deleteTexture(f.tex);
  }

  /**
   * Clear the layer's relief under a selection: multiply the field by
   * (1 − mask.r), so deleting/clearing selected pixels also removes their
   * impasto height. `mask` is a doc-sized R-coverage selection texture. For a
   * whole-layer clear call {@link release} instead (drops the field outright).
   */
  maskClear(layerId: string, mask: WebGLTexture): void {
    const f = this.fields.get(layerId);
    if (!f) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.maskClearProgram);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR); // dst *= (1 − mask)
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(layerId);
  }

  /**
   * Carve the layer's relief where an eraser stroke lifted paint: multiply the
   * field by (1 − strokeAlpha × opacity), so paint and the relief it carries go
   * together. `coverage` is the flattened stroke buffer (premultiplied RGBA —
   * its alpha is the erase coverage, selection mask already applied).
   *
   * Without this the field outlives the pixels, and because the compositor gates
   * relief by the layer's own alpha it stays invisible only until something is
   * painted there again — at which point strokes erased long ago emboss the new
   * paint (the "ghost strokes" report). `clearLayer` has always done the same
   * thing via {@link maskClear} / {@link release}; the eraser did not.
   */
  eraseCoverage(layerId: string, coverage: WebGLTexture, opacity: number, rect: FieldRect | null = null): void {
    const f = this.fields.get(layerId);
    if (!f || opacity <= 0) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.eraseProgram);
    gl.uniform1f(this.uEraseAmount, Math.min(1, opacity));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR); // dst *= (1 − coverage)
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, coverage);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(layerId, rect); // the stroke's box when the caller knows it
  }

  /**
   * Drop the relief wherever `paint` (the layer's texture) is empty. Run on
   * load: drawings saved before undo carried relief (round 30), or before the
   * eraser carved it (round 7), can hold ridges under no paint, which light up
   * the moment anything is painted there. Relief under existing paint is kept,
   * since nothing tells a stale ridge there from a real one.
   */
  trimToPaint(layerId: string, paint: WebGLTexture): void {
    const f = this.fields.get(layerId);
    if (!f) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.paintedProgram);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR); // dst *= painted ? 1 : 0
    gl.bindVertexArray(this.copyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, paint);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bump(layerId);
  }

  /**
   * Read back just `rect` of a layer's field (R channel, row-major, length
   * w·h), or null when the layer has no field / float readback is unsupported.
   * The region form is what makes per-stroke height history affordable — the
   * whole-field {@link readField} is doc-sized and only fits occasional ops.
   */
  readFieldRegion(layerId: string, rect: FieldRect): Float32Array | null {
    const f = this.fields.get(layerId);
    return f ? this.readRegion(f, rect) : null;
  }

  private readRegion(f: Field, rect: FieldRect): Float32Array | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > this.width || rect.y + rect.height > this.height)
      return null;
    glStep(`relief-read ${rect.width}×${rect.height}`);
    const gl = this.gl;
    const rgba = new Float32Array(rect.width * rect.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
    readFloat(gl, rect.x, rect.y, rect.width, rect.height, rgba, gl.RGBA16F);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.getError() !== gl.NO_ERROR) return null; // float readback unsupported
    const out = new Float32Array(rect.width * rect.height);
    for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
    return out;
  }

  /**
   * Start recording what a painting op does to `layerId`'s relief, so its undo
   * can put the relief back (artist feedback round 30). Painted relief used to
   * stay out of history on the theory that the compositor gates relief by the
   * layer's alpha, so relief under undone paint shades nothing. That holds only
   * until something is painted there again, which brings the alpha and the old
   * ridges back. Copies the field on the GPU now; nothing is read back until
   * {@link takeSnapshot}, and then only the box the op touched. A layer with no
   * field yet snapshots as all-zero (the op may create it).
   */
  snapshot(layerId: string): HeightSnapshot | null {
    if (!this.supported) return null;
    const f = this.fields.get(layerId);
    let copy: Field | null = null;
    if (f) {
      copy = this.spare ?? this.allocField();
      this.spare = null;
      if (!copy) return null;
      this.straightCopy(f.tex, copy.fbo);
    }
    const s: Snap = { layerId, copy, box: null };
    this.snaps.add(s);
    return s;
  }

  /**
   * Close a snapshot: the region the op changed and its relief before the op,
   * for {@link uploadFieldRegion} on undo. Null when the op touched no relief
   * (or the snapshot is stale: the fields were dropped since).
   */
  takeSnapshot(handle: HeightSnapshot): { rect: FieldRect; before: Float32Array } | null {
    const s = handle as Snap;
    if (!this.snaps.delete(s)) return null;
    let out: { rect: FieldRect; before: Float32Array } | null = null;
    if (s.box) {
      const x = Math.max(0, Math.floor(s.box.x0));
      const y = Math.max(0, Math.floor(s.box.y0));
      const rect = {
        x,
        y,
        width: Math.min(this.width, Math.ceil(s.box.x1)) - x,
        height: Math.min(this.height, Math.ceil(s.box.y1)) - y,
      };
      if (rect.width > 0 && rect.height > 0) {
        const before = s.copy ? this.readRegion(s.copy, rect) : new Float32Array(rect.width * rect.height);
        if (before) out = { rect, before };
      }
    }
    this.recycle(s.copy);
    return out;
  }

  /** Put the relief back as it was at {@link snapshot} (the op was cancelled). */
  restoreSnapshot(handle: HeightSnapshot): void {
    const s = handle as Snap;
    if (!this.snaps.delete(s)) return;
    if (s.box) {
      const f = this.fields.get(s.layerId);
      if (f && s.copy) {
        this.straightCopy(s.copy.tex, f.fbo);
        // Only the op's box can differ from the copy.
        const b = s.box;
        this.bump(s.layerId, { x: Math.floor(b.x0), y: Math.floor(b.y0), width: Math.ceil(b.x1 - b.x0) + 1, height: Math.ceil(b.y1 - b.y0) + 1 });
      } else if (f) {
        this.release(s.layerId); // the op created the field
      }
    }
    this.recycle(s.copy);
  }

  private recycle(f: Field | null): void {
    if (!f) return;
    if (this.spare) this.freeField(f);
    else this.spare = f;
  }

  /** Grow every open snapshot of `layerId` by the dabs' footprint. */
  private touch(layerId: string, dabs: HeightDab[]): void {
    for (const s of this.snaps) {
      if (s.layerId !== layerId) continue;
      for (const d of dabs) {
        const r = d.radius + 1;
        if (!s.box) s.box = { x0: d.x - r, y0: d.y - r, x1: d.x + r, y1: d.y + r };
        else {
          s.box.x0 = Math.min(s.box.x0, d.x - r);
          s.box.y0 = Math.min(s.box.y0, d.y - r);
          s.box.x1 = Math.max(s.box.x1, d.x + r);
          s.box.y1 = Math.max(s.box.y1, d.y + r);
        }
      }
    }
  }

  /** Write a region read by {@link readFieldRegion} back into the layer's field. */
  uploadFieldRegion(layerId: string, rect: FieldRect, r: Float32Array): void {
    const f = this.fields.get(layerId);
    if (!f || r.length < rect.width * rect.height) return;
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > this.width || rect.y + rect.height > this.height)
      return;
    const gl = this.gl;
    const rgba = new Float32Array(rect.width * rect.height * 4);
    for (let i = 0; i < rect.width * rect.height; i++) rgba[i * 4] = r[i];
    gl.bindTexture(gl.TEXTURE_2D, f.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height, gl.RGBA, gl.FLOAT, rgba);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.bump(layerId, rect);
  }

  /** Drop one layer's height field (layer deleted / height discarded). */
  release(layerId: string): void {
    const f = this.fields.get(layerId);
    if (!f) return;
    this.gl.deleteFramebuffer(f.fbo);
    this.gl.deleteTexture(f.tex);
    this.fields.delete(layerId);
    this.versions.delete(layerId);
  }

  releaseAll(): void {
    for (const id of [...this.fields.keys()]) this.release(id);
    // Snapshots are doc-sized copies of fields that no longer exist.
    for (const s of this.snaps) if (s.copy) this.freeField(s.copy);
    this.snaps.clear();
    if (this.spare) this.freeField(this.spare);
    this.spare = null;
    // The blend scratch is doc-sized too, so it dies with the fields.
    if (this.smoothScratch) {
      this.gl.deleteFramebuffer(this.smoothScratch.fbo);
      this.gl.deleteTexture(this.smoothScratch.tex);
      this.smoothScratch = null;
    }
    this.width = this.height = 0;
  }

  dispose(): void {
    this.releaseAll();
    if (this.supported) {
      this.gl.deleteProgram(this.program);
      this.gl.deleteProgram(this.smoothProgram);
      this.gl.deleteProgram(this.copyProgram);
      this.gl.deleteProgram(this.xformProgram);
      this.gl.deleteProgram(this.maskClearProgram);
      this.gl.deleteProgram(this.maskMulProgram);
      this.gl.deleteProgram(this.eraseProgram);
      this.gl.deleteProgram(this.paintedProgram);
    }
  }
}

/** The box a batch of dabs can touch (radius + 1, as `touch` grows it). */
function dabsRect(dabs: HeightDab[]): FieldRect | null {
  if (dabs.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of dabs) {
    const r = d.radius + 1;
    x0 = Math.min(x0, d.x - r);
    y0 = Math.min(y0, d.y - r);
    x1 = Math.max(x1, d.x + r);
    y1 = Math.max(y1, d.y + r);
  }
  const x = Math.floor(x0);
  const y = Math.floor(y0);
  return { x, y, width: Math.ceil(x1) - x, height: Math.ceil(y1) - y };
}

/** `r` clipped to a `w×h` field; null when nothing of it is left. */
export function clampRect(r: FieldRect, w: number, h: number): FieldRect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.width));
  const y1 = Math.min(h, Math.ceil(r.y + r.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** Smallest rect covering both. */
export function unionRect(a: FieldRect, b: FieldRect): FieldRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
