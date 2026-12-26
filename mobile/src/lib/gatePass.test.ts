import test from 'node:test';
import assert from 'node:assert/strict';
import { cratesLeft, gatePassDoc, gatePassMessage, harvestState, harvestStepsOf, passState, passWarnings, storeHarvestSteps, USUAL_HARVEST_STEPS } from './gatePass.ts';
import type { GatePassRow } from './types';

const pass = (x: Partial<GatePassRow> = {}): GatePassRow =>
  ({ pass_id: 'P1', pre_harvest_id: 'H1', pass_no: '12', pass_date: '2026-12-22', truck_no: 'MH15 AB 1234', driver_name: null, driver_phone: null, crates: 200,
    lab_seal: 'A1, A2', instructions: null, instructions_note: null, cancelled: 0, recorded_by: null, sync_status: 'SYNCED', created_at: '', harvest_id: null, inward_lot_id: null, ...x }) as GatePassRow;
const farm = { farmer_full_name: 'Practice Farmer', plot_name: 'Plot 1', farmer_village: 'Practice', farmer_phone_number: '9000000000', farmer_grape_variety: 'Thompson', farmer_mh_code: null, gps_lat: 20.1, gps_lng: 73.9 };

test('a truck is followed from the pass to its weight slip', () => {
  assert.equal(passState(pass()), 'OUT');
  assert.equal(passState(pass({ harvest_id: 'P1' })), 'TO_WEIGH');
  assert.equal(passState(pass({ harvest_id: 'P1', inward_lot_id: 'L' })), 'WEIGHED');
  assert.equal(passState(pass({ cancelled: 1 })), 'CANCELLED');
  assert.equal(passState(pass({ cancelled: 1, inward_lot_id: 'L' })), 'WEIGHED');
});

test('farms: no date, due, coming, started; only bought ones', () => {
  const f = { purchase_decision: 'BOUGHT', has_pre_harvest: 1, has_harvest: 0, scheduled_harvest_date: '2026-12-22', pre_harvest_id: 'H1' } as never as Parameters<typeof harvestState>[0];
  assert.equal(harvestState(f, [], '2026-12-22'), 'DUE');
  assert.equal(harvestState(f, [], '2026-12-21'), 'COMING');
  assert.equal(harvestState(f, [pass()], '2026-12-21'), 'STARTED');
  assert.equal(harvestState(f, [pass({ cancelled: 1 })], '2026-12-22'), 'DUE');
  assert.equal(harvestState({ ...f, has_pre_harvest: 0 }, [], '2026-12-22'), 'NO_DATE');
  assert.equal(harvestState({ ...f, purchase_decision: 'NOT_BOUGHT' }, [], '2026-12-22'), null);
});

test('usual instructions are kept as nothing chosen; none chosen stays none', () => {
  assert.equal(storeHarvestSteps(USUAL_HARVEST_STEPS), null);
  assert.deepEqual(harvestStepsOf(null), USUAL_HARVEST_STEPS);
  assert.equal(storeHarvestSteps([]), '');
  assert.deepEqual(harvestStepsOf(''), []);
  assert.deepEqual(harvestStepsOf(storeHarvestSteps(['CALL', 'RIPE'])), ['RIPE', 'CALL']);
});

test('the next truck is offered the crates still left', () => {
  assert.equal(cratesLeft(400, []), 400);
  assert.equal(cratesLeft(400, [pass(), pass({ cancelled: 1 })]), 200);
  assert.equal(cratesLeft(400, [pass(), pass({ crates: 250 })]), null);
  assert.equal(cratesLeft(null, [pass()]), null);
});

test('warns about a used number and a truck already out the same day', () => {
  const mine = pass({ pass_id: 'P2', truck_no: 'mh15ab-1234' });
  assert.deepEqual(passWarnings(mine, [pass(), mine]), ['numberUsed', 'truckOut']);
  assert.deepEqual(passWarnings(mine, [pass({ cancelled: 1 })]), []);
  assert.deepEqual(passWarnings({ ...mine, pass_no: '13' }, [pass({ harvest_id: 'P1' })]), []);
  assert.deepEqual(passWarnings({ ...mine, pass_no: '13' }, [pass({ pass_date: '2026-12-23' })]), []);
});

test('paper and message carry the truck, crates, plot, seal and instructions', () => {
  const doc = JSON.stringify(gatePassDoc(farm, pass(), { company: 'VineTrace', made: '' }));
  const msg = gatePassMessage(farm, pass({ instructions: 'RIPE', instructions_note: 'Ask for Ram' }), (k) => k);
  for (const want of ['MH15 AB 1234', '200', 'Practice Farmer', 'Plot 1', 'A1, A2', '22 Dec 2026', 'maps.google.com/?q=20.100000,73.900000']) {
    assert.ok(doc.includes(want), `paper ${want}`);
    assert.ok(msg.includes(want), `message ${want}`);
  }
  assert.ok(msg.endsWith('1. gate.step.RIPE\n2. Ask for Ram'));
  assert.ok(!msg.includes('driver'));
});
