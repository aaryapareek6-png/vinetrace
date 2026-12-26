import { test } from 'node:test';
import assert from 'node:assert/strict';
import { euDoubts, farmTitle, mayApprove, plotChoices } from './farm.ts';

test('a farm is named with its plot, and old farms without one keep their name', () => {
  assert.equal(farmTitle({ farmer_full_name: 'Test Farmer', plot_name: 'Plot 2' }), 'Test Farmer, Plot 2');
  assert.equal(farmTitle({ farmer_full_name: 'Test Farmer', plot_name: null }), 'Test Farmer');
  assert.equal(farmTitle({ farmer_full_name: 'Test Farmer', plot_name: '  ' }), 'Test Farmer');
});

test('plot choices are the names used before, then the next free number', () => {
  assert.deepEqual(plotChoices([]), ['Plot 1']);
  assert.deepEqual(plotChoices(['Plot 1', 'River side']), ['Plot 1', 'River side', 'Plot 2']);
  assert.deepEqual(plotChoices(['plot 1', 'Plot 3']), ['plot 1', 'Plot 3', 'Plot 2']);
});

test('EU gives a doubt when the spray schedule or the grapes are not good; other markets never', () => {
  assert.deepEqual(euDoubts('SAMPLING_EU', 'GOOD', ''), []);
  assert.deepEqual(euDoubts('SAMPLING_EU', 'GOOD', 'NONE'), []);
  assert.deepEqual(euDoubts('SAMPLING_EU', 'BAD', 'NONE'), ['spray']);
  assert.deepEqual(euDoubts('SAMPLING_EU', null, 'SUGAR_CRACK'), ['sprayUnknown', 'quality']);
  assert.deepEqual(euDoubts('SAMPLING_OTHER', 'BAD', 'SUGAR_CRACK'), []);
  assert.deepEqual(euDoubts('NON_SAMPLING', null, 'SUGAR_CRACK'), []);
});

test('nobody approves their own survey, except the owner', () => {
  assert.equal(mayApprove('Ravi  Test', { name: 'ravi test', owner: false, duty: true }), false);
  assert.equal(mayApprove('Ravi Test', { name: 'Ravi Test', owner: true, duty: true }), true);
  assert.equal(mayApprove('Ravi Test', { name: 'Someone Else', owner: false, duty: true }), true);
  assert.equal(mayApprove('Ravi Test', { name: 'Someone Else', owner: false, duty: false }), false);
});
