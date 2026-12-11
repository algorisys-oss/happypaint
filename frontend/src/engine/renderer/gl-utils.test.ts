import { describe, expect, test } from 'bun:test';
import { createFramebuffer, createTexture } from './gl-utils';

/** Just enough WebGL2 for createTexture/createFramebuffer, counting status checks. */
function fakeGl(status = 0x8cd5) {
  let checks = 0;
  const gl = {
    TEXTURE_2D: 0x0de1, FRAMEBUFFER: 0x8d40, COLOR_ATTACHMENT0: 0x8ce0, FRAMEBUFFER_COMPLETE: 0x8cd5,
    RGBA: 0x1908, RGBA8: 0x8058, UNSIGNED_BYTE: 0x1401, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812f,
    TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803,
    createTexture: () => ({}),
    bindTexture: () => {},
    texImage2D: () => {},
    texParameteri: () => {},
    createFramebuffer: () => ({}),
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    deleteFramebuffer: () => {},
    checkFramebufferStatus: () => {
      checks++;
      return status;
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, checks: () => checks };
}

describe('createFramebuffer completeness check', () => {
  test('checks once per format, whatever the size (stroke-end copies vary)', () => {
    const { gl, checks } = fakeGl();
    for (let i = 0; i < 5; i++) createFramebuffer(gl, createTexture(gl, 2048, 2048));
    expect(checks()).toBe(1);
    createFramebuffer(gl, createTexture(gl, 64, 64));
    createFramebuffer(gl, createTexture(gl, 317, 9));
    expect(checks()).toBe(1);
  });

  test('an empty texture is always checked (it can never be complete)', () => {
    const { gl, checks } = fakeGl();
    createFramebuffer(gl, createTexture(gl, 64, 64));
    createFramebuffer(gl, createTexture(gl, 0, 64));
    createFramebuffer(gl, createTexture(gl, 64, 0));
    expect(checks()).toBe(3);
  });

  test('a texture not made by createTexture is always checked', () => {
    const { gl, checks } = fakeGl();
    createFramebuffer(gl, createTexture(gl, 100, 100));
    createFramebuffer(gl, {} as WebGLTexture);
    createFramebuffer(gl, {} as WebGLTexture);
    expect(checks()).toBe(3);
  });

  test('an incomplete framebuffer still throws, and is not remembered as fine', () => {
    const { gl, checks } = fakeGl(0x8cd6);
    expect(() => createFramebuffer(gl, createTexture(gl, 10, 10))).toThrow();
    expect(() => createFramebuffer(gl, createTexture(gl, 10, 10))).toThrow();
    expect(checks()).toBe(2);
  });

  test('contexts do not share what they have seen', () => {
    const a = fakeGl();
    const b = fakeGl();
    createFramebuffer(a.gl, createTexture(a.gl, 32, 32));
    createFramebuffer(b.gl, createTexture(b.gl, 32, 32));
    expect(a.checks() + b.checks()).toBe(2);
  });
});
