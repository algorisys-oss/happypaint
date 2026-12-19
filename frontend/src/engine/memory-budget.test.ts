import { describe, expect, test } from 'bun:test';
import { HISTORY_MEMORY_BUDGET } from './history/history';
import { assertAllocated, bytesPerPixel, canvasTextureBytes, formatBytes, GiB, GpuMemoryError, deviceLayerLimit, historyBudgetBytes, layersThatFit, MIN_LAYER_LIMIT, memoryBudgetBytes, MiB, sizeAdvice } from './memory-budget';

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

describe('undo memory budget per device (iPad 9th gen, 2026-12-19)', () => {
  test('a desktop that reports 4 GB or more keeps the full budget', () => {
    expect(HISTORY_MEMORY_BUDGET).toBe(192 * MiB);
    expect(historyBudgetBytes(8, false)).toBe(HISTORY_MEMORY_BUDGET);
    expect(historyBudgetBytes(4, false)).toBe(HISTORY_MEMORY_BUDGET);
  });

  test('a browser that reports no memory keeps the full budget off iOS', () => {
    expect(historyBudgetBytes(undefined, false)).toBe(HISTORY_MEMORY_BUDGET);
  });

  test('iPad and iPhone Safari report no memory: they get the small budget', () => {
    expect(historyBudgetBytes(undefined, true)).toBe(96 * MiB);
  });

  test('a device that reports under 4 GB gets the small budget, 1 GB or less even smaller', () => {
    expect(historyBudgetBytes(2, false)).toBe(96 * MiB);
    expect(historyBudgetBytes(1, false)).toBe(64 * MiB);
    expect(historyBudgetBytes(0.5, true)).toBe(64 * MiB);
  });

  test('a reported 4 GB+ wins over the iOS guess', () => {
    expect(historyBudgetBytes(8, true)).toBe(HISTORY_MEMORY_BUDGET);
  });
});

describe('layer limit per device (Procreate-style, 2026-12-19)', () => {
  const A4 = [2480, 3508] as const;
  const ipad = { memoryGb: undefined, appleMobile: true, largeScreen: false };
  const ipad13 = { memoryGb: undefined, appleMobile: true, largeScreen: true };
  test('a regular iPad: 1 GB of graphics memory', () => {
    expect(deviceLayerLimit(...A4, '8-bit', ipad)).toBe(26);
    expect(deviceLayerLimit(...A4, '16-bit-float', ipad)).toBe(11);
  });
  test('a 13-inch iPad: 2 GB', () => {
    expect(deviceLayerLimit(...A4, '8-bit', ipad13)).toBe(57);
    expect(deviceLayerLimit(...A4, '16-bit-float', ipad13)).toBe(26);
  });
  test('never below the floor, even on a huge canvas', () => {
    expect(deviceLayerLimit(16384, 16384, '32-bit-float', ipad)).toBe(MIN_LAYER_LIMIT);
  });
  test('a device that reports under 4 GB is limited by half its memory', () => {
    const small = { memoryGb: 2, appleMobile: false, largeScreen: false };
    expect(deviceLayerLimit(...A4, '8-bit', small)).toBe(Math.floor(GiB / canvasTextureBytes(...A4, '8-bit')) - 4);
  });
  test('desktops and 4 GB+ devices have no limit', () => {
    expect(deviceLayerLimit(...A4, '16-bit-float', { memoryGb: 8, appleMobile: false, largeScreen: true })).toBeNull();
    expect(deviceLayerLimit(...A4, '16-bit-float', { memoryGb: 4, appleMobile: false, largeScreen: false })).toBeNull();
    expect(deviceLayerLimit(...A4, '16-bit-float', { memoryGb: undefined, appleMobile: false, largeScreen: false })).toBeNull();
  });
  test('the New drawing note names the limit when there is one', () => {
    expect(sizeAdvice(...A4, '16-bit-float', GiB, 11).text).toContain('up to 11 layers');
    expect(sizeAdvice(...A4, '16-bit-float', GiB).text).not.toContain('up to');
  });
});
