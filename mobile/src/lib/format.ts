// Display formatting shared across screens. Storage formats (YYYY-MM-DD,
// ISO timestamps) are unchanged — these are only for what people read.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

/** 15 Dec 2026 — unambiguous for both Indian (DD/MM) and other readers. */
export function formatDisplayDate(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** 15 Dec 2026, 14:05 */
export function formatDisplayDateTime(d: Date): string {
  return `${formatDisplayDate(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Stored ISO timestamp → '15 Dec 2026, 14:05' in the phone's local time. */
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : formatDisplayDateTime(d);
}

/** A value in the change history: stored times read as '15 Dec 2026, 14:05', anything else as is. */
export function formatHistoryValue(v: string | null): string {
  if (v === null) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatStoredDate(v);
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? formatTimestamp(v) : v;
}

/** '09:07' for a time earlier today, '15 Dec 2026, 14:05' otherwise. */
export function formatTimeOrTimestamp(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toDateString() === now.toDateString() ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : formatDisplayDateTime(d);
}

/** Stored ISO timestamp → '15 Dec 2026' in the phone's local time. */
export function formatTimestampDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : formatDisplayDate(d);
}

/** A lot's code as people know it: the L-code, else the older LOT number. */
export function lotCode(lot: { l_code?: string | null; lot_number?: string | null }): string {
  return lot.l_code || lot.lot_number || '—';
}

/** Stored 'YYYY-MM-DD' → '15 Dec 2026'. Returns the input unchanged if it isn't that shape. */
export function formatStoredDate(value: string | null | undefined): string {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
