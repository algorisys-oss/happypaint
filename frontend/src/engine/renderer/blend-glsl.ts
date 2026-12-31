/**
 * blend-glsl — the separable blend modes, shared by the compositor's layer
 * blend shader and the layer-styles pass (per-effect blend modes), so a
 * Multiply shadow and a Multiply layer use the same maths.
 *
 * `bc(mode, backdrop, source)` blends one channel (W3C compositing spec);
 * `blendRgb(mode, backdrop, source)` blends a colour, adding the
 * non-separable Hue / Saturation / Color / Luminosity. `mode` is the
 * BLEND_MODE_INDEX value. Pigment needs the pigment model and stays in the
 * compositor's shader.
 */

export const BLEND_MODE_INDEX: Record<string, number> = {
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
  'color-dodge': 6,
  'color-burn': 7,
  'hard-light': 8,
  'soft-light': 9,
  difference: 10,
  exclusion: 11,
  'linear-burn': 12,
  divide: 13,
  hue: 14,
  saturation: 15,
  color: 16,
  luminosity: 17,
  add: 18,
  pigment: 19,
  'vivid-light': 20,
  'linear-light': 21,
  'pin-light': 22,
  'hard-mix': 23,
  subtract: 24,
  'darker-color': 25,
  'lighter-color': 26,
  // Dissolve blends as Normal; the compositor's shader dithers its coverage.
  dissolve: 27,
  'pass-through': 0,
  normal: 0,
};

/** BLEND_MODE_INDEX of Dissolve (its coverage dither lives in the shader). */
export const DISSOLVE_INDEX = 27;

export const SEPARABLE_BLEND_GLSL = `
float bc(int m, float b, float s) {
  if (m == 1) return b * s;                                          // multiply
  if (m == 2) return b + s - b * s;                                  // screen
  if (m == 3) return b <= 0.5 ? 2.0*b*s : 1.0-2.0*(1.0-b)*(1.0-s);   // overlay
  if (m == 4) return min(b, s);                                      // darken
  if (m == 5) return max(b, s);                                      // lighten
  if (m == 6) return s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s));       // color-dodge
  if (m == 7) return s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s); // color-burn
  if (m == 8) return s <= 0.5 ? 2.0*b*s : 1.0-2.0*(1.0-b)*(1.0-s);   // hard-light
  if (m == 9) {                                                      // soft-light (W3C)
    if (s <= 0.5) return b - (1.0 - 2.0*s) * b * (1.0 - b);
    float d = b <= 0.25 ? ((16.0*b - 12.0)*b + 4.0)*b : sqrt(b);
    return b + (2.0*s - 1.0) * (d - b);
  }
  if (m == 10) return abs(b - s);                                    // difference
  if (m == 11) return b + s - 2.0*b*s;                               // exclusion
  if (m == 12) return max(0.0, b + s - 1.0);                         // linear-burn
  if (m == 13) return s <= 0.0 ? 1.0 : min(1.0, b / s);              // divide
  if (m == 18) return b + s;                                         // add
  if (m == 20) {                                                     // vivid light
    if (s <= 0.5) { float x = 2.0*s; return x <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / x); }
    float x = 2.0*(s - 0.5); return x >= 1.0 ? 1.0 : min(1.0, b / (1.0 - x));
  }
  if (m == 21) return clamp(b + 2.0*s - 1.0, 0.0, 1.0);              // linear light
  if (m == 22) return s <= 0.5 ? min(b, 2.0*s) : max(b, 2.0*s - 1.0); // pin light
  if (m == 23) return b + s >= 0.999 ? 1.0 : 0.0;                    // hard mix (a float doc's 1 + 0 lands just under 1)
  if (m == 24) return max(0.0, b - s);                               // subtract
  return s;                                                          // normal (and dissolve)
}
`;

/** BLEND_GLSL = bc() + the non-separable modes + blendRgb(). */
export const BLEND_GLSL = `${SEPARABLE_BLEND_GLSL}
float lumf(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) {
  float l = lumf(c);
  float n = min(min(c.r, c.g), c.b);
  float x = max(max(c.r, c.g), c.b);
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-6);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-6);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lumf(c))); }
float satf(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
vec3 setSat(vec3 c, float s) {
  float mn = min(min(c.r, c.g), c.b);
  float mx = max(max(c.r, c.g), c.b);
  return mx > mn ? (c - mn) * s / (mx - mn) : vec3(0.0);
}
vec3 blendRgb(int m, vec3 b, vec3 s) {
  if (m == 14) return setLum(setSat(s, satf(b)), lumf(b)); // hue
  if (m == 15) return setLum(setSat(b, satf(s)), lumf(b)); // saturation
  if (m == 16) return setLum(s, lumf(b));                  // color
  if (m == 17) return setLum(b, lumf(s));                  // luminosity
  if (m == 25) return lumf(s) < lumf(b) ? s : b;           // darker color
  if (m == 26) return lumf(s) > lumf(b) ? s : b;           // lighter color
  return vec3(bc(m, b.r, s.r), bc(m, b.g, s.g), bc(m, b.b, s.b));
}`;
