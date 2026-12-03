import { beforeEach, describe, expect, test } from 'bun:test';
import {
  type GuideHistoryEntry,
  addGuide,
  beginGuideEdit,
  clearGuides,
  commitGuideEdit,
  guidesState,
  moveGuide,
  registerGuideHistory,
  reframeGuides,
  removeGuide,
  resetGuides,
  withGuideHistory,
} from './guides-store';

/**
 * Undo/redo for guides. The interesting case is a *drag*: dozens of pointermove
 * mutations have to collapse into one step, or undo replays the drag backwards
 * one frame at a time.
 *
 * Run with `bun run test` (from `frontend/`).
 */

let stack: GuideHistoryEntry[] = [];

beforeEach(() => {
  resetGuides();
  stack = [];
  registerGuideHistory((e) => stack.push(e));
});

const undoLast = () => stack[stack.length - 1].undo();
const redoLast = () => stack[stack.length - 1].redo();

describe('withGuideHistory', () => {
  test('adding a guide is one undoable step', () => {
    withGuideHistory(() => addGuide(10, 20, 0));
    expect(guidesState.lines).toHaveLength(1);
    expect(stack).toHaveLength(1);
    undoLast();
    expect(guidesState.lines).toHaveLength(0);
    redoLast();
    expect(guidesState.lines).toHaveLength(1);
    expect(guidesState.lines[0].x).toBe(10);
  });

  test('clearing several guides comes back as all of them', () => {
    addGuide(1, 2, 0);
    addGuide(3, 4, 0);
    withGuideHistory(() => clearGuides());
    expect(guidesState.lines).toHaveLength(0);
    undoLast();
    expect(guidesState.lines).toHaveLength(2);
  });

  test('deleting one guide leaves the others alone on undo', () => {
    const keep = addGuide(1, 2, 0);
    const drop = addGuide(3, 4, 0);
    withGuideHistory(() => removeGuide(drop));
    expect(guidesState.lines).toHaveLength(1);
    undoLast();
    expect(guidesState.lines.map((l) => l.id).sort()).toEqual([keep, drop].sort());
  });

  test('a change that changes nothing records no step', () => {
    addGuide(1, 2, 0);
    withGuideHistory(() => {});
    expect(stack).toHaveLength(0);
  });
});

describe('drag transactions', () => {
  test('a whole drag is ONE step, not one per move', () => {
    const id = addGuide(0, 100, 0);
    stack = [];
    beginGuideEdit();
    for (let y = 100; y <= 300; y += 10) moveGuide(id, 0, y); // 21 mutations
    commitGuideEdit();
    expect(stack).toHaveLength(1);
    expect(guidesState.lines[0].y).toBe(300);
    undoLast();
    expect(guidesState.lines[0].y).toBe(100); // back to where the drag started
  });

  test('a guide created and dragged in one gesture undoes away entirely', () => {
    beginGuideEdit();
    const id = addGuide(0, -20, 0); // created out in the ruler band
    moveGuide(id, 0, 250);
    commitGuideEdit();
    expect(guidesState.lines).toHaveLength(1);
    undoLast();
    expect(guidesState.lines).toHaveLength(0);
    redoLast();
    expect(guidesState.lines).toHaveLength(1);
    expect(guidesState.lines[0].y).toBe(250);
  });

  test('a drag that moved nothing records no step', () => {
    const id = addGuide(0, 100, 0);
    stack = [];
    beginGuideEdit();
    moveGuide(id, 0, 100);
    commitGuideEdit();
    expect(stack).toHaveLength(0);
  });

  test('commit without begin is harmless', () => {
    addGuide(0, 100, 0);
    stack = [];
    expect(() => commitGuideEdit()).not.toThrow();
    expect(stack).toHaveLength(0);
  });

  test('the snapshot does not alias the store', () => {
    const id = addGuide(0, 100, 0);
    beginGuideEdit();
    moveGuide(id, 0, 400);
    commitGuideEdit();
    moveGuide(id, 0, 999); // mutate again after the step was recorded
    undoLast();
    expect(guidesState.lines[0].y).toBe(100);
  });
});

describe('without a registered history', () => {
  test('guide edits still work, they are just not undoable', () => {
    registerGuideHistory(null);
    expect(() => withGuideHistory(() => addGuide(1, 2, 0))).not.toThrow();
    expect(guidesState.lines).toHaveLength(1);
  });
});

describe('reframeGuides (canvas size / image size)', () => {
  test('shift moves every guide, backward restores it', () => {
    addGuide(10, 20, 0);
    addGuide(30, 40, Math.PI / 2);
    const r = reframeGuides(1, 1, 100, -5);
    r.forward();
    expect(guidesState.lines.map((l) => [l.x, l.y])).toEqual([[110, 15], [130, 35]]);
    r.backward();
    expect(guidesState.lines.map((l) => [l.x, l.y])).toEqual([[10, 20], [30, 40]]);
    r.forward(); // redo is repeatable
    expect(guidesState.lines[0].x).toBe(110);
  });

  test('a non-uniform scale keeps a diagonal guide on the same artwork', () => {
    addGuide(0, 0, Math.PI / 4); // through (0,0) and (10,10)
    reframeGuides(2, 1, 0, 0).forward();
    const g = guidesState.lines[0];
    // (10,10) is now (20,10): the guide must pass through it.
    expect(Math.abs(Math.tan(g.angle) - 0.5)).toBeLessThan(1e-9);
  });
});
