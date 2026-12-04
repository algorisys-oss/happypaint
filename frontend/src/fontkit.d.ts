/** The part of fontkit 3 (no bundled types) that Create Outlines uses. */
declare module 'fontkit' {
  export interface FontkitGlyph {
    id: number;
    path: { commands: { command: 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'closePath'; args: number[] }[] };
  }
  export interface FontkitFont {
    unitsPerEm: number;
    familyName: string;
    subfamilyName: string;
    postscriptName: string;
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
