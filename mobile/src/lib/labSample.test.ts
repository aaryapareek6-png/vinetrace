import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSendToLab, currentSample, labMessage, labMissing, labStarted, labState, nextSeals, sealRepeats, type LabFarm } from './labSample.ts';
import type { LabSampleRecord } from './types.ts';

const farm: LabFarm = {
  survey_id: 's1', review_status: 'APPROVED', sampling_status: 'SAMPLING_EU', pcra_status: 'PENDING', has_pre_sampling: 0,
  pre_sampling_decision: null, has_sampling_purchase: 0, purchase_decision: null,
} as unknown as LabFarm;
const blank: LabSampleRecord = {
  sample_id: 'a', survey_id: 's1', willing: 1, planned_date: null, lab_name: null, instructions: null, instructions_note: null,
  sample_date: null, reg_4b: null, mh_code: null, slip_no: null, seal_1: null, seal_2: null, seal_3: null, seal_4: null,
  gps_lat: null, gps_lng: null, spray_received: null, map_received: null, payment_received: null, payment_method: null,
  payment_ref: null, payment_amount: null, notes: null, recorded_by: null, seal_photo_local_uri: null, seal_photo_url: null, sync_status: 'SYNCED', created_at: '2026-12-22T01:00:00.000Z',
};

test('a farm moves from instructions to sample to result to done', () => {
  assert.equal(labState(farm, null), 'INSTRUCT');
  assert.equal(labState(farm, { ...blank, planned_date: '2026-12-24' }), 'SAMPLE');
  assert.equal(labState(farm, { ...blank, sample_date: '2026-12-24' }), 'RESULT');
  assert.equal(labState({ ...farm, pcra_status: 'PASSED_EU' }, null), 'DONE');
});

test('only approved farms in play whose market needs a sample are waiting', () => {
  assert.equal(labState({ ...farm, sampling_status: 'SAMPLING_OTHER' }, null), 'INSTRUCT');
  assert.equal(labState({ ...farm, sampling_status: 'NON_SAMPLING' }, null), 'NOT_NEEDED');
  assert.equal(labState({ ...farm, sampling_status: null }, null), 'NO_MARKET');
  assert.equal(labState({ ...farm, review_status: 'PENDING' }, null), 'NOT_APPROVED');
  assert.equal(labState({ ...farm, has_sampling_purchase: 1, purchase_decision: 'NOT_BOUGHT' }, null), 'STOPPED');
  assert.equal(labState(farm, { ...blank, willing: 0 }), 'REFUSED');
});

test('a sample taken anyway for a no-sample market still waits for its result', () => {
  assert.equal(labState({ ...farm, sampling_status: 'NON_SAMPLING' }, { ...blank, sample_date: '2026-12-24' }), 'RESULT');
});

test('the newest sample is the current one', () => {
  const again = { ...blank, sample_id: 'b', created_at: '2027-01-02T01:00:00.000Z' };
  assert.equal(currentSample([again, blank, { ...again, survey_id: 's2' }], 's1')?.sample_id, 'b');
  assert.equal(currentSample([blank], 'none'), null);
});

test('missing things are listed; No still counts as missing; the farmer MH code is enough', () => {
  assert.deepEqual(labMissing(blank, null), ['slip', 'reg4b', 'mh', 'seals', 'photo', 'gps', 'spray', 'map', 'sample', 'payment']);
  const full = { ...blank, sample_date: '2026-12-24', seal_photo_url: 'survey-photos/s.jpg', reg_4b: '4B1', slip_no: '7', seal_1: '1', seal_2: '2', seal_3: '3', seal_4: '4', gps_lat: 0, gps_lng: 0, spray_received: 1, map_received: 1, payment_received: 0 };
  assert.deepEqual(labMissing(full, 'MH1'), ['payment']);
  assert.deepEqual(labMissing({ ...full, seal_4: ' ', payment_received: 1 }, 'MH1'), ['seals']);
});

test('the next three seals keep letters and leading zeros', () => {
  assert.deepEqual(nextSeals('A0098'), ['A0099', 'A0100', 'A0101']);
  assert.deepEqual(nextSeals(' 7 '), ['8', '9', '10']);
  assert.equal(nextSeals('ABC'), null);
  assert.equal(nextSeals(''), null);
});

test('repeated seals are found within a sample and against others', () => {
  assert.deepEqual(sealRepeats(['A1', 'a1 ', '', ''], []), ['A1']);
  assert.deepEqual(sealRepeats(['A1', 'A2'], ['a2']), ['A2']);
  assert.deepEqual(sealRepeats(['A1', 'A2'], ['A3']), []);
});

test('picking the lab is enough for the laboratory to start', () => {
  assert.equal(labState(farm, { ...blank, lab_name: 'Test Lab' }), 'SAMPLE');
});

test('a farm can be sent for sampling before anyone selected it, once', () => {
  const waiting = { ...farm, review_status: 'PENDING' } as LabFarm;
  assert.equal(canSendToLab(waiting, 'SAMPLING_EU', null), true);
  assert.equal(canSendToLab(waiting, 'NON_SAMPLING', null), false);
  assert.equal(canSendToLab(waiting, '', null), false);
  assert.equal(canSendToLab(waiting, 'SAMPLING_EU', { ...blank, lab_name: 'Test Lab' }), false);
  assert.equal(canSendToLab({ ...farm, review_status: 'REJECTED' } as LabFarm, 'SAMPLING_EU', null), false);
  assert.equal(canSendToLab({ ...waiting, has_harvest: 1 }, 'SAMPLING_EU', null), false);
});

test('a picked lab alone is not a started sample; a No answer is', () => {
  assert.equal(labStarted({ ...blank, lab_name: 'Test Lab' }), false);
  assert.equal(labStarted({ ...blank, map_received: 0 }), true);
});

test('the message leaves out what is not filled', () => {
  const text = labMessage({ farmer_full_name: 'Farmer One', plot_name: 'Plot 1', farmer_village: 'Village' }, { ...blank, slip_no: '7', map_received: 0 }, (k) => k);
  assert.equal(text, 'Farmer One, Plot 1, Village\nlabs.col.slip_no: 7\nlabs.short.map: labs.no');
});
