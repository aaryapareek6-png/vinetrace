import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitsDecision, decisionProblems, NOT_DECIDED } from './farmDecision.ts';

test('an approved plot needs a rate, a refused one a reason, an open one nothing', () => {
  assert.deepEqual(decisionProblems(NOT_DECIDED), {});
  assert.ok(decisionProblems({ decision: 'BOUGHT', rate: ' ', reason: '' }).rate);
  assert.ok(decisionProblems({ decision: 'BOUGHT', rate: '1..2', reason: '' }).rate);
  assert.deepEqual(decisionProblems({ decision: 'BOUGHT', rate: '52.5', reason: '' }), {});
  assert.ok(decisionProblems({ decision: 'NOT_BOUGHT', rate: '', reason: ' ' }).reason);
  assert.deepEqual(decisionProblems({ decision: 'NOT_BOUGHT', rate: '', reason: 'Too small' }), {});
});

test('a selected farm waits for one decision, also when the old sample visit was saved', () => {
  const s = { review_status: 'APPROVED' as const, has_pre_sampling: 0, pre_sampling_decision: null, has_sampling_purchase: 0, plot_ended_date: null };
  assert.equal(awaitsDecision(s), true);
  assert.equal(awaitsDecision({ ...s, has_pre_sampling: 1, pre_sampling_decision: 'FINALIZED' }), true);
  assert.equal(awaitsDecision({ ...s, has_pre_sampling: 1, pre_sampling_decision: 'REJECTED' }), false);
  assert.equal(awaitsDecision({ ...s, has_sampling_purchase: 1 }), false);
  assert.equal(awaitsDecision({ ...s, plot_ended_date: '2026-12-25' }), false);
  assert.equal(awaitsDecision({ ...s, review_status: 'PENDING' }), false);
});
