// Numbering rules from the owner (21 Dec 2026).
//  - Lot code (L-code): week number + day of the week. L-0403 = week 4,
//    day 3 (Wednesday; Monday is day 1). Weeks are ISO weeks.
//  - Pallet numbers: 1 to 1000 in a row, then 1 again.

const pad2 = (n: number) => String(n).padStart(2, '0');

/** ISO week number (weeks start Monday; week 1 holds the first Thursday). */
export function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * The lot code for a day. A second lot on the same day gets a letter
 * (L-0403A, L-0403B…) so every lot stays traceable on its own.
 */
export function lotCodeFor(date: Date, used: string[]): string {
  const base = `L-${pad2(isoWeek(date))}${pad2(date.getDay() || 7)}`;
  const taken = new Set(used.map((c) => c.trim().toUpperCase()));
  if (!taken.has(base)) return base;
  for (let i = 0; i < 26; i++) {
    const code = base + String.fromCharCode(65 + i);
    if (!taken.has(code)) return code;
  }
  return base;
}

/** The pallet number after the last one made: 1 to 1000, then 1 again. */
export function nextPalletNumber(last: string | null): string {
  const n = last ? parseInt(last.trim(), 10) : NaN;
  if (!Number.isFinite(n) || n < 1 || n >= 1000) return '1';
  return String(n + 1);
}
