import type { FarmerRecord, SamplingStatus } from '../../lib/types';
import type { SpraySchedule } from '../../lib/farm.ts';
import type { NextPick } from '../../lib/visits.ts';
import { localDay } from '../../lib/packing.ts';
import { workNow } from '../../lib/clock.ts';
import { parseNumeric } from '../../lib/validation.ts';
import type { SendToLab } from '../../components/SendToLabField';

export interface SurveyDraft {
  farmer: FarmerRecord | null;
  plotName: string;
  surveyorName: string;
  inspectionDate: Date;
  gpsLat: number | null;
  gpsLng: number | null;

  brix: string;
  berryDiameter: string;
  colorRating: string;
  defects: string[];

  /** Feet, '9 x 5'. */
  spacing: string;
  plantCount: string;
  plantsPerVine: string;
  bunches: string;
  tons: string;
  /** 'YYYY-MM-DD' or ''. */
  harvestDate: string;

  photoUri: string | null;

  samplingStatus: SamplingStatus | '';
  spray: SpraySchedule | '';
  /** Sent for sampling: the farm is then selected without anyone looking again. */
  toLab: SendToLab;
  /** NOW: approved while saving. LATER: decided at the next visit. */
  approval: 'NOW' | 'LATER' | '';
  next: NextPick;
}

export function emptyDraft(): SurveyDraft {
  return {
    farmer: null,
    plotName: '',
    surveyorName: '',
    inspectionDate: workNow(),
    gpsLat: null,
    gpsLng: null,
    brix: '',
    berryDiameter: '',
    colorRating: '',
    defects: [],
    spacing: '',
    plantCount: '',
    plantsPerVine: '',
    bunches: '',
    tons: '',
    harvestDate: '',
    photoUri: null,
    samplingStatus: '',
    spray: '',
    toLab: { send: '', lab: '' },
    approval: '',
    next: { choice: null, picked: localDay(workNow().toISOString()) },
  };
}

/** The most the server takes. */
export const PLANT_LIMITS = { plantCount: 9999999, plantsPerVine: 9999, bunches: 9999, tons: 9999 };
type PlantField = keyof typeof PLANT_LIMITS;

/** The typed numbers; null when empty, NaN when it is no number or too big. */
export function plantNumbers(d: Pick<SurveyDraft, PlantField>): Record<PlantField, number | null> {
  const read = (key: PlantField) => {
    if (d[key].trim() === '') return null;
    const n = parseNumeric(d[key]);
    return n === null || !(n >= 0) || n > PLANT_LIMITS[key] ? NaN : n;
  };
  const count = read('plantCount');
  return { plantCount: count === null ? null : Math.round(count), plantsPerVine: read('plantsPerVine'), bunches: read('bunches'), tons: read('tons') };
}

/**
 * The survey after "Add a farmer" saves. If the draft was for another
 * farmer, start clean (keeping who is surveying), so one farmer's brix,
 * defects or photo never end up under another (stage 6 review).
 */
export function draftForAddedFarmer(draft: SurveyDraft, farmer: FarmerRecord): SurveyDraft {
  if (draft.farmer && draft.farmer.farmer_id !== farmer.farmer_id) {
    return { ...emptyDraft(), surveyorName: draft.surveyorName, farmer };
  }
  return { ...draft, farmer, plotName: '', gpsLat: null, gpsLng: null };
}
