// The lab's sampling instructions for one farm, as a PDF (the owner's chart, Dec
// 2026; made of taps since 22 Dec 2026, and for the lab only). Facts come from
// the farm's records; what is not known yet is a line to fill in by hand.
// English, like the packing list. Pure: `node --test` runs it.

import { keepFilled, type Doc, type DocSection } from './docLayout.ts';
import { formatStoredDate } from './format.ts';
import { SEALS } from './labSample.ts';
import type { FieldSurveyWithFarmer, LabSampleRecord } from './types';

/** The instructions to tap, in the order they print. The app shows them translated (labs.step.*). */
export const LAB_STEPS = {
  ONLY_PLOT: 'Take the sample only from the farm and plot named on this sheet.',
  ALL_OVER: 'Pick bunches from all over the plot, not only the edges or one row.',
  NO_MIX: 'Do not mix in grapes from any other plot.',
  SEAL: 'Put the sample in clean bags, seal them, and write the sample slip number and date on them.',
  COOL: 'Keep the sample cool and out of the sun, and take it to the lab the same day.',
  RESIDUE: 'Test for pesticide residues for the market named on this sheet.',
  REPORT: 'Write the sample slip number and MH code on the report.',
  CALL: 'Call us before going to the farm.',
} as const;
export type LabStep = keyof typeof LAB_STEPS;
export const LAB_STEP_KEYS = Object.keys(LAB_STEPS) as LabStep[];
/** Picked to begin with: everything but the call. */
export const USUAL_STEPS: LabStep[] = LAB_STEP_KEYS.filter((k) => k !== 'CALL');

export function stepsOf(stored: string | null | undefined): LabStep[] {
  if (stored === null || stored === undefined) return USUAL_STEPS;
  const picked = stored.split(',');
  return LAB_STEP_KEYS.filter((k) => picked.includes(k));
}

const MARKET: Record<string, string> = { SAMPLING_EU: 'Europe (EU)', SAMPLING_OTHER: 'Other countries (not EU)', NON_SAMPLING: 'Russia, Dubai or India' };
const SPRAY_LINES = 8;

export function samplingDoc(survey: FieldSurveyWithFarmer, sample: LabSampleRecord | null, head: { company: string; made: string }): Doc {
  const gps = survey.gps_lat !== null && survey.gps_lng !== null ? `${survey.gps_lat.toFixed(6)}, ${survey.gps_lng.toFixed(6)}` : '';
  const line = '______________________';
  const orLine = (v: string | null | undefined) => (v ?? '').trim() || line;
  const day = sample?.planned_date ?? sample?.sample_date;
  const note = (sample?.instructions_note ?? '').trim();
  const sections: DocSection[] = [
    {
      title: 'Farm',
      pairs: keepFilled([
        ['Farmer', survey.farmer_full_name],
        ['Plot', survey.plot_name],
        ['Village', survey.farmer_village],
        ['Mobile', survey.farmer_phone_number],
        ['Variety', survey.farmer_grape_variety],
        ['Area (acres)', survey.farmer_total_acreage || ''],
        ['Spacing (feet)', survey.plant_spacing],
        ['Number of plants', survey.plant_count ?? ''],
        ['GPS', gps],
        ['Map', gps ? `https://maps.google.com/?q=${gps.replace(' ', '')}` : ''],
        ['Expected harvest', formatStoredDate(survey.expected_harvest_date)],
      ]),
    },
    {
      title: 'Sample',
      pairs: keepFilled([
        ['Lab', orLine(sample?.lab_name)],
        ['Day of sampling', day ? formatStoredDate(day) : line],
        ['Market', orLine(MARKET[survey.sampling_status ?? ''])],
        ['4B number', orLine(sample?.reg_4b)],
        ['MH code', orLine(sample?.mh_code || survey.farmer_mh_code)],
        ['Sample slip number', orLine(sample?.slip_no)],
        ...SEALS.map((k, i) => [`Seal ${i + 1}`, orLine(sample?.[k])] as [string, string]),
      ]),
    },
    { title: 'Instructions', steps: [...stepsOf(sample?.instructions).map((k) => LAB_STEPS[k]), ...(note ? [note] : [])] },
    {
      title: 'Spray schedule',
      table: { head: ['Date', 'Spray', 'Dose', 'Days before harvest'], rows: Array.from({ length: SPRAY_LINES }, () => ['\u00a0', '', '', '']) },
    },
    { title: 'Farm map', box: { heightMm: 80, image: null } },
    { title: 'Signatures', pairs: [['Sample taken by', line], ['Farmer', line], ['Received at the lab', line]] },
  ];
  return {
    title: `Sampling instructions, ${survey.farmer_full_name}${survey.plot_name ? `, ${survey.plot_name}` : ''}`,
    subtitle: [head.company, head.made].filter(Boolean).join(', '),
    sections,
  };
}
