// What was seen on the grapes: taps kept as 'MEALYBUG,SUGAR_CRACK', with words
// beside them. Pure: `node --test` runs it.

import { DEFECT_OPTIONS } from '../data/options.ts';

interface Seen {
  seen?: string | null;
  notes: string | null;
}

export const seenKeys = (seen: string | null | undefined): string[] => (seen ?? '').split(',').map((k) => k.trim()).filter(Boolean);

/** The next ticks: "None" goes alone. */
export function toggleSeen(before: string[], after: string[]): string[] {
  return after.includes('NONE') && !before.includes('NONE') ? ['NONE'] : after.filter((k) => k !== 'NONE');
}

const join = (names: string[], notes: string | null) => [names.join(', '), notes?.trim()].filter(Boolean).join('. ') || null;

/** "Mealybug, Sugar crack. Told the farmer to spray" in the app's language. */
export const seenText = (v: Seen, t: (key: string) => string) =>
  join(seenKeys(v.seen).map((k) => t(DEFECT_OPTIONS.find((o) => o.key === k)?.labelKey ?? k)), v.notes);

/** The same for the papers, which are in English. */
export const seenEnglish = (v: Seen) =>
  join(seenKeys(v.seen).map((k) => (k === 'NONE' ? 'Nothing wrong' : k[0] + k.slice(1).toLowerCase().replace(/_/g, ' '))), v.notes);
