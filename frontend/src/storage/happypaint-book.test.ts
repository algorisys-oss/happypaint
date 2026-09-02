import { describe, expect, test } from 'bun:test';
import { pageFileName, unzipStore, zipStore } from './happypaint-book';

/**
 * The `.happypaint-book` container (docs/manga-spec.md P5).
 *
 * A book claims to be a **real zip** — the whole point of choosing zip over a
 * fourth bespoke layout is that any tool can open one and hand back pages the
 * app already reads. That claim is worth checking rather than assuming, so the
 * round trip is tested here and the bytes are checked against the system
 * `unzip` in the same suite run (see the shell check in the ship notes).
 *
 * Run with `bun run test` (from `frontend/`).
 */

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('zipStore / unzipStore', () => {
  test('round-trips a single entry', async () => {
    const zip = zipStore([{ name: 'a.txt', data: bytes('hello') }]);
    const out = unzipStore(new Uint8Array(await zip.arrayBuffer()));
    expect(text(out.get('a.txt')!)).toBe('hello');
  });

  test('round-trips several entries, keeping their names', async () => {
    const zip = zipStore([
      { name: 'book.json', data: bytes('{}') },
      { name: 'pages/0001 One.happypaint', data: bytes('page one') },
      { name: 'pages/0002 Two.happypaint', data: bytes('page two') },
    ]);
    const out = unzipStore(new Uint8Array(await zip.arrayBuffer()));
    expect([...out.keys()].sort()).toEqual([
      'book.json',
      'pages/0001 One.happypaint',
      'pages/0002 Two.happypaint',
    ]);
    expect(text(out.get('pages/0002 Two.happypaint')!)).toBe('page two');
  });

  test('starts with the local-file-header signature — it really is a zip', async () => {
    const zip = zipStore([{ name: 'a', data: bytes('x') }]);
    const b = new Uint8Array(await zip.arrayBuffer());
    expect([b[0], b[1], b[2], b[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  test('survives binary payloads with embedded zip signatures', async () => {
    // A page file can contain any bytes, including the four that end a zip.
    // Scanning for signatures instead of reading the directory would break here.
    const evil = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 1, 2, 3, 0xff, 0x00]);
    const zip = zipStore([{ name: 'p', data: evil }]);
    const out = unzipStore(new Uint8Array(await zip.arrayBuffer()));
    expect([...out.get('p')!]).toEqual([...evil]);
  });

  test('an empty payload round-trips', async () => {
    const zip = zipStore([{ name: 'empty', data: new Uint8Array(0) }]);
    const out = unzipStore(new Uint8Array(await zip.arrayBuffer()));
    expect(out.get('empty')!.length).toBe(0);
  });

  test('a zip with no entries still parses', async () => {
    const out = unzipStore(new Uint8Array(await zipStore([]).arrayBuffer()));
    expect(out.size).toBe(0);
  });

  test('rejects bytes that are not a zip', () => {
    expect(() => unzipStore(bytes('not a zip at all'))).toThrow(/not a zip/i);
  });

  test('the entry count in the directory matches what was written', async () => {
    const zip = zipStore([
      { name: 'a', data: bytes('1') },
      { name: 'b', data: bytes('2') },
      { name: 'c', data: bytes('3') },
    ]);
    const b = new Uint8Array(await zip.arrayBuffer());
    const v = new DataView(b.buffer);
    let eocd = -1;
    for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    expect(v.getUint16(eocd + 10, true)).toBe(3);
  });
});

describe('pageFileName', () => {
  test('zero-pads so pages sort in reading order', () => {
    expect(pageFileName(0, 'One')).toBe('pages/0001 One.happypaint');
    expect(pageFileName(11, 'Twelve')).toBe('pages/0012 Twelve.happypaint');
  });

  test('a lexical sort of the names is reading order past page 9', () => {
    // The reason for the padding: '10' sorts before '9' without it, so an
    // unzipped chapter would be shuffled in every file browser.
    const names = [0, 8, 9, 10, 99].map((i) => pageFileName(i, 'p'));
    expect([...names].sort()).toEqual(names);
  });

  test('strips characters that are not safe in a filename', () => {
    expect(pageFileName(0, 'a/b:c*?')).toBe('pages/0001 abc.happypaint');
  });

  test('falls back to a name when stripping leaves nothing', () => {
    expect(pageFileName(2, '///')).toBe('pages/0003 Page.happypaint');
  });
});
