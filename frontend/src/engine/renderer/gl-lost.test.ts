import { describe, expect, test } from 'bun:test';
import { createProgram, createShader, GraphicsLostError, isGraphicsLost } from './gl-utils';

/**
 * A lost WebGL context (v0.241.11): iPadOS resets graphics under memory
 * pressure and every create call returns null. Pinned: a null shader or
 * program on a lost context throws GraphicsLostError (which the error screen
 * explains), a null on a live context keeps the old message, and
 * isGraphicsLost recognises both the class and the old messages.
 */
const fakeGl = (lost: boolean) =>
  ({
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    createShader: () => null,
    createProgram: () => null,
    isContextLost: () => lost,
  }) as unknown as WebGL2RenderingContext;

describe('lost graphics', () => {
  test('a lost context throws GraphicsLostError', () => {
    expect(() => createShader(fakeGl(true), 1, '')).toThrow(GraphicsLostError);
    expect(() => createProgram(fakeGl(true), '', '')).toThrow(GraphicsLostError);
  });

  test('a live context keeps the plain error', () => {
    let err: unknown;
    try {
      createShader(fakeGl(false), 1, '');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(GraphicsLostError);
    expect((err as Error).message).toBe('gl.createShader returned null');
  });

  test('isGraphicsLost: the class, and the messages older builds threw', () => {
    expect(isGraphicsLost(new GraphicsLostError('x'))).toBe(true);
    expect(isGraphicsLost(new Error('gl.createShader returned null'))).toBe(true);
    expect(isGraphicsLost(new Error('Shader compile failed: syntax'))).toBe(false);
    expect(isGraphicsLost('nope')).toBe(false);
  });
});
