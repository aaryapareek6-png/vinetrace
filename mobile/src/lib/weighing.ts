// Rules for the weight slip at the gate: weighing in rounds, the empty crate
// weight in grams or kg, slip numbers and "watch out for" ticks.
// No React Native or database imports here, so the rules can be tested in
// plain Node (lib/weighing.test.ts).

export type TareUnit = 'g' | 'kg';

/** One time on the scale: a set of crates and what they weighed together. */
export interface WeighRoundInput {
  crates: number;
  grossKg: number;
}

/** A round as typed: text, so a half-typed number is kept as it is. */
export interface RoundText {
  crates: string;
  kg: string;
}

export const EMPTY_ROUND: RoundText = { crates: '', kg: '' };

/**
 * The complete rounds, or null when a row is half filled (crates without
 * kg, or kg without crates). Fully empty rows are left out.
 */
export function completeRounds(rows: RoundText[]): WeighRoundInput[] | null {
  const out: WeighRoundInput[] = [];
  for (const r of rows) {
    if (!r.crates.trim() && !r.kg.trim()) continue;
    const crates = Number(r.crates) || 0;
    const kg = Number(r.kg) || 0;
    // Crates are counted whole: 2.5 would never sync (crates is int on the server).
    if (crates <= 0 || kg <= 0 || !Number.isInteger(crates)) return null;
    out.push({ crates, grossKg: kg });
  }
  return out;
}

const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

export function sumRounds(rounds: WeighRoundInput[]): { crates: number; grossKg: number } {
  return rounds.reduce(
    (t, r) => ({ crates: t.crates + r.crates, grossKg: round(t.grossKg + r.grossKg, 2) }),
    { crates: 0, grossKg: 0 }
  );
}

/** Grapes only: total weight less the empty crates. Never below zero. */
/**
 * Net = weight after the empty crates, less the deduction % (owner, Dec 2026:
 * 7% by default, the slip writer can change it). Old slips have none (null).
 */
export function netWeightKg(grossKg: number, crates: number, tareKgPerCrate: number, deductionPct: number | null = 0): number {
  const afterCrates = grossKg - crates * tareKgPerCrate;
  return Math.max(0, round(afterCrates * (1 - (deductionPct ?? 0) / 100), 2));
}

export const DEFAULT_DEDUCTION_PCT = 7;

/** The deduction box: empty is none; below 0, 100 or more, or not a number is refused (null). */
export function deductionFromText(text: string): number | null {
  const t = text.trim();
  if (t === '') return 0;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
}

export function tareToKg(value: number, unit: TareUnit): number {
  return round(unit === 'g' ? value / 1000 : value, 3);
}

/** The same weight shown in the other unit (switching never reinterprets the number). */
export function convertTare(value: number, from: TareUnit, to: TareUnit): number {
  if (from === to) return value;
  return to === 'g' ? round(value * 1000, 3) : round(value / 1000, 3);
}

/** An empty crate weight that is probably typed in the wrong unit. */
export function tareWarning(value: number | null, unit: TareUnit): 'lightG' | 'heavyG' | 'heavyKg' | null {
  if (value === null) return null;
  if (unit === 'g') {
    if (value < 100) return 'lightG';
    if (value > 3000) return 'heavyG';
    return null;
  }
  return value > 3 ? 'heavyKg' : null;
}

const DIGITS = /^\d+$/;

/** One more than the highest all-digit slip number, at least four digits. */
export function nextSlipNumber(existing: Array<string | null>): string {
  const max = existing.reduce((m, s) => {
    const v = (s ?? '').trim();
    if (!DIGITS.test(v)) return m;
    const n = parseInt(v, 10);
    return n > m ? n : m;
  }, 0);
  return String(max + 1).padStart(4, '0');
}

/** "457" and "0457" are the same slip; other codes compare without case or spaces. */
export function sameSlipNumber(a: string, b: string): boolean {
  const x = a.trim();
  const y = b.trim();
  if (DIGITS.test(x) && DIGITS.test(y)) return parseInt(x, 10) === parseInt(y, 10);
  const norm = (s: string) => s.toUpperCase().replace(/\s+/g, '');
  return norm(x) === norm(y);
}

/** Problems someone saw on the grapes, passed on to the packhouse. */
export const WATCH_OUT_OPTIONS: Array<{ key: string; labelKey: string }> = [
  { key: 'SUNBURN', labelKey: 'defect.sunburn' },
  { key: 'WATER_BERRY', labelKey: 'defect.waterBerry' },
  { key: 'SUGAR_CRACK', labelKey: 'defect.sugarCrack' },
  { key: 'POWDERY_MILDEW', labelKey: 'defect.powderyMildew' },
  { key: 'MEALYBUG', labelKey: 'defect.mealybug' },
  { key: 'ROT', labelKey: 'watchOut.rot' },
  { key: 'LOOSE_BERRIES', labelKey: 'watchOut.looseBerries' },
  { key: 'WET_BUNCHES', labelKey: 'watchOut.wetBunches' },
  { key: 'CRUSHED_CRATES', labelKey: 'watchOut.crushedCrates' },
  { key: 'OTHER', labelKey: 'watchOut.other' },
  { key: 'NONE', labelKey: 'defect.none' },
];

/** Tap a tick on or off. "None" clears the rest; any problem clears "None". */
export function toggleWatchOut(selected: string[], key: string): string[] {
  if (selected.includes(key)) return selected.filter((k) => k !== key);
  if (key === 'NONE') return ['NONE'];
  return [...selected.filter((k) => k !== 'NONE'), key];
}

export function parseWatchOut(stored: string | null): string[] {
  if (!stored) return [];
  return stored.split(',').map((s) => s.trim()).filter(Boolean);
}

export function formatWatchOut(keys: string[]): string | null {
  return keys.length ? keys.join(',') : null;
}

/** A corrected round as stored in the change history: "round_2_kg" -> round 2, kg. */
export function roundColumn(col: string): { n: number; part: 'crates' | 'kg' } | null {
  const m = /^round_(\d+)_(crates|kg)$/.exec(col);
  return m ? { n: parseInt(m[1], 10), part: m[2] as 'crates' | 'kg' } : null;
}

/** The empty crate weight as typed, in kg; null when empty or not a number. */
export function tareFromText(text: string, unit: TareUnit): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? tareToKg(n, unit) : null;
}

/**
 * Rounds from a kept weight slip draft. Drafts kept before rounds existed
 * hold one crate count and one total weight: they come back as one round.
 */
export function roundsFromDraft(v: { rounds?: RoundText[]; crateCount?: string; gross?: string }): RoundText[] {
  if (v.rounds?.length) return v.rounds;
  if (v.crateCount || v.gross) return [{ crates: v.crateCount ?? '', kg: v.gross ?? '' }];
  return [{ ...EMPTY_ROUND }];
}

/** Everything to watch out for on a lot: survey defects, then harvest and gate ticks. */
export function watchOutKeys(...sources: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const k of sources.flatMap((src) => parseWatchOut(src ?? null))) {
    if (k !== 'NONE' && !out.includes(k)) out.push(k);
  }
  return out;
}
