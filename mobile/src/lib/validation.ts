// Section 15 Gap #7 / Section 15A #5: numeric fields must enforce realistic
// ranges at entry time so mistakes are caught before the trip back to the
// office, not after.

export const BRIX_MIN = 12.0;
export const BRIX_MAX = 22.0;
export const BERRY_DIAMETER_MIN = 14;
export const BERRY_DIAMETER_MAX = 24;

export function parseNumeric(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Number boxes keep only what a number can hold, so "2.5.1" or "12a" never
 * reach the database. Commas are dropped, not turned into a decimal point:
 * "2,500" here means two thousand five hundred. Marathi digits (१८.५) become 18.5.
 */
export function cleanNumber(text: string, kind: 'whole' | 'decimal' | 'signed'): string {
  // A minus anywhere counts (on a phone it is easy to tap it after the digits).
  const latin = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  const negative = kind === 'signed' && text.includes('-');
  let s = latin.replace(kind === 'whole' ? /[^0-9]/g : /[^0-9.]/g, '');
  if (kind !== 'whole') {
    const dot = s.indexOf('.');
    if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
  }
  return (negative ? '-' : '') + s;
}

export function validateBrix(value: number | null): string | null {
  if (value === null) return 'error.required';
  if (value < 0) return 'error.negative';
  if (value < BRIX_MIN || value > BRIX_MAX) return 'error.brixRange';
  return null;
}

export function validateBerryDiameter(value: number | null): string | null {
  if (value === null) return 'error.required';
  if (value < 0) return 'error.negative';
  if (value < BERRY_DIAMETER_MIN || value > BERRY_DIAMETER_MAX) return 'error.diameterRange';
  return null;
}

export function validateNonNegative(value: number | null): string | null {
  if (value === null) return null; // optional field
  if (value < 0) return 'error.negative';
  return null;
}
