import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Moisture, PreCoolLite } from './precool.ts';
import {
  coldStoreWarnings,
  elapsedParts,
  finishWarnings,
  isOpenRound,
  nextRoundNo,
  palletColdStep,
  palletRowStep,
  startWarnings,
  storableTemp,
} from './precool.ts';

const r = (round_no: number | null, grid: string | null, exit: string | null, moisture: Moisture | null): PreCoolLite => ({
  round_no,
  grid_position: grid,
  entry_time: '2026-12-17T10:00:00.000Z',
  exit_time: exit,
  moisture_level: moisture,
  target_temp_celsius: null,
});
const OUT = '2026-12-17T12:00:00.000Z';

test('next step for a pallet', () => {
  const step = (latest: PreCoolLite | null, o: { loaded?: boolean; hasColdStore?: boolean } = {}) =>
    palletColdStep({ loaded: o.loaded ?? false, hasColdStore: o.hasColdStore ?? false, latest });
  assert.equal(step(null, { loaded: true }), null);
  assert.equal(step(null, { hasColdStore: true }), 'load');
  assert.equal(step(null), 'start');
  assert.equal(step(r(1, '3', null, null)), 'finish');
  assert.equal(step(r(1, '3', OUT, 'HIGH')), 'again');
  assert.equal(step(r(1, '3', OUT, 'MODERATE')), 'again');
  assert.equal(step(r(1, '3', OUT, 'LOW')), 'coldStore');
  assert.equal(step(r(1, '3', OUT, 'NONE')), 'coldStore');
  assert.equal(step(r(1, '3', OUT, 'HIGH'), { hasColdStore: true }), 'load');
});

test('old rows are never stuck in pre-cooling', () => {
  const old = r(null, '2', null, null);
  assert.equal(isOpenRound(old), false);
  assert.equal(palletColdStep({ loaded: false, hasColdStore: false, latest: old }), 'coldStore');
});

test('round numbers continue after old rows', () => {
  assert.equal(nextRoundNo([]), 1);
  assert.equal(nextRoundNo([{ round_no: null }]), 2);
  assert.equal(nextRoundNo([{ round_no: 1 }, { round_no: 2 }]), 3);
});

test('start warnings', () => {
  const done = [r(1, '3', OUT, 'HIGH')];
  assert.deepEqual(startWarnings(done, '3'), ['sameGrid']);
  assert.deepEqual(startWarnings(done, '4'), []);
  assert.deepEqual(startWarnings([r(1, '3', null, null)], '4'), ['openRound']);
  assert.deepEqual(startWarnings([], '1'), []);
  assert.deepEqual(startWarnings([r(1, '', OUT, 'HIGH')], ''), []);
});

test('cold store warnings', () => {
  assert.deepEqual(coldStoreWarnings(null), []);
  assert.deepEqual(coldStoreWarnings(r(1, '3', null, null)), ['notFinished']);
  assert.deepEqual(coldStoreWarnings(r(1, '3', OUT, 'MODERATE')), ['moisture']);
  assert.deepEqual(coldStoreWarnings(r(1, '3', OUT, 'LOW')), []);
  assert.deepEqual(coldStoreWarnings(r(null, '3', null, null)), []);
});

test('finish warnings', () => {
  const base = { entryIso: '2026-12-17T10:00:00.000Z', exitIso: OUT, exitTemp: null, targetTemp: null };
  assert.ok(finishWarnings({ ...base, exitIso: '2026-12-17T09:00:00.000Z' }).includes('outBeforeIn'));
  assert.ok(finishWarnings({ ...base, exitTemp: 6, targetTemp: 2 }).includes('aboveTarget'));
  assert.deepEqual(finishWarnings({ ...base, exitTemp: 1.5, targetTemp: 2 }), []);
  assert.ok(!finishWarnings({ ...base, exitTemp: null, targetTemp: 2 }).includes('aboveTarget'));
  assert.ok(!finishWarnings({ ...base, entryIso: null, exitIso: '2000-01-01T00:00:00.000Z' }).includes('outBeforeIn'));
});

test('time in pre-cooling', () => {
  assert.deepEqual(elapsedParts('2026-12-17T22:50:00.000Z', '2026-12-18T01:05:00.000Z'), { h: 2, m: 15 });
  assert.deepEqual(elapsedParts('2026-12-18T01:05:00.000Z', '2026-12-17T22:50:00.000Z'), { h: 0, m: 0 });
});

test('next step from a pallet row', () => {
  const row = {
    container_number: null as string | null,
    has_cold_storage: 0,
    pc_id: null as string | null,
    pc_round: null as number | null,
    pc_grid: null as string | null,
    pc_entry: null as string | null,
    pc_exit: null as string | null,
    pc_moisture: null as Moisture | null,
    pc_target: null as number | null,
  };
  assert.equal(palletRowStep(row), 'start');
  assert.equal(palletRowStep({ ...row, pc_id: 'a', pc_round: 1, pc_entry: '2026-12-17T10:00:00.000Z' }), 'finish');
  assert.equal(palletRowStep({ ...row, pc_id: 'a', pc_round: 1, pc_exit: OUT, pc_moisture: 'HIGH' }), 'again');
  assert.equal(palletRowStep({ ...row, pc_id: 'a', pc_round: null }), 'coldStore');
  assert.equal(palletRowStep({ ...row, has_cold_storage: 1 }), 'load');
  assert.equal(palletRowStep({ ...row, container_number: 'DEMU1234567', has_cold_storage: 1 }), null);
});

test('temperatures the server can keep', () => {
  assert.equal(storableTemp(null), true);
  assert.equal(storableTemp(-1.5), true);
  assert.equal(storableTemp(99.9), true);
  assert.equal(storableTemp(-99.9), true);
  assert.equal(storableTemp(100), false);
  assert.equal(storableTemp(-120), false);
});

test('finishing pre-cooling within a few minutes is questioned', () => {
  const entry = '2026-12-17T10:00:00.000Z';
  assert.ok(finishWarnings({ entryIso: entry, exitIso: '2026-12-17T10:05:00.000Z', exitTemp: null, targetTemp: null }).includes('tooShort'));
  assert.ok(!finishWarnings({ entryIso: entry, exitIso: '2026-12-17T11:00:00.000Z', exitTemp: null, targetTemp: null }).includes('tooShort'));
  // Out before in is its own warning, not "too short" as well.
  assert.ok(!finishWarnings({ entryIso: entry, exitIso: '2026-12-17T09:00:00.000Z', exitTemp: null, targetTemp: null }).includes('tooShort'));
});
