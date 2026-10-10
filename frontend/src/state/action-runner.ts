import type { ActionId } from '../input/keybindings';

/**
 * action-runner — lets the menu bar run a shortcut-registry action (zoom,
 * rotate, fill, symmetry, …) without a key press. The canvas owns how each
 * action runs (it needs the view size, the eraser hold, …) and registers its
 * runner on mount; menus call `runAction`.
 */

let runner: ((id: ActionId) => boolean) | null = null;

export function registerActionRunner(fn: ((id: ActionId) => boolean) | null): void {
  runner = fn;
}

/** Run `id` as if its shortcut were pressed. False when nothing ran it. */
export function runAction(id: ActionId): boolean {
  return runner?.(id) ?? false;
}
