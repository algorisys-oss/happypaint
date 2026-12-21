import { describe, expect, test } from 'bun:test';
import { floatReads, halfToFloat, markHalfReadable, readFloat, widenHalf } from './float-read';

/** Reference: rebuild the f32 bit pattern of an f16 directly. */
function ref(h: number): number {
  const sign = (h & 0x8000) << 16;
  const exp = (h >> 10) & 0x1f;
  const frac = h & 0x3ff;
  const v = new DataView(new ArrayBuffer(4));
  if (exp === 0) return (h & 0x8000 ? -1 : 1) * frac * 2 ** -24;
  v.setUint32(0, exp === 31 ? sign | 0x7f800000 | (frac << 13) : sign | ((exp - 15 + 127) << 23) | (frac << 13));
  return v.getFloat32(0);
}

describe('float-read (v0.253.3)', () => {
  test('every f16 widens exactly', () => {
    for (let h = 0; h < 65536; h++) {
      const a = halfToFloat(h);
      const b = ref(h);
      if (Number.isNaN(b)) expect(Number.isNaN(a)).toBe(true);
      else if (a !== b || Object.is(a, -0) !== Object.is(b, -0)) throw new Error(`0x${h.toString(16)}: ${a} vs ${b}`);
    }
  });

  test('known values', () => {
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0xc000)).toBe(-2);
    expect(halfToFloat(0x7bff)).toBe(65504);
    expect(halfToFloat(0x0001)).toBe(2 ** -24);
    expect(halfToFloat(0x7c00)).toBe(Infinity);
    const out = new Float32Array(3);
    widenHalf(new Uint16Array([0x3800, 0x3c00, 0x0000]), out);
    expect([...out]).toEqual([0.5, 1, 0]);
  });

  /** A context whose read target reads natively as `type`. */
  const fakeGl = (type: number) => {
    const calls: number[] = [];
    let params = 0;
    const gl = {
      RGBA: 0x1908, HALF_FLOAT: 0x140b, FLOAT: 0x1406, RGBA16F: 0x881a, RGBA32F: 0x8814,
      IMPLEMENTATION_COLOR_READ_TYPE: 0x8b9a, IMPLEMENTATION_COLOR_READ_FORMAT: 0x8b9b,
      getParameter: (p: number) => {
        params++;
        return p === 0x8b9a ? type : 0x1908;
      },
      readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, t: number, out: Uint16Array | Float32Array) => {
        calls.push(t);
        if (t === 0x140b) out.fill(0x3c00); // 1.0 as f16
        else out.fill(1);
      },
    };
    markHalfReadable(gl, type === 0x140b);
    return { gl: gl as unknown as WebGL2RenderingContext, calls, params: () => params };
  };

  test('a half-float target is read as half-floats, with the same values', () => {
    const { gl, calls, params } = fakeGl(0x140b);
    const out = new Float32Array(8);
    readFloat(gl, 0, 0, 1, 2, out, 0x881a);
    expect(calls).toEqual([0x140b]);
    expect(params()).toBe(0); // asks the GPU nothing per read
    expect([...out]).toEqual(new Array(8).fill(1));
  });

  test('a 32-bit target, or the switch off, reads FLOAT as before', () => {
    const a = fakeGl(0x1406);
    readFloat(a.gl, 0, 0, 1, 1, new Float32Array(4), 0x881a);
    expect(a.calls).toEqual([0x1406]);
    const c = fakeGl(0x140b);
    readFloat(c.gl, 0, 0, 1, 1, new Float32Array(4), 0x8814); // an RGBA32F target
    expect(c.calls).toEqual([0x1406]);
    floatReads.half = false;
    try {
      const b = fakeGl(0x140b);
      readFloat(b.gl, 0, 0, 1, 1, new Float32Array(4), 0x881a);
      expect(b.calls).toEqual([0x1406]);
    } finally {
      floatReads.half = true;
    }
  });
});
