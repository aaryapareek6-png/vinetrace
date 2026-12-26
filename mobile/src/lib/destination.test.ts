import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEuDestination } from './destination.ts';

test('EU names and ports count as Europe', () => {
  for (const d of ['EU', 'Netherlands', 'Rotterdam port', 'Europe (Germany)']) assert.ok(isEuDestination(d), d);
});

test('the UK, Norway and Switzerland follow the same rules', () => {
  for (const d of ['UK', 'U.K.', 'United Kingdom', 'United-Kingdom', 'London', 'Great Britain', 'Norway', 'Switzerland'])
    assert.ok(isEuDestination(d), d);
});

test('other markets do not', () => {
  for (const d of ['Russia', 'Dubai', 'India', 'UAE', 'Ukraine', 'Bangladesh', '', null, undefined])
    assert.ok(!isEuDestination(d), String(d));
});
