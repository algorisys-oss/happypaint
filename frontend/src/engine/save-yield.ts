/**
 * save-yield — how a long save hands the main thread back.
 *
 * Autosave reads layers a strip at a time and yields every ~8 ms so drawing
 * stays smooth (v0.205.0). It yielded with `setTimeout(0)`, which browsers clamp
 * to about one call per second in a hidden tab — and the save made when the tab
 * hides (switching apps on a tablet, where the OS may then kill the tab) is
 * exactly the one that must finish fast. A full save of a big drawing took
 * minutes hidden (review follow-up N2, 2026-11-11). So:
 *  - hidden, or the last save before leaving: don't yield at all — nobody is
 *    drawing, and finishing is all that matters;
 *  - otherwise yield through a message-channel task, which is not clamped.
 */

/** Should a save skip yielding right now? */
export function saveMustRush(urgent: boolean, visibility: DocumentVisibilityState | undefined): boolean {
  return urgent || visibility === 'hidden';
}

let channel: MessageChannel | null = null;
const waiting: (() => void)[] = [];

/** Resolve on a fresh task, without the timer clamp hidden tabs apply. */
export function yieldToMain(): Promise<void> {
  if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  const port = channel.port2;
  return new Promise<void>((resolve) => {
    waiting.push(resolve);
    port.postMessage(0);
  });
}
