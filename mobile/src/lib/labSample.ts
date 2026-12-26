// The laboratory section (owner, 22 Dec 2026): for every approved farm whose
// market needs a lab sample, the lab gets instructions, the sample is taken
// (slip, 4B, MH code, four seals and their photo, papers from the farmer, lab charges), and
// then the lab's result comes. Nothing here blocks: what is missing is listed.
// Pure: `node --test` runs it.

import { formatStoredDate } from './format.ts';
import type { FieldSurveyWithFarmer, LabSampleRecord } from './types';

export type LabFarm = Pick<
  FieldSurveyWithFarmer,
  | 'survey_id' | 'review_status' | 'sampling_status' | 'pcra_status' | 'has_pre_sampling' | 'pre_sampling_decision'
  | 'has_sampling_purchase' | 'purchase_decision'
> & { plot_ended_date?: string | null };

export type LabState =
  | 'INSTRUCT' // the lab has no instructions yet
  | 'SAMPLE' // instructions given, no sample taken yet
  | 'RESULT' // sample taken, waiting for the lab
  | 'DONE' // the lab has answered
  | 'NO_MARKET' // approved, but nobody chose where the grapes go
  | 'REFUSED' // the farmer does not want to sample with us
  | 'NOT_NEEDED' // Russia, Dubai, India
  | 'NOT_APPROVED'
  | 'ENDED' // the plot was ended before any sample was taken
  | 'STOPPED'; // rejected, dropped or not bought

/** Europe and other countries want a lab sample. */
export const needsSample = (market: string | null | undefined): boolean => market === 'SAMPLING_EU' || market === 'SAMPLING_OTHER';

/** A farm's sample is its newest one: a failed plot can be sampled again. */
export function currentSample<T extends Pick<LabSampleRecord, 'survey_id' | 'created_at'>>(samples: T[], surveyId: string): T | null {
  let best: T | null = null;
  for (const s of samples) if (s.survey_id === surveyId && (!best || s.created_at > best.created_at)) best = s;
  return best;
}

export function labState(farm: LabFarm, sample: Pick<LabSampleRecord, 'willing' | 'planned_date' | 'sample_date' | 'lab_name'> | null): LabState {
  if (farm.review_status === 'REJECTED') return 'STOPPED';
  if (farm.review_status !== 'APPROVED') return 'NOT_APPROVED';
  if (farm.has_pre_sampling && farm.pre_sampling_decision === 'REJECTED') return 'STOPPED';
  if (farm.has_sampling_purchase && farm.purchase_decision === 'NOT_BOUGHT') return 'STOPPED';
  if (farm.pcra_status !== 'PENDING') return 'DONE';
  if (sample && !sample.willing) return 'REFUSED';
  if (sample?.sample_date) return 'RESULT';
  if (farm.plot_ended_date) return 'ENDED';
  if (farm.sampling_status === 'NON_SAMPLING') return 'NOT_NEEDED';
  if (!farm.sampling_status) return 'NO_MARKET';
  // The surveyor only picks the lab (owner, 23 Dec 2026); a day and instructions may come too.
  return sample?.planned_date || sample?.lab_name ? 'SAMPLE' : 'INSTRUCT';
}

/**
 * Whether the surveyor can send this farm for sampling now. Sending it also
 * selects the farm: nobody has to look at it again (owner, 23 Dec 2026).
 */
export function canSendToLab(
  farm: LabFarm & { has_harvest?: unknown },
  market: string | null | undefined,
  sample: Parameters<typeof labState>[1]
): boolean {
  if (farm.review_status === 'REJECTED' || farm.has_harvest) return false;
  return labState({ ...farm, review_status: 'APPROVED', sampling_status: (market || null) as LabFarm['sampling_status'] }, sample) === 'INSTRUCT';
}

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** The sample as a message for WhatsApp, in the app's language. */
export function labMessage(farm: Pick<FieldSurveyWithFarmer, 'farmer_full_name' | 'plot_name' | 'farmer_village'>, s: LabSampleRecord, t: Tr): string {
  const row = (key: string, v: string | null | undefined) => ((v ?? '').trim() ? `${t(key)}: ${(v ?? '').trim()}` : null);
  const yesNo = (v: number | null) => (v === null ? null : t(v ? 'labs.yes' : 'labs.no'));
  return [
    [farm.farmer_full_name, farm.plot_name, farm.farmer_village].filter(Boolean).join(', '),
    row('labs.col.sample_date', s.sample_date ? formatStoredDate(s.sample_date) : null),
    row('lab.labName', s.lab_name),
    row('labs.col.slip_no', s.slip_no),
    row('labs.col.reg_4b', s.reg_4b),
    row('labs.col.mh_code', s.mh_code),
    row('labs.seals', sealsOf(s).join(', ')),
    row('labs.short.spray', yesNo(s.spray_received)),
    row('labs.short.map', yesNo(s.map_received)),
    row('labs.short.payment', yesNo(s.payment_received)),
  ]
    .filter((x) => x !== null)
    .join('\n');
}

/** Not saved yet. The first sample carries the farm's own id, so two phones that both start it make one record, not two. */
export function emptySample(surveyId: string, id = surveyId): LabSampleRecord {
  return {
    sample_id: id,
    survey_id: surveyId, willing: 1, planned_date: null, lab_name: null, instructions: null, instructions_note: null,
    sample_date: null, reg_4b: null, mh_code: null, slip_no: null, seal_1: null, seal_2: null, seal_3: null, seal_4: null,
    gps_lat: null, gps_lng: null, spray_received: null, map_received: null, payment_received: null, payment_method: null,
    payment_ref: null, payment_amount: null, notes: null, recorded_by: null, seal_photo_local_uri: null, seal_photo_url: null, sync_status: 'PENDING_SYNC', created_at: new Date().toISOString(),
  };
}

export type LabMissing = 'reg4b' | 'mh' | 'slip' | 'seals' | 'photo' | 'gps' | 'spray' | 'map' | 'sample' | 'payment';

export const SEALS = ['seal_1', 'seal_2', 'seal_3', 'seal_4'] as const;
export const sealsOf = (s: Pick<LabSampleRecord, (typeof SEALS)[number]>): string[] => SEALS.map((k) => (s[k] ?? '').trim()).filter(Boolean);

/** What a taken sample still lacks. "No" for a paper or the payment counts as still to come. */
export function labMissing(s: LabSampleRecord, farmerMh: string | null): LabMissing[] {
  const out: LabMissing[] = [];
  if (!s.slip_no?.trim()) out.push('slip');
  if (!s.reg_4b?.trim()) out.push('reg4b');
  if (!(s.mh_code ?? farmerMh)?.trim()) out.push('mh');
  if (sealsOf(s).length < 4) out.push('seals');
  if (!s.seal_photo_local_uri && !s.seal_photo_url) out.push('photo');
  if (s.gps_lat === null || s.gps_lng === null) out.push('gps');
  if (!s.spray_received) out.push('spray');
  if (!s.map_received) out.push('map');
  if (!s.sample_date) out.push('sample');
  if (!s.payment_received) out.push('payment');
  return out;
}

/** Something about the sample is filled in, even if it is not collected yet. */
export const labStarted = (s: LabSampleRecord): boolean =>
  !!(s.sample_date || s.slip_no || s.reg_4b || s.mh_code || sealsOf(s).length || s.seal_photo_local_uri || s.seal_photo_url) ||
  [s.spray_received, s.map_received, s.payment_received].some((v) => v !== null);

/** Seals usually come in a row: 'A0098' -> A0099, A0100, A0101. Null when it doesn't end in a number. */
export function nextSeals(first: string): string[] | null {
  const m = /^(.*?)(\d{1,15})$/.exec(first.trim());
  if (!m) return null;
  return [1, 2, 3].map((n) => m[1] + String(Number(m[2]) + n).padStart(m[2].length, '0'));
}

/** The same seal typed twice, or a seal already on another sample. */
export function sealRepeats(seals: string[], others: string[]): string[] {
  const norm = (s: string) => s.trim().toUpperCase();
  const mine = seals.map(norm).filter(Boolean);
  const used = new Set(others.map(norm));
  return [...new Set(mine.filter((s, i) => mine.indexOf(s) !== i || used.has(s)))];
}
