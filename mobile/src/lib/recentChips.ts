// Past entries shown as tap-chips under a text box (owner, Dec 2026: "once put,
// the list should come so we can just click previous results"). Nothing
// typed: the newest few. Typing: every past entry that matches, starts-with
// first, so an old village is one tap away after two letters.

export const CHIPS_IDLE = 3;
export const CHIPS_TYPING = 4;

/** `all`: past values, newest first. */
export function pickChips(all: string[], typed: string): string[] {
  const q = typed.trim().toLowerCase();
  if (!q) return all.slice(0, CHIPS_IDLE);
  const starts = all.filter((v) => v.toLowerCase().startsWith(q));
  const contains = all.filter((v) => !v.toLowerCase().startsWith(q) && v.toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, CHIPS_TYPING);
}
