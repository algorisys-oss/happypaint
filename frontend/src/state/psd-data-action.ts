import { askConfirm } from '../components/ask-dialog/ask';
import { psdDataBytes, removePsdData } from './document-store';
import { flashNotice } from './ui-store';

/** "12.3 MB" / "840 KB". */
export function formatBytes(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
}

/**
 * Image ▸ Remove Photoshop data… (v0.241.24): drop what a PSD import kept so
 * untouched layers go back to Photoshop exactly (storage/psd/slim.ts), for a
 * drawing that won't go back. Asks first — it can't be undone.
 */
export async function removePhotoshopData(): Promise<void> {
  const bytes = await psdDataBytes();
  if (!bytes) {
    flashNotice('This drawing has no Photoshop data.', 2500);
    return;
  }
  const ok = await askConfirm({
    title: 'Remove Photoshop data?',
    message:
      `This drawing keeps ${formatBytes(bytes)} of Photoshop’s own data, so layers you haven’t painted on go back to Photoshop exactly as they came. ` +
      'Removing it makes the drawing smaller and changes nothing you see here. Exporting it as PSD then writes a new file: ' +
      'text, smart objects and effects happypaint can’t edit go out as pixels, and 16-bit or CMYK values as 8-bit RGB. This can’t be undone.',
    confirmLabel: 'Remove',
    danger: true,
  });
  if (!ok) return;
  const freed = await removePsdData();
  flashNotice(`Photoshop data removed (${formatBytes(freed)}).`, 3000);
}
