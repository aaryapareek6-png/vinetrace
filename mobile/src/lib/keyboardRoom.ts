// Keeping the box being typed in above the phone keyboard. Newer Android
// draws the app under the keyboard instead of shrinking it, so the page has to
// work out for itself how far to scroll.

/** Space left between the box and the top of the keyboard (room for a hint or error line). */
export const KEYBOARD_MARGIN = 24;

/**
 * Where the page should scroll so a box ending at `fieldBottom` (screen
 * position) shows above a keyboard starting at `keyboardTop`, or null when it
 * is already visible. `offset` is how far the page is scrolled now.
 */
export function scrollToReveal(fieldBottom: number, keyboardTop: number, offset: number, margin = KEYBOARD_MARGIN): number | null {
  if (keyboardTop <= 0) return null;
  const hidden = fieldBottom + margin - keyboardTop;
  return hidden > 0 ? offset + hidden : null;
}
