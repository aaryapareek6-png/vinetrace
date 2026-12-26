import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonLabel, seasonOf, seasonRange, seasonsBetween } from './season.ts';

test('a season runs 1 August to 31 July', () => {
  assert.equal(seasonOf('2026-03-15'), 2025);
  assert.equal(seasonOf('2025-12-20T10:00:00Z'), 2025);
  assert.equal(seasonOf('2025-08-01'), 2025);
  assert.equal(seasonOf('2025-07-31'), 2024);
  assert.equal(seasonOf(new Date(2026, 11, 20)), 2026);
});

test('label and date range', () => {
  assert.equal(seasonLabel(2025), '2025–26');
  assert.equal(seasonLabel(1999), '1999–00');
  assert.deepEqual(seasonRange(2025), { from: '2025-08-01', to: '2026-08-01' });
});

test('seasons from the oldest record to now, newest first', () => {
  assert.deepEqual(seasonsBetween('2023-01-10', new Date(2026, 0, 5)), [2025, 2024, 2023, 2022]);
  assert.deepEqual(seasonsBetween(null, new Date(2026, 0, 5)), [2025]);
});
