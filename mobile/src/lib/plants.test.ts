import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpacing, plantsFor, totalBunches } from './plants.ts';

test('spacing is read however it is typed', () => {
  assert.deepEqual(parseSpacing('9 x 5'), [9, 5]);
  assert.deepEqual(parseSpacing(' 9.5X6 ft'), [9.5, 6]);
  assert.equal(parseSpacing('9'), null);
  assert.equal(parseSpacing('0 x 5'), null);
  assert.equal(parseSpacing(null), null);
});

test('plants are suggested from acres and spacing', () => {
  assert.equal(plantsFor(1, '9 x 5'), 968);
  assert.equal(plantsFor(3, '9 x 5'), 2904);
  assert.equal(plantsFor(0, '9 x 5'), null);
  assert.equal(plantsFor(2, 'close'), null);
});

test('total bunches need both numbers and fit the server', () => {
  assert.equal(totalBunches(968, 25), 24200);
  assert.equal(totalBunches(968, null), null);
  assert.equal(totalBunches(9999999, 9999), null);
});
