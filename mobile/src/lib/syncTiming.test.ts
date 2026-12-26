import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueNow } from './syncTiming.ts';

const now = 1_000_000;
const calm = { now, front: true, pending: 0, lastPull: now - 1_000, lastPullFailed: 0, lastPushFailed: 0 };

test('on screen, other phones’ changes are fetched every 10 seconds; in the background every 2 minutes', () => {
  assert.deepEqual(dueNow(calm), { push: false, pull: false });
  assert.equal(dueNow({ ...calm, lastPull: now - 10_000 }).pull, true);
  assert.equal(dueNow({ ...calm, front: false, lastPull: now - 60_000 }).pull, false);
  assert.equal(dueNow({ ...calm, front: false, lastPull: now - 120_000 }).pull, true);
});

test('waiting records are sent at the next look, and tried again 30 seconds after a failure', () => {
  assert.equal(dueNow({ ...calm, pending: 1 }).push, true);
  assert.equal(dueNow({ ...calm, pending: 1, lastPushFailed: now - 10_000 }).push, false);
  assert.equal(dueNow({ ...calm, pending: 1, lastPushFailed: now - 30_000 }).push, true);
});

test('a record the server refuses does not slow down fetching', () => {
  assert.deepEqual(dueNow({ ...calm, pending: 1, lastPull: now - 10_000, lastPushFailed: now - 1_000 }), { push: false, pull: true });
});
