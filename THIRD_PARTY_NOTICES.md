# Third-party notices

HappyPaint includes code adapted from the projects below, each under its own
license.

## Pencil sound recording (CC0)

`frontend/src/audio/pencil-rasp.mp3`, the sound of the pencils when drawing
sounds are on, is cut from "Pencil on Paper" by Sahand11
(https://freesound.org/people/Sahand11/sounds/716975/), released under
Creative Commons 0 (public domain dedication,
https://creativecommons.org/publicdomain/zero/1.0/). No attribution is
required; we credit it with thanks. Changes: high-passed at 200 Hz, the
silences between strokes removed, loudness evened out, mono.

## spectral.js (MIT)

The spectral pigment-mixing model (pigment model 2, v0.257.0) in
`frontend/src/engine/color/pigment-spectral.ts` follows the method of
[spectral.js](https://github.com/rvanwijnen/spectral.js) 3.0.0 — linear sRGB
built up from seven base reflectance curves, Kubelka-Munk K/S mixing weighted by
luminance, and CIE 1931 × D65 back to colour — and
`frontend/src/engine/color/pigment-spectral-data.ts` holds its base spectra and
colour-matching functions, rebinned from 38 bands to 16. Changes: linear (not
squared) mix weights, a reflectance ceiling of 1, an exact-endpoint correction,
16 bands, and a GLSL port.

```
MIT License

Copyright (c) 2025 Ronald van Wijnen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Watercolor Playground (MIT)

The procedural paper recipes in `frontend/src/engine/brush/paper-field.ts`
(cold press, hot press, rough, khadi, washi, laid, canvas, toned, kraft,
student), the paper colours and descriptions in
`frontend/src/utils/paper-presets.ts`, and the wash fill's region distance
field and band deposit in `frontend/src/engine/wet/wash-field.ts` and
`frontend/src/engine/wet/wet-renderer.ts` (`WASH_FRAG`) are adapted from
[Watercolor Playground](https://github.com/msurguy/watercolor-playground).

```
MIT License

Copyright (c) 2026 Maksim Surguy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
