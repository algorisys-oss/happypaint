import { beforeEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createGl, glContextStats, glContextSummary, glOf, liveGl, releaseGl, releasedOnPurpose, resetGlContextsForTest, whenEditorReleased } from './gl-contexts';

/** A canvas whose context counts loseContext calls. */
function fakeCanvas() {
  let lost = 0;
  const gl = { getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext: () => { lost++; } } : null) };
  return {
    canvas: { getContext: () => gl },
    gl: gl as unknown as WebGL2RenderingContext,
    lost: () => lost,
  };
}

describe('gl-contexts registry (v0.252.7)', () => {
  beforeEach(() => resetGlContextsForTest());

  test('a created context is live under its owner; release frees it once', () => {
    const f = fakeCanvas();
    const gl = createGl(f.canvas, 'brush-preview');
    expect(gl).toBe(f.gl);
    expect(glContextStats().live['brush-preview']).toBe(1);
    releaseGl(gl);
    releaseGl(gl); // twice is safe
    expect(f.lost()).toBe(1);
    const s = glContextStats();
    expect(s.live['brush-preview']).toBe(0);
    expect(s.created['brush-preview']).toBe(1);
    expect(s.released['brush-preview']).toBe(1);
    expect(s.liveTotal).toBe(0);
  });

  test('a release by the app is known as one (v0.253.3), a real loss is not', () => {
    const f = fakeCanvas();
    const gl = createGl(f.canvas, 'editor');
    expect(glOf(f.canvas)).toBe(gl);
    expect(releasedOnPurpose(f.canvas)).toBe(false);
    releaseGl(gl);
    expect(releasedOnPurpose(f.canvas)).toBe(true);
    expect(glOf(f.canvas)).toBe(gl);
    expect(releasedOnPurpose({})).toBe(false);
  });

  test('asking again for the same canvas does not count twice', () => {
    const f = fakeCanvas();
    createGl(f.canvas, 'editor');
    createGl(f.canvas, 'editor');
    expect(glContextStats().created.editor).toBe(1);
    expect(liveGl('editor')).toBe(f.gl);
  });

  test('no WebGL2: null, nothing counted', () => {
    expect(createGl({ getContext: () => null }, 'probe')).toBeNull();
    expect(glContextStats().liveTotal).toBe(0);
    releaseGl(null);
  });

  test('the summary names live owners and totals', () => {
    const a = fakeCanvas(), b = fakeCanvas();
    createGl(a.canvas, 'editor');
    releaseGl(createGl(b.canvas, 'probe'));
    expect(glContextSummary()).toBe('editor 1 (2 made, 1 released)');
  });
});

describe('no depth or stencil buffer (v0.252.10)', () => {
  beforeEach(() => resetGlContextsForTest());

  function attrsOf(call: (c: { getContext: (k: string, a?: WebGLContextAttributes) => null }) => void) {
    let seen: WebGLContextAttributes | undefined;
    call({ getContext: (_k, a) => { seen = a; return null; } });
    return seen;
  }

  test('a context asks for no depth and no stencil by default', () => {
    const a = attrsOf((c) => createGl(c, 'editor'));
    expect(a?.depth).toBe(false);
    expect(a?.stencil).toBe(false);
  });

  test('the caller\'s attributes are kept beside the defaults', () => {
    const a = attrsOf((c) => createGl(c, 'editor', { alpha: false, antialias: true }));
    expect(a).toEqual({ depth: false, stencil: false, alpha: false, antialias: true });
  });

  test('a caller that asks for depth still gets it', () => {
    expect(attrsOf((c) => createGl(c, 'probe', { depth: true }))?.depth).toBe(true);
  });

  test('nothing in the engine uses a depth or stencil buffer', () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(dir)) {
        const f = join(dir, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (/\.(ts|tsx)$/.test(n) && !/\.test\./.test(n)) {
          if (/DEPTH_(TEST|BUFFER_BIT|COMPONENT|ATTACHMENT)|STENCIL_(TEST|BUFFER_BIT|ATTACHMENT|INDEX)|depthFunc|stencilFunc/.test(readFileSync(f, 'utf8'))) hits.push(f);
        }
      }
    };
    walk(join(import.meta.dir, '..', '..'));
    expect(hits).toEqual([]);
  });
});

describe('every WebGL2 context goes through gl-contexts', () => {
  test("no other source file calls getContext('webgl2') itself", () => {
    const root = join(import.meta.dir, '..', '..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.endsWith('gl-contexts.ts')) {
          if (/getContext\(\s*['"]webgl2?['"]/.test(readFileSync(p, 'utf8'))) offenders.push(p.slice(root.length + 1));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});

describe('the next drawing waits for the last one (v0.267.0)', () => {
  beforeEach(() => resetGlContextsForTest());

  test('no drawing open: resolves at once', async () => {
    let done = false;
    await whenEditorReleased(5000).then(() => (done = true));
    expect(done).toBe(true);
  });

  test('resolves when the drawing gives its context back, not before', async () => {
    const f = fakeCanvas();
    const gl = createGl(f.canvas, 'editor');
    let done = false;
    const p = whenEditorReleased(5000).then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    releaseGl(createGl(fakeCanvas().canvas, 'brush-preview')); // another owner: still waiting
    await Promise.resolve();
    expect(done).toBe(false);
    releaseGl(gl);
    await p;
    expect(done).toBe(true);
  });

  test('gives up after the time limit, so a stuck save cannot block forever', async () => {
    createGl(fakeCanvas().canvas, 'editor');
    const t0 = performance.now();
    await whenEditorReleased(30);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(25);
  });
});
