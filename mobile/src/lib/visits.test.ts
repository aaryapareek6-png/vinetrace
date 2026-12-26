import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dueVisits, nextDateFor, planOf, visitRows, type VisitFarm } from './visits.ts';

const farm = (over: Partial<VisitFarm> = {}): VisitFarm => ({
  survey_id: 's1', farmer_full_name: 'Farmer One', inspection_date: '2026-12-01', review_status: 'APPROVED',
  has_pre_sampling: 0, pre_sampling_decision: null, has_sampling_purchase: 0, purchase_decision: null, has_harvest: 0, ...over,
});
const v = (id: string, kind: 'VISIT' | 'PLAN', visit_date: string, next_date: string | null, created_at: string, survey_id = 's1') => ({
  visit_id: id, survey_id, kind, visit_date, next_date, created_at,
});

test('2, 3 or 4 weeks after a visit, across a month and a year end', () => {
  assert.equal(addDays('2026-12-22', 14), '2027-01-05');
  assert.equal(addDays('2026-12-22', 21), '2027-01-12');
  assert.equal(addDays('2028-02-15', 14), '2028-02-29');
  assert.equal(nextDateFor('W4', '2026-12-22', '', null), '2027-01-19');
  assert.equal(nextDateFor('DATE', '2026-12-22', '2027-02-01', null), '2027-02-01');
  assert.equal(nextDateFor('KEEP', '2026-12-22', '', '2027-01-09'), '2027-01-09');
  assert.equal(nextDateFor('NONE', '2026-12-22', '2027-02-01', '2027-01-09'), null);
});

test('what was saved last decides the next visit, even for an old visit typed in late', () => {
  const p = planOf(
    [v('b', 'VISIT', '2026-12-01', '2027-01-09', '2026-12-22T10:00:00.000Z'), v('a', 'VISIT', '2026-12-20', '2027-01-03', '2026-12-20T10:00:00.000Z')],
    's1',
  );
  assert.equal(p.next, '2027-01-09');
  assert.equal(p.lastVisit, '2026-12-20');
  assert.equal(p.count, 2);
});

test('setting a date is not a visit', () => {
  const p = planOf([v('a', 'PLAN', '2026-12-22', '2027-01-05', '2026-12-22T10:00:00.000Z')], 's1');
  assert.deepEqual({ planned: p.planned, next: p.next, lastVisit: p.lastVisit, count: p.count }, { planned: true, next: '2027-01-05', lastVisit: null, count: 0 });
});

test('farms are sorted into due, coming, not planned and ended', () => {
  const at = '2026-12-10T10:00:00.000Z';
  const rows = visitRows(
    [farm(), farm({ survey_id: 's2' }), farm({ survey_id: 's3' }), farm({ survey_id: 's4' }), farm({ survey_id: 's5' })],
    [
      v('a', 'PLAN', '2026-12-10', '2026-12-22', at),
      v('b', 'PLAN', '2026-12-10', '2026-12-23', at, 's2'),
      v('d', 'PLAN', '2026-12-10', null, at, 's4'),
      v('e', 'PLAN', '2026-12-10', '2026-12-12', at, 's5'),
    ],
    '2026-12-22',
  );
  assert.deepEqual(rows.map((r) => [r.farm.survey_id, r.state]), [['s5', 'DUE'], ['s1', 'DUE'], ['s2', 'COMING'], ['s3', 'UNPLANNED'], ['s4', 'ENDED']]);
});

test('a farm waiting for approval is followed once its next visit is set', () => {
  const waiting = farm({ review_status: 'PENDING' });
  assert.equal(visitRows([waiting], [], '2026-12-22').length, 0);
  const rows = visitRows([waiting], [v('a', 'PLAN', '2026-12-10', '2026-12-12', '2026-12-10T10:00:00.000Z')], '2026-12-22');
  assert.deepEqual(rows.map((r) => r.state), ['DUE']);
});

test('no reminders for a farm refused, dropped, not bought or already harvested', () => {
  const plan = [v('a', 'PLAN', '2026-12-10', '2026-12-12', '2026-12-10T10:00:00.000Z')];
  const today = '2026-12-22';
  for (const over of [
    { review_status: 'REJECTED' },
    { has_pre_sampling: 1, pre_sampling_decision: 'REJECTED' },
    { has_sampling_purchase: 1, purchase_decision: 'NOT_BOUGHT' },
    { has_harvest: 1 },
  ] as Partial<VisitFarm>[]) assert.equal(visitRows([farm(over)], plan, today).length, 0, JSON.stringify(over));
});

test('Home: one line per due farm; farms never planned are only this season\'s', () => {
  const due = dueVisits(
    [farm(), farm({ survey_id: 's2' }), farm({ survey_id: 'old', inspection_date: '2025-12-01' })],
    [v('a', 'PLAN', '2026-12-10', '2026-12-12', '2026-12-10T10:00:00.000Z')],
    '2026-12-22',
  );
  assert.deepEqual(due.due.map((r) => r.farm.survey_id), ['s1']);
  assert.deepEqual(due.unplanned.map((r) => r.farm.survey_id), ['s2']);
});
