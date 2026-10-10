/**
 * bytes — big-endian reading and writing for the PSD container. PSB (the large
 * document format, version 2) widens some lengths from 4 to 8 bytes; callers
 * say which with `long`.
 */

export class PsdFormatError extends Error {}

export class Reader {
  readonly view: DataView;
  readonly bytes: Uint8Array;
  offset = 0;
  /** True for PSB (version 2). */
  psb = false;

  constructor(buffer: ArrayBuffer | Uint8Array) {
    this.bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
  }

  get length(): number {
    return this.bytes.byteLength;
  }

  need(n: number): void {
    if (n < 0 || this.offset + n > this.bytes.byteLength) {
      throw new PsdFormatError(`File ends early (needed ${n} bytes at ${this.offset} of ${this.bytes.byteLength})`);
    }
  }

  u8(): number {
    this.need(1);
    return this.view.getUint8(this.offset++);
  }
  i16(): number {
    this.need(2);
    const v = this.view.getInt16(this.offset);
    this.offset += 2;
    return v;
  }
  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.offset);
    this.offset += 2;
    return v;
  }
  i32(): number {
    this.need(4);
    const v = this.view.getInt32(this.offset);
    this.offset += 4;
    return v;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.offset);
    this.offset += 4;
    return v;
  }
  u64(): number {
    const hi = this.u32();
    const lo = this.u32();
    const v = hi * 2 ** 32 + lo;
    if (!Number.isSafeInteger(v)) throw new PsdFormatError('Length too large');
    return v;
  }
  /** A length that is 8 bytes in PSB and 4 in PSD. */
  len(long: boolean): number {
    return long && this.psb ? this.u64() : this.u32();
  }
  /** Bytes as a view into the file (no copy). */
  take(n: number): Uint8Array {
    this.need(n);
    const out = this.bytes.subarray(this.offset, this.offset + n);
    this.offset += n;
    return out;
  }
  sig(): string {
    const b = this.take(4);
    return String.fromCharCode(b[0], b[1], b[2], b[3]);
  }
  skip(n: number): void {
    this.need(n);
    this.offset += n;
  }
}

export class Writer {
  private buf: Uint8Array;
  private view: DataView;
  offset = 0;
  psb = false;

  constructor(size = 1 << 16) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(n: number): void {
    if (this.offset + n <= this.buf.byteLength) return;
    let size = this.buf.byteLength * 2;
    while (size < this.offset + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.offset));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.view.setUint8(this.offset++, v);
  }
  i16(v: number): void {
    this.ensure(2);
    this.view.setInt16(this.offset, v);
    this.offset += 2;
  }
  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.offset, v);
    this.offset += 2;
  }
  i32(v: number): void {
    this.ensure(4);
    this.view.setInt32(this.offset, v);
    this.offset += 4;
  }
  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.offset, v);
    this.offset += 4;
  }
  u64(v: number): void {
    this.u32(Math.floor(v / 2 ** 32));
    this.u32(v >>> 0);
  }
  len(long: boolean, v: number): void {
    if (long && this.psb) this.u64(v);
    else this.u32(v);
  }
  bytes(b: Uint8Array): void {
    this.ensure(b.byteLength);
    this.buf.set(b, this.offset);
    this.offset += b.byteLength;
  }
  zeros(n: number): void {
    this.ensure(n);
    this.buf.fill(0, this.offset, this.offset + n);
    this.offset += n;
  }
  sig(s: string): void {
    for (let i = 0; i < 4; i++) this.u8(s.charCodeAt(i));
  }

  /**
   * Write a length placeholder, run `body`, then fill the length in. The
   * length counts everything `body` wrote, including any padding it added.
   */
  section(long: boolean, body: () => void): void {
    const wide = long && this.psb;
    const at = this.offset;
    if (wide) this.u64(0);
    else this.u32(0);
    const start = this.offset;
    body();
    const n = this.offset - start;
    if (wide) {
      this.view.setUint32(at, Math.floor(n / 2 ** 32));
      this.view.setUint32(at + 4, n >>> 0);
    } else {
      this.view.setUint32(at, n);
    }
  }

  result(): Uint8Array {
    return this.buf.slice(0, this.offset);
  }
}

/** Round `n` up to a multiple of `m`. */
export const padTo = (n: number, m: number): number => Math.ceil(n / m) * m;
