import { describe, expect, test } from 'bun:test';
import { answerAsk, askConfirm, askText, currentAsk } from './ask';

describe('ask', () => {
  test('askText resolves the trimmed text on submit', async () => {
    const p = askText({ title: 'Rename drawing', initial: 'Old' });
    expect(currentAsk()?.kind).toBe('text');
    expect(currentAsk()?.initial).toBe('Old');
    answerAsk('  New name  ');
    expect(await p).toBe('New name');
    expect(currentAsk()).toBeNull();
  });

  test('askText resolves null on cancel or blank text', async () => {
    const a = askText({ title: 'Rename' });
    answerAsk(null);
    expect(await a).toBeNull();
    const b = askText({ title: 'Rename' });
    answerAsk('   ');
    expect(await b).toBeNull();
  });

  test('askConfirm resolves true on confirm, false on cancel', async () => {
    const yes = askConfirm({ title: 'Delete?' });
    expect(currentAsk()?.kind).toBe('confirm');
    answerAsk(true);
    expect(await yes).toBe(true);
    const no = askConfirm({ title: 'Delete?' });
    answerAsk(null);
    expect(await no).toBe(false);
  });

  test('a new ask cancels the one still open', async () => {
    const first = askConfirm({ title: 'Delete A?' });
    const second = askText({ title: 'Rename B' });
    expect(await first).toBe(false);
    expect(currentAsk()?.title).toBe('Rename B');
    answerAsk('B2');
    expect(await second).toBe('B2');
  });

  test('answering with nothing open is a no-op', () => {
    expect(() => answerAsk(true)).not.toThrow();
    expect(currentAsk()).toBeNull();
  });
});
