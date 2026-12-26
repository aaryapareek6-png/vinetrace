// The plants and the crop on a plot, asked in the survey (owner, 23 Dec 2026).
// Pure: `node --test` runs it.

/** Usual spacings in feet: between rows x between plants. */
export const SPACINGS = ['8 x 5', '9 x 5', '9 x 6', '10 x 5', '10 x 6'];

const SQ_FT_PER_ACRE = 43560;

/** '9 x 5', '9*5', '9X5 ft' -> [9, 5]; null when it is not two numbers. */
export function parseSpacing(text: string | null | undefined): [number, number] | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i.exec(text ?? '');
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a > 0 && b > 0 ? [a, b] : null;
}

/** How many plants fit at this spacing: 9 x 5 ft is 968 on an acre. A suggestion only. */
export function plantsFor(acres: number | null | undefined, spacing: string | null | undefined): number | null {
  const s = parseSpacing(spacing);
  if (!s || !acres || acres <= 0) return null;
  const n = Math.round((acres * SQ_FT_PER_ACRE) / (s[0] * s[1]));
  return n > 0 ? n : null;
}

/** All the export bunches on the plot, when both numbers are known. */
export function totalBunches(plants: number | null, perPlant: number | null): number | null {
  if (!plants || !perPlant) return null;
  const n = Math.round(plants * perPlant);
  return n < 1e8 ? n : null;
}
