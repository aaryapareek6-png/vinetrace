import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docHtml } from './docLayout.ts';
import { samplingDoc, stepsOf, USUAL_STEPS } from './samplingSheet.ts';

const survey = {
  farmer_full_name: 'Test Farmer', plot_name: 'Plot 2', farmer_village: 'Pimpalgaon', farmer_phone_number: '9000000001', farmer_mh_code: null,
  farmer_ggn_number: null, farmer_grape_variety: 'Thompson', farmer_total_acreage: 4, gps_lat: 20.1, gps_lng: 73.98,
  sampling_status: 'SAMPLING_EU', expected_harvest_date: '2027-01-20', pcra_status: 'PENDING', review_notes: 'private note',
} as never;
const head = { company: 'VineTrace', made: 'Made today' };

test('with nothing entered: farm facts, the usual instructions and lines to fill in', () => {
  const h = docHtml(samplingDoc(survey, null, head));
  for (const yes of ['20.100000, 73.980000', '9000000001', 'Plot 2', 'Europe (EU)', 'Received at the lab', 'class="box"', 'any other plot']) assert.ok(h.includes(yes), yes);
  assert.match(h, /Sample slip number<\/th><td>____/);
  assert.match(h, /Seal 4<\/th><td>____/);
  assert.ok(!h.includes('private note'));
  assert.ok(!h.includes('Call us before'));
});

test('what was tapped and entered prints', () => {
  const s = { planned_date: '2026-12-28', lab_name: 'Lab A', instructions: 'CALL,SEAL', instructions_note: 'Ask for Suresh', reg_4b: '4B-9', slip_no: 'S-1', seal_1: '71' };
  const h = docHtml(samplingDoc(survey, s as never, head));
  for (const yes of ['Lab A', '28 Dec 2026', '4B-9', 'S-1', '71', 'Call us before', 'Ask for Suresh', 'clean bags']) assert.ok(h.includes(yes), yes);
  assert.ok(!h.includes('any other plot'));
});

test('stored instructions: none stored means the usual ones, all untapped means none', () => {
  assert.deepEqual(stepsOf(null), USUAL_STEPS);
  assert.deepEqual(stepsOf(''), []);
  assert.deepEqual(stepsOf('CALL,OLD,ONLY_PLOT'), ['ONLY_PLOT', 'CALL']);
});
