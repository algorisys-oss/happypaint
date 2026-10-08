import { describe, expect, test } from 'bun:test';
import { getGrain } from '../engine/brush/brush-grain';
import { PAPER_PRESETS, paperPresetId, pickablePapers } from './paper-presets';
import { swatchPixels } from './paper-swatch';

describe('paper presets', () => {
  test('the picker offers smooth, the ten procedural papers and Linen — no classics', () => {
    const ids = pickablePapers('smooth').map((p) => p.id);
    expect(ids).toEqual(['smooth', 'cold', 'hot', 'rough', 'khadi', 'washi', 'laid', 'canvas', 'toned', 'kraft', 'student', 'linen']);
  });

  test('a classic paper stays visible while the document is on it', () => {
    expect(pickablePapers('rough-classic').map((p) => p.id)).toContain('rough-classic');
    expect(pickablePapers('rough-classic').map((p) => p.id)).not.toContain('fine-classic');
  });

  test('older documents name their classic paper, not a new one', () => {
    expect(paperPresetId({ grainId: 'rough-tooth', strength: 0.85, scale: 1 })).toBe('rough-classic');
    expect(paperPresetId({ grainId: 'paper', strength: 0.6 })).toBe('fine-classic');
    expect(paperPresetId({ grainId: 'canvas', strength: 0.75 })).toBe('canvas-classic');
    expect(paperPresetId({ grainId: 'rough', strength: 0.8 })).toBe('rough-classic');
    expect(paperPresetId({ grainId: 'linen', strength: 0.7 })).toBe('linen');
    expect(paperPresetId(undefined)).toBe('smooth');
  });

  test('every preset grain resolves; procedural papers are physical', () => {
    for (const p of PAPER_PRESETS) {
      if (!p.paper) continue;
      const g = getGrain(p.paper.grainId);
      expect(g).not.toBeNull();
      expect(!!g!.unitMm).toBe(p.paper.grainId.startsWith('paper-'));
    }
  });
});

describe('swatchPixels', () => {
  const px = (id: string) => swatchPixels(PAPER_PRESETS.find((p) => p.id === id)!, 48, 32);

  test('opaque, and the sheet corner carries the tint', () => {
    const kraft = px('kraft');
    for (let i = 3; i < kraft.length; i += 4) expect(kraft[i]).toBe(255);
    // upper-left texel: no wash, so roughly the kraft tint (#b99872), lit
    expect(Math.abs(kraft[0] - 0xb9)).toBeLessThan(60);
    expect(kraft[0]).toBeGreaterThan(kraft[2]); // brown: red over blue
  });

  test('smooth is flat; a toothy paper varies', () => {
    const spread = (d: Uint8ClampedArray) => {
      let mn = 255, mx = 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = d[(y * 48 + x) * 4];
        mn = Math.min(mn, v);
        mx = Math.max(mx, v);
      }
      return mx - mn;
    };
    expect(spread(px('smooth'))).toBe(0);
    expect(spread(px('rough'))).toBeGreaterThan(10);
  });
});
