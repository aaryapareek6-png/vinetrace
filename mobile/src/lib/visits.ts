// Repeat farm visits (the owner's chart, Dec 2026): after a farm is approved it is
// visited again after 2, 3 or 4 weeks until harvest. Each saved row is either
// a VISIT that happened or a PLAN (only the next date was set). The next date
// is the one saved last, so an old visit typed in late can still set it or
// keep it. Pure: `node --test` runs it.

import { seasonOf } from './season.ts';
import type { FarmVisitRecord, FieldSurveyWithFarmer } from './types';

export type VisitFarm = Pick<
  FieldSurveyWithFarmer,
  | 'survey_id' | 'farmer_full_name' | 'inspection_date' | 'review_status' | 'has_pre_sampling' | 'pre_sampling_decision'
  | 'has_sampling_purchase' | 'purchase_decision' | 'has_harvest'
> & { plot_ended_date?: string | null };
type Visit = Pick<FarmVisitRecord, 'visit_id' | 'survey_id' | 'kind' | 'visit_date' | 'next_date' | 'created_at'>;

export const VISIT_WEEKS = [2, 3, 4] as const;
/** W2/W3/W4: that many weeks later. KEEP: the date already set. NONE: no more visits. */
export type NextChoice = 'W2' | 'W3' | 'W4' | 'KEEP' | 'DATE' | 'NONE';

/** 'YYYY-MM-DD' plus whole days (counted in UTC, so no clock change can move it). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextDateFor(choice: NextChoice, from: string, picked: string, current: string | null): string | null {
  if (choice === 'NONE') return null;
  if (choice === 'DATE') return picked;
  if (choice === 'KEEP') return current;
  return addDays(from, Number(choice.slice(1)) * 7);
}

/** What was picked for the next visit, as the forms hold it. */
export interface NextPick {
  choice: NextChoice | null;
  /** 'YYYY-MM-DD', used when the choice is DATE. */
  picked: string;
}

export interface VisitPlan {
  /** Someone has chosen: a date, or no more visits. */
  planned: boolean;
  next: string | null;
  lastVisit: string | null;
  count: number;
}

export function planOf(visits: Visit[], surveyId: string): VisitPlan {
  let latest: Visit | null = null;
  let lastVisit: string | null = null;
  let count = 0;
  for (const v of visits) {
    if (v.survey_id !== surveyId) continue;
    if (!latest || v.created_at > latest.created_at) latest = v;
    if (v.kind !== 'VISIT') continue;
    count += 1;
    if (!lastVisit || v.visit_date > lastVisit) lastVisit = v.visit_date;
  }
  return { planned: !!latest, next: latest?.next_date ?? null, lastVisit, count };
}

/** Still being followed: not refused or dropped, and not harvested yet. The owner: the next visit is when a farm is approved, so one waiting for approval counts too. */
export function visitsRunning(s: VisitFarm): boolean {
  return (
    s.review_status !== 'REJECTED' &&
    !(s.has_pre_sampling && s.pre_sampling_decision === 'REJECTED') &&
    !(s.has_sampling_purchase && s.purchase_decision === 'NOT_BOUGHT') &&
    !s.has_harvest &&
    !s.plot_ended_date
  );
}

export type VisitState = 'DUE' | 'COMING' | 'UNPLANNED' | 'ENDED';
export interface VisitRow<F extends VisitFarm = VisitFarm> extends VisitPlan {
  farm: F;
  state: VisitState;
}

const STATES: VisitState[] = ['DUE', 'COMING', 'UNPLANNED', 'ENDED'];

/** Every farm still being followed: due first, then coming, not planned, ended; earliest date first. */
export function visitRows<F extends VisitFarm>(farms: F[], visits: Visit[], today: string): VisitRow<F>[] {
  return farms
    .filter(visitsRunning)
    .map((farm) => {
      const p = planOf(visits, farm.survey_id);
      const state: VisitState = !p.planned ? 'UNPLANNED' : !p.next ? 'ENDED' : p.next <= today ? 'DUE' : 'COMING';
      return { farm, state, ...p };
    })
    // Waiting for approval with no date set: Home already asks to approve it.
    .filter((r) => r.planned || r.farm.review_status === 'APPROVED')
    .sort(
      (a, b) =>
        STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
        (a.next ?? '').localeCompare(b.next ?? '') ||
        a.farm.farmer_full_name.localeCompare(b.farm.farmer_full_name),
    );
}

/** What Home shows: farms due, and this season's farms with no choice made yet. */
export function dueVisits<F extends VisitFarm>(farms: F[], visits: Visit[], today: string): { due: VisitRow<F>[]; unplanned: VisitRow<F>[] } {
  const rows = visitRows(farms, visits, today);
  return {
    due: rows.filter((r) => r.state === 'DUE'),
    unplanned: rows.filter((r) => r.state === 'UNPLANNED' && seasonOf(r.farm.inspection_date) === seasonOf(today)),
  };
}
