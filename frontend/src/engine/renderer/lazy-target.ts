/**
 * lazy-target — a colour texture + framebuffer that exists only while used.
 *
 * The compositor and engine kept every working target allocated from the
 * first frame, each the size of the document: on a 3840×2160 16-bit float
 * drawing, 7 compositor targets were 443 MB, more than the 6 layers holding
 * the artwork (380 MB), though a plain stack only ever uses one of them
 * (artist round 42, step 4a, v0.215.4). A LazyTarget is created on first
 * `get()` and freed after a quiet period (`releaseIfIdle`), so a drawing pays
 * only for the features it actually uses, and only while it uses them.
 *
 * `get()` may run in the middle of a GL sequence (an argument to
 * `bindFramebuffer(DRAW_FRAMEBUFFER, …)` right after the READ binding was
 * set), and creating a texture/framebuffer rebinds both. So allocation
 * restores the read/draw framebuffer and 2D texture bindings it found.
 */
import { colorFormatOf, createFramebuffer, createTexture } from './gl-utils';

export interface TargetPair {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
}

export class LazyTarget {
  private pair: TargetPair | null = null;
  private w = 0;
  private h = 0;
  private lastUsed = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** The size to allocate at; null = not yet known (nothing to allocate). */
    private readonly size: () => { width: number; height: number } | null,
  ) {}

  /** The pair as it is now, without allocating (null when none). */
  peek(): TargetPair | null {
    return this.pair;
  }

  /** The pair at the current size, allocating it if needed (`now` in ms). */
  get(now = performance.now()): TargetPair | null {
    const s = this.size();
    if (!s) return null;
    this.lastUsed = now;
    if (this.pair && this.w === s.width && this.h === s.height) return this.pair;
    const gl = this.gl;
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const tex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    this.release();
    const texture = createTexture(gl, s.width, s.height);
    this.pair = { texture, framebuffer: createFramebuffer(gl, texture) };
    this.w = s.width;
    this.h = s.height;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    return this.pair;
  }

  get allocated(): boolean {
    return this.pair !== null;
  }

  /** Bytes the texture holds (0 when not allocated). */
  get bytes(): number {
    if (!this.pair) return 0;
    const f = colorFormatOf(this.gl).internalFormat;
    const bpp = f === this.gl.RGBA32F ? 16 : f === this.gl.RGBA16F ? 8 : 4;
    return this.w * this.h * bpp;
  }

  /** Free it now. The next get() allocates again. */
  release(): void {
    if (!this.pair) return;
    this.gl.deleteFramebuffer(this.pair.framebuffer);
    this.gl.deleteTexture(this.pair.texture);
    this.pair = null;
  }

  /** Free it if unused for `idleMs`; true when it was freed. */
  releaseIfIdle(now: number, idleMs: number): boolean {
    if (!this.pair || now - this.lastUsed <= idleMs) return false;
    this.release();
    return true;
  }
}
