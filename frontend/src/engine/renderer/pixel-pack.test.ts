import { describe, expect, test } from 'bun:test';
import { CALM_FENCE_MS, waitForCalmGpu } from './pixel-pack';

/**
 * A fake WebGL2 whose fences pass `lagMs` after they are placed, so the GPU
 * looks busy (lag over CALM_FENCE_MS) or calm (lag under it).
 */
function fakeGl(lagFor: (fenceIndex: number) => number) {
  let placed = 0;
  let deleted = 0;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    ALREADY_SIGNALED: 0x911a,
    CONDITION_SATISFIED: 0x911c,
    TIMEOUT_EXPIRED: 0x911b,
    fenceSync: () => ({ at: performance.now(), lag: lagFor(placed++) }),
    flush: () => {},
    clientWaitSync: (f: { at: number; lag: number }) => (performance.now() - f.at >= f.lag ? 0x911a : 0x911b),
    deleteSync: () => {
      deleted++;
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, placed: () => placed, deleted: () => deleted };
}

const never = () => false;

describe('waitForCalmGpu', () => {
  test('calm at once when the first fence passes quickly', async () => {
    const f = fakeGl(() => 0);
    expect(await waitForCalmGpu(f.gl, { busy: never, gone: never, maxMs: 500 })).toBe(true);
    expect(f.placed()).toBe(1);
    expect(f.deleted()).toBe(1);
  });

  test('keeps trying while fences pass slowly, then reports calm', async () => {
    const f = fakeGl((i) => (i < 2 ? CALM_FENCE_MS * 3 : 0));
    expect(await waitForCalmGpu(f.gl, { busy: never, gone: never, maxMs: 2000 })).toBe(true);
    expect(f.placed()).toBe(3);
    expect(f.deleted()).toBe(3);
  });

  test('gives up after maxMs when the GPU never rests', async () => {
    const f = fakeGl(() => CALM_FENCE_MS * 4);
    const t0 = performance.now();
    expect(await waitForCalmGpu(f.gl, { busy: never, gone: never, maxMs: 150 })).toBe(false);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(150);
    expect(performance.now() - t0).toBeLessThan(400);
  });

  test('places no fence while busy (a stroke in progress), and waits for it to end', async () => {
    const f = fakeGl(() => 0);
    let busy = true;
    setTimeout(() => (busy = false), 60);
    const t0 = performance.now();
    expect(await waitForCalmGpu(f.gl, { busy: () => busy, gone: never, maxMs: 1000 })).toBe(true);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(55);
    expect(f.placed()).toBe(1);
  });

  test('time spent waiting out a stroke does not use up maxMs', async () => {
    const f = fakeGl(() => 0);
    let busy = true;
    setTimeout(() => (busy = false), 200);
    // maxMs is shorter than the stroke: giving up mid-stroke would force the
    // caller's round trip while the pen is still down.
    expect(await waitForCalmGpu(f.gl, { busy: () => busy, gone: never, maxMs: 80 })).toBe(true);
  });

  test('never calm while busy, even if the fence passed', async () => {
    let calls = 0;
    const f = fakeGl(() => 0);
    // busy flips on right after the fence is placed: the answer must be no.
    const busy = () => {
      calls++;
      return calls % 2 === 0;
    };
    const r = await waitForCalmGpu(f.gl, { busy, gone: never, maxMs: 120 });
    expect(r).toBe(false);
  });

  test('stops when the context is gone', async () => {
    const f = fakeGl(() => 10_000);
    let gone = false;
    setTimeout(() => (gone = true), 30);
    const t0 = performance.now();
    expect(await waitForCalmGpu(f.gl, { busy: never, gone: () => gone, maxMs: 5000 })).toBe(false);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
