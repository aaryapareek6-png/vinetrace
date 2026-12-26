// The owner made the harvest plan (truck, workers, gate pass) optional, but
// every harvest trip hangs off a pre-harvest record. Skipping saves an empty
// plan dated today, so the trip can be recorded straight away and the plan
// can still be filled in later with "Correct".

import { insertPreHarvestSurvey } from '../../lib/db';
import { newSurveyId } from '../../lib/id';
import { FieldSurveyWithFarmer } from '../../lib/types';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { seasonOf } from '../../lib/season';
import { workNow } from '../../lib/clock';

function today(): string {
  const d = workNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Returns the survey as it is after the skip, ready for the harvest trip form. */
export async function skipPreHarvest(
  survey: FieldSurveyWithFarmer,
  sync: SyncEngineState,
): Promise<FieldSurveyWithFarmer | null> {
  if (!survey.sampling_purchase_id) return null;
  const preHarvestId = newSurveyId();
  // Today, since the trip is being recorded now. An old season's farm being
  // typed in from paper keeps its own date instead: the expected harvest,
  // or the survey's (the survey no longer asks for an expected harvest).
  const expected = (survey.expected_harvest_date || survey.inspection_date || '').slice(0, 10);
  const oldSeason = /^\d{4}-\d{2}-\d{2}$/.test(expected) && seasonOf(expected) < seasonOf(today());
  const date = oldSeason ? expected : today();
  await insertPreHarvestSurvey({
    pre_harvest_id: preHarvestId,
    sampling_purchase_id: survey.sampling_purchase_id,
    responsible_person: '',
    vehicle_type: null,
    number_of_men: null,
    standard_procedures: null,
    harvest_days_from_now: 0,
    scheduled_harvest_date: date,
    gate_pass_number: null,
    gate_pass_issued: false,
    notes: null,
    sync_status: 'PENDING_SYNC',
    created_at: new Date().toISOString(),
  });
  await sync.refreshPendingCount();
  if (sync.isOnline) sync.syncNow();
  return { ...survey, pre_harvest_id: preHarvestId, scheduled_harvest_date: date, has_pre_harvest: 1 } as FieldSurveyWithFarmer;
}
