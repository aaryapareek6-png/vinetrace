// Checks for a farmer added in the app (stage 6). Pure: `node --test` runs it.
// Limits follow the server's farmers_master columns.

/** MH codes compare without case or spaces: ' mh-14-12 004-001 ' is 'MH-14-12004-001'. */
export function normalizeMhCode(s: string): string {
  return s.trim().toUpperCase().replace(/\s+/g, '');
}

/** The MH code as saved: given after the sample (owner, Dec 2026), so empty until then (null). */
export function mhCodeOrNull(s: string | null | undefined): string | null {
  const c = normalizeMhCode(s ?? '');
  return c === '' ? null : c;
}

/** Phone as stored: digits only, without a leading +91 / 91 country code. */
export function normalizePhone(s: string): string {
  const d = s.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
}

export type FarmerProblem = 'name' | 'phone' | 'village' | 'taluka' | 'district' | 'mhCode' | 'ggn' | 'acres' | 'variety';

export interface FarmerInput {
  full_name: string;
  phone_number: string;
  village: string;
  taluka: string;
  district: string;
  mh_code: string | null;
  ggn_number: string | null;
  total_acreage: number | null;
  grape_variety: string;
}

/** Hard errors only (the farmer cannot be saved with these). */
export function farmerProblems(f: FarmerInput): FarmerProblem[] {
  const p: FarmerProblem[] = [];
  const text = (v: string, max: number) => v.trim() !== '' && v.trim().length <= max;
  if (!text(f.full_name, 128)) p.push('name');
  if (!/^\d{10}$/.test(normalizePhone(f.phone_number))) p.push('phone');
  if (!text(f.village, 64)) p.push('village');
  if (!text(f.taluka, 64)) p.push('taluka');
  if (!text(f.district, 64)) p.push('district');
  // Optional: given after the sample. Only too long is wrong.
  if (normalizeMhCode(f.mh_code ?? '').length > 32) p.push('mhCode');
  if (f.ggn_number && f.ggn_number.trim() !== '' && !/^\d{13}$/.test(f.ggn_number.trim())) p.push('ggn');
  if (f.total_acreage === null || !(f.total_acreage >= 0.01 && f.total_acreage <= 999.99)) p.push('acres');
  if (!text(f.grape_variety, 32)) p.push('variety');
  return p;
}

/** The usual grape varieties, then every other one typed before (newest first). */
export const VARIETIES = ['Thompson Seedless', 'Manik Chaman', 'RK', 'Crimson'];
export function varietyChoices(used: string[]): string[] {
  const out = [...VARIETIES];
  for (const v of used.map((x) => x.trim().replace(/\s+/g, ' ')))
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  return out;
}
