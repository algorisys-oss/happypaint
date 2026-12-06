/** The part of fontkit 3 (no bundled types) that Create Outlines and PDF text use. */
declare module 'fontkit' {
  export interface FontkitGlyph {
    id: number;
    path: { commands: { command: 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'closePath'; args: number[] }[] };
    /** The characters this glyph stands for (several for a ligature). */
    codePoints: number[];
    advanceWidth: number;
  }
  export interface FontkitSubset {
    includeGlyph(glyph: number | FontkitGlyph): number;
    encode(): Uint8Array;
  }
  export interface FontkitFont {
    unitsPerEm: number;
    familyName: string;
    subfamilyName: string;
    postscriptName: string;
    ascent: number;
    descent: number;
    capHeight: number;
    italicAngle: number;
    bbox: { minX: number; minY: number; maxX: number; maxY: number };
    getGlyph(id: number): FontkitGlyph;
    createSubset(): FontkitSubset;
    layout(text: string): {
      glyphs: FontkitGlyph[];
      positions: { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }[];
    };
  }
  export interface FontkitCollection {
    fonts: FontkitFont[];
  }
  export function create(buffer: Uint8Array, postscriptName?: string): FontkitFont | FontkitCollection;
}
