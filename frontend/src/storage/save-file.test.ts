import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { saveFile, saveFileAs, saveFileRendered, saveRendered, type SaveFormat } from './save-file';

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

/** A fake `document` that records `<a download>` clicks (no DOM in bun). */
function fakeDownloads() {
  const files: string[] = [];
  g.document = {
    createElement: () => {
      const a = { href: '', download: '', click: () => void files.push(a.download) };
      return a;
    },
  };
  return files;
}

afterEach(() => {
  delete g.showSaveFilePicker;
  delete g.__TAURI__;
  delete g.document;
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

describe('saveRendered (exports: ask first, then render)', () => {
  test('opens the dialog before rendering, then writes what was rendered', async () => {
    const order: string[] = [];
    const p = fakePicker(['art.png']);
    const inner = g.showSaveFilePicker as (o: unknown) => Promise<unknown>;
    g.showSaveFilePicker = (o: unknown) => (order.push('dialog'), inner(o));
    const out = await saveRendered('art.png', FORMAT, async () => {
      order.push('render');
      return new Blob(['pixels']);
    });
    expect(order).toEqual(['dialog', 'render']);
    expect(out).toEqual({ kind: 'saved', name: 'art.png' });
    expect(p.writes).toEqual([{ file: 'art.png', text: 'pixels' }]);
  });

  test('cancelling the dialog renders nothing and writes nothing', async () => {
    const p = fakePicker(['cancel']);
    let rendered = false;
    const out = await saveRendered('art.png', FORMAT, () => ((rendered = true), new Blob(['x'])));
    expect(out).toEqual({ kind: 'cancelled' });
    expect(rendered).toBe(false);
    expect(p.writes).toEqual([]);
  });

  test('desktop: the native dialog is used for an export', async () => {
    const t = fakeTauri(['C:/Art/The Adventurer.png']);
    const files = fakeDownloads();
    const out = await saveRendered('The Adventurer.png', FORMAT, () => new Blob(['png']));
    expect(out).toEqual({ kind: 'saved', name: 'The Adventurer.png' });
    expect(t.files.get('C:/Art/The Adventurer.png')).toBe('png');
    expect(files).toEqual([]); // nothing went to Downloads
  });

  test('nothing to save (render gives null) writes nothing', async () => {
    const p = fakePicker(['art.png']);
    expect(await saveRendered('art.png', FORMAT, () => null)).toEqual({ kind: 'cancelled' });
    expect(p.writes).toEqual([]);
  });

  test('a dialog that fails (not cancelled) still saves, as a download marked as a fallback', async () => {
    g.showSaveFilePicker = async () => {
      throw new DOMException('no user gesture', 'SecurityError');
    };
    const files = fakeDownloads();
    const out = await saveRendered('art.png', FORMAT, () => new Blob(['x']));
    expect(out).toEqual({ kind: 'downloaded', name: 'art.png', fallback: true });
    expect(files).toEqual(['art.png']);
  });

  test('without any dialog (Firefox, Safari) it downloads, not as a fallback', async () => {
    const files = fakeDownloads();
    expect(await saveRendered('art.png', FORMAT, () => new Blob(['x']))).toEqual({ kind: 'downloaded', name: 'art.png' });
    expect(files).toEqual(['art.png']);
  });
});

describe('saveFileRendered (Save: the dialog before the slow file)', () => {
  // Artist report 2026-12-24: on a 4961×3609 16-bit drawing the Save dialog
  // took 10–15 minutes, because the whole file was built before it opened.
  test('the dialog opens before the file is made', async () => {
    const order: string[] = [];
    const p = fakePicker(['swan.happypaint']);
    const picker = g.showSaveFilePicker as (o: unknown) => Promise<unknown>;
    g.showSaveFilePicker = (o: unknown) => (order.push('dialog'), picker(o));
    const out = await saveFileRendered('swan.happypaint', FORMAT, key(), false, async () => {
      order.push('render');
      return new Blob(['swan']);
    });
    expect(out).toEqual({ kind: 'saved', name: 'swan.happypaint' });
    expect(order).toEqual(['dialog', 'render']);
    expect(p.writes).toEqual([{ file: 'swan.happypaint', text: 'swan' }]);
  });

  test('cancelling the dialog never makes the file', async () => {
    fakePicker(['cancel']);
    let rendered = false;
    const out = await saveFileRendered('x.happypaint', FORMAT, key(), false, async () => ((rendered = true), new Blob(['x'])));
    expect(out).toEqual({ kind: 'cancelled' });
    expect(rendered).toBe(false);
  });

  test('Save writes back without asking; Save As asks again and moves Save there', async () => {
    const p = fakePicker(['a.happypaint', 'b.happypaint']);
    const k = key();
    const r = (t: string) => async () => new Blob([t]);
    await saveFileRendered('x.happypaint', FORMAT, k, false, r('1'));
    await saveFileRendered('x.happypaint', FORMAT, k, false, r('2'));
    await saveFileRendered('x.happypaint', FORMAT, k, true, r('3'));
    await saveFileRendered('x.happypaint', FORMAT, k, false, r('4'));
    expect(p.opened()).toBe(2);
    expect(p.writes.map((w) => `${w.file}=${w.text}`)).toEqual(['a.happypaint=1', 'a.happypaint=2', 'b.happypaint=3', 'b.happypaint=4']);
  });

  test('desktop: the native dialog first, then the file is written to the picked path', async () => {
    const t = fakeTauri(['/home/a/swan.happypaint']);
    let renderedAfter = -1;
    const out = await saveFileRendered('swan.happypaint', FORMAT, key(), true, async () => {
      renderedAfter = t.opened();
      return new Blob(['swan']);
    });
    expect(out).toEqual({ kind: 'saved', name: 'swan.happypaint' });
    expect(renderedAfter).toBe(1);
    expect(t.files.get('/home/a/swan.happypaint')).toBe('swan');
  });

  test('a file that could not be made writes nothing', async () => {
    const p = fakePicker(['x.happypaint']);
    expect(await saveFileRendered('x.happypaint', FORMAT, key(), false, async () => null)).toEqual({ kind: 'cancelled' });
    expect(p.writes).toEqual([]);
  });
});

describe('every file the app hands the user goes through save-file', () => {
  // The bug this guards (reported twice, 2026-12): PNG/JPEG export kept its own
  // `<a download>`, so it dropped files in Downloads after Save had a dialog.
  test('no other module starts its own <a download>', () => {
    const root = join(import.meta.dir, '..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !path.endsWith(join('storage', 'save-file.ts'))) {
          if (/\.download\s*=|setAttribute\(\s*['"]download/.test(readFileSync(path, 'utf8'))) offenders.push(path.slice(root.length + 1));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
