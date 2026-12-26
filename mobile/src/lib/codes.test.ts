import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoWeek, lotCodeFor, nextPalletNumber } from './codes.ts';

test('ISO week number', () => {
  assert.equal(isoWeek(new Date(2026, 0, 1)), 1); // Thu 1 Jan 2026
  assert.equal(isoWeek(new Date(2026, 0, 26)), 5); // Mon
  assert.equal(isoWeek(new Date(2025, 11, 29)), 1); // Mon 29 Dec 2025 is week 1 of 2026
  assert.equal(isoWeek(new Date(2026, 11, 21)), 52);
});

test('lot code is week number + day of the week (Monday = 1)', () => {
  // Wed 21 Jan 2026: week 4, day 3 -> the paper card's L-0403
  assert.equal(lotCodeFor(new Date(2026, 0, 21), []), 'L-0403');
  // Sunday is day 7
  assert.equal(lotCodeFor(new Date(2026, 0, 25), []), 'L-0407');
});

test('a second lot on the same day gets the next letter', () => {
  const d = new Date(2026, 0, 21);
  assert.equal(lotCodeFor(d, ['L-0403']), 'L-0403A');
  assert.equal(lotCodeFor(d, ['L-0403', 'L-0403A']), 'L-0403B');
});

test('pallet numbers run 1 to 1000, then start again at 1', () => {
  assert.equal(nextPalletNumber(null), '1');
  assert.equal(nextPalletNumber('41'), '42');
  assert.equal(nextPalletNumber('1000'), '1');
  assert.equal(nextPalletNumber('abc'), '1');
});
