import { describe, expect, test } from 'bun:test';
import { familyNames } from './font-source';

describe('familyNames', () => {
  test('a CSS stack, quoted or not, in order', () => {
    expect(familyNames('Georgia, "Times New Roman", serif')).toEqual(['Georgia', 'Times New Roman', 'serif']);
    expect(familyNames("'Dancing Script', cursive")).toEqual(['Dancing Script', 'cursive']);
    expect(familyNames('"Lobster Two"')).toEqual(['Lobster Two']);
    expect(familyNames('system-ui, sans-serif')).toEqual(['system-ui', 'sans-serif']);
  });
});
