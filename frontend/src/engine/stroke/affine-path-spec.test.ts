import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `affinePathSpec` builds the moved shape field by field, so a new
 * `PathSpec` field is silently lost on every move, resize and turn until it
 * is added there. That shipped twice (shape opacity and blend, v0.260.1; the
 * blend step mark, v0.263.1). This reads the source and fails when a field
 * of `PathSpec` is not handled by `affinePathSpec`.
 */
describe('affinePathSpec handles every PathSpec field', () => {
  const src = readFileSync(join(import.meta.dir, 'bezier-path.ts'), 'utf8');
  const iface = /export interface PathSpec \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? '';
  const fields = [...iface.matchAll(/^ {2}([a-zA-Z]+)\??:/gm)].map((m) => m[1]);
  const body = /export function affinePathSpec\([\s\S]*?\n\}/.exec(src)?.[0] ?? '';

  test('the interface and the function are found', () => {
    expect(fields.length).toBeGreaterThan(10);
    expect(body.length).toBeGreaterThan(100);
  });

  test.each(fields)('%s', (f) => {
    expect(body.includes(`spec.${f}`)).toBe(true);
  });
});
