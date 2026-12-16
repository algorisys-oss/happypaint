import { afterEach, describe, expect, test } from 'bun:test';
import { FEATURES, FREE_LIMITS, featureDeps, featureEnabled, featureLocked, lockedPrompt, dismissLockedPrompt, requireFeature, requireLayerRoom } from './features';

const real = { ...featureDeps };
const as = (licensed: boolean, dev = false) => {
  featureDeps.licensed = () => licensed;
  featureDeps.dev = () => dev;
};
afterEach(() => {
  Object.assign(featureDeps, real);
  dismissLockedPrompt();
});

describe('features', () => {
  test('text and the Pen stay free; the vector tools need a licence', () => {
    expect(FEATURES.text.tier).toBe('free');
    expect(FEATURES.pen.tier).toBe('free');
    expect(FEATURES['svg-export'].tier).toBe('free');
    for (const id of ['vector-layers', 'vector-select', 'artboards', 'vector-symbols', 'type-on-path', 'vector-appearance'] as const) {
      expect(FEATURES[id].tier).toBe('licence');
    }
  });

  test('without a licence a licensed feature is locked and says why', () => {
    as(false);
    expect(featureEnabled('text')).toBe(true);
    expect(featureEnabled('vector-select')).toBe(false);
    expect(featureLocked('vector-select')).toBe(true);
    expect(requireFeature('vector-select')).toBe(false);
    expect(lockedPrompt()).toBe('vector-select');
    expect(requireFeature('text')).toBe(true);
  });

  test('a licence or a dev build unlocks', () => {
    as(true);
    expect(requireFeature('artboards')).toBe(true);
    as(false, true);
    expect(featureEnabled('artboards')).toBe(true);
    expect(lockedPrompt()).toBeNull();
  });

  test('the layer limit stops adding past it, only without a licence', () => {
    as(false);
    const n = FREE_LIMITS.layers;
    expect(requireLayerRoom(n - 1, 1)).toBe(true);
    expect(requireLayerRoom(n, 1)).toBe(false);
    expect(lockedPrompt()).toBe('layers');
    expect(requireLayerRoom(n - 1, 2)).toBe(false); // a 2-layer group paste
    as(true);
    expect(requireLayerRoom(n + 20, 3)).toBe(true);
  });
});
