import { describe, expect, test } from 'bun:test';
import { brushLibStage } from './brush-lib-stage';

describe('brushLibStage', () => {
  test('Large: full tiles at the default width, shorter names when narrow, previews only when very narrow', () => {
    expect(brushLibStage(360, 'large', false)).toBe('full');
    expect(brushLibStage(260, 'large', false)).toBe('short');
    expect(brushLibStage(200, 'large', false)).toBe('icons');
  });
  test('Compact: short names, previews only sooner', () => {
    expect(brushLibStage(360, 'compact', false)).toBe('short');
    expect(brushLibStage(170, 'compact', false)).toBe('icons');
  });
  test('List keeps names at every width', () => {
    expect(brushLibStage(360, 'list', false)).toBe('full');
    expect(brushLibStage(150, 'list', false)).toBe('short');
    expect(brushLibStage(80, 'list', true)).toBe('short');
  });
  test('touch keeps names down to a much narrower panel (no hover tooltip)', () => {
    expect(brushLibStage(200, 'large', true)).toBe('short');
    expect(brushLibStage(170, 'compact', true)).toBe('short');
    expect(brushLibStage(120, 'large', true)).toBe('icons');
  });
  test('a panel not laid out yet (0 px) keeps the full tiles', () => {
    expect(brushLibStage(0, 'large', false)).toBe('full');
  });
});
