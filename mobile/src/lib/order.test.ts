import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comesBefore } from './order.ts';

test('a step dated before the step it follows is caught', () => {
  assert.equal(comesBefore('2025-03-20', '2026-12-20'), true);
  assert.equal(comesBefore('2026-12-21T08:00:00.000Z', '2026-12-20T10:00:00.000Z'), false);
});

test('the same day is fine, whatever the time on a plain date', () => {
  assert.equal(comesBefore('2026-12-20', '2026-12-20T18:00:00.000Z'), false);
  assert.equal(comesBefore('2026-12-20T09:00:00.000Z', '2026-12-20'), false);
});

test('two exact times: earlier by more than a few minutes is caught', () => {
  assert.equal(comesBefore('2026-12-20T09:00:00.000Z', '2026-12-20T10:00:00.000Z'), true);
  assert.equal(comesBefore('2026-12-20T09:58:00.000Z', '2026-12-20T10:00:00.000Z'), false);
});

test('missing or broken dates are never questioned', () => {
  assert.equal(comesBefore(null, '2026-12-20'), false);
  assert.equal(comesBefore('2026-12-20', null), false);
  assert.equal(comesBefore('garbage', '2026-12-20'), false);
});
