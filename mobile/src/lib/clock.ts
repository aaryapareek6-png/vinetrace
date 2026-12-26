// The time a record is stamped with. Normally the real time. While an Admin
// is typing in old paper records ("Entering old records" on Home), it is the
// chosen day with the current time of day, so lab results, approvals,
// weighing, belt taps and new forms land on that day instead of today.
// Times the app keeps for itself (created_at, sync, logins) stay real.

let pastDay: string | null = null; // YYYY-MM-DD while entering old records
const listeners = new Set<() => void>();

const isDay = (d: string | null): d is string =>
  !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00`));

/** The chosen day with the real time of day. */
export function pastNow(day: string, real: Date = new Date()): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, real.getHours(), real.getMinutes(), real.getSeconds());
}

export function setPastDay(day: string | null): void {
  pastDay = isDay(day) ? day : null;
  listeners.forEach((f) => f());
}

export function getPastDay(): string | null {
  return pastDay;
}

export function isEnteringOldRecords(): boolean {
  return pastDay !== null;
}

/** "Now" for a record's own time. */
export function workNow(): Date {
  return pastDay ? pastNow(pastDay) : new Date();
}

export function workNowIso(): string {
  return workNow().toISOString();
}

export function onClockChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
