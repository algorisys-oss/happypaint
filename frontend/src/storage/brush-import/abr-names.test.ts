import { describe, expect, it } from 'bun:test';
import { zstringText } from './abr';

describe('Photoshop preset names', () => {
  it('keeps the text after "=" of a localisation key', () => {
    expect(zstringText('$$$/Presets/Patterns/Bubbles=Bubbles')).toBe('Bubbles');
    expect(zstringText('$$$/Presets/Patterns/Pattern12=Canvas Weave 2')).toBe('Canvas Weave 2');
  });
  it('falls back to the last part of a key that has no text', () => {
    expect(zstringText('$$$/Presets/Patterns/Gauze')).toBe('Gauze');
    expect(zstringText('$$$/Presets/Patterns/Gauze=')).toBe('$$$/Presets/Patterns/Gauze=');
  });
  it('leaves an ordinary name alone, "=" and "/" included', () => {
    expect(zstringText("Kyle's Pencil Hard")).toBe("Kyle's Pencil Hard");
    expect(zstringText('tile01medium022')).toBe('tile01medium022');
    expect(zstringText('50/50 = mix')).toBe('50/50 = mix');
  });
});
