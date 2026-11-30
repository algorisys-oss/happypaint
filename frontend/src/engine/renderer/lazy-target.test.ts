import { describe, expect, test } from 'bun:test';
import { LazyTarget } from './lazy-target';

/** A WebGL2 stand-in that tracks the bindings LazyTarget must preserve. */
function fakeGl() {
  let next = 1;
  const state = { read: null as unknown, draw: null as unknown, tex: null as unknown, created: 0, deleted: 0 };
  const gl = {
    TEXTURE_2D: 0x0de1, FRAMEBUFFER: 0x8d40, READ_FRAMEBUFFER: 0x8ca8, DRAW_FRAMEBUFFER: 0x8ca9,
    READ_FRAMEBUFFER_BINDING: 0x8caa, DRAW_FRAMEBUFFER_BINDING: 0x8ca6, TEXTURE_BINDING_2D: 0x8069,
    COLOR_ATTACHMENT0: 0x8ce0, FRAMEBUFFER_COMPLETE: 0x8cd5, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
    RGBA8: 0x8058, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 1, TEXTURE_MAG_FILTER: 2, TEXTURE_WRAP_S: 3, TEXTURE_WRAP_T: 4,
    createTexture: () => { state.created++; return { id: next++ }; },
    createFramebuffer: () => ({ id: next++ }),
    deleteTexture: () => { state.deleted++; },
    deleteFramebuffer: () => {},
    bindTexture: (_t: number, t: unknown) => { state.tex = t; },
    bindFramebuffer: (t: number, f: unknown) => {
      if (t === 0x8d40 || t === 0x8ca8) state.read = f;
      if (t === 0x8d40 || t === 0x8ca9) state.draw = f;
    },
    getParameter: (p: number) => (p === 0x8caa ? state.read : p === 0x8ca6 ? state.draw : p === 0x8069 ? state.tex : null),
    texImage2D: () => {}, texParameteri: () => {}, framebufferTexture2D: () => {},
    checkFramebufferStatus: () => 0x8cd5,
    getExtension: () => null,
  };
  return { gl: gl as unknown as WebGL2RenderingContext, state };
}

describe('LazyTarget', () => {
  test('allocates on first use only, at the current size', () => {
    const { gl, state } = fakeGl();
    let size = { width: 10, height: 20 };
    const t = new LazyTarget(gl, () => size);
    expect(state.created).toBe(0);
    expect(t.bytes).toBe(0);
    const a = t.get(0);
    expect(a).not.toBeNull();
    expect(state.created).toBe(1);
    expect(t.get(1)).toBe(a); // same pair while the size holds
    expect(state.created).toBe(1);
    size = { width: 30, height: 20 };
    expect(t.get(2)).not.toBe(a); // reallocated at the new size
    expect(state.created).toBe(2);
    expect(state.deleted).toBe(1);
  });

  test('allocating restores the framebuffer and texture bindings it found', () => {
    const { gl, state } = fakeGl();
    const t = new LazyTarget(gl, () => ({ width: 4, height: 4 }));
    const readFbo = { id: 'read' }, drawFbo = { id: 'draw' }, tex = { id: 'tex' };
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFbo as WebGLFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFbo as WebGLFramebuffer);
    gl.bindTexture(gl.TEXTURE_2D, tex as WebGLTexture);
    t.get(0);
    expect(state.read).toBe(readFbo);
    expect(state.draw).toBe(drawFbo);
    expect(state.tex).toBe(tex);
  });

  test('no size yet means nothing to allocate', () => {
    const { gl, state } = fakeGl();
    const t = new LazyTarget(gl, () => null);
    expect(t.get(0)).toBeNull();
    expect(state.created).toBe(0);
  });

  test('releaseIfIdle frees only after the idle time, and a later use allocates again', () => {
    const { gl, state } = fakeGl();
    const t = new LazyTarget(gl, () => ({ width: 4, height: 4 }));
    t.get(1000);
    expect(t.releaseIfIdle(5000, 10_000)).toBe(false);
    expect(t.allocated).toBe(true);
    expect(t.releaseIfIdle(11_001, 10_000)).toBe(true);
    expect(t.allocated).toBe(false);
    expect(state.deleted).toBe(1);
    t.get(12_000);
    expect(state.created).toBe(2);
  });

  test('bytes counts the colour format', () => {
    const { gl } = fakeGl();
    const t = new LazyTarget(gl, () => ({ width: 100, height: 50 }));
    t.get(0);
    expect(t.bytes).toBe(100 * 50 * 4); // RGBA8 on a context without float colour
  });
});
