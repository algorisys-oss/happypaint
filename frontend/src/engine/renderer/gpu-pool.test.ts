import { describe, expect, test } from 'bun:test';
import { acquireBuffer, acquireTarget, disposeGpuPool, gpuPoolIdleBytes, POOL_GRID, POOL_IDLE_BYTES, releaseBuffer, releaseTarget, resetGpuPool } from './gpu-pool';
import { isAppleMobile, wantsCanvasAntialias } from './gpu-profile';

/** Just enough WebGL2 for the pool: object identity, fences, counts. */
function fakeGl(opts: { fencesPass?: boolean } = {}) {
  let id = 0;
  const live = { tex: new Set<object>(), buf: new Set<object>(), fbo: new Set<object>() };
  const made = { tex: 0, buf: 0 };
  let passed = opts.fencesPass ?? true;
  const gl = {
    RGBA8: 0x8058, RGBA16F: 0x881a, RGBA32F: 0x8814, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, FLOAT: 0x1406, HALF_FLOAT: 0x140b,
    TEXTURE_2D: 0x0de1, FRAMEBUFFER: 0x8d40, COLOR_ATTACHMENT0: 0x8ce0, PIXEL_PACK_BUFFER: 0x88eb, PIXEL_PACK_BUFFER_BINDING: 0x88ed,
    STREAM_READ: 0x88e1, SYNC_GPU_COMMANDS_COMPLETE: 0x9117, ALREADY_SIGNALED: 0x911a, CONDITION_SATISFIED: 0x911c, TIMEOUT_EXPIRED: 0x911b,
    TEXTURE_MIN_FILTER: 1, TEXTURE_MAG_FILTER: 2, TEXTURE_WRAP_S: 3, TEXTURE_WRAP_T: 4, LINEAR: 5, CLAMP_TO_EDGE: 6,
    createTexture: () => { const t = { t: ++id }; live.tex.add(t); made.tex++; return t; },
    deleteTexture: (t: object) => live.tex.delete(t),
    createFramebuffer: () => { const f = { f: ++id }; live.fbo.add(f); return f; },
    deleteFramebuffer: (f: object) => live.fbo.delete(f),
    createBuffer: () => { const b = { b: ++id }; live.buf.add(b); made.buf++; return b; },
    deleteBuffer: (b: object) => live.buf.delete(b),
    bindTexture() {}, texImage2D() {}, texParameteri() {}, bindFramebuffer() {}, framebufferTexture2D() {},
    bindBuffer() {}, bufferData() {}, getParameter: () => null,
    getExtension: () => ({}), checkFramebufferStatus: () => 0x8cd5, FRAMEBUFFER_COMPLETE: 0x8cd5,
    isContextLost: () => false,
    fenceSync: () => ({ s: ++id }),
    clientWaitSync: () => (passed ? 0x911a : 0x911b),
    deleteSync() {},
  };
  return { gl: gl as unknown as WebGL2RenderingContext, live, made, pass: (v: boolean) => { passed = v; } };
}

describe('gpu-pool: copy targets', () => {
  test('rounds sizes up to the tile grid, so similar regions share a texture', () => {
    const { gl, made } = fakeGl();
    const a = acquireTarget(gl, 1097, 137);
    expect([a.width, a.height]).toEqual([1280, 256]);
    releaseTarget(gl, a);
    const b = acquireTarget(gl, 1105, 140); // a different stroke, same bucket
    expect(b.texture).toBe(a.texture);
    expect(made.tex).toBe(1);
    disposeGpuPool(gl);
  });

  test('a released target is not reused before the GPU has passed its fence', () => {
    const { gl, made, pass } = fakeGl({ fencesPass: false });
    const a = acquireTarget(gl, 500, 500);
    releaseTarget(gl, a);
    const b = acquireTarget(gl, 500, 500);
    expect(b.texture).not.toBe(a.texture); // still in flight: a new one
    pass(true);
    releaseTarget(gl, b);
    const c = acquireTarget(gl, 500, 500);
    expect([a.texture, b.texture]).toContain(c.texture);
    expect(made.tex).toBe(2);
    disposeGpuPool(gl);
  });

  test('a small region never takes a texture over twice its bucket', () => {
    const { gl } = fakeGl();
    const big = acquireTarget(gl, 1600, 1200);
    releaseTarget(gl, big);
    const strip = acquireTarget(gl, 300, 200);
    expect(strip.texture).not.toBe(big.texture);
    expect(strip.width * strip.height).toBe(POOL_GRID * 2 * POOL_GRID);
    disposeGpuPool(gl);
  });

  test('idle bytes stay under the cap; the oldest go first', () => {
    const { gl, live } = fakeGl();
    const ts = Array.from({ length: 12 }, () => acquireTarget(gl, 2048, 1024)); // 8 MiB each (RGBA8)
    for (const t of ts) releaseTarget(gl, t);
    expect(gpuPoolIdleBytes(gl)).toBeLessThanOrEqual(POOL_IDLE_BYTES);
    expect(live.tex.has(ts[0].texture as object)).toBe(false);
    expect(live.tex.has(ts[11].texture as object)).toBe(true);
    disposeGpuPool(gl);
    expect(live.tex.size).toBe(0);
  });

  test('after a lost context the pool forgets, and deletes nothing', () => {
    const { gl, live } = fakeGl();
    releaseTarget(gl, acquireTarget(gl, 256, 256));
    resetGpuPool(gl);
    expect(gpuPoolIdleBytes(gl)).toBe(0);
    expect(live.tex.size).toBe(1); // gone with the context; never deleted twice
  });
});

describe('gpu-pool: read buffers', () => {
  test('reused across reads of different sizes in one step', () => {
    const { gl, made } = fakeGl();
    const a = acquireBuffer(gl, 1097 * 137 * 4);
    releaseBuffer(gl, a);
    const b = acquireBuffer(gl, 1105 * 140 * 4);
    expect(b).toBe(a);
    expect(made.buf).toBe(1);
    disposeGpuPool(gl);
  });

  test('a buffer the pool did not make is deleted, not kept', () => {
    const { gl, live } = fakeGl();
    const foreign = gl.createBuffer()!;
    releaseBuffer(gl, foreign);
    expect(live.buf.has(foreign as object)).toBe(false);
    expect(gpuPoolIdleBytes(gl)).toBe(0);
  });
});

describe('gpu-profile', () => {
  const IPAD_CHROME = 'Mozilla/5.0 (iPad; CPU OS 26_5_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0.7827.137 Mobile/15E148 Safari/604.1';
  const IPAD_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15';
  const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36';

  test('iPad in Chrome and in Safari (which reports a Mac) count as Apple mobile', () => {
    expect(isAppleMobile(IPAD_CHROME, 'iPad', 5)).toBe(true);
    expect(isAppleMobile(IPAD_SAFARI, 'MacIntel', 5)).toBe(true);
  });

  test('a real Mac and Windows do not', () => {
    expect(isAppleMobile(IPAD_SAFARI, 'MacIntel', 0)).toBe(false);
    expect(isAppleMobile(WIN_CHROME, 'Win32', 10)).toBe(false);
  });

  test('canvas antialias: off on iPad, on elsewhere', () => {
    expect(wantsCanvasAntialias({ userAgent: IPAD_CHROME, platform: 'iPad', maxTouchPoints: 5 })).toBe(false);
    expect(wantsCanvasAntialias({ userAgent: WIN_CHROME, platform: 'Win32', maxTouchPoints: 0 })).toBe(true);
  });
});
