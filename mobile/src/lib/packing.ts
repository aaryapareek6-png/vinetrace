// Rules for packing orders, the day's rejects and the pack-out estimate.
// Pure (no db, no React Native) so they run under node --test.

export type PackStyle = 'POUCH' | 'PUNNET' | 'OTHER';
export const PACK_STYLES: PackStyle[] = ['POUCH', 'PUNNET', 'OTHER'];

/** How an order is named everywhere: its container once known, else buyer and country. */
export function orderName(o: { container_number: string | null; buyer: string; country: string }): string {
  if (o.container_number) return o.container_number;
  return [o.buyer, o.country].filter(Boolean).join(', ');
}

/** "5 kg pouch", "4.5 kg punnet", or the typed name of another box. */
export function boxText(
  o: { box_kg: number | null; box_label: string | null; pack_style: PackStyle | null },
  styleLabel: (s: PackStyle) => string
): string {
  const box = o.box_label?.trim() || (o.box_kg !== null ? `${o.box_kg} kg` : '');
  const style = o.pack_style && o.pack_style !== 'OTHER' ? styleLabel(o.pack_style) : '';
  return [box, style].filter(Boolean).join(' ');
}

/**
 * The package was changed: rows with no box weight, or still with the last
 * package's, get the new one. A weight typed by hand stays.
 */
export function followPack<R extends { boxKg?: string }>(rows: R[], oldKg: number | null, newKg: number): R[] {
  const follows = (r: R) => {
    const kg = (r.boxKg ?? '').trim();
    return !kg || (oldKg !== null && Number(kg) === oldKg);
  };
  return rows.some(follows) ? rows.map((r) => (follows(r) ? { ...r, boxKg: String(newKg) } : r)) : rows;
}

interface OneBox {
  buyer: string;
  country: string;
  created_at: string;
}
/** A time as saved here ("...Z") or as the server gives it back (no Z). */
const at = (iso: string) => Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso.replace(' ', 'T')}Z`);
/** Boxes of one order are saved together, one row each: same buyer, country and moment. */
export const sameOrder = (a: OneBox, b: OneBox): boolean =>
  a.buyer === b.buyer && a.country === b.country && at(a.created_at) === at(b.created_at);

/** The rows of each order together, in the order they came. */
export function orderGroups<O extends OneBox>(rows: O[]): O[][] {
  const out: O[][] = [];
  for (const r of rows) {
    const g = out.find((x) => sameOrder(x[0], r));
    if (g) g.push(r);
    else out.push([r]);
  }
  return out;
}

/**
 * Packed kg = boxes x kg per box, against the lot's net weight. Null when
 * any line has no kg per box (no order, or the order's box has no kg), so
 * nothing looks exact that isn't.
 */
export function packOutEstimate(
  lines: Array<{ boxes: number; boxKg: number | null }>,
  netKg: number
): { packedKg: number; notPackedPct: number; overPacked: boolean } | null {
  if (lines.length === 0 || !(netKg > 0)) return null;
  let packedKg = 0;
  for (const l of lines) {
    if (l.boxKg === null || !(l.boxKg > 0)) return null;
    packedKg += l.boxes * l.boxKg;
  }
  packedKg = Math.round(packedKg * 100) / 100;
  const overPacked = packedKg > netKg;
  const notPackedPct = overPacked ? 0 : Math.round((1 - packedKg / netKg) * 100);
  return { packedKg, notPackedPct, overPacked };
}

/**
 * Kg typed per round, kept to 2 decimals (as the server stores them):
 * blank rows skipped; null if any row isn't a number of at least 0.01.
 */
export function completeKgRounds(rows: string[]): number[] | null {
  const out: number[] = [];
  for (const r of rows) {
    const s = r.trim();
    if (!s) continue;
    const n = Math.round(Number(s) * 100) / 100;
    if (!Number.isFinite(n) || n < 0.01) return null;
    out.push(n);
  }
  return out;
}

/** Total kg x rate, or null while no rate is filled in. */
export function rejectAmount(totalKg: number, ratePerKg: number | null): number | null {
  if (ratePerKg === null) return null;
  return Math.round(totalKg * ratePerKg * 100) / 100;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of a saved time, in the phone's time zone. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const x = new Date(y, m - 1, d - 1);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/**
 * Entries of the last `days` days (today included) grouped by day, newest
 * first. Rejects are often entered, and their rate added, a day or more
 * later, so earlier days stay in reach. Today always has a group.
 */
export function groupRejectsByDay<T extends { reject_date: string }>(
  rejects: T[],
  today: string,
  days: number
): Array<{ day: string; items: T[] }> {
  let first = today;
  for (let i = 1; i < days; i++) first = dayBefore(first);
  const byDay = new Map<string, T[]>([[today, []]]);
  for (const r of rejects) {
    if (r.reject_date < first || r.reject_date > today) continue;
    if (!byDay.has(r.reject_date)) byDay.set(r.reject_date, []);
    byDay.get(r.reject_date)!.push(r);
  }
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([day, items]) => ({ day, items }));
}
