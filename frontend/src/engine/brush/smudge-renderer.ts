import { readFloat } from '../renderer/float-read';
import { createFramebuffer, createProgram, createTexture, isFloatColor } from '../renderer/gl-utils';
import { PIGMENT_GLSL, usePigmentModel } from '../color/pigment';
import { SRGB_GLSL } from '../color/color';

/**
 * SmudgeRenderer — GPU plumbing for the smudge tool and wet (Mixer-Brush) paint.
 * Each stamp:
 *   1. samplePickup: blit the layer region under the PREVIOUS stamp position
 *      into a small "pickup" texture (and refresh its mip chain),
 *   2. drawStamp: paint at the CURRENT position a blend of the brush's reservoir
 *      paint and the picked-up canvas colour, with a radial falloff × strength,
 *   3. contaminate: drift the reservoir colour toward the picked-up colour, so a
 *      wet brush gradually muddies like real paint.
 *
 * Wet model (Photoshop Mixer Brush): the deposit mixes reservoir vs pickup by
 * `mix` (1 = all canvas), and the reservoir's share is scaled by `deposit` — the
 * remaining load, which the engine drains along the stroke so paint runs out into
 * a pure smear. With deposit = 1, mix = 1−colorRate and a fresh reservoir this is
 * exactly the old single-knob smudge.
 *
 * The three knobs map onto what an artist means by them:
 *   load    → how much paint is on the brush ⇒ the mark's OPACITY/contrast
 *   wet     → dilution ⇒ how much canvas paint the brush drags (`u_wet`)
 *   mix     → reservoir-vs-canvas COLOUR ratio
 * Wetness deliberately does NOT scale the dab's overall alpha. It used to, which
 * made a fully loaded brush paint a ghost whenever wet was low — artists read
 * that as "load does nothing".
 *
 * The reservoir is a RESERVOIR_SIZE² texture in the dab's frame (ping-ponged so
 * the contaminate pass can read the old value while writing the new). A plain
 * colour load fills it uniformly, which paints exactly as the old 1×1 did; a
 * PATCH load (the Mixer's Alt-click, round 20) fills it with the brush-sized
 * area under the cursor, so a load taken on a gradient paints the gradient
 * back. Its alpha is how much paint each part of the brush carries (a patch
 * taken half over transparency is half empty). Contamination still drifts
 * every texel toward the pickup's AVERAGE, so a solid load behaves as before
 * and a patch fades evenly into the canvas colour as it's used.
 */

const PICKUP_SIZE = 256;
/** Reservoir resolution: enough for a gradient or a few colour bands across
 *  the brush, small enough that the per-dab contaminate pass is trivial. */
const RESERVOIR_SIZE = 64;

const VERTEX_SRC = `#version 300 es
in vec2 a_corner;             // unit quad corner, (-1,-1)..(1,1)
uniform vec2 u_center;        // doc px
uniform float u_radius;       // doc px
uniform vec2 u_docSize;
out vec2 v_local;
out vec2 v_maskUv;
void main() {
  v_local = a_corner;
  vec2 pos = u_center + a_corner * u_radius;
  v_maskUv = pos / u_docSize;
  gl_Position = vec4(pos / u_docSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_pickup;
uniform sampler2D u_mask;
uniform sampler2D u_reservoir;  // straight reservoir colour in the dab frame; a = paint carried
uniform float u_useMask;        // 1.0 = clip the smudge to the selection mask
uniform float u_strength;       // master dab coverage (brush opacity / smudge strength)
uniform float u_dabScale;       // dense watercolour dabs: share of a classic 0.25 dab (1 = classic)
uniform float u_hardness;
uniform float u_mix;            // 0 = all reservoir paint, 1 = all canvas pickup
uniform float u_deposit;        // remaining load 0..1 (scales the reservoir share)
uniform float u_wet;            // 0..1 smear: how much picked-up canvas paint carries
uniform float u_pigment;        // 1.0 = subtractive pigment mix, 0.0 = RGB lerp
uniform float u_linear;         // 1.0 = scene-linear doc: mix in sRGB to match 8-bit
uniform sampler2D u_tip;        // brush tip mask (R8 alpha, or RGBA colour tip)
uniform float u_tipMode;        // 1.0 = shape the dab with the tip instead of a plain disc
uniform float u_tipRGBA;        // 1.0 = colour tip: coverage is in .a, not .r
uniform vec2 u_tipRot;          // cos/sin of the dab rotation (bristles rake along the stroke)
in vec2 v_local;
in vec2 v_maskUv;
out vec4 outColor;
${SRGB_GLSL}
${PIGMENT_GLSL}
void main() {
  float d = length(v_local);
  float cov = (1.0 - smoothstep(u_hardness, 1.0, d)) * u_strength;
  cov *= mix(1.0, texture(u_mask, v_maskUv).r, u_useMask);
  // Textured blending (v0.156.0): the wet dab is a plain radial disc, which is
  // why every wet/blender brush used to erase the paint's texture as it mixed —
  // an oil blender must leave bristle streaks, not a smooth wipe. Shaping the
  // dab with the brush's own tip (rotated with the stroke, like the dry stamp
  // path) blends the colour AND keeps the tooth of the mark.
  if (u_tipMode > 0.5) {
    vec2 tl = vec2(v_local.x * u_tipRot.x + v_local.y * u_tipRot.y,
                   -v_local.x * u_tipRot.y + v_local.y * u_tipRot.x);
    vec4 tx = texture(u_tip, tl * 0.5 + 0.5);
    cov *= u_tipRGBA > 0.5 ? tx.a : tx.r;
  }
  vec4 p = texture(u_pickup, v_local * 0.5 + 0.5); // premultiplied picked colour
  vec4 rv = texture(u_reservoir, v_local * 0.5 + 0.5); // straight, same frame as the pickup
  vec3 rc = rv.rgb;
  // Confidence-blend toward the reservoir at very low alpha: unpremultiplying
  // near-zero coverage amplifies float noise into garbage hues.
  float pconf = smoothstep(0.002, 0.05, p.a);
  vec3 pc = mix(rc, clamp(p.rgb / max(p.a, 0.002), 0.0, 1.0), pconf);
  // Reservoir's contribution = (1−mix) scaled by remaining load; canvas the rest.
  // Where a patch-loaded brush carries no paint (rv.a = 0) it only smears.
  float resW = (1.0 - u_mix) * u_deposit * rv.a;
  // Scene-linear docs store linear-light; the pigment/RGB mix is defined in
  // sRGB, so decode → mix → re-encode to reproduce the 8-bit result.
  vec3 pcW = u_linear > 0.5 ? lin2srgb(pc) : pc;
  vec3 rcW = u_linear > 0.5 ? lin2srgb(rc) : rc;
  // Subtractive pigment blend (yellow+blue=green) when enabled, else RGB lerp.
  vec3 colW = u_pigment > 0.5 ? pigmentMix(pcW, rcW, resW) : mix(pcW, rcW, resW);
  vec3 col = u_linear > 0.5 ? srgb2lin(colW) : colW;
  // Opacity comes from the LOAD (reservoir share), not from wetness. Wetness is
  // dilution/smear and only scales what the canvas pickup carries. Previously
  // wetness multiplied the whole dab, so "load 100%" still painted a ghost at a
  // low wet setting — the exact complaint that motivated this split.
  float al = mix(p.a * u_wet, 1.0, resW);
  float a = al * cov;
  // Dense dabs (v0.256.3): k of them over a pixel must cover what one classic
  // dab did there, so each lays 1 − (1 − a)^k. Per pixel, not per dab: the
  // disc's soft edge makes a different a at every pixel.
  if (u_dabScale < 0.999) a = 1.0 - pow(max(1.0 - a, 0.0), u_dabScale);
  outColor = vec4(col, 1.0) * a; // premultiplied
}`;

// Contaminate pass: render the new reservoir = mix(old reservoir, pickup
// average, rate), texel by texel (the average is shared). Picking up canvas
// paint also fills the empty parts of a patch-loaded brush.
const RESERVOIR_VERTEX_SRC = `#version 300 es
in vec2 a_corner;
void main() { gl_Position = vec4(a_corner, 0.0, 1.0); }`;

const RESERVOIR_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_pickup;
uniform sampler2D u_prev;       // previous reservoir (same size as this target)
uniform float u_rate;           // 0..1 drift toward the picked colour
uniform float u_pigment;        // 1.0 = subtractive contamination, 0.0 = RGB lerp
uniform float u_linear;         // 1.0 = scene-linear doc: mix in sRGB to match 8-bit
out vec4 outColor;
${SRGB_GLSL}
${PIGMENT_GLSL}
void main() {
  // Region average via a 4×4 LINEAR tap grid (each tap already averages a
  // neighbourhood) — replaces the old top-mip read; see pickup filter note.
  vec4 pa = vec4(0.0);
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++)
      pa += texture(u_pickup, (vec2(x, y) + 0.5) / 4.0);
  pa *= 0.0625;
  vec4 pv = texelFetch(u_prev, ivec2(gl_FragCoord.xy), 0);
  vec3 prev = pv.rgb;
  bool got = pa.a > 0.001;             // ignore transparent pickup
  vec3 pAvg = got ? pa.rgb / pa.a : prev;
  // An empty texel has no colour of its own to keep: it takes the pickup's.
  float rate = mix(1.0, u_rate, smoothstep(0.0, 0.05, pv.a));
  vec3 prevW = u_linear > 0.5 ? lin2srgb(prev) : prev;
  vec3 pAvgW = u_linear > 0.5 ? lin2srgb(pAvg) : pAvg;
  vec3 colW = u_pigment > 0.5 ? pigmentMix(prevW, pAvgW, rate) : mix(prevW, pAvgW, rate);
  vec3 col = u_linear > 0.5 ? srgb2lin(colW) : colW;
  float a = got ? mix(pv.a, 1.0, u_rate * min(1.0, pa.a)) : pv.a;
  outColor = vec4(col, a);
}`;

// Patch load: the pickup (premultiplied, the brush-sized area) → the loaded
// patch, as the reservoir holds it: straight colour + coverage.
const PATCH_FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_pickup;
uniform vec2 u_size;
out vec4 outColor;
void main() {
  vec4 p = texture(u_pickup, gl_FragCoord.xy / u_size);
  outColor = p.a > 0.002 ? vec4(clamp(p.rgb / p.a, 0.0, 1.0), p.a) : vec4(0.0);
}`;

export class SmudgeRenderer {
  /** The drawing's pigment model (1 or 2), set per stroke by the engine. */
  pigmentModel = 1;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly reservoirProgram: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly pickupTexture: WebGLTexture;
  private readonly pickupFramebuffer: WebGLFramebuffer;
  // Ping-ponged reservoir: contaminate reads [cur] and writes [1-cur].
  private readonly reservoirTex: [WebGLTexture, WebGLTexture];
  private readonly reservoirFbo: [WebGLFramebuffer, WebGLFramebuffer];
  private cur = 0;
  /** The Mixer's loaded patch (straight colour + coverage), what a patch
   *  reload copies into the reservoir. Contents are only meaningful after
   *  `loadPatch` — the engine tracks whether one is loaded. */
  private readonly patchProgram: WebGLProgram;
  private readonly patchTex: WebGLTexture;
  private readonly patchFbo: WebGLFramebuffer;
  private readonly uCenter: WebGLUniformLocation | null;
  private readonly uRadius: WebGLUniformLocation | null;
  private readonly uDocSize: WebGLUniformLocation | null;
  private readonly uStrength: WebGLUniformLocation | null;
  private readonly uHardness: WebGLUniformLocation | null;
  private readonly uMask: WebGLUniformLocation | null;
  private readonly uUseMask: WebGLUniformLocation | null;
  private readonly uReservoir: WebGLUniformLocation | null;
  private readonly uMix: WebGLUniformLocation | null;
  private readonly uDeposit: WebGLUniformLocation | null;
  private readonly uWet: WebGLUniformLocation | null;
  private readonly uPigment: WebGLUniformLocation | null;
  private readonly uTip: WebGLUniformLocation | null;
  private readonly uTipMode: WebGLUniformLocation | null;
  private readonly uTipRGBA: WebGLUniformLocation | null;
  private readonly uTipRot: WebGLUniformLocation | null;
  private readonly uResPickup: WebGLUniformLocation | null;
  private readonly uResPrev: WebGLUniformLocation | null;
  private readonly uResRate: WebGLUniformLocation | null;
  private readonly uResPigment: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, VERTEX_SRC, FRAGMENT_SRC);
    this.uCenter = gl.getUniformLocation(this.program, 'u_center');
    this.uRadius = gl.getUniformLocation(this.program, 'u_radius');
    this.uDocSize = gl.getUniformLocation(this.program, 'u_docSize');
    this.uStrength = gl.getUniformLocation(this.program, 'u_strength');
    this.uHardness = gl.getUniformLocation(this.program, 'u_hardness');
    this.uMask = gl.getUniformLocation(this.program, 'u_mask');
    this.uUseMask = gl.getUniformLocation(this.program, 'u_useMask');
    this.uReservoir = gl.getUniformLocation(this.program, 'u_reservoir');
    this.uMix = gl.getUniformLocation(this.program, 'u_mix');
    this.uDeposit = gl.getUniformLocation(this.program, 'u_deposit');
    this.uWet = gl.getUniformLocation(this.program, 'u_wet');
    this.uPigment = gl.getUniformLocation(this.program, 'u_pigment');
    this.uTip = gl.getUniformLocation(this.program, 'u_tip');
    this.uTipMode = gl.getUniformLocation(this.program, 'u_tipMode');
    this.uTipRGBA = gl.getUniformLocation(this.program, 'u_tipRGBA');
    this.uTipRot = gl.getUniformLocation(this.program, 'u_tipRot');

    this.reservoirProgram = createProgram(gl, RESERVOIR_VERTEX_SRC, RESERVOIR_FRAGMENT_SRC);
    this.uResPickup = gl.getUniformLocation(this.reservoirProgram, 'u_pickup');
    this.uResPrev = gl.getUniformLocation(this.reservoirProgram, 'u_prev');
    this.uResRate = gl.getUniformLocation(this.reservoirProgram, 'u_rate');
    this.uResPigment = gl.getUniformLocation(this.reservoirProgram, 'u_pigment');

    // Plain LINEAR, no mip chain: a mipmap-filtered float pickup was
    // mipmap-INCOMPLETE on real drivers (ANGLE/Iris at least), so every
    // sample returned the (0,0,0,1) sentinel — deposits mixed toward opaque
    // black and the reservoir contaminated to black, turning every wet-mixer
    // stroke grey. The contaminate pass now averages with a tap grid instead
    // of reading the top mip (also drops a per-dab generateMipmap).
    this.pickupTexture = createTexture(gl, PICKUP_SIZE, PICKUP_SIZE);
    this.pickupFramebuffer = createFramebuffer(gl, this.pickupTexture);

    const t0 = createTexture(gl, RESERVOIR_SIZE, RESERVOIR_SIZE);
    const t1 = createTexture(gl, RESERVOIR_SIZE, RESERVOIR_SIZE);
    this.reservoirTex = [t0, t1];
    this.reservoirFbo = [createFramebuffer(gl, t0), createFramebuffer(gl, t1)];
    this.patchProgram = createProgram(gl, RESERVOIR_VERTEX_SRC, PATCH_FRAGMENT_SRC);
    this.patchTex = createTexture(gl, RESERVOIR_SIZE, RESERVOIR_SIZE);
    this.patchFbo = createFramebuffer(gl, this.patchTex);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    // Both programs declare a_corner; bind the shared attrib for each.
    for (const prog of [this.program, this.reservoirProgram, this.patchProgram]) {
      const loc = gl.getAttribLocation(prog, 'a_corner');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
    }
    gl.bindVertexArray(null);
  }

  /** Reset the reservoir to a fresh straight colour (call at stroke start). */
  resetReservoir(color: [number, number, number] | null): void {
    const gl = this.gl;
    this.cur = 0;
    const [r, g, b] = color ?? [0, 0, 0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.reservoirFbo[this.cur]);
    gl.viewport(0, 0, RESERVOIR_SIZE, RESERVOIR_SIZE);
    gl.disable(gl.BLEND);
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Reset the reservoir to the loaded patch (a Mixer stroke start with a
   *  patch loaded — Photoshop's "Load the brush after each stroke"). */
  resetReservoirFromPatch(): void {
    const gl = this.gl;
    this.cur = 0;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.patchFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.reservoirFbo[this.cur]);
    gl.blitFramebuffer(0, 0, RESERVOIR_SIZE, RESERVOIR_SIZE, 0, 0, RESERVOIR_SIZE, RESERVOIR_SIZE,
      gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Load the brush-sized area around (cx, cy) of `sourceFramebuffer` (the
   * composite: you load what you see) as the Mixer's patch. Returns the pickup
   * read back (PICKUP_SIZE², premultiplied, rows bottom-up) so the caller can
   * check it wasn't empty and build a swatch.
   */
  loadPatch(
    sourceFramebuffer: WebGLFramebuffer,
    docWidth: number,
    docHeight: number,
    cx: number,
    cy: number,
    radius: number,
  ): { pixels: Uint8Array | Float32Array; size: number; float: boolean } {
    const gl = this.gl;
    this.samplePickup(sourceFramebuffer, docWidth, docHeight, cx, cy, radius);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.patchFbo);
    gl.viewport(0, 0, RESERVOIR_SIZE, RESERVOIR_SIZE);
    gl.useProgram(this.patchProgram);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pickupTexture);
    gl.uniform1i(gl.getUniformLocation(this.patchProgram, 'u_pickup'), 0);
    gl.uniform2f(gl.getUniformLocation(this.patchProgram, 'u_size'), RESERVOIR_SIZE, RESERVOIR_SIZE);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    const float = isFloatColor(gl);
    const n = PICKUP_SIZE * PICKUP_SIZE * 4;
    const pixels = float ? new Float32Array(n) : new Uint8Array(n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickupFramebuffer);
    if (float) readFloat(gl, 0, 0, PICKUP_SIZE, PICKUP_SIZE, pixels as Float32Array);
    else gl.readPixels(0, 0, PICKUP_SIZE, PICKUP_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { pixels, size: PICKUP_SIZE, float };
  }

  /** Copy the layer region around (cx, cy) into the pickup texture (+ mips). */
  samplePickup(
    layerFramebuffer: WebGLFramebuffer,
    docWidth: number,
    docHeight: number,
    cx: number,
    cy: number,
    radius: number,
  ): void {
    const gl = this.gl;
    const x0 = cx - radius;
    const y0 = cy - radius;
    const size = radius * 2;
    // Clamp the source to the document; map the clamped part proportionally
    // into the pickup so edge stamps don't smear undefined pixels.
    const sx0 = Math.max(0, Math.floor(x0));
    const sy0 = Math.max(0, Math.floor(y0));
    const sx1 = Math.min(docWidth, Math.ceil(x0 + size));
    const sy1 = Math.min(docHeight, Math.ceil(y0 + size));
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const dx0 = Math.round(((sx0 - x0) / size) * PICKUP_SIZE);
    const dy0 = Math.round(((sy0 - y0) / size) * PICKUP_SIZE);
    const dx1 = Math.round(((sx1 - x0) / size) * PICKUP_SIZE);
    const dy1 = Math.round(((sy1 - y0) / size) * PICKUP_SIZE);

    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.pickupFramebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layerFramebuffer);
    gl.blitFramebuffer(sx0, sy0, sx1, sy1, dx0, dy0, dx1, dy1, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Drift the reservoir toward the current pickup's average colour. */
  contaminate(rate: number, pigment = false): void {
    if (rate <= 0) return;
    const gl = this.gl;
    const next = 1 - this.cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.reservoirFbo[next]);
    gl.viewport(0, 0, RESERVOIR_SIZE, RESERVOIR_SIZE);
    gl.useProgram(this.reservoirProgram);
    usePigmentModel(gl, this.reservoirProgram, this.pigmentModel);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.uniform1f(this.uResRate, Math.min(1, rate));
    gl.uniform1f(this.uResPigment, pigment ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.reservoirProgram, 'u_linear'), isFloatColor(gl) ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pickupTexture);
    gl.uniform1i(this.uResPickup, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.reservoirTex[this.cur]);
    gl.uniform1i(this.uResPrev, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    this.cur = next;
  }

  /**
   * Paint the pickup×reservoir blend at (cx, cy). `strength` is the dab's master
   * coverage (the brush's opacity, or the smudge tool's strength); `mix` 0 =
   * reservoir paint, 1 = canvas pickup; `deposit` is the remaining load; `wet`
   * scales the canvas pickup's alpha (1 = the pure smudge tool).
   *
   * `tip` shapes the dab with the brush's tip mask (rotated by `tip.rotation`)
   * instead of a plain disc — a textured blender. Null = the classic smooth dab.
   *
   * `alphaLock`: the layer's transparency is locked, so the dab may recolour
   * only what the layer already covers and may not add coverage of its own —
   * without it a smudge/blender dab smeared paint straight out past the shape's
   * edge, which is the one thing the lock exists to prevent.
   */
  drawStamp(
    layerFramebuffer: WebGLFramebuffer,
    docWidth: number,
    docHeight: number,
    cx: number,
    cy: number,
    radius: number,
    strength: number,
    mask: WebGLTexture | null = null,
    mix = 0,
    deposit = 1,
    pigment = false,
    wet = 1,
    tip: { texture: WebGLTexture; rgba: boolean; rotation: number } | null = null,
    alphaLock = false,
    hardness = 0.35,
    dabScale = 1,
  ): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layerFramebuffer);
    gl.viewport(0, 0, docWidth, docHeight);
    gl.useProgram(this.program);
    usePigmentModel(gl, this.program, this.pigmentModel);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    // Premultiplied source-over, or (locked) rgb = src·dstA + dst·(1−srcA)
    // with a = dstA — the same recolour-in-place blend the brush uses.
    if (alphaLock) gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(this.uCenter, cx, cy);
    gl.uniform1f(this.uRadius, radius);
    gl.uniform2f(this.uDocSize, docWidth, docHeight);
    gl.uniform1f(this.uStrength, Math.min(0.98, strength));
    gl.uniform1f(gl.getUniformLocation(this.program, 'u_dabScale'), Math.min(1, Math.max(0.01, dabScale)));
    // Keep ~1px of feather however hard the brush (the dry stamp's radius-aware
    // floor), so a hard smudge edge stays antialiased on small dabs.
    const aa = Math.min(0.5, 1.2 / Math.max(1, radius));
    gl.uniform1f(this.uHardness, Math.min(Math.max(0, hardness), 1 - aa));
    gl.uniform1f(this.uMix, mix);
    gl.uniform1f(this.uDeposit, deposit);
    gl.uniform1f(this.uWet, Math.min(1, Math.max(0, wet)));
    gl.uniform1f(this.uPigment, pigment ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.program, 'u_linear'), isFloatColor(gl) ? 1 : 0);
    gl.uniform1f(this.uTipMode, tip ? 1 : 0);
    gl.uniform1f(this.uTipRGBA, tip?.rgba ? 1 : 0);
    gl.uniform2f(this.uTipRot, Math.cos(tip?.rotation ?? 0), Math.sin(tip?.rotation ?? 0));
    gl.uniform1i(this.uTip, 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tip?.texture ?? null);
    gl.uniform1f(this.uUseMask, mask ? 1 : 0);
    gl.uniform1i(this.uMask, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mask);
    gl.uniform1i(this.uReservoir, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.reservoirTex[this.cur]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pickupTexture);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_pickup'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (alphaLock) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // restore default
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.reservoirProgram);
    gl.deleteProgram(this.patchProgram);
    gl.deleteFramebuffer(this.patchFbo);
    gl.deleteTexture(this.patchTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteFramebuffer(this.pickupFramebuffer);
    gl.deleteTexture(this.pickupTexture);
    gl.deleteFramebuffer(this.reservoirFbo[0]);
    gl.deleteFramebuffer(this.reservoirFbo[1]);
    gl.deleteTexture(this.reservoirTex[0]);
    gl.deleteTexture(this.reservoirTex[1]);
  }
}
