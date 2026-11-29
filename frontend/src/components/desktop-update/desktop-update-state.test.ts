import { beforeEach, describe, expect, test } from 'bun:test';
import {
  checkDesktopUpdate,
  desktopUpdatesAvailable,
  dismissedVersion,
  dismissUpdate,
  installDesktopUpdate,
  resetDesktopUpdateForTests,
  updatePhase,
} from './desktop-update-state';

const INFO = { version: '0.214.0', current_version: '0.213.2', notes: null };

class FakeChannel<T> {
  static last: FakeChannel<unknown> | null = null;
  onmessage: (m: T) => void = () => {};
  constructor() {
    FakeChannel.last = this as FakeChannel<unknown>;
  }
}

/** A fake Tauri core: records calls, answers check/install as told. */
function fakeCore(opts: { check?: unknown; checkThrows?: boolean; install?: (args: unknown) => Promise<void> } = {}) {
  const calls: string[] = [];
  const core = {
    invoke: async (cmd: string, args?: unknown) => {
      calls.push(cmd);
      if (cmd === 'check_update') {
        if (opts.checkThrows) throw new Error('offline');
        return opts.check === undefined ? INFO : opts.check;
      }
      if (cmd === 'install_update') return opts.install?.(args);
      throw new Error(`unexpected ${cmd}`);
    },
    Channel: FakeChannel as unknown as new <T>() => { onmessage: (m: T) => void },
  };
  return { core, calls };
}

describe('desktop update', () => {
  beforeEach(() => resetDesktopUpdateForTests());

  test('only the desktop app has updates', () => {
    expect(desktopUpdatesAvailable(() => undefined)).toBe(false);
    expect(desktopUpdatesAvailable(() => fakeCore().core)).toBe(true);
  });

  test('a newer version makes the card available', async () => {
    const { core } = fakeCore();
    expect(await checkDesktopUpdate({ core: () => core })).toBe('available');
    expect(updatePhase()).toEqual({ kind: 'available', info: INFO });
  });

  test('no newer version: current, no card', async () => {
    const { core } = fakeCore({ check: null });
    expect(await checkDesktopUpdate({ core: () => core })).toBe('current');
    expect(updatePhase().kind).toBe('idle');
  });

  test('a failed check (offline) changes nothing', async () => {
    const { core } = fakeCore({ checkThrows: true });
    expect(await checkDesktopUpdate({ core: () => core })).toBe('failed');
    expect(updatePhase().kind).toBe('idle');
  });

  test('Later hides it; a manual check shows it again', async () => {
    const { core } = fakeCore();
    await checkDesktopUpdate({ core: () => core });
    dismissUpdate();
    expect(dismissedVersion()).toBe('0.214.0');
    await checkDesktopUpdate({ core: () => core });
    expect(dismissedVersion()).toBe('0.214.0');
    await checkDesktopUpdate({ core: () => core }, true);
    expect(dismissedVersion()).toBeNull();
  });

  test('install saves first, then installs with progress', async () => {
    const order: string[] = [];
    const seen: string[] = [];
    const { core } = fakeCore({
      install: async () => {
        order.push('install');
        const ch = FakeChannel.last as FakeChannel<{ downloaded: number; total: number | null }>;
        ch.onmessage({ downloaded: 5, total: 10 });
        seen.push(updatePhase().kind);
        ch.onmessage({ downloaded: 10, total: 10 });
        seen.push(updatePhase().kind);
      },
    });
    await checkDesktopUpdate({ core: () => core });
    const ok = await installDesktopUpdate({
      core: () => core,
      leave: async () => (order.push('save'), true),
      stay: () => order.push('stay'),
    });
    expect(ok).toBe(true);
    expect(order).toEqual(['save', 'install']);
    expect(seen).toEqual(['downloading', 'installing']);
  });

  test('a failed save installs nothing', async () => {
    const { core, calls } = fakeCore();
    await checkDesktopUpdate({ core: () => core });
    let stayed = false;
    const ok = await installDesktopUpdate({ core: () => core, leave: async () => false, stay: () => (stayed = true) });
    expect(ok).toBe(false);
    expect(stayed).toBe(true);
    expect(calls).not.toContain('install_update');
    expect(updatePhase().kind).toBe('failed');
  });

  test('a failed install returns to the drawing and can be retried', async () => {
    const { core, calls } = fakeCore({ install: async () => { throw new Error('signature mismatch'); } });
    await checkDesktopUpdate({ core: () => core });
    let stayed = false;
    const ok = await installDesktopUpdate({ core: () => core, leave: async () => true, stay: () => (stayed = true) });
    expect(ok).toBe(false);
    expect(stayed).toBe(true);
    const p = updatePhase();
    expect(p.kind).toBe('failed');
    expect(p.kind === 'failed' && p.message).toContain('signature mismatch');
    // Checked again so the Rust side holds the update for "Try again".
    expect(calls.filter((c) => c === 'check_update').length).toBe(2);
  });
});
