// The quality check done at the gate, on the same page as the weight (owner, 25
// Dec 2026: one person, one entry). Pure: `node --test` runs it.

import { DEFECT_OPTIONS } from '../data/options.ts';
import { parseNumeric } from './validation.ts';

export interface GateQuality {
  brix: string;
  size: string;
  colour: string;
  temp: string;
  /** The "watch out for" ticks: the same list says which defects were seen. */
  watchOut: string[];
}

/** Which readings are empty, as translation keys. */
export function qualityMissing(q: GateQuality): string[] {
  return [
    !q.brix.trim() && 'weightSlip.sampleBrix',
    !q.size.trim() && 'packhouseQc.berrySize',
    !q.colour && 'packhouseQc.colour',
    !q.temp.trim() && 'weightSlip.pulpTemp',
    q.watchOut.length === 0 && 'weightSlip.watchOut',
  ].filter((x): x is string => !!x);
}

/**
 * The readings to save as the lot's quality check. Null when the size and the
 * colour were both left out: then the check was not done here, and the
 * packhouse is asked for it as before.
 */
export function gateCheck(q: GateQuality): { brix: number | null; berry_size_mm: number | null; colour: string | null; pulp_temp_c: number | null; defects: string | null } | null {
  if (!q.size.trim() && !q.colour) return null;
  const defects = q.watchOut.filter((k) => DEFECT_OPTIONS.some((o) => o.key === k));
  return {
    brix: parseNumeric(q.brix),
    berry_size_mm: parseNumeric(q.size),
    colour: q.colour || null,
    pulp_temp_c: parseNumeric(q.temp),
    defects: defects.join(',') || null,
  };
}
