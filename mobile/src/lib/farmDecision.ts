// Approving a plot and fixing its rate is one entry (owner, 25 Dec 2026): on a
// farm visit, or on its own. Before, it was two forms one after the other.
// Pure: `node --test` runs it.

import { parseNumeric, validateNonNegative } from './validation.ts';
import type { FieldSurveyWithFarmer, PurchaseDecision } from './types';

export interface FarmDecision {
  /** '': not decided yet. */
  decision: PurchaseDecision | '';
  rate: string;
  reason: string;
}

export const NOT_DECIDED: FarmDecision = { decision: '', rate: '', reason: '' };

/** What still stops it from being saved, as translation keys. Nothing for a plot not decided. */
export function decisionProblems(d: FarmDecision): { rate?: string; reason?: string } {
  if (d.decision === 'BOUGHT') {
    if (!d.rate.trim()) return { rate: 'edit.required' };
    const n = parseNumeric(d.rate);
    const bad = n === null ? 'edit.notNumber' : validateNonNegative(n);
    return bad ? { rate: bad } : {};
  }
  if (d.decision === 'NOT_BOUGHT' && !d.reason.trim()) return { reason: 'edit.required' };
  return {};
}

/** Selected and still open: nobody has bought, refused, dropped or ended it. */
export function awaitsDecision(
  s: Pick<FieldSurveyWithFarmer, 'review_status' | 'has_pre_sampling' | 'pre_sampling_decision' | 'has_sampling_purchase'> & { plot_ended_date?: string | null }
): boolean {
  return s.review_status === 'APPROVED' && !(s.has_pre_sampling && s.pre_sampling_decision === 'REJECTED') && !s.has_sampling_purchase && !s.plot_ended_date;
}
