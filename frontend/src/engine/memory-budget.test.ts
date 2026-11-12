import { describe, expect, test } from 'bun:test';
import { assertAllocated, bytesPerPixel, canvasTextureBytes, formatBytes, GiB, GpuMemoryError, layersThatFit, memoryBudgetBytes, MiB, sizeAdvice } from './memory-budget';

describe('memory budget (review F15)', () => {
  test('a 4096² 16-bit layer is 128 MiB; 16384² is 2 GiB', () => {
    expect(canvasTextureBytes(4096, 4096, '16-bit-float')).toBe(128 * MiB);
    expect(canvasTextureBytes(16384, 16384, '16-bit-float')).toBe(2 * GiB);
    expect([bytesPerPixel('8-bit'), bytesPerPixel('16-bit-float'), bytesPerPixel('32-bit-float')]).toEqual([4, 8, 16]);
  });

  test('budget: half the reported device memory, 4 GB assumed when unknown', () => {
    expect(memoryBudgetBytes(8)).toBe(4 * GiB);
    expect(memoryBudgetBytes(undefined)).toBe(2 * GiB);
    expect(memoryBudgetBytes(0)).toBe(2 * GiB);
  });

  test('layers that fit leave room for the fixed working textures', () => {
    // 2 GiB / 128 MiB = 16 textures, 4 of them the engine's own.
    expect(layersThatFit(4096, 4096, '16-bit-float', 2 * GiB)).toBe(12);
  });

  test('advice: ok, tight, over', () => {
    expect(sizeAdvice(2048, 2048, '16-bit-float', 2 * GiB).level).toBe('ok');
    expect(sizeAdvice(4096, 4096, '32-bit-float', 2 * GiB)).toMatchObject({ level: 'tight', fit: 4 });
    const over = sizeAdvice(16384, 16384, '16-bit-float', 2 * GiB);
    expect(over.level).toBe('over');
    expect(over.text).toContain('2.0 GB');
  });

  test('formats sizes for people', () => {
    expect(formatBytes(128 * MiB)).toBe('128 MB');
    expect(formatBytes(1.5 * GiB)).toBe('1.5 GB');
    expect(formatBytes(12 * GiB)).toBe('12 GB');
  });

  test('an out-of-memory allocation throws GpuMemoryError; a good one does not', () => {
    const gl = (err: number, status: number) =>
      ({
        OUT_OF_MEMORY: 0x505, FRAMEBUFFER: 0x8d40, FRAMEBUFFER_COMPLETE: 0x8cd5,
        isContextLost: () => false, getError: () => err, bindFramebuffer: () => {}, checkFramebufferStatus: () => status,
      }) as unknown as WebGL2RenderingContext;
    expect(() => assertAllocated(gl(0, 0x8cd5), {} as WebGLFramebuffer, 'a layer')).not.toThrow();
    expect(() => assertAllocated(gl(0x505, 0x8cd5), {} as WebGLFramebuffer, 'a layer')).toThrow(GpuMemoryError);
    expect(() => assertAllocated(gl(0, 0x8cd6), {} as WebGLFramebuffer, 'a layer')).toThrow('Not enough graphics memory for a layer');
  });
});
