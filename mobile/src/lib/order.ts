// Steps in the wrong order (test finding 22): a step dated before the step
// it follows is asked about, never refused (any date is allowed).

const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLACK_MS = 5 * 60 * 1000; // clocks and typing are a few minutes off

/** Is `step` dated before `previous`? Missing or unreadable dates: no. */
export function comesBefore(step: string | null | undefined, previous: string | null | undefined): boolean {
  if (!step || !previous) return false;
  if (Number.isNaN(Date.parse(step)) || Number.isNaN(Date.parse(previous))) return false;
  // A plain date has no time: compare by day.
  if (PLAIN_DATE.test(step) || PLAIN_DATE.test(previous)) return day(step) < day(previous);
  return Date.parse(step) < Date.parse(previous) - SLACK_MS;
}

function day(s: string): string {
  if (PLAIN_DATE.test(s)) return s;
  const d = new Date(s);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
