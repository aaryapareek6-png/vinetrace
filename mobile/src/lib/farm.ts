// Farm rules shared by the survey, the visits and the Farms list (the owner's new
// flow, 22 Dec 2026). Pure: `node --test` runs it.

/** "Ramesh Pawar, Plot 2". Surveys from before plots had names keep the name alone. */
export function farmTitle(s: { farmer_full_name: string; plot_name?: string | null }): string {
  const plot = (s.plot_name ?? '').trim();
  return plot ? `${s.farmer_full_name}, ${plot}` : s.farmer_full_name;
}

/** The plot was ended and all its grapes have left in containers: nothing about it waits any more. */
export const plotFinished = (s: { plot_ended_date?: string | null; has_lot_not_loaded?: number }): boolean => !!s.plot_ended_date && !s.has_lot_not_loaded;

/** Names to tap for a farmer's plot: the ones used before, then the next free "Plot N". */
export function plotChoices(used: string[]): string[] {
  const taken = new Set(used.map((p) => p.trim().toLowerCase()));
  let n = 1;
  while (taken.has(`plot ${n}`)) n += 1;
  return [...used, `Plot ${n}`];
}

export type SpraySchedule = 'GOOD' | 'BAD' | 'NOT_SEEN';
export type EuDoubt = 'spray' | 'sprayUnknown' | 'quality';

/** The owner: EU only if the spray schedule and the quality are good. A warning, never a block. */
export function euDoubts(market: string | null | undefined, spray: string | null | undefined, defects: string | null | undefined): EuDoubt[] {
  if (market !== 'SAMPLING_EU') return [];
  const doubts: EuDoubt[] = [];
  if (spray === 'BAD') doubts.push('spray');
  else if (spray !== 'GOOD') doubts.push('sprayUnknown');
  if ((defects ?? '').split(',').some((d) => d && d !== 'NONE')) doubts.push('quality');
  return doubts;
}

const plain = (x: string | null | undefined) => (x ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Nobody approves their own survey; the owner may, being the last word. */
export function mayApprove(surveyor: string | null | undefined, who: { name: string | null | undefined; owner: boolean; duty: boolean }): boolean {
  if (!who.duty) return false;
  return who.owner || !plain(surveyor) || plain(surveyor) !== plain(who.name);
}
