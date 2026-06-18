/**
 * rng — small seedable PRNG so anything random (brush jitter, procedural tips,
 * grain noise) can be reproduced exactly. This is the determinism foundation for
 * recording & replay: record a stroke's seed, replay re-seeds → identical dabs.
 * (See docs/recording-mode-spec.md, P0.)
 */

/** Mulberry32: fast, decent-quality 32-bit PRNG. Returns a function → [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One sample from a standard normal (mean 0, σ 1) via the Box–Muller transform,
 * drawing two uniforms from `rand`. Deterministic when `rand` is seeded — so
 * Gaussian brush scatter stays reproducible for recording/replay.
 */
export function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-9, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** FNV-1a string hash → a 32-bit seed (for seeding by a stable id/name). */
export function hashSeed(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A fresh 32-bit seed for a new (live) stroke; recorded so replay reproduces it. */
export function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}
