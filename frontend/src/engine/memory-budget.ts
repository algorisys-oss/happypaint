/**
 * memory-budget — how much GPU memory a drawing needs, and a rough idea of
 * how much this device can give it (review F15).
 *
 * Every layer, mask and impasto relief field is a texture the size of the
 * whole canvas, and the engine keeps a few more for strokes and compositing.
 * At 4096² a 16-bit layer is 128 MiB; at 16384² it is 2 GiB. Browsers do not
 * say how much graphics memory there is, so the budget is a guess from
 * `navigator.deviceMemory` (Chromium only; most devices share it with the
 * GPU) — good for a warning, not for a refusal. A real allocation failure is
 * caught separately (`GpuMemoryError`).
 */

import { HISTORY_MEMORY_BUDGET } from './history/history';
import type { ColorDepth } from './renderer/gl-utils';

export const MiB = 1024 * 1024;
export const GiB = 1024 * MiB;

/** Canvas-sized working textures the engine and compositor keep besides the
 *  layers: stroke, scratch, and the compositor's two composite targets. */
export const FIXED_CANVAS_TARGETS = 4;

/** Bytes per pixel of a colour texture at each depth. */
export function bytesPerPixel(depth: ColorDepth): number {
  return depth === '32-bit-float' ? 16 : depth === '16-bit-float' ? 8 : 4;
}

/** Bytes one canvas-sized colour texture takes. */
export function canvasTextureBytes(width: number, height: number, depth: ColorDepth): number {
  return width * height * bytesPerPixel(depth);
}

/**
 * The GPU memory this device can probably spare for one drawing. Uses half of
 * `deviceMemory` (GB; Chromium reports 0.25–8), else assumes a 4 GB device.
 * Deliberately rough: it only decides whether to warn.
 */
export function memoryBudgetBytes(deviceMemoryGb: number | undefined): number {
  const gb = typeof deviceMemoryGb === 'number' && deviceMemoryGb > 0 ? deviceMemoryGb : 4;
  return (gb * GiB) / 2;
}

/**
 * The memory the undo/redo stacks may keep on this device. Undo holds pixels
 * in ordinary RAM, and at the full 192 MB it was the largest single cost on a
 * 3 GB iPad (9th gen, 2026-12-18 profile). Safari reports no memory size, so
 * an iPad or iPhone without a reported size counts as small: 96 MB. A device
 * that reports under 4 GB also gets 96 MB, and 1 GB or less 64 MB. Everything
 * else keeps the full budget. Fewer old steps is the only effect — no drawing
 * changes.
 */
export function historyBudgetBytes(deviceMemoryGb: number | undefined, appleMobile: boolean): number {
  const known = typeof deviceMemoryGb === 'number' && deviceMemoryGb > 0;
  if (known && deviceMemoryGb <= 1) return 64 * MiB;
  if (known && deviceMemoryGb < 4) return 96 * MiB;
  if (!known && appleMobile) return 96 * MiB;
  return HISTORY_MEMORY_BUDGET;
}

/** How many layers fit beside the fixed targets (may be ≤ 0). */
export function layersThatFit(width: number, height: number, depth: ColorDepth, budget: number): number {
  const per = canvasTextureBytes(width, height, depth);
  return Math.floor(budget / per) - FIXED_CANVAS_TARGETS;
}

/** The fewest layers a device limit ever allows, however big the canvas. */
export const MIN_LAYER_LIMIT = 4;

/** What a layer limit needs to know about the device. */
export interface DeviceClass {
  /** `navigator.deviceMemory` (Chromium only; undefined in Safari). */
  memoryGb: number | undefined;
  /** iPhone or iPad (every browser there is WebKit). */
  appleMobile: boolean;
  /** A 13-inch iPad: the screen's long side is 1366 points or more. */
  largeScreen: boolean;
}

/**
 * How many layers a drawing of this size and depth may have on this device,
 * Procreate-style; null = no limit. iPad and iPhone report no memory size,
 * and they close a page that uses too much (a blank canvas, 2026-12-18), so
 * they get a fixed graphics budget: 1 GB, or 2 GB on a 13-inch iPad. A
 * device that reports under 4 GB gets half of it. Desktops and larger
 * devices keep only the warning: Chromium reports at most 8 GB, so a limit
 * there would cap big machines too. At A4 300 dpi a regular iPad allows 26
 * layers in 8-bit and 11 in 16-bit.
 */
export function deviceLayerLimit(width: number, height: number, depth: ColorDepth, device: DeviceClass): number | null {
  const known = typeof device.memoryGb === 'number' && device.memoryGb > 0;
  let budget: number;
  if (known && (device.memoryGb as number) < 4) budget = memoryBudgetBytes(device.memoryGb);
  else if (!known && device.appleMobile) budget = device.largeScreen ? 2 * GiB : GiB;
  else return null;
  return Math.max(MIN_LAYER_LIMIT, layersThatFit(width, height, depth, budget));
}

/** "128 MB", "1.5 GB" — for the dialogs and notices. */
export function formatBytes(bytes: number): string {
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(bytes >= 10 * GiB ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / MiB))} MB`;
}

export interface SizeAdvice {
  perLayer: number;
  /** Layers that fit the budget beside the fixed targets. */
  fit: number;
  /** 'ok' · 'tight' (fewer than 8 layers fit) · 'over' (not even 2). */
  level: 'ok' | 'tight' | 'over';
  text: string;
}

/** The one-line memory note shown where a canvas size is chosen. With a
 *  device `limit` (deviceLayerLimit) it names that limit instead. */
export function sizeAdvice(width: number, height: number, depth: ColorDepth, budget: number, limit: number | null = null): SizeAdvice {
  const perLayer = canvasTextureBytes(width, height, depth);
  const fit = layersThatFit(width, height, depth, budget);
  const level = fit < 2 ? 'over' : fit < 8 ? 'tight' : 'ok';
  const per = `About ${formatBytes(perLayer)} of graphics memory per layer`;
  if (limit !== null) {
    const small = limit <= MIN_LAYER_LIMIT;
    return {
      perLayer,
      fit: limit,
      level: small ? 'tight' : 'ok',
      text: `${per}; this device allows up to ${limit} layers at this size and depth.${small ? ' A smaller size or a lower bit depth allows more.' : ''}`,
    };
  }
  const text =
    level === 'over'
      ? `${per} — likely more than this device can hold. Try a smaller size or a lower bit depth.`
      : level === 'tight'
        ? `${per}; only about ${fit} layers are likely to fit on this device.`
        : `${per}; about ${fit > 99 ? '100+' : fit} layers fit on this device.`;
  return { perLayer, fit, level, text };
}

/**
 * A drawing's estimated graphics memory: `textures` canvas-sized colour
 * textures (layers + masks, without the fixed targets) at `width×height`.
 */
export function documentMemory(
  width: number,
  height: number,
  depth: ColorDepth,
  textures: number,
  budget: number,
): { bytes: number; over: boolean; text: string } {
  const bytes = (textures + FIXED_CANVAS_TARGETS) * canvasTextureBytes(width, height, depth);
  const over = bytes > budget;
  const text = over
    ? `About ${formatBytes(bytes)} of graphics memory — more than this device is likely to have (about ${formatBytes(budget)}).`
    : `About ${formatBytes(bytes)} of graphics memory.`;
  return { bytes, over, text };
}

/** A GPU allocation the driver refused (out of memory / incomplete target). */
export class GpuMemoryError extends Error {
  constructor(readonly what: string) {
    super(`Not enough graphics memory for ${what}`);
    this.name = 'GpuMemoryError';
  }
}

/**
 * After allocating a canvas-sized texture + framebuffer: throw GpuMemoryError
 * if the driver ran out of memory or the target is unusable. A lost context
 * is not reported here — the engine's context-loss path owns that.
 */
export function assertAllocated(gl: WebGL2RenderingContext, fbo: WebGLFramebuffer | null, what: string): void {
  if (gl.isContextLost()) return;
  const err = gl.getError();
  let complete = true;
  if (fbo) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  if (err === gl.OUT_OF_MEMORY || !complete) throw new GpuMemoryError(what);
}
