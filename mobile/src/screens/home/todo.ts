// "To do now" on Home: every piece of work waiting right now, each one a
// single tap away from the exact form. Built from the same rows the Farms
// list and the Pallets list use, so Home and those screens always agree on
// what comes next.

import { farmTitle, plotFinished } from '../../lib/farm';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { lotCode } from '../../lib/format';
import type { DraftRow } from '../../lib/db';
import type { DraftOpen } from '../../lib/useDraft';
import { Moisture, palletRowStep } from '../../lib/precool';
import { ColdChainStage, FieldSurveyWithFarmer, HarvestTripRow, PalletRow } from '../../lib/types';
import { PipelineStageKey } from '../review/stages';
import { STAGE_DUTY, type Duty } from '../../lib/access';
import { workNow } from '../../lib/clock';
import { dueVisits } from '../../lib/visits';
import { currentSample, labState } from '../../lib/labSample';
import { addDays } from '../../lib/visits';
import { passState } from '../../lib/gatePass';
import { rejectsDue, truckInside } from '../../lib/stock';
import { isDecided } from '../../lib/lotPlan';
import type { FarmVisitRecord, GatePassRow, LabSampleRecord, LotPlanRecord } from '../../lib/types';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export interface NextAction {
  stage: PipelineStageKey;
  labelKey: string;
}

/** The one form a farm is waiting for before its first harvest trip, if any. */
export function nextAction(s: FieldSurveyWithFarmer): NextAction | null {
  if (s.plot_ended_date) return null;
  if (s.review_status !== 'APPROVED') return null; // PENDING handled inline; REJECTED is terminal
  if (s.has_pre_sampling && s.pre_sampling_decision === 'REJECTED') return null;
  // One form approves the plot and fixes the rate (owner, 25 Dec 2026).
  if (!s.has_sampling_purchase) return { stage: 'purchase', labelKey: 'review.startPurchase' };
  if (s.purchase_decision === 'NOT_BOUGHT') return null;
  if (!s.has_pre_harvest) return { stage: 'preHarvest', labelKey: 'review.startPreHarvest' };
  if (!s.has_harvest) return { stage: 'harvest', labelKey: 'review.startHarvest' };
  // From the first harvest on, each trip has its own weight slip and QC
  // (see the trip lines under the row); after QC the work is per pallet.
  return null;
}

/** Where tapping a to-do line goes. */
export type TodoOpen =
  | { kind: 'approve'; surveyId: string }
  | { kind: 'stage'; stage: PipelineStageKey; survey: FieldSurveyWithFarmer; target?: { id: string; label: string } }
  | { kind: 'cold'; palletId: string; label: string; stage: ColdChainStage; finishId?: string }
  | { kind: 'containers' }
  | { kind: 'survey' }
  | { kind: 'newPallet' }
  | { kind: 'packhouse' }
  | { kind: 'newContainer' }
  | { kind: 'newOrder' }
  | { kind: 'dayRejects'; date?: string }
  /** Two small windows: a lot's rejects, and when a truck left. */
  | { kind: 'lotRejects'; lotId: string }
  | { kind: 'truckOut'; lotId: string; truck: string; since: string }
  /** Repeat farm visits: one farm's page, or the list. */
  | { kind: 'visits'; surveyId?: string }
  /** The laboratory: one farm's page, or the list. */
  | { kind: 'lab'; surveyId?: string; step?: 'result' }
  /** Harvest and gate passes: one farm's page, or the list. */
  | { kind: 'harvest'; surveyId?: string };

export interface TodoItem {
  key: string;
  icon: IconName;
  /** Translation key of the job, e.g. 'todo.qc'. */
  titleKey: string;
  /** Who or what it is for: farmer name, lot code, pallet. */
  detail: string;
  /** The same with more to go by, for the worker's list (first line is the title). */
  lines?: string[];
  /** Set when the line stands for several farms. */
  farms?: Array<{ id: string; name: string }>;
  open: TodoOpen;
  /** Packhouse work first (the fruit is waiting), then buying. */
  rank: number;
  /** Oldest first within the same job. */
  since: string;
  /** Started and not saved yet: when the typing was last kept. Shown first. */
  draftAt?: string;
}

function localToday(): string {
  const d = workNow();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function buildTodo(
  surveys: FieldSurveyWithFarmer[],
  trips: HarvestTripRow[],
  pallets: PalletRow[],
  /** Formats a pallet's name, e.g. "Pallet 01, 16 Dec 2026". */
  palletName: (p: PalletRow) => string,
  /** Formats "Trip 2" for a farm's nth trip. */
  tripName: (n: number) => string,
  /** Forms started and not saved (form_drafts). */
  drafts: DraftRow[] = [],
  /** Formats a day for a line, e.g. "16 Dec 2026". */
  formatDay: (day: string) => string = (d) => d,
  /** "moisture high" for a pallet that needs another pre-cooling round. */
  moistureText: (m: Moisture) => string = (m) => m,
  /** "Belt 2". */
  beltName: (n: string) => string = (n) => `Belt ${n}`,
  /** Repeat farm visits, saved and planned (lib/visits.ts). */
  visits: FarmVisitRecord[] = [],
  /** Lab samples (lib/labSample.ts). */
  samples: LabSampleRecord[] = [],
  /** Gate passes with where each truck is (lib/gatePass.ts). */
  passes: GatePassRow[] = [],
  /** The packhouse supervisor's decisions, by lot id (lib/lotPlan.ts). */
  plans: Record<string, LotPlanRecord> = {},
  /** "Gate pass 12, 300 crates". */
  passText: (p: GatePassRow) => string = (p) => p.pass_no,
  /** "In since 14:05". */
  sinceText: (iso: string) => string = (iso) => iso,
): TodoItem[] {
  const items: TodoItem[] = [];
  const waitingForBelt: string[] = [];
  const undecided: string[] = [];
  const waitingForLab: Array<{ id: string; name: string }> = [];
  const today = localToday();

  for (const s of surveys) {
    const name = farmTitle(s);
    if (s.review_status === 'PENDING') {
      items.push({
        key: `approve:${s.survey_id}`, icon: 'clipboard-check-outline', titleKey: 'todo.approve', detail: name,
        open: { kind: 'approve', surveyId: s.survey_id }, rank: 7, since: s.created_at,
      });
      continue;
    }
    const sample = currentSample(samples, s.survey_id);
    const lab = labState(s, sample);
    if (lab === 'RESULT' && !plotFinished(s)) waitingForLab.push({ id: s.survey_id, name });
    // Once harvesting has begun it is too late to ask for a sample; the lot's own warnings remain.
    if (!s.has_harvest && (lab === 'INSTRUCT' || (lab === 'SAMPLE' && (sample?.planned_date ?? '') <= today))) {
      items.push({
        key: `lab:${s.survey_id}`, icon: 'flask-outline', titleKey: lab === 'SAMPLE' ? 'todo.labSample' : 'todo.labInstruct',
        detail: lab === 'SAMPLE' && sample?.planned_date ? `${name}\n${formatDay(sample.planned_date)}` : name,
        open: { kind: 'lab', surveyId: s.survey_id }, rank: lab === 'SAMPLE' ? 6 : 8, since: sample?.planned_date ?? s.created_at,
      });
    }
    const action = nextAction(s);
    const trucks = passes.filter((p) => p.pre_harvest_id === s.pre_harvest_id);
    for (const p of trucks) {
      // The plot was ended: a pass still open was not used.
      if (s.plot_ended_date) break;
      if (passState(p) !== 'OUT' || p.pass_date > today) continue;
      items.push({
        key: `trip:${p.pass_id}`, icon: 'truck-outline', titleKey: 'todo.harvest',
        detail: [p.truck_no, name, formatDay(p.pass_date)].filter(Boolean).join('\n'),
        open: { kind: 'harvest', surveyId: s.survey_id }, rank: 5, since: p.pass_date,
      });
    }
    if (action?.stage === 'harvest') {
      // The gate pass is written from the day before; until then there is nothing to do.
      if ((s.scheduled_harvest_date ?? '').slice(0, 10) <= addDays(today, 1) && !trucks.some((p) => passState(p) !== 'CANCELLED')) {
        items.push({
          key: `gate:${s.survey_id}`, icon: 'truck-outline', titleKey: 'todo.gatePass',
          detail: s.scheduled_harvest_date ? `${name}\n${formatDay(s.scheduled_harvest_date)}` : name,
          open: { kind: 'harvest', surveyId: s.survey_id }, rank: 6, since: s.scheduled_harvest_date ?? s.created_at,
        });
      }
    } else if (action) {
      // Never blocked, but a plot whose lab result is still to come is not urgent.
      const noLab = action.stage === 'purchase' && (lab === 'INSTRUCT' || lab === 'SAMPLE' || lab === 'RESULT');
      const rank = action.stage === 'purchase' && !noLab ? 8 : 10;
      const icon: IconName = action.stage === 'preHarvest' ? 'calendar-clock' : 'clipboard-check-outline';
      items.push({
        key: `${action.stage}:${s.survey_id}`, icon, titleKey: noLab ? 'todo.purchaseNoLab' : `todo.${action.stage}`, detail: name,
        open: { kind: 'stage', stage: action.stage, survey: s }, rank, since: s.created_at,
      });
    }

    // Each harvest trip of this farm: weight slip, quality check, pallet.
    if (!s.has_harvest) continue;
    trips
      .filter((tr) => tr.pre_harvest_id === s.pre_harvest_id)
      .forEach((tr, i) => {
        const trip = tripName(i + 1);
        // Stopped for another lot: stays here until it goes back on a belt.
        if (tr.inward_lot_id && tr.belt_event === 'PAUSE') {
          items.push({
            key: `belt:${tr.inward_lot_id}`, icon: 'pause-circle-outline', titleKey: 'todo.backOnBelt', detail: `${lotCode(tr)}, ${name}`,
            open: { kind: 'packhouse' }, rank: 1, since: tr.belt_at ?? tr.created_at,
          });
        }
        // Packed onto a pallet but the belt still shows it running: a reminder
        // to tap Finished, so the belt is free for the next lot.
        if (tr.inward_lot_id && tr.belt_event === 'ON' && tr.on_pallet) {
          items.push({
            key: `beltdone:${tr.inward_lot_id}`, icon: 'check-circle-outline', titleKey: 'todo.finishOnBelt',
            detail: `${lotCode(tr)}, ${name}${tr.belts_on ? `\n${beltName(tr.belts_on)}` : ''}`,
            open: { kind: 'packhouse' }, rank: 2, since: tr.belt_at ?? tr.created_at,
          });
        }
        if (tr.inward_lot_id && rejectsDue(tr, workNow())) {
          items.push({
            key: `rejects:${tr.inward_lot_id}`, icon: 'scale', titleKey: 'todo.lotRejects', detail: `${lotCode(tr)}, ${name}`,
            open: { kind: 'lotRejects', lotId: tr.inward_lot_id }, rank: 3, since: tr.belt_at ?? tr.created_at,
          });
        }
        if (tr.inward_lot_id && truckInside(tr, workNow())) {
          const truck = tr.vehicle_number ?? lotCode(tr);
          items.push({
            key: `truckout:${tr.inward_lot_id}`, icon: 'truck-outline', titleKey: 'todo.truckOut', detail: `${truck}, ${name}`,
            lines: [truck, name, sinceText(tr.truck_in_at as string)],
            open: { kind: 'truckOut', lotId: tr.inward_lot_id, truck: `${truck}, ${name}`, since: tr.truck_in_at as string }, rank: 6, since: tr.truck_in_at as string,
          });
        }
        // Weighed and waiting in the grids, never on a belt or a pallet yet: counted below.
        if (tr.inward_lot_id && !tr.belt_event && !tr.sent_to_packing_at && !tr.on_pallet) (isDecided(plans[tr.inward_lot_id]) ? waitingForBelt : undecided).push(lotCode(tr));
        if (!tr.inward_lot_id) {
          const pass = trucks.find((p) => p.harvest_id === tr.harvest_id);
          items.push({
            key: `slip:${tr.harvest_id}`, icon: 'truck-outline', titleKey: 'todo.weightSlip', detail: `${name}, ${trip}`,
            lines: [pass?.truck_no, `${name}, ${trip}`, pass ? passText(pass) : null].filter((x): x is string => !!x),
            open: { kind: 'stage', stage: 'unloading', survey: s, target: { id: tr.harvest_id, label: `${trip}, ${name}` } },
            rank: 0, since: tr.departure_time ?? tr.created_at,
          });
        } else if (!tr.qc_done && (tr.sent_to_packing_at || tr.on_pallet)) {
          // Lots still sitting in the grids wait for packing; not work yet.
          items.push({
            key: `qc:${tr.inward_lot_id}`, icon: 'clipboard-check-outline', titleKey: 'todo.qc', detail: `${lotCode(tr)}, ${name}`,
            open: { kind: 'stage', stage: 'packhouseQc', survey: s, target: { id: tr.inward_lot_id, label: lotCode(tr) } },
            rank: 1, since: tr.sent_to_packing_at ?? tr.created_at,
          });
        } else if (tr.qc_done && tr.sent_to_packing_at && !tr.on_pallet) {
          items.push({
            key: `pallet:${tr.inward_lot_id}`, icon: 'package-variant-closed', titleKey: 'todo.pallet', detail: `${lotCode(tr)}, ${name}`,
            open: { kind: 'stage', stage: 'pallet', survey: s, target: { id: tr.inward_lot_id, label: lotCode(tr) } },
            rank: 2, since: tr.received_timestamp ?? tr.created_at,
          });
        }
      });
  }

  // One line for the lots waiting in the grids with no decision, one for the rest (not one per lot: they can wait days).
  for (const [key, titleKey, list] of [['decide', 'todo.decide', undecided], ['waitingBelt', 'todo.waitingBelt', waitingForBelt]] as const) {
    if (list.length === 0) continue;
    items.push({
      key, icon: 'tray-full', titleKey, detail: list.length > 4 ? `${list.length}: ${list.slice(0, 4).join(', ')}…` : list.join(', '),
      open: { kind: 'packhouse' }, rank: 5, since: '',
    });
  }

  // The lab answers after some days: one line for all of them.
  if (waitingForLab.length > 0) {
    items.push({
      key: 'labResults', icon: 'flask-outline', titleKey: 'todo.labResult',
      detail: waitingForLab.length > 3 ? `${waitingForLab.length}: ${waitingForLab.slice(0, 3).map((f) => f.name).join(', ')}…` : waitingForLab.map((f) => f.name).join(', '),
      farms: waitingForLab,
      open: { kind: 'lab' }, rank: 11, since: '',
    });
  }

  for (const p of pallets) {
    const step = palletRowStep(p);
    if (step === null) continue;
    // In pre-cooling: listed in Home's own "In pre-cooling" section with its time.
    if (step === 'finish') continue;
    const name = palletName(p);
    if (step === 'start' || step === 'again') {
      // Same key for a first round and a repeat: the form's unsaved draft uses it too.
      items.push({
        key: `precool:${p.pallet_id}`, icon: 'fan', titleKey: step === 'again' ? 'todo.preCoolAgain' : 'todo.preCool',
        detail: step === 'again' && p.pc_moisture ? `${name}\n${moistureText(p.pc_moisture)}` : name,
        open: { kind: 'cold', palletId: p.pallet_id, label: name, stage: 'PRE_COOLING' }, rank: 3, since: p.pc_exit ?? p.packed_timestamp,
      });
    } else if (step === 'coldStore') {
      items.push({
        key: `cold:${p.pallet_id}`, icon: 'snowflake', titleKey: 'todo.coldStore', detail: name,
        open: { kind: 'cold', palletId: p.pallet_id, label: name, stage: 'COLD_STORAGE' }, rank: 4, since: p.packed_timestamp,
      });
    } else {
      items.push({
        key: `load:${p.pallet_id}`, icon: 'truck-cargo-container', titleKey: 'todo.load', detail: name,
        open: { kind: 'containers' }, rank: 5, since: p.packed_timestamp,
      });
    }
  }

  const visit = dueVisits(surveys, visits, today);
  for (const r of visit.due) {
    items.push({
      key: `visit:${r.farm.survey_id}`, icon: 'map-marker-outline', titleKey: 'todo.visit', detail: `${farmTitle(r.farm)}\n${formatDay(r.next as string)}`,
      open: { kind: 'visits', surveyId: r.farm.survey_id }, rank: 6, since: r.next as string,
    });
  }
  // One line for every farm with no next visit chosen, not one each.
  if (visit.unplanned.length > 0) {
    const names = visit.unplanned.map((r) => farmTitle(r.farm));
    items.push({
      key: 'visitPlan', icon: 'calendar-clock', titleKey: 'todo.visitPlan',
      detail: names.length > 3 ? `${names.length}: ${names.slice(0, 3).join(', ')}…` : names.join(', '),
      farms: visit.unplanned.map((r) => ({ id: r.farm.survey_id, name: farmTitle(r.farm) })),
      open: { kind: 'visits' }, rank: 11, since: '',
    });
  }

  // Unfinished forms come first. One that belongs to a to-do line takes
  // that line's place; the rest get their own line.
  for (const d of drafts) {
    const existing = items.find((i) => i.key === d.draft_key);
    if (existing) {
      existing.draftAt = d.updated_at;
      existing.rank = -1;
      continue;
    }
    let stored: DraftOpen;
    try {
      stored = JSON.parse(d.open_json) as DraftOpen;
    } catch {
      continue;
    }
    let open: TodoOpen | null = null;
    if (stored.kind === 'stage') {
      const survey = surveys.find((s) => s.survey_id === stored.surveyId);
      // Its farm is gone from this phone: nothing to open it on.
      if (survey) open = { kind: 'stage', stage: stored.stage, survey, target: stored.target };
    } else {
      open = stored;
    }
    if (!open || draftOver(stored, surveys, trips)) continue;
    items.push({
      key: d.draft_key,
      icon: 'pencil-outline',
      titleKey: d.title_key,
      detail: d.detail,
      open,
      rank: -1,
      since: d.updated_at,
      draftAt: d.updated_at,
    });
  }

  return items.sort((a, b) => a.rank - b.rank || a.since.localeCompare(b.since));
}

const FARM_STAGES: PipelineStageKey[] = ['preSampling', 'purchase', 'preHarvest', 'harvest'];
/** A half-filled form nobody needs any more: its plot was ended, or another phone has saved the same record. */
function draftOver(d: DraftOpen, surveys: FieldSurveyWithFarmer[], trips: HarvestTripRow[]): boolean {
  if (d.kind !== 'stage' && d.kind !== 'harvest') return false;
  const s = surveys.find((x) => x.survey_id === d.surveyId);
  if (!s) return false;
  if (d.kind === 'harvest') return !!s.plot_ended_date;
  if (s.plot_ended_date && FARM_STAGES.includes(d.stage)) return true;
  if (d.stage === 'preSampling') return !!s.has_pre_sampling;
  if (d.stage === 'purchase') return !!s.has_sampling_purchase;
  if (d.stage === 'preHarvest') return !!s.has_pre_harvest;
  if (d.stage === 'unloading') return trips.some((x) => x.harvest_id === d.target?.id && !!x.inward_lot_id);
  if (d.stage === 'packhouseQc') return trips.some((x) => x.inward_lot_id === d.target?.id && !!x.qc_done);
  return false;
}

/** The same for the line itself: telling the lab what to do is the buyer's work, not the lab's. */
export function itemDuties(item: TodoItem): Duty[] {
  if (item.titleKey === 'todo.labInstruct') return ['buying'];
  // Taking the sample and the result are the laboratory's alone (owner, 23 Dec 2026). A form someone started stays theirs.
  if (!item.draftAt && (item.titleKey === 'todo.labSample' || item.titleKey === 'todo.labResult')) return ['lab'];
  return todoDuty(item.open);
}

/** The duties (any one of them) a to-do line needs (lib/access.ts). */
export function todoDuty(open: TodoOpen): Duty[] {
  switch (open.kind) {
    case 'lab':
      return ['lab', 'buying'];
    case 'harvest':
      return ['harvest'];
    case 'approve':
      return ['approve'];
    case 'stage':
      return [STAGE_DUTY[open.stage]];
    case 'cold':
      return ['cold'];
    case 'containers':
    case 'newContainer':
      return ['containers'];
    case 'survey':
    case 'visits':
      return ['survey'];
    case 'newPallet':
    case 'newOrder':
      return ['packing'];
    case 'truckOut':
      return ['weighing'];
    case 'packhouse':
    case 'dayRejects':
    case 'lotRejects':
      return ['belt'];
  }
}
