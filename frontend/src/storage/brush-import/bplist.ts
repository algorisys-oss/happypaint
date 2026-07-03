/**
 * Minimal Apple binary-plist (`bplist00`) reader — enough to open Procreate's
 * `Brush.archive` (an NSKeyedArchiver plist) and pull scalar fields like the
 * brush name. Decodes the whole object graph to plain JS values; archiver
 * object references (UIDs) surface as `{ __uid: n }` and are resolved against
 * `$objects` by the helpers below.
 */

/** An NSKeyedArchiver object reference (index into `$objects`). */
export interface PlistUid {
  __uid: number;
}

export function isUid(v: unknown): v is PlistUid {
  return typeof v === 'object' && v !== null && '__uid' in v;
}

/** Parse bplist00 bytes into JS values (throws on anything malformed). */
export function parseBplist(bytes: Uint8Array): unknown {
  const magic = new TextDecoder().decode(bytes.subarray(0, 8));
  if (!magic.startsWith('bplist0')) throw new Error('bplist: bad magic');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 32-byte trailer: 5 unused + sortVersion, then the table geometry.
  const t = bytes.length - 32;
  const offsetIntSize = dv.getUint8(t + 6);
  const objectRefSize = dv.getUint8(t + 7);
  const numObjects = Number(dv.getBigUint64(t + 8));
  const topObject = Number(dv.getBigUint64(t + 16));
  const offsetTableOffset = Number(dv.getBigUint64(t + 24));

  const readUintAt = (pos: number, size: number): number => {
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + dv.getUint8(pos + i);
    return v;
  };

  const objectOffset = (ref: number): number =>
    readUintAt(offsetTableOffset + ref * offsetIntSize, offsetIntSize);

  // Memoised decode so shared references resolve once; containers register
  // themselves before filling members, which also tolerates cycles.
  const memo = new Map<number, unknown>();

  const decode = (ref: number): unknown => {
    if (memo.has(ref)) return memo.get(ref);
    if (ref >= numObjects) throw new Error('bplist: object ref out of range');
    let p = objectOffset(ref);
    const marker = dv.getUint8(p++);
    const type = marker >> 4;
    let n = marker & 0x0f;

    // Extended length: 0xF means the real count follows as an int object.
    const readLength = (): number => {
      if (n !== 0x0f) return n;
      const m = dv.getUint8(p++);
      if (m >> 4 !== 0x1) throw new Error('bplist: bad extended length');
      const size = 1 << (m & 0x0f);
      const v = readUintAt(p, size);
      p += size;
      return v;
    };

    let value: unknown;
    switch (type) {
      case 0x0: // null / bool / fill
        value = n === 0x8 ? false : n === 0x9 ? true : null;
        break;
      case 0x1: {
        // int, 2^n bytes big-endian (8-byte ints are signed)
        const size = 1 << n;
        value = size === 8 ? Number(dv.getBigInt64(p)) : readUintAt(p, size);
        break;
      }
      case 0x2: // real
        value = n === 2 ? dv.getFloat32(p) : dv.getFloat64(p);
        break;
      case 0x3: // date (seconds since 2001-01-01)
        value = dv.getFloat64(p);
        break;
      case 0x4: {
        const len = readLength();
        value = bytes.slice(p, p + len);
        break;
      }
      case 0x5: {
        const len = readLength();
        value = new TextDecoder('latin1').decode(bytes.subarray(p, p + len));
        break;
      }
      case 0x6: {
        const len = readLength(); // UTF-16BE code units
        let s = '';
        for (let i = 0; i < len; i++) s += String.fromCharCode(dv.getUint16(p + i * 2));
        value = s;
        break;
      }
      case 0x8: // UID (n+1 bytes)
        value = { __uid: readUintAt(p, n + 1) } satisfies PlistUid;
        break;
      case 0xa:
      case 0xc: {
        // array / set
        const len = readLength();
        const arr: unknown[] = [];
        memo.set(ref, arr);
        for (let i = 0; i < len; i++) arr.push(decode(readUintAt(p + i * objectRefSize, objectRefSize)));
        return arr;
      }
      case 0xd: {
        // dict: key refs then value refs
        const len = readLength();
        const obj: Record<string, unknown> = {};
        memo.set(ref, obj);
        for (let i = 0; i < len; i++) {
          const k = decode(readUintAt(p + i * objectRefSize, objectRefSize));
          const v = decode(readUintAt(p + (len + i) * objectRefSize, objectRefSize));
          if (typeof k === 'string') obj[k] = v;
        }
        return obj;
      }
      default:
        throw new Error(`bplist: unsupported marker 0x${marker.toString(16)}`);
    }
    memo.set(ref, value);
    return value;
  };

  return decode(topObject);
}

/**
 * NSKeyedArchiver helpers: the plist is `{ $objects: [...], $top: { root: UID } }`;
 * custom-class instances (like Procreate's brush) are dicts whose ivars are
 * direct keys holding UIDs or scalars.
 */

type Archive = { $objects: unknown[]; $top: { root: PlistUid } };

function asArchive(plist: unknown): Archive | null {
  const a = plist as Archive;
  return Array.isArray(a?.$objects) && isUid(a?.$top?.root) ? a : null;
}

/** Resolve a value that may be a UID into the referenced `$objects` entry. */
export function derefArchive(plist: unknown, v: unknown): unknown {
  const a = asArchive(plist);
  if (!a || !isUid(v)) return v;
  const o = a.$objects[v.__uid];
  return o === '$null' ? null : o;
}

/** The archive's root object (Procreate: the brush's settings dict), or null. */
export function archiveRoot(plist: unknown): Record<string, unknown> | null {
  const a = asArchive(plist);
  if (!a) return null;
  const root = derefArchive(plist, a.$top.root);
  return typeof root === 'object' && root !== null ? (root as Record<string, unknown>) : null;
}
