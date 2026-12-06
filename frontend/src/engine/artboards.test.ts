import { describe, expect, test } from 'bun:test';
import {
  artboardAt,
  artboardFileName,
  artboardsBounds,
  centreInBoard,
  cropSvgToArtboard,
  fitCanvasToArtboards,
  growCanvasFor,
  moveArtboard,
  nextArtboardName,
  nextArtboardSpot,
  rectFromCorners,
  sanitizeArtboards,
  scaleArtboards,
  shiftArtboards,
  snapArtboard,
  type Artboard,
} from './artboards';

const A: Artboard = { id: 'a', name: 'Artboard 1', x: 0, y: 0, width: 100, height: 50 };
const B: Artboard = { id: 'b', name: 'Artboard 2', x: 200, y: 20, width: 80, height: 80 };

describe('artboards', () => {
  test('names, rectangles and hit testing', () => {
    expect(nextArtboardName([A, B])).toBe('Artboard 3');
    expect(nextArtboardName([B])).toBe('Artboard 1');
    expect(rectFromCorners({ x: 50.4, y: 80 }, { x: 10, y: 10.6 })).toEqual({ x: 10, y: 11, width: 40, height: 69 });
    expect(rectFromCorners({ x: 0, y: 0 }, { x: 2, y: 2 })).toEqual({ x: 0, y: 0, width: 8, height: 8 });
    expect(artboardAt([A, B], { x: 210, y: 30 })?.id).toBe('b');
    expect(artboardAt([A, B], { x: 150, y: 30 })).toBeNull();
  });

  test('bounds, the next spot and fitting the canvas', () => {
    expect(artboardsBounds([A, B])).toEqual({ x: 0, y: 0, width: 280, height: 100 });
    expect(nextArtboardSpot([A, B], 10, 10)).toEqual({ x: 380, y: 20, width: 10, height: 10 });
    expect(nextArtboardSpot([], 10, 10)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    // Fit with a 40 px margin: the content moves right/down by 40 - min.
    expect(fitCanvasToArtboards([A, B], 40)).toEqual({ width: 360, height: 180, dx: 40, dy: 40 });
    expect(fitCanvasToArtboards([], 40)).toBeNull();
  });

  test('growing the canvas only when a board sticks out', () => {
    expect(growCanvasFor([A], 500, 500)).toBeNull();
    expect(growCanvasFor([{ ...A, x: 450 }], 500, 500)).toEqual({ width: 590, height: 500, dx: 0, dy: 0 });
    expect(growCanvasFor([{ ...A, x: -30, y: -10 }], 500, 500)).toEqual({ width: 570, height: 550, dx: 70, dy: 50 });
  });

  test('shift and scale follow the canvas', () => {
    expect(shiftArtboards([A], 5, -5)[0]).toMatchObject({ x: 5, y: -5, width: 100, height: 50 });
    expect(scaleArtboards([B], 0.5, 2)[0]).toMatchObject({ x: 100, y: 40, width: 40, height: 160 });
  });

  test('stored boards are cleaned up', () => {
    const out = sanitizeArtboards([A, { ...A }, { x: 'bad' }, null, { x: 1, y: 2, width: 3.4, height: 4, name: '  ' }]);
    expect(out.length).toBe(3);
    expect(out[1].id).not.toBe('a'); // a duplicate id is replaced
    expect(out[2]).toMatchObject({ x: 1, y: 2, width: 3, height: 4, name: 'Artboard 2' });
    expect(sanitizeArtboards('nope')).toEqual([]);
  });

  test('export helpers: file names, SVG crop, what is on a board', () => {
    expect(artboardFileName('Home / v2', 'x')).toBe('Home-v2');
    expect(artboardFileName('///', 'artboard-1')).toBe('artboard-1');
    const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400" viewBox="0 0 500 400">\n<rect width="10" height="10"/></svg>';
    const cut = cropSvgToArtboard(svg, B);
    expect(cut).toContain('width="80" height="80" viewBox="200 20 80 80"');
    expect(cut).toContain('<rect width="10" height="10"/>');
    expect(centreInBoard(A, { x: 40, y: 10, width: 10, height: 10 })).toBe(true);
    expect(centreInBoard(A, { x: 90, y: 10, width: 40, height: 10 })).toBe(false);
  });
});

describe('snapping boards to each other', () => {
  const other = { x: 0, y: 0, width: 100, height: 100 };
  test('a moved board snaps its nearest edge or centre, within the tolerance', () => {
    // Left edge 104 is 4 from the other's right edge 100.
    const r = snapArtboard({ x: 104, y: 47, width: 50, height: 10 }, [other], 6, 'move');
    expect(r.rect).toEqual({ x: 100, y: 45, width: 50, height: 10 }); // centre y 52 → 50
    expect(r.lines).toEqual([{ x: 100 }, { y: 50 }]);
    expect(snapArtboard({ x: 120, y: 300, width: 50, height: 10 }, [other], 6, 'move').lines).toEqual([]);
  });
  test('a resize snaps only the dragged sides', () => {
    const r = snapArtboard({ x: 200, y: 0, width: 97, height: 103 }, [{ x: 0, y: 0, width: 300, height: 100 }], 6, 'se');
    expect(r.rect).toEqual({ x: 200, y: 0, width: 100, height: 100 });
    // The west side was not dragged, so it does not move even if near a target.
    expect(snapArtboard({ x: 3, y: 0, width: 50, height: 50 }, [other], 6, 'e').rect.x).toBe(3);
  });
});

describe('moveArtboard', () => {
  const C: Artboard = { id: 'c', name: 'Artboard 3', x: 400, y: 0, width: 10, height: 10 };
  const ids = (l: Artboard[] | null) => l?.map((b) => b.id).join('');
  test('moves a board to an index, the others keep their order', () => {
    expect(ids(moveArtboard([A, B, C], 'a', 2))).toBe('bca');
    expect(ids(moveArtboard([A, B, C], 'c', 0))).toBe('cab');
    expect(ids(moveArtboard([A, B, C], 'b', 0))).toBe('bac');
  });
  test('clamps the index; null when nothing would change or the board is unknown', () => {
    expect(ids(moveArtboard([A, B, C], 'a', 9))).toBe('bca');
    expect(ids(moveArtboard([A, B, C], 'c', -3))).toBe('cab');
    expect(moveArtboard([A, B, C], 'b', 1)).toBeNull();
    expect(moveArtboard([A, B, C], 'z', 0)).toBeNull();
  });
  test('does not change the input', () => {
    const list = [A, B, C];
    moveArtboard(list, 'a', 2);
    expect(ids(list)).toBe('abc');
  });
});
