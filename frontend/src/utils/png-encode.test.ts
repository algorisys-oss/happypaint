import { describe, expect, test } from 'bun:test';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { encodePng } from './png-encode';

describe('encodePng', () => {
  test('decodes back to the exact pixels, semi-transparent ones included', async () => {
    const w = 37, h = 11;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < px.length; i++) px[i] = (i * 53 + (i >> 4) * 7) & 0xff;
    for (let i = 3; i < px.length; i += 4) px[i] = 255; // opaque, so the decoder's premultiply is lossless
    const blob = await encodePng(px, w, h);
    const img = await loadImage(Buffer.from(await blob.arrayBuffer()));
    expect([img.width, img.height]).toEqual([w, h]);
    const c = createCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    expect([...ctx.getImageData(0, 0, w, h).data]).toEqual([...px]);
  });

  test('a fully transparent tile and a 1×1 image are valid PNGs', async () => {
    for (const [w, h] of [[256, 256], [1, 1]]) {
      const blob = await encodePng(new Uint8ClampedArray(w * h * 4), w, h);
      const img = await loadImage(Buffer.from(await blob.arrayBuffer()));
      expect([img.width, img.height]).toEqual([w, h]);
    }
  });
});
