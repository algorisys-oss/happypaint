import { describe, expect, test } from 'bun:test';
import { nextNumberedName } from './layer-names';

/** Default layer and group names (v0.271.2): the next number is one past the
 *  highest already in the drawing, so a reopened drawing never gets a second
 *  "Layer 2". Run with `bun run test`. */
describe('nextNumberedName', () => {
  test('an empty drawing starts at 1', () => {
    expect(nextNumberedName('Layer', [])).toBe('Layer 1');
  });
  test('one past the highest number in use', () => {
    expect(nextNumberedName('Layer', ['Layer 1', 'Layer 2', 'Layer 5'])).toBe('Layer 6');
  });
  test('a reopened drawing continues after its layers (the reported bug)', () => {
    const names = ['Layer 1', 'Layer 2', 'Layer 3'];
    expect(nextNumberedName('Layer', names)).toBe('Layer 4');
  });
  test('renamed layers and other prefixes do not count', () => {
    expect(nextNumberedName('Layer', ['Sketch', 'Layer 2 copy', 'Group 9', 'Layer 3'])).toBe('Layer 4');
    expect(nextNumberedName('Group', ['Layer 7', 'Group 2'])).toBe('Group 3');
  });
  test('huge or odd numbers in a file do not break it', () => {
    expect(nextNumberedName('Layer', ['Layer 99999999999999999999999'])).toBe('Layer 1');
    expect(nextNumberedName('Layer', ['Layer 007'])).toBe('Layer 8');
  });
});
