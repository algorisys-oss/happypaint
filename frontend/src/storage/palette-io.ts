/**
 * palette-io — import/export of colour palettes in the formats artists
 * actually swap: Procreate `.swatches` (a zip holding Swatches.json, HSB 0–1,
 * 30 null-padded slots), Photoshop `.aco` (big-endian v1/v2), Adobe `.ase`
 * (typed blocks, float channels) and GIMP `.gpl` (plain text). Zip plumbing is
 * shared with brush import (`brush-import/zip.ts`). Parsers are lenient —
 * unsupported colour spaces (Lab) are skipped, not fatal — and always return
 * hex strings ready for the palette store.
 */

import { readZip, writeZip } from './brush-import/zip';
import { hexToHsv, hsvToHex, rgbBytesToHex } from '../engine/color/color';

export interface ImportedPalette {
  name: string;
  colors: string[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function cmykToHex(c: number, m: number, y: number, k: number): string {
  const r = 255 * (1 - clamp01(c)) * (1 - clamp01(k));
  const g = 255 * (1 - clamp01(m)) * (1 - clamp01(k));
  const b = 255 * (1 - clamp01(y)) * (1 - clamp01(k));
  return rgbBytesToHex(Math.round(r), Math.round(g), Math.round(b));
}

/** Strip the extension off a filename for use as a palette name. */
function baseName(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]+$/i, '') || 'Imported palette';
}

// ── Procreate .swatches ──────────────────────────────────────────────────────

interface SwatchesEntry {
  hue: number;
  saturation: number;
  brightness: number;
}
interface SwatchesPalette {
  name?: string;
  swatches?: Array<SwatchesEntry | null>;
}

async function parseSwatches(fileName: string, bytes: Uint8Array): Promise<ImportedPalette[]> {
  const entry = readZip(bytes).find((e) => /swatches\.json$/i.test(e.name));
  if (!entry) throw new Error('.swatches: no Swatches.json inside');
  const parsed: unknown = JSON.parse(new TextDecoder().decode(await entry.data()));
  const list: SwatchesPalette[] = Array.isArray(parsed) ? parsed : [parsed as SwatchesPalette];
  return list
    .filter((p) => p && Array.isArray(p.swatches))
    .map((p, i) => ({
      name: p.name?.trim() || (i === 0 ? baseName(fileName) : `${baseName(fileName)} ${i + 1}`),
      colors: p.swatches!
        .filter((s): s is SwatchesEntry => !!s && typeof s.hue === 'number')
        .map((s) => hsvToHex(clamp01(s.hue) * 360, clamp01(s.saturation), clamp01(s.brightness))),
    }))
    .filter((p) => p.colors.length > 0);
}

/** Build a Procreate-compatible `.swatches` file (one palette, 30 slots). */
export function exportSwatches(name: string, colors: string[]): Blob {
  const swatches: Array<Record<string, number> | null> = colors.slice(0, 30).map((hex) => {
    const { h, s, v } = hexToHsv(hex);
    return { hue: h / 360, saturation: s, brightness: v, alpha: 1, colorSpace: 0 };
  });
  while (swatches.length < 30) swatches.push(null);
  const json = JSON.stringify([{ name, swatches }]);
  return new Blob([writeZip([{ name: 'Swatches.json', data: new TextEncoder().encode(json) }])], {
    type: 'application/zip',
  });
}

// ── Photoshop .aco ───────────────────────────────────────────────────────────

function parseAco(fileName: string, bytes: Uint8Array): ImportedPalette[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4) throw new Error('.aco: file too short');
  const version = dv.getUint16(0);
  if (version !== 1 && version !== 2) throw new Error(`.aco: unsupported version ${version}`);
  const count = dv.getUint16(2);
  const colors: string[] = [];
  let p = 4;
  for (let i = 0; i < count && p + 10 <= bytes.length; i++) {
    const space = dv.getUint16(p);
    const w = dv.getUint16(p + 2);
    const x = dv.getUint16(p + 4);
    const y = dv.getUint16(p + 6);
    const z = dv.getUint16(p + 8);
    p += 10;
    if (version === 2) {
      // v2 appends 0x0000 + a length-prefixed UTF-16BE name — skip it.
      const nameLen = dv.getUint16(p + 2);
      p += 4 + nameLen * 2;
    }
    switch (space) {
      case 0: // RGB, 0..65535
        colors.push(rgbBytesToHex(Math.round(w / 257), Math.round(x / 257), Math.round(y / 257)));
        break;
      case 1: // HSB: hue 0..65535 → 0..360, s/b 0..65535 → 0..1
        colors.push(hsvToHex((w / 65535) * 360, x / 65535, y / 65535));
        break;
      case 2: // CMYK, 0 = 100% ink
        colors.push(cmykToHex(1 - w / 65535, 1 - x / 65535, 1 - y / 65535, 1 - z / 65535));
        break;
      case 8: { // Grayscale, 0..10000
        const g = Math.round((1 - w / 10000) * 255);
        colors.push(rgbBytesToHex(g, g, g));
        break;
      }
      default:
        break; // Lab (7) and exotic spaces: skip the entry, keep the rest
    }
  }
  if (colors.length === 0) throw new Error('.aco: no supported colours found');
  return [{ name: baseName(fileName), colors }];
}

// ── Adobe .ase ───────────────────────────────────────────────────────────────

function parseAse(fileName: string, bytes: Uint8Array): ImportedPalette[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || dv.getUint32(0) !== 0x41534546 /* 'ASEF' */) {
    throw new Error('.ase: not an Adobe Swatch Exchange file');
  }
  const blockCount = dv.getUint32(8);
  const colors: string[] = [];
  let p = 12;
  for (let i = 0; i < blockCount && p + 6 <= bytes.length; i++) {
    const type = dv.getUint16(p);
    const len = dv.getUint32(p + 2);
    const body = p + 6;
    p = body + len;
    if (type !== 0x0001) continue; // groups (0xc001/0xc002): flatten
    const nameLen = dv.getUint16(body); // UTF-16 chars incl. terminator
    let q = body + 2 + nameLen * 2;
    const model = String.fromCharCode(bytes[q], bytes[q + 1], bytes[q + 2], bytes[q + 3]);
    q += 4;
    if (model === 'RGB ') {
      colors.push(
        rgbBytesToHex(
          Math.round(clamp01(dv.getFloat32(q)) * 255),
          Math.round(clamp01(dv.getFloat32(q + 4)) * 255),
          Math.round(clamp01(dv.getFloat32(q + 8)) * 255),
        ),
      );
    } else if (model === 'CMYK') {
      colors.push(cmykToHex(dv.getFloat32(q), dv.getFloat32(q + 4), dv.getFloat32(q + 8), dv.getFloat32(q + 12)));
    } else if (model === 'Gray') {
      const g = Math.round(clamp01(dv.getFloat32(q)) * 255);
      colors.push(rgbBytesToHex(g, g, g));
    }
    // 'LAB ' skipped — rare in shared palettes and needs a full CIELAB pipe.
  }
  if (colors.length === 0) throw new Error('.ase: no supported colours found');
  return [{ name: baseName(fileName), colors }];
}

// ── GIMP .gpl ────────────────────────────────────────────────────────────────

function parseGpl(fileName: string, bytes: Uint8Array): ImportedPalette[] {
  const text = new TextDecoder().decode(bytes);
  if (!/^GIMP Palette/m.test(text)) throw new Error('.gpl: missing "GIMP Palette" header');
  let name = baseName(fileName);
  const colors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const nameMatch = /^Name:\s*(.+)$/.exec(line);
    if (nameMatch) {
      name = nameMatch[1].trim() || name;
      continue;
    }
    if (/^(GIMP Palette|Columns:|#)/.test(line)) continue;
    const m = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/.exec(line);
    if (m) {
      colors.push(rgbBytesToHex(Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3])));
    }
  }
  if (colors.length === 0) throw new Error('.gpl: no colours found');
  return [{ name, colors }];
}

// ── Dispatcher ───────────────────────────────────────────────────────────────

/** Parse a palette file by extension. Throws with a readable message. */
export async function parsePaletteFile(fileName: string, bytes: Uint8Array): Promise<ImportedPalette[]> {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  switch (ext) {
    case 'swatches':
      return parseSwatches(fileName, bytes);
    case 'aco':
      return parseAco(fileName, bytes);
    case 'ase':
      return parseAse(fileName, bytes);
    case 'gpl':
      return parseGpl(fileName, bytes);
    default:
      throw new Error(`Unsupported palette format ".${ext ?? '?'}" (use .swatches, .aco, .ase or .gpl)`);
  }
}
