import { beforeEach, describe, expect, test } from 'bun:test';
import { glStep, glTrail, resetGlTrail, traceGl } from './gl-trail';

beforeEach(resetGlTrail);

describe('glTrail (v0.253.2)', () => {
  test('lists steps oldest first with their age', () => {
    glStep('stroke impasto-daub rgba relief 46px', 1000);
    glStep('stroke-end', 2500);
    expect(glTrail(3000)).toBe('stroke impasto-daub rgba relief 46px -2.0s › stroke-end -0.5s');
  });

  test('interleaved repeats merge into counts, so a stroke stays short', () => {
    glStep('stroke round 20px', 0);
    for (let i = 1; i <= 200; i++) {
      glStep('stroke-move', i);
      glStep('relief-stamp', i);
      glStep('frame', i);
    }
    expect(glTrail(200)).toBe('stroke round 20px -0.2s › stroke-move ×200 0.0s › relief-stamp ×200 0.0s › frame ×200 0.0s');
  });

  test('keeps only the newest steps', () => {
    for (let i = 0; i < 40; i++) glStep(`s${i}`, i);
    const t = glTrail(40, 100).split(' › ');
    expect(t.length).toBe(16);
    expect(t[t.length - 1]).toStartWith('s39');
  });

  test('a prototype patch made after traceGl still sees every call', () => {
    class Fake {
      readPixels(): string { return 'base'; }
      texImage2D(): string { return 'base'; }
      texStorage2D(): string { return 'base'; }
    }
    const gl = new Fake() as unknown as WebGL2RenderingContext;
    traceGl(gl);
    let counted = 0;
    const base = Fake.prototype.readPixels;
    Fake.prototype.readPixels = function (this: Fake) { counted++; return base.call(this); };
    gl.readPixels(0, 0, 512, 512, 0x1908, 0x1401, null);
    expect(counted).toBe(1);
    expect(glTrail()).toContain('read 512×512 u8');
  });

  test('traceGl notes big allocations and read-backs, not small ones', () => {
    const calls: string[] = [];
    const gl = {
      texImage2D: (...a: unknown[]) => calls.push(`tex${a.length}`),
      texStorage2D: () => calls.push('store'),
      readPixels: () => calls.push('read'),
    } as unknown as WebGL2RenderingContext;
    traceGl(gl);
    gl.texImage2D(0x0de1, 0, 0x881a, 1600, 1200, 0, 0x1908, 0x140b, null);
    gl.texImage2D(0x0de1, 0, 0x8058, 16, 16, 0, 0x1908, 0x1401, null);
    gl.texStorage2D(0x0de1, 1, 0x8058, 1024, 1024);
    gl.readPixels(0, 0, 512, 512, 0x1908, 0x1406, new Float32Array(4));
    expect(calls).toEqual(['tex9', 'tex9', 'store', 'read']); // the real calls still run
    expect(glTrail(performance.now()).replace(/ -?\d+\.\ds/g, '')).toBe('tex 1600×1200 RGBA16F › tex 1024×1024 RGBA8 › read 512×512 f32');
  });
});
