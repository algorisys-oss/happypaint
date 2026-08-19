import { beforeEach, describe, expect, test } from 'bun:test';
import { glDrawErrors, recordGlDrawError, resetGlDrawErrors } from './gl-debug';

/**
 * The guard's job is to make a refused draw impossible to miss, exactly once.
 * The reporting rules are what these tests pin: decode the code, name the pass,
 * and collapse a per-frame failure into one console line plus a count — a
 * feedback loop repeats every stroke, so a chatty guard is one nobody keeps on.
 *
 * `recordGlDrawError` is deliberately GL-free so this runs headless.
 *
 * Run with `bun run test` (from `frontend/`) — the plain `bun test` misses the
 * `--conditions browser` flag the rest of the suite needs.
 */

const INVALID_OPERATION = 0x0502;
const OUT_OF_MEMORY = 0x0505;

/** A stack shaped like the real one, complete with Vite's ?t= cache-buster. */
const stackFor = (fn: string) =>
  [
    'Error',
    '    at patched (http://localhost:5173/src/engine/renderer/gl-debug.ts:120:20)',
    `    at Compositor.${fn} (http://localhost:5173/src/engine/compositor.ts?t=1787163024133:1709:8)`,
    '    at flatten (http://localhost:5173/src/engine/paint-engine.ts?t=1787163024133:302:43)',
  ].join('\n');

describe('recordGlDrawError', () => {
  beforeEach(() => resetGlDrawErrors());

  test('decodes the code and names the pass that was refused', () => {
    const entry = recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('drawQuad'));
    expect(entry).not.toBeNull();
    expect(entry!.error).toBe('INVALID_OPERATION');
    expect(entry!.method).toBe('drawArrays');
    expect(entry!.site).toContain('Compositor.drawQuad');
    expect(entry!.site).toContain('flatten');
  });

  test('the site drops this module’s frames and Vite’s cache-buster', () => {
    const { site } = recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('drawQuad'))!;
    // Its own wrapper frame would name gl-debug.ts as the culprit on every error.
    expect(site).not.toContain('gl-debug');
    // A ?t= that changes each reload would split one site into many entries.
    expect(site).not.toContain('?t=');
    expect(site).not.toContain('http://');
    expect(site).toContain('engine/compositor.ts:1709');
  });

  test('a repeat is counted, not re-reported — one line per site, not per frame', () => {
    const stack = stackFor('drawQuad');
    expect(recordGlDrawError(INVALID_OPERATION, 'drawArrays', stack)).not.toBeNull();
    for (let i = 0; i < 60; i++) {
      expect(recordGlDrawError(INVALID_OPERATION, 'drawArrays', stack)).toBeNull();
    }
    const all = glDrawErrors();
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(61);
  });

  test('a different site, method, or code is its own entry', () => {
    recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('drawQuad'));
    recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('drawTextureDistorted'));
    recordGlDrawError(INVALID_OPERATION, 'drawArraysInstanced', stackFor('drawQuad'));
    recordGlDrawError(OUT_OF_MEMORY, 'drawArrays', stackFor('drawQuad'));
    expect(glDrawErrors()).toHaveLength(4);
  });

  test('an unknown code still reports, as hex rather than silence', () => {
    expect(recordGlDrawError(0x1234, 'drawArrays', stackFor('drawQuad'))!.error).toBe('0x1234');
  });

  test('a missing stack does not throw — a report with no site beats no report', () => {
    const entry = recordGlDrawError(INVALID_OPERATION, 'drawArrays', undefined);
    expect(entry).not.toBeNull();
    expect(entry!.site).toBe('(no stack)');
  });

  test('errors are ranked most-refused first', () => {
    recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('quiet'));
    const loud = stackFor('loud');
    for (let i = 0; i < 5; i++) recordGlDrawError(INVALID_OPERATION, 'drawArrays', loud);
    const all = glDrawErrors();
    expect(all[0].site).toContain('loud');
    expect(all[0].count).toBe(5);
  });

  test('reset clears the record so one interaction can be asserted alone', () => {
    recordGlDrawError(INVALID_OPERATION, 'drawArrays', stackFor('drawQuad'));
    expect(glDrawErrors()).toHaveLength(1);
    resetGlDrawErrors();
    expect(glDrawErrors()).toHaveLength(0);
  });
});
