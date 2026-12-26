import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateCheck, qualityMissing } from './gateQuality.ts';

const full = { brix: '18.5', size: '19', colour: 'MILKY_WHITE', temp: '14', watchOut: ['MEALYBUG', 'ROT'] };

test('the readings at the gate become the quality check, with the defects from the same ticks', () => {
  assert.deepEqual(gateCheck(full), { brix: 18.5, berry_size_mm: 19, colour: 'MILKY_WHITE', pulp_temp_c: 14, defects: 'MEALYBUG' });
  assert.equal(gateCheck({ ...full, watchOut: ['NONE'] })?.defects, 'NONE');
  assert.equal(gateCheck({ ...full, watchOut: ['ROT'] })?.defects, null);
});

test('sweetness and temperature alone are not a quality check: the packhouse is still asked', () => {
  assert.equal(gateCheck({ ...full, size: '', colour: '' }), null);
  assert.notEqual(gateCheck({ ...full, size: '' }), null);
});

test('empty readings are named', () => {
  assert.deepEqual(qualityMissing(full), []);
  assert.equal(qualityMissing({ brix: '', size: '', colour: '', temp: '', watchOut: [] }).length, 5);
});
