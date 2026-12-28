import { describe, expect, test } from 'bun:test';
import { initialPixelsReleased, releaseInitialPixels } from './initial-pixels';
import type { InitialNode } from './paint-engine';

const bitmap = (w: number, h: number) => {
  const b = { width: w, height: h, closed: false, close() { this.closed = true; } };
  return b as unknown as ImageBitmap & { closed: boolean };
};

const node = (over: Partial<InitialNode>): InitialNode => ({
  name: 'L', visible: true, opacity: 1, blendMode: 'normal', ...over,
});

describe('releaseInitialPixels', () => {
  test('drops pixel fields, keeps metadata, counts the bytes', () => {
    const bmp = bitmap(256, 256);
    const tilePrime = [{ key: 1 }] as unknown as InitialNode['tilePrime'];
    const layers: InitialNode[] = [
      node({ id: 'a', name: 'Ink', opacity: 0.5, floatTiles: [{ key: 0, pixels: new Uint16Array(256 * 256 * 4) }], tilePrime }),
      node({ id: 'g', name: 'Panel', children: [node({ id: 'b', bitmapTiles: [{ key: 0, bitmap: bmp }], heightField: new Float32Array(10) })] }),
    ];
    const bytes = releaseInitialPixels(layers);
    expect(bytes).toBe(256 * 256 * 8 + 256 * 256 * 4 + 40);
    expect(layers[0].floatTiles).toBeUndefined();
    expect(layers[0].name).toBe('Ink');
    expect(layers[0].opacity).toBe(0.5);
    expect(layers[0].tilePrime).toBe(tilePrime); // the save cache's encoded tiles stay
    expect(layers[1].children![0].bitmapTiles).toBeUndefined();
    expect(layers[1].children![0].heightField).toBeUndefined();
    expect(bmp.closed).toBe(true);
  });

  test('marks the list released; a second call does nothing', () => {
    const layers: InitialNode[] = [node({ floatTiles: [{ key: 0, pixels: new Uint16Array(16) }] })];
    expect(initialPixelsReleased(layers)).toBe(false);
    releaseInitialPixels(layers);
    expect(initialPixelsReleased(layers)).toBe(true);
    expect(releaseInitialPixels(layers)).toBe(0);
    expect(initialPixelsReleased([...layers])).toBe(false); // a fresh decode is a new list
    expect(initialPixelsReleased(undefined)).toBe(false);
  });
});
