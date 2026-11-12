/** True only for controls you TYPE into — text/number/search inputs,
 *  textareas, contenteditable. Range sliders, checkboxes, colour swatches and
 *  buttons return false so global canvas shortcuts keep firing while they hold
 *  focus. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined') return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) {
    const nonText = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);
    return !nonText.has(target.type);
  }
  return false;
}
