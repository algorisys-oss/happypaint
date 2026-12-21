import { beforeEach, describe, expect, test } from 'bun:test';
import { clearHealthLog, describeGl, healthLog, logHealth, lossDetail, withEvent, type HealthEntry } from './diagnostics';

/**
 * The health log (v0.241.13): kept across reloads, capped, trimmed, and
 * tolerant of a corrupt store. (buildReport needs a DOM; the browser test
 * covers it.)
 */
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

describe('health log', () => {
  beforeEach(() => clearHealthLog());

  test('records kind, detail and version, oldest first', () => {
    logHealth('gl-context-lost');
    logHealth('save-failed', 'autosave: QuotaExceededError');
    const log = healthLog();
    expect(log.map((e) => e.kind)).toEqual(['gl-context-lost', 'save-failed']);
    expect(log[1].detail).toBe('autosave: QuotaExceededError');
    expect(typeof log[0].v).toBe('string');
  });

  test('keeps the last 40 and trims long details', () => {
    for (let i = 0; i < 50; i++) logHealth('error', `${i} ${'x'.repeat(500)}`);
    const log = healthLog();
    expect(log.length).toBe(40);
    expect(log[0].detail!.startsWith('10 ')).toBe(true);
    expect(log[0].detail!.length).toBe(300);
  });

  test('a corrupt store reads as empty and is replaced', () => {
    localStorage.setItem('happypaint:health', '{not json');
    expect(healthLog()).toEqual([]);
    logHealth('error', 'after');
    expect(healthLog().length).toBe(1);
  });
});

describe('graphics lines (v0.252.7)', () => {
  const fake = (lost: boolean) => ({
    isContextLost: () => lost,
    getExtension: (n: string) => (n === 'EXT_color_buffer_float' ? {} : null),
    getParameter: (p: unknown) => (p === 'MAX' ? 16384 : 'Apple GPU'),
    MAX_TEXTURE_SIZE: 'MAX',
    MAX_RENDERBUFFER_SIZE: 'MAX',
    RENDERER: 'R',
    VENDOR: 'V',
  }) as unknown as WebGL2RenderingContext;

  test('a lost context reports its capabilities as unknown, not "no"', () => {
    const lines = describeGl(fake(true), "drawing's context");
    expect(lines[0]).toBe("WebGL2: LOST (drawing's context)");
    expect(lines.join('\n')).toContain('unknown');
    expect(lines.join('\n')).not.toContain('Float colour targets: no');
  });

  test('a live context reports its GPU and limits, and names its source', () => {
    const lines = describeGl(fake(false), 'probe context made for this report; no drawing open');
    expect(lines[0]).toContain('ok (probe context');
    expect(lines).toContain('Max texture: 16384 · renderbuffer: 16384');
    expect(lines).toContain('Float colour targets: yes');
  });
});

/** v0.252.14: a context loss is logged with what was going on. */
describe('lossDetail', () => {
  test('names size, depth, layers, GPU memory, tool, time open, visibility and contexts', () => {
    expect(
      lossDetail({ width: 2732, height: 2048, depth: '16-bit-float', layers: 12, gpuBytes: 512 * 1048576, tool: 'brush', openFor: 94.4, hidden: true, contexts: 'editor 1' }),
    ).toBe('2732×2048 16-bit-float · 12 layers · ~512 MB GPU · tool brush · open 94 s · page hidden · contexts: editor 1');
  });
  test('leaves out what it does not know', () => {
    expect(lossDetail({})).toBe('');
    expect(lossDetail({ hidden: false, layers: 0 })).toBe('0 layers · page visible');
  });
  test('fits in a health-log entry (300 chars)', () => {
    expect(lossDetail({ width: 99999, height: 99999, depth: '32-bit-float', layers: 999, gpuBytes: 1e12, tool: 'liquify', openFor: 1e6, hidden: false, contexts: 'editor 1 · brush-thumbnails 1 · probe 1 (40 made, 37 released)' }).length).toBeLessThan(300);
  });
});

/** v0.253.1: twenty failed retries must not push the first loss out. */
describe('loss steps (v0.253.2)', () => {
  test('the trail ends the line', () => {
    expect(lossDetail({ layers: 3, trail: 'stroke round 20px -1.0s › frame ×3 0.0s' })).toBe('3 layers · steps: stroke round 20px -1.0s › frame ×3 0.0s');
  });
  test('two losses that differ only in their steps merge', () => {
    const a: HealthEntry = { t: '1', kind: 'gl-context-lost', v: 'x', detail: '0 layers · steps: frame 0.0s' };
    const b: HealthEntry = { t: '2', kind: 'gl-context-lost', v: 'x', detail: '0 layers · steps: thumbnail -1.0s' };
    const out = withEvent([a], b);
    expect(out.length).toBe(1);
    expect(out[0].n).toBe(2);
  });
  test('a loss line keeps a long trail', () => {
    logHealth('gl-context-lost', `3 layers · steps: ${'x'.repeat(900)}`);
    expect(healthLog().at(-1)!.detail!.length).toBeGreaterThan(900);
  });
});

describe('withEvent', () => {
  const ev = (i: number, kind: HealthEntry['kind'], detail = 'x', first = false): HealthEntry => ({ t: `t${i}`, kind, v: '1', detail, ...(first ? { first: true } : {}) });
  test('a repeat of a recent entry bumps its count (alternating kinds too)', () => {
    let log: HealthEntry[] = [];
    for (let i = 0; i < 20; i++) {
      log = withEvent(log, ev(2 * i, 'graphics-unavailable', 'GraphicsLostError'));
      log = withEvent(log, ev(2 * i + 1, 'gl-context-lost', `1600×1200 · open 0 s · contexts: a 1 (${i + 3} made, ${i + 2} released)`));
    }
    expect(log.length).toBe(2);
    expect(log[0].n).toBe(20);
    expect(log[1].n).toBe(20);
    expect(log[1].last).toBe('t39');
  });
  test('a different detail is a new line', () => {
    const log = withEvent([ev(0, 'gl-context-lost', '1600×1200')], ev(1, 'gl-context-lost', '4000×3000'));
    expect(log.length).toBe(2);
  });
  test('trimming keeps the pinned first loss', () => {
    let log: HealthEntry[] = [ev(0, 'gl-context-lost', 'the cause', true)];
    for (let i = 1; i <= 60; i++) log = withEvent(log, ev(i, 'save-failed', `distinct ${i}`), 40);
    expect(log.length).toBe(40);
    expect(log[0].detail).toBe('the cause');
    expect(log[log.length - 1].detail).toBe('distinct 60');
  });
  test('the first loss is never merged into', () => {
    const log = withEvent([ev(0, 'gl-context-lost', 'a', true)], ev(1, 'gl-context-lost', 'a'));
    expect(log.length).toBe(2);
    expect(log[0].n).toBeUndefined();
  });
});
