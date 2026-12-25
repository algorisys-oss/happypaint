import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Source pins for v0.256.5 (the browser test docs/testing/wet-covers-relief-
// 2026-12-25 measures the behaviour): a wet stroke flattens relief only when
// its recorded params ask for it, so a recording made before replays as made.
const engine = readFileSync(new URL('./paint-engine.ts', import.meta.url), 'utf8');

describe('wet strokes cover relief (v0.256.5)', () => {
  test('gated on the recorded wet param, a field, and no impasto or blend of its own', () => {
    expect(engine).toMatch(/this\.smudgeState\.coversRelief =\s*!!wet\?\.coversRelief &&\s*this\.smudgeState\.impasto === 0 &&\s*this\.smudgeState\.blend === 0 &&\s*!!this\.heightRenderer\.get\(layer\.id\);/);
  });
  test('levels by the colour share each dab lays, at flatten 1', () => {
    expect(engine).toMatch(/strength \* \(1 - s\.mix\) \* deposit/);
    expect(engine).toMatch(/this\.heightRenderer\.smooth\(s\.layer\.id, coverDabs, 1\)/);
  });
  test('the beginSmudge record carries the wet params whole (so the gate replays)', () => {
    expect(engine).toMatch(/this\.record\('beginSmudge', \{ first, size, strength, color, symmetry, wet, impasto, dab \}\);/);
  });
});
