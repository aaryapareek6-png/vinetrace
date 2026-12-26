// Gate passes (owner, 22 Dec 2026): one for each truck sent to a bought plot,
// with the truck, crates to take, the plot, the lab seal and what to do there.
// It goes out as a PDF and as a message. A harvest trip recorded for a pass
// carries the pass's own id, so the truck can be followed to its weight slip.
// Pure: `node --test` runs it.

import { keepFilled, type Doc } from './docLayout.ts';
import { formatStoredDate } from './format.ts';
import { sameSlipNumber } from './weighing.ts';
import type { FieldSurveyWithFarmer, GatePassRecord, GatePassRow } from './types';

/** What the team is told, in the order it prints. The app shows them translated (gate.step.*). */
export const HARVEST_STEPS = {
  ONLY_PLOT: 'Pick only from the plot named on this pass.',
  RIPE: 'Pick only ripe, clean bunches.',
  LEAVE_BAD: 'Leave out rotten, cracked and over-ripe bunches.',
  GENTLE: 'Hold bunches by the stem and put them down gently.',
  CLEAN: 'Use clean crates, and keep them off the bare soil.',
  NOT_FULL: 'Do not fill crates above the top edge.',
  SHADE: 'Keep filled crates in the shade.',
  STRAIGHT: 'Bring the truck straight to the packhouse, with this pass.',
  CALL: 'Call us when the truck leaves the farm.',
} as const;
export type HarvestStep = keyof typeof HARVEST_STEPS;
export const HARVEST_STEP_KEYS = Object.keys(HARVEST_STEPS) as HarvestStep[];
/** Picked to begin with: everything but the call. */
export const USUAL_HARVEST_STEPS: HarvestStep[] = HARVEST_STEP_KEYS.filter((k) => k !== 'CALL');

export function harvestStepsOf(stored: string | null | undefined): HarvestStep[] {
  if (stored === null || stored === undefined) return USUAL_HARVEST_STEPS;
  const picked = stored.split(',');
  return HARVEST_STEP_KEYS.filter((k) => picked.includes(k));
}
/** How the picked ones are kept: null for the usual ones. */
export function storeHarvestSteps(picked: string[]): string | null {
  const text = HARVEST_STEP_KEYS.filter((k) => picked.includes(k)).join(',');
  return text === USUAL_HARVEST_STEPS.join(',') ? null : text;
}

export type PassState =
  | 'OUT' // given, no trip recorded yet
  | 'TO_WEIGH' // trip recorded, waiting for the weight slip
  | 'WEIGHED'
  | 'CANCELLED';

export function passState(p: Pick<GatePassRow, 'cancelled' | 'harvest_id' | 'inward_lot_id'>): PassState {
  // A truck that was weighed did go, whatever was tapped later.
  if (p.inward_lot_id) return 'WEIGHED';
  if (p.harvest_id) return 'TO_WEIGH';
  return p.cancelled ? 'CANCELLED' : 'OUT';
}

export type HarvestState = 'NO_DATE' | 'DUE' | 'COMING' | 'STARTED';

/** Where a farm stands in the harvest; null unless it is bought. */
export function harvestState(
  farm: Pick<FieldSurveyWithFarmer, 'purchase_decision' | 'has_pre_harvest' | 'has_harvest' | 'scheduled_harvest_date' | 'pre_harvest_id'>,
  passes: Pick<GatePassRow, 'pre_harvest_id' | 'cancelled'>[],
  today: string
): HarvestState | null {
  if (farm.purchase_decision !== 'BOUGHT') return null;
  if (!farm.has_pre_harvest) return 'NO_DATE';
  if (farm.has_harvest || passes.some((p) => p.pre_harvest_id === farm.pre_harvest_id && !p.cancelled)) return 'STARTED';
  return (farm.scheduled_harvest_date ?? '').slice(0, 10) <= today ? 'DUE' : 'COMING';
}

/** Crates of the plan not yet on a truck, offered for the next one. */
export function cratesLeft(planned: number | null | undefined, passes: Pick<GatePassRow, 'crates' | 'cancelled' | 'harvest_id' | 'inward_lot_id'>[]): number | null {
  if (planned == null) return null;
  const left = planned - passes.filter((p) => passState(p) !== 'CANCELLED').reduce((n, p) => n + (p.crates ?? 0), 0);
  return left > 0 ? left : null;
}

const tidy = (s: string | null | undefined) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
/** Things worth asking about before a pass is saved. */
export function passWarnings(p: GatePassRecord, others: GatePassRow[]): Array<'numberUsed' | 'truckOut'> {
  const rest = others.filter((o) => o.pass_id !== p.pass_id && passState(o) !== 'CANCELLED');
  const out: Array<'numberUsed' | 'truckOut'> = [];
  if (p.pass_no.trim() && rest.some((o) => sameSlipNumber(o.pass_no, p.pass_no))) out.push('numberUsed');
  if (tidy(p.truck_no) && rest.some((o) => tidy(o.truck_no) === tidy(p.truck_no) && o.pass_date === p.pass_date && passState(o) === 'OUT')) out.push('truckOut');
  return out;
}

type Farm = Pick<FieldSurveyWithFarmer, 'farmer_full_name' | 'plot_name' | 'farmer_village' | 'farmer_phone_number' | 'farmer_grape_variety' | 'farmer_mh_code' | 'gps_lat' | 'gps_lng'>;
const gpsOf = (f: Farm) => (f.gps_lat !== null && f.gps_lng !== null ? `${f.gps_lat.toFixed(6)},${f.gps_lng.toFixed(6)}` : '');
const mapLink = (f: Farm) => (gpsOf(f) ? `https://maps.google.com/?q=${gpsOf(f)}` : '');
const plotName = (f: Farm) => [f.farmer_full_name, f.plot_name].filter(Boolean).join(', ');

/** The pass as a one-page paper. English, like the other papers. */
export function gatePassDoc(farm: Farm, p: GatePassRecord, head: { company: string; made: string }): Doc {
  const line = '______________________';
  const orLine = (v: string | number | null | undefined) => String(v ?? '').trim() || line;
  const note = (p.instructions_note ?? '').trim();
  return {
    title: `Gate pass ${p.pass_no}`,
    subtitle: [head.company, p.cancelled ? 'CANCELLED' : '', head.made].filter(Boolean).join(', '),
    sections: [
      {
        title: 'Truck',
        pairs: [
          ['Date', formatStoredDate(p.pass_date)],
          ['Truck number', orLine(p.truck_no)],
          ['Driver', orLine(p.driver_name)],
          ["Driver's mobile", orLine(p.driver_phone)],
          ['Crates to take', orLine(p.crates)],
        ],
      },
      {
        title: 'Plot',
        pairs: keepFilled([
          ['Farmer', farm.farmer_full_name],
          ['Plot', farm.plot_name],
          ['Village', farm.farmer_village],
          ['Mobile', farm.farmer_phone_number],
          ['Variety', farm.farmer_grape_variety],
          ['MH code', farm.farmer_mh_code],
          ['Lab seal', p.lab_seal],
          ['Map', mapLink(farm)],
        ]),
      },
      { title: 'Instructions', steps: [...harvestStepsOf(p.instructions).map((k) => HARVEST_STEPS[k]), ...(note ? [note] : [])] },
      { title: 'At the farm', pairs: [['Crates loaded', line], ['Truck seal', line], ['Time the truck left', line]] },
      { title: 'Signatures', pairs: [['Given by', p.recorded_by ? `${p.recorded_by}   ${line}` : line], ['Driver', line], ['Farmer', line]] },
    ],
  };
}

/** The pass as a message for WhatsApp or SMS, in the app's language. */
export function gatePassMessage(farm: Farm, p: GatePassRecord, t: (key: string, params?: Record<string, string | number>) => string): string {
  const row = (key: string, v: string | number | null | undefined) => (String(v ?? '').trim() ? `${t(key)}: ${String(v).trim()}` : null);
  const note = (p.instructions_note ?? '').trim();
  const steps = [...harvestStepsOf(p.instructions).map((k) => t(`gate.step.${k}`)), ...(note ? [note] : [])];
  return [
    `VineTrace, ${t('gate.pass', { no: p.pass_no })}`,
    row('gate.col.pass_date', formatStoredDate(p.pass_date)),
    row('gate.col.truck_no', p.truck_no),
    row('gate.col.driver_name', [p.driver_name, p.driver_phone].filter(Boolean).join(', ')),
    row('gate.farm', [plotName(farm), farm.farmer_village].filter(Boolean).join(', ')),
    row('gate.map', mapLink(farm)),
    row('gate.col.crates', p.crates),
    row('gate.col.lab_seal', p.lab_seal),
    ...(steps.length ? ['', ...steps.map((s, i) => `${i + 1}. ${s}`)] : []),
  ]
    .filter((x) => x !== null)
    .join('\n');
}
