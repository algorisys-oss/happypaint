import { createProgram } from '../renderer/gl-utils';
import type { Rect } from '../history/history';

/**
 * SettleRenderer — wet-engine Phase 0 (docs/wet-engine-spec.md): a one-shot
 * "pigment settle" pass applied to the stroke texture at flatten time.
 *
 *  - **Edge darkening**: real watercolor deepens at the stroke boundary as the
 *    wash dries (water evaporates outward, carrying pigment to the wet front).
 *    Detected with an unsharp mask on stroke alpha — 8 taps in a ring; where
 *    the local average falls below the pixel's own alpha we are near the
 *    silhouette, and pigment density is boosted there.
 *  - **Granulation**: heavy pigment lodges in the paper tooth. The brush's
 *    grain height map (canvas-fixed, same coordinates as the stamp shader's
 *    tooth) modulates density up in the valleys and down on the ridges.
 *
 * Both effects are **density** changes — alpha and premultiplied RGB scale
 * together, so the hue never shifts toward black; a deeper wash is the same
 * pigment, more of it. This reads correctly through the watercolor presets'
 * `multiply`/`pigment` blend modes, where alpha is the glaze coverage.
 *
 * The pass runs stroke texture → scratch framebuffer (scissored to the
 * stroke's dirty rect) and the caller flattens from the scratch texture; the
 * stroke texture itself is left untouched. Deterministic (no RNG, no time), so
 * recorded strokes replay pixel-identically.
 */

/**
 * Ring radii (doc px) for the edge unsharp mask. Two scales: the tight ring
 * rims hard/chalky edges; the wide ring is what makes a *soft* wash rim — on a
 * wide falloff the local average only drops below the pixel's alpha at the
 * ramp→plateau shoulder, with strength ∝ radius/rampWidth, so a small radius
 * vanishes there. Physically the wide ring is right anyway: pigment gathers
 * just inside the wet front, and the softer the wash the wider the dried rim.
 */
const EDGE_RADIUS = 4.0;
const EDGE_RADIUS_WIDE = 14.0;
/** Density boost at full edgeDarken on the strongest rim (1 + this at rim=1). */
const EDGE_MAX_BOOST = 0.9;
/** Peak signed density swing at full granulate. */
const GRAIN_MAX_SWING = 0.55;

const VERTEX_SRC = `#version 300 es
in vec2 a_corner;             // unit quad corner, (-1,-1)..(1,1)
out vec2 v_uv;
void main() {
  v_uv = a_corner * 0.5 + 0.5;
  gl_Position = vec4(a_corner, 0.0, 1.0);
}`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_src;        // stroke texture, premultiplied
uniform sampler2D u_grain;      // tileable R8 grain height map
uniform vec2 u_docSize;         // doc px
uniform float u_edgeDarken;     // 0..1
uniform float u_granulate;      // 0..1
uniform float u_useGrain;       // 1.0 = grain texture bound
uniform float u_grainScale;     // doc px per grain tile
uniform float u_hardness;       // brush hardness 0..1 (gates the soft-halo term)
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 c = texture(u_src, v_uv);
  float a = c.a;
  if (a <= 0.0005) { outColor = c; return; }

  // Rim: unsharp mask on alpha at two radii. Near the silhouette (or, for a
  // soft wash, at its falloff's shoulder) part of the ring samples lower
  // alpha, so the ring average drops below this pixel's own alpha.
  // Normalizing by the pixel's own alpha makes the rim strength independent of
  // how translucent the wash is (a 0.3-alpha wash rims as strongly as a 0.9).
  float rim = 0.0;
  float mx = a; // local alpha maximum across all taps (the wash's "body" level)
  for (int i = 0; i < 2; i++) {
    vec2 px = vec2(i == 0 ? ${EDGE_RADIUS.toFixed(1)} : ${EDGE_RADIUS_WIDE.toFixed(1)}) / u_docSize;
    float ring = 0.0;
    float t;
    t = texture(u_src, v_uv + vec2( px.x, 0.0)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2(-px.x, 0.0)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2(0.0,  px.y)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2(0.0, -px.y)).a; ring += t; mx = max(mx, t);
    vec2 d = px * 0.7071;
    t = texture(u_src, v_uv + vec2( d.x,  d.y)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2(-d.x,  d.y)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2( d.x, -d.y)).a; ring += t; mx = max(mx, t);
    t = texture(u_src, v_uv + vec2(-d.x, -d.y)).a; ring += t; mx = max(mx, t);
    ring *= 0.125;
    rim = max(rim, (a - ring) / a * 2.0);
  }
  rim = clamp(rim, 0.0, 1.0);
  float boost = 1.0 + u_edgeDarken * ${EDGE_MAX_BOOST.toFixed(2)} * rim;
  float na = a * boost;

  // Soft-brush halo: a wide soft falloff is a smooth alpha dome — the unsharp
  // rings respond nearly uniformly on it, and any multiplicative boost of the
  // thin skirt still lands BELOW the body's density, so no ring ever reads.
  // A real dried edge is denser than the wash body regardless of how thin the
  // paint was locally, so in the mid-skirt band we LIFT alpha toward (and a
  // touch past) the local maximum. Gated to soft brushes: on textured/hard
  // tips this would fill the grain tooth's holes and crush the texture.
  float softGate = smoothstep(0.5, 0.15, u_hardness);
  if (softGate > 0.0 && u_edgeDarken > 0.0) {
    float r = a / max(mx, 0.0005);
    // Band weight comes from geometry (skirt position) and brush softness
    // ONLY — edgeDarken sets the ring's density target, and scaling the mix
    // weight by it too would double-discount and never reach the target.
    float band = smoothstep(0.95, 0.65, r) * smoothstep(0.03, 0.18, r) * softGate;
    // A dried rim reads at ~1.5× the body's density (Rebelle/PS wet edges);
    // much below that it disappears into the wash.
    float ringTarget = mx * (1.0 + 0.9 * u_edgeDarken);
    na = max(na, mix(a, ringTarget, band));
  }

  if (u_useGrain > 0.5) {
    // Canvas-fixed paper height, same mapping as the stamp shader's tooth
    // (zero offset: settle is a paper property, it never rolls with the brush).
    float g = texture(u_grain, (v_uv * u_docSize) / u_grainScale).r;
    na *= 1.0 + u_granulate * ${GRAIN_MAX_SWING.toFixed(2)} * (g - 0.5) * 2.0;
  }

  // Density change: alpha and premultiplied RGB move together (hue-preserving).
  // Never thin below a floor of the original, never push alpha past 1.
  na = clamp(na, a * 0.45, 1.0);
  outColor = vec4(c.rgb * (na / a), na);
}`;

/** Settle parameters, as stored on `BrushSettings.settle`. */
export interface SettleFx {
  /** 0..1 — dried-rim (evaporation ring) strength. */
  edgeDarken: number;
  /** 0..1 — pigment granulation into the brush's grain pattern. */
  granulate: number;
}

export class SettleRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly uSrc: WebGLUniformLocation | null;
  private readonly uGrain: WebGLUniformLocation | null;
  private readonly uDocSize: WebGLUniformLocation | null;
  private readonly uEdgeDarken: WebGLUniformLocation | null;
  private readonly uGranulate: WebGLUniformLocation | null;
  private readonly uUseGrain: WebGLUniformLocation | null;
  private readonly uGrainScale: WebGLUniformLocation | null;
  private readonly uHardness: WebGLUniformLocation | null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createProgram(gl, VERTEX_SRC, FRAGMENT_SRC);
    this.uSrc = gl.getUniformLocation(this.program, 'u_src');
    this.uGrain = gl.getUniformLocation(this.program, 'u_grain');
    this.uDocSize = gl.getUniformLocation(this.program, 'u_docSize');
    this.uEdgeDarken = gl.getUniformLocation(this.program, 'u_edgeDarken');
    this.uGranulate = gl.getUniformLocation(this.program, 'u_granulate');
    this.uUseGrain = gl.getUniformLocation(this.program, 'u_useGrain');
    this.uGrainScale = gl.getUniformLocation(this.program, 'u_grainScale');
    this.uHardness = gl.getUniformLocation(this.program, 'u_hardness');

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('gl.createVertexArray returned null');
    this.vao = vao;
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.program, 'a_corner');
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
  }

  /**
   * Run the settle pass: `src` (the stroke texture) → `target` (the scratch
   * framebuffer, doc-sized). The target is fully cleared first so the caller
   * can flatten the whole scratch texture — pixels outside `rect` are
   * transparent no-ops.
   */
  apply(
    src: WebGLTexture,
    target: WebGLFramebuffer,
    docWidth: number,
    docHeight: number,
    rect: Rect,
    fx: SettleFx,
    grain: WebGLTexture | null,
    grainScale: number,
    hardness: number,
  ): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, docWidth, docHeight);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rect.x, rect.y, rect.width, rect.height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.uSrc, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, grain);
    gl.uniform1i(this.uGrain, 1);
    gl.uniform2f(this.uDocSize, docWidth, docHeight);
    gl.uniform1f(this.uEdgeDarken, fx.edgeDarken);
    gl.uniform1f(this.uGranulate, fx.granulate);
    gl.uniform1f(this.uUseGrain, grain && fx.granulate > 0 ? 1 : 0);
    gl.uniform1f(this.uGrainScale, Math.max(1, grainScale));
    gl.uniform1f(this.uHardness, hardness);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
