import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickChips } from './recentChips.ts';

const villages = ['Ozar', 'Pimpalgaon Baswant', 'Niphad', 'Pimpri', 'Lasalgaon', 'Vinchur'];

test('nothing typed: the newest few', () => {
  assert.deepEqual(pickChips(villages, ''), ['Ozar', 'Pimpalgaon Baswant', 'Niphad']);
});

test('typing narrows to matches, starts-with first, case ignored', () => {
  assert.deepEqual(pickChips(villages, 'pim'), ['Pimpalgaon Baswant', 'Pimpri']);
  assert.deepEqual(pickChips(villages, 'GAON'), ['Pimpalgaon Baswant', 'Lasalgaon']);
});

test('an old entry is found even when far down the list', () => {
  assert.deepEqual(pickChips(villages, 'vin'), ['Vinchur']);
});

test('the value already typed stays as a chip, so it shows as picked', () => {
  assert.deepEqual(pickChips(villages, 'Ozar'), ['Ozar']);
});

test('no match: no chips', () => {
  assert.deepEqual(pickChips(villages, 'xyz'), []);
});

test('at most four chips while typing', () => {
  const many = ['Aa1', 'Aa2', 'Aa3', 'Aa4', 'Aa5'];
  assert.equal(pickChips(many, 'aa').length, 4);
});
