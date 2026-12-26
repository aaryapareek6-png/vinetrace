import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pastNow, setPastDay, workNow, isEnteringOldRecords } from './clock.ts';

test('normal: work time is the real time', () => {
  setPastDay(null);
  assert.equal(isEnteringOldRecords(), false);
  assert.ok(Math.abs(workNow().getTime() - Date.now()) < 1000);
});

test('old records: the chosen day with the current time of day', () => {
  const real = new Date(2026, 11, 20, 14, 35, 10);
  const d = pastNow('2025-03-20', real);
  assert.equal(d.getFullYear(), 2025);
  assert.equal(d.getMonth(), 2);
  assert.equal(d.getDate(), 20);
  assert.equal(d.getHours(), 14);
  assert.equal(d.getMinutes(), 35);
});

test('switching on and off', () => {
  setPastDay('2025-03-20');
  assert.equal(isEnteringOldRecords(), true);
  assert.equal(workNow().getFullYear(), 2025);
  setPastDay(null);
  assert.equal(workNow().getFullYear(), new Date().getFullYear());
});

test('a broken day is ignored', () => {
  setPastDay('not a date');
  assert.equal(isEnteringOldRecords(), false);
});
