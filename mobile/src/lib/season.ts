// Seasons: grapes are bought and shipped from about December to May, so a
// season runs 1 August to 31 July and is named by both years ("2025–26").
// Lists open on the season now and can switch to an older one or to all.

const START_MONTH = 7; // August (0-based)

/** Year the season starts in, for a stored date ('YYYY-MM-DD...') or a Date (phone's local day). */
export function seasonOf(when: string | Date): number {
  let y: number;
  let m: number;
  if (typeof when === 'string') {
    y = Number(when.slice(0, 4));
    m = Number(when.slice(5, 7)) - 1;
  } else {
    y = when.getFullYear();
    m = when.getMonth();
  }
  return m >= START_MONTH ? y : y - 1;
}

export function seasonLabel(start: number): string {
  return `${start}–${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Stored-date range: from (included) to (not included). */
export function seasonRange(start: number): { from: string; to: string } {
  return { from: `${start}-08-01`, to: `${start + 1}-08-01` };
}

/** Every season from the oldest record's to now, newest first. */
export function seasonsBetween(oldest: string | null, now: Date = new Date()): number[] {
  const last = seasonOf(now);
  const first = oldest ? Math.min(seasonOf(oldest), last) : last;
  const out: number[] = [];
  for (let y = last; y >= first; y--) out.push(y);
  return out;
}
