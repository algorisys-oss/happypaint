import { afterEach, describe, expect, test } from 'bun:test';
import { saveFile, saveFileAs, type SaveFormat } from './save-file';

const FORMAT: SaveFormat = { description: 'HappyPaint document', mime: 'application/x-happypaint', ext: '.happypaint' };
const g = globalThis as Record<string, unknown>;

/** A fake showSaveFilePicker whose handles record what was written to them. */
function fakePicker(answers: (string | 'cancel')[]) {
  const writes: { file: string; text: string }[] = [];
  let opened = 0;
  g.showSaveFilePicker = async () => {
    const answer = answers[opened++];
    if (answer === undefined || answer === 'cancel') throw new DOMException('cancelled', 'AbortError');
    return {
      name: answer,
      createWritable: async () => {
        let text = '';
        return {
          write: async (b: Blob) => void (text = await b.text()),
          close: async () => void writes.push({ file: answer, text }),
        };
      },
    };
  };
  return { writes, opened: () => opened };
}

/** A fake Tauri bridge implementing the two desktop commands. */
function fakeTauri(answers: (string | null)[]) {
  const files = new Map<string, string>();
  const paths: string[] = [];
  let opened = 0;
  const invoke = async (cmd: string, args: unknown, options?: { headers: Record<string, string> }) => {
    if (cmd === 'pick_save_path') {
      const name = answers[opened++] ?? null;
      if (name === null) return null;
      paths.push(name);
      return { id: paths.length - 1, name: name.split('/').pop() }; // the app returns just the file name
    }
    if (cmd === 'write_save_target') {
      const path = paths[Number(options?.headers['x-save-target'])];
      files.set(path, new TextDecoder().decode(args as Uint8Array));
      return null;
    }
    throw new Error(`unknown command ${cmd}`);
  };
  g.__TAURI__ = { core: { invoke } };
  return { files, opened: () => opened };
}

let n = 0;
const key = () => `doc-${++n}`; // the remembered targets are module state; never reuse a key

afterEach(() => {
  delete g.showSaveFilePicker;
  delete g.__TAURI__;
});

describe('save-file (File System Access)', () => {
  test('Save asks the first time, then writes back to the same file without asking', async () => {
    const p = fakePicker(['cat.happypaint']);
    const k = key();
    expect(await saveFile(new Blob(['v1']), 'cat.happypaint', FORMAT, k)).toEqual({ kind: 'saved', name: 'cat.happypaint' });
    expect(await saveFile(new Blob(['v2']), 'cat.happypaint', FORMAT, k)).toEqual({ kind: 'saved', name: 'cat.happypaint' });
    expect(p.opened()).toBe(1);
    expect(p.writes).toEqual([
      { file: 'cat.happypaint', text: 'v1' },
      { file: 'cat.happypaint', text: 'v2' },
    ]);
  });

  test('Save As always asks, and later Saves go to the newly chosen file', async () => {
    const p = fakePicker(['a.happypaint', 'b.happypaint']);
    const k = key();
    await saveFile(new Blob(['1']), 'x.happypaint', FORMAT, k);
    await saveFileAs(new Blob(['2']), 'x.happypaint', FORMAT, k);
    await saveFile(new Blob(['3']), 'x.happypaint', FORMAT, k);
    expect(p.opened()).toBe(2);
    expect(p.writes.map((w) => `${w.file}=${w.text}`)).toEqual(['a.happypaint=1', 'b.happypaint=2', 'b.happypaint=3']);
  });

  test('cancelling remembers nothing, so the next Save asks again', async () => {
    const p = fakePicker(['cancel', 'later.happypaint']);
    const k = key();
    expect(await saveFile(new Blob(['1']), 'x.happypaint', FORMAT, k)).toEqual({ kind: 'cancelled' });
    expect(await saveFile(new Blob(['2']), 'x.happypaint', FORMAT, k)).toEqual({ kind: 'saved', name: 'later.happypaint' });
    expect(p.opened()).toBe(2);
  });

  test('each drawing keeps its own file', async () => {
    const p = fakePicker(['one.happypaint', 'two.happypaint']);
    const [k1, k2] = [key(), key()];
    await saveFile(new Blob(['a']), 'one.happypaint', FORMAT, k1);
    await saveFile(new Blob(['b']), 'two.happypaint', FORMAT, k2);
    await saveFile(new Blob(['c']), 'one.happypaint', FORMAT, k1);
    expect(p.writes.at(-1)).toEqual({ file: 'one.happypaint', text: 'c' });
  });

  test('Save As without a key (an export) does not become a Save target', async () => {
    const p = fakePicker(['export.psd', 'doc.happypaint']);
    const k = key();
    await saveFileAs(new Blob(['psd']), 'export.psd', FORMAT);
    await saveFile(new Blob(['doc']), 'doc.happypaint', FORMAT, k);
    expect(p.opened()).toBe(2);
  });
});

describe('save-file (desktop)', () => {
  test('uses the native dialog and writes back to the picked path', async () => {
    const t = fakeTauri(['/home/a/cat.happypaint']);
    g.showSaveFilePicker = async () => {
      throw new Error('the desktop must not use the web picker');
    };
    const k = key();
    expect(await saveFile(new Blob(['v1']), 'cat.happypaint', FORMAT, k)).toEqual({ kind: 'saved', name: 'cat.happypaint' });
    await saveFile(new Blob(['v2']), 'cat.happypaint', FORMAT, k);
    expect(t.opened()).toBe(1);
    expect(t.files.get('/home/a/cat.happypaint')).toBe('v2');
  });

  test('cancelling the native dialog saves nothing', async () => {
    const t = fakeTauri([null]);
    expect(await saveFileAs(new Blob(['x']), 'cat.happypaint', FORMAT, key())).toEqual({ kind: 'cancelled' });
    expect(t.files.size).toBe(0);
  });
});
