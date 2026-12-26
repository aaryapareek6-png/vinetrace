// "Is this number unusual for here?" without fixed limits: compared with the
// values saved on this phone before. Only warns (the person can save anyway),
// and only once there are enough past values to know what usual is.

import { getRecentNumbers, NumberSource } from './db';

/** Past values needed before anything is called unusual. */
const MIN_HISTORY = 5;
/** Amounts: more than this many times the usual, or less than usual divided by it. */
const AMOUNT_FACTOR = 2.5;
/** Temperatures: more than this many degrees from the usual. */
const TEMP_DIFF = 5;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The usual value if `value` is far from it, else null. */
export async function unusualAmount(source: NumberSource, value: number | null): Promise<number | null> {
  if (value === null || value <= 0) return null;
  const past = await getRecentNumbers(source);
  if (past.length < MIN_HISTORY) return null;
  const usual = median(past);
  if (usual <= 0) return null;
  return value > usual * AMOUNT_FACTOR || value < usual / AMOUNT_FACTOR ? usual : null;
}

export async function unusualTemp(source: NumberSource, value: number | null): Promise<number | null> {
  if (value === null) return null;
  const past = await getRecentNumbers(source);
  if (past.length < MIN_HISTORY) return null;
  const usual = median(past);
  return Math.abs(value - usual) > TEMP_DIFF ? usual : null;
}

/** "2,400" style, at most 2 decimals. */
export function formatAmount(n: number): string {
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

// Which destinations count as Europe (the UK too): lib/destination.ts.
export { isEuDestination } from './destination';