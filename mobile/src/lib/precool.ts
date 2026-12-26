// Pre-cooling in two steps (stage 4): a round is started (grid, target,
// time in) and finished later (time out, temperature reached, moisture).
// Moderate or High moisture asks for another round. Pure rules only: no
// React Native or database imports, so `node --test` can run them.

export type Moisture = 'NONE' | 'LOW' | 'MODERATE' | 'HIGH';
export const MOISTURE_LEVELS: Moisture[] = ['NONE', 'LOW', 'MODERATE', 'HIGH'];

/** The parts of a pre-cooling row these rules look at. */
export interface PreCoolLite {
  /** Null on rows saved before rounds existed. */
  round_no: number | null;
  grid_position: string | null;
  entry_time: string | null;
  exit_time: string | null;
  moisture_level: Moisture | null;
  target_temp_celsius: number | null;
}

export function needsAgain(m: Moisture | null): boolean {
  return m === 'MODERATE' || m === 'HIGH';
}

/** Started and not finished. Old rows (no round) were never finished in the app, so they are not open. */
export function isOpenRound(r: PreCoolLite | null): boolean {
  return !!r && r.round_no !== null && !r.exit_time;
}

export type ColdStep = 'start' | 'finish' | 'again' | 'coldStore' | 'load';

/** The one next step for a pallet, or null once it is in a container. */
export function palletColdStep(p: { loaded: boolean; hasColdStore: boolean; latest: PreCoolLite | null }): ColdStep | null {
  if (p.loaded) return null;
  if (p.hasColdStore) return 'load';
  if (!p.latest) return 'start';
  if (isOpenRound(p.latest)) return 'finish';
  if (needsAgain(p.latest.moisture_level)) return 'again';
  return 'coldStore';
}

/** An old row without a round counts as round 1. */
export function nextRoundNo(rounds: Array<{ round_no: number | null }>): number {
  return rounds.reduce((max, r) => Math.max(max, r.round_no ?? 1), 0) + 1;
}

/** `rounds` oldest first; compared with the latest. */
export function startWarnings(rounds: PreCoolLite[], grid: string): Array<'sameGrid' | 'openRound'> {
  const last = rounds[rounds.length - 1];
  if (!last) return [];
  const w: Array<'sameGrid' | 'openRound'> = [];
  if (grid && last.grid_position === grid) w.push('sameGrid');
  if (isOpenRound(last)) w.push('openRound');
  return w;
}

export function coldStoreWarnings(latest: PreCoolLite | null): Array<'notFinished' | 'moisture'> {
  if (!latest) return [];
  if (isOpenRound(latest)) return ['notFinished'];
  return needsAgain(latest.moisture_level) ? ['moisture'] : [];
}

/** Shorter than this is questioned (not refused). */
export const MIN_PRECOOL_MS = 15 * 60 * 1000;

export function finishWarnings(f: {
  entryIso: string | null;
  exitIso: string;
  exitTemp: number | null;
  targetTemp: number | null;
}): Array<'outBeforeIn' | 'aboveTarget' | 'tooShort'> {
  const w: Array<'outBeforeIn' | 'aboveTarget' | 'tooShort'> = [];
  if (f.entryIso && Date.parse(f.exitIso) < Date.parse(f.entryIso)) w.push('outBeforeIn');
  // Pre-cooling takes hours; a few minutes is usually a wrong tap or time.
  else if (f.entryIso && Date.parse(f.exitIso) - Date.parse(f.entryIso) < MIN_PRECOOL_MS) w.push('tooShort');
  if (f.exitTemp !== null && f.targetTemp !== null && f.exitTemp > f.targetTemp) w.push('aboveTarget');
  return w;
}

/** Whole hours and minutes between two times; never negative. */
export function elapsedParts(fromIso: string, nowIso: string): { h: number; m: number } {
  const mins = Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(fromIso)) / 60000));
  return { h: Math.floor(mins / 60), m: mins % 60 };
}

/** The pallet list's columns for its latest pre-cooling round (`pc_*`). */
export interface PalletPreCoolCols {
  container_number: string | null;
  has_cold_storage: number;
  pc_id: string | null;
  pc_round: number | null;
  pc_grid: string | null;
  pc_entry: string | null;
  pc_exit: string | null;
  pc_moisture: Moisture | null;
  pc_target: number | null;
}

export function latestFromRow(p: PalletPreCoolCols): PreCoolLite | null {
  if (!p.pc_id) return null;
  return {
    round_no: p.pc_round,
    grid_position: p.pc_grid,
    entry_time: p.pc_entry,
    exit_time: p.pc_exit,
    moisture_level: p.pc_moisture,
    target_temp_celsius: p.pc_target,
  };
}

/** `palletColdStep` for a row of the pallet list. */
export function palletRowStep(p: PalletPreCoolCols): ColdStep | null {
  return palletColdStep({ loaded: !!p.container_number, hasColdStore: !!p.has_cold_storage, latest: latestFromRow(p) });
}

/**
 * The server keeps temperatures as decimal(3,1): -99.9 to 99.9. A typo
 * outside it (100, -120) could never be sent, so the form refuses it.
 */
export const TEMP_LIMIT = 99.9;
export function storableTemp(n: number | null): boolean {
  return n === null || Math.abs(n) <= TEMP_LIMIT;
}
