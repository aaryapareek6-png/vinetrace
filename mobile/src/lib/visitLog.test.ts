import test from 'node:test';
import assert from 'node:assert/strict';
import { byPerson, countVisits, inPeriod, periodDays, personKey, visitLog, visitLogDoc } from './visitLog.ts';

const farm = (id: string, who: string, day: string) =>
  ({ survey_id: id, farmer_full_name: `Farmer ${id}`, farmer_village: 'V', plot_name: 'Plot 1', surveyor_user_id: who, inspection_date: day, pulp_brix: 17, berry_diameter_mm: 18 }) as never;
const visit = (id: string, survey: string, who: string | null, day: string, kind = 'VISIT') =>
  ({ visit_id: id, survey_id: survey, kind, visit_date: day, pulp_brix: null, berry_diameter_mm: null, notes: 'ok', next_date: null, recorded_by: who, created_at: day }) as never;

const log = visitLog(
  [farm('A', 'Person One', '2026-12-01'), farm('B', 'Person Two', '2026-12-10')],
  [
    visit('v1', 'A', ' person  one ', '2026-12-15'),
    visit('v2', 'B', 'Person One', '2026-12-15'),
    visit('plan', 'B', 'Person One', '2026-12-16', 'PLAN'),
    visit('lost', 'GONE', 'Person One', '2026-12-16'),
    visit('v3', 'B', null, '2026-12-20'),
  ],
  [{ pre_sampling_id: 's1', field_survey_id: 'A', surveyor_user_id: 'Person Two', sampling_date: '2026-12-12T00:00:00Z', decision_notes: null }]
);

test('first surveys, repeat visits and old pre-sampling visits count; plans and deleted farms do not', () => {
  assert.deepEqual(log.map((e) => e.id), ['v3', 'v1', 'v2', 's1', 'B', 'A']);
});

test('one person stays one person however the name was typed', () => {
  assert.equal(personKey(' person  ONE'), personKey('Person One'));
  assert.deepEqual(byPerson(log).map((p) => [p.key, p.visits, p.farms, p.days]), [['person one', 3, 2, 2], ['person two', 2, 2, 2], ['', 1, 1, 1]]);
  assert.deepEqual(countVisits(log), { visits: 6, farms: 2, days: 5 });
});

test('periods take whole days, both ends included', () => {
  const pick = (period: string, from = '', to = '') => periodDays({ period, from, to } as never, '2026-12-20');
  assert.deepEqual(pick('WEEK'), { from: '2026-12-14', to: null });
  assert.deepEqual(pick('MONTH'), { from: '2026-11-21', to: null });
  assert.deepEqual(pick('SEASON'), { from: '2026-08-01', to: null });
  assert.deepEqual(pick('DATES', '2026-12-15', '2026-12-10'), { from: '2026-12-10', to: '2026-12-15' });
  assert.deepEqual(inPeriod(log, pick('DATES', '2026-12-10', '2026-12-15')).map((e) => e.id), ['v1', 'v2', 's1', 'B']);
});

test('the paper has one line per visit, oldest first, and each person when it is for everyone', () => {
  const o = { days: { from: '2026-12-01', to: null }, company: '', made: '' };
  const all = visitLogDoc(log, { ...o, who: null });
  assert.equal(all.sections[0].table?.rows.length, 3);
  assert.equal(all.sections[1].table?.rows.length, 6);
  assert.equal(all.sections[1].table?.rows[0][0], '1 Dec 2026');
  const one = visitLogDoc(log, { ...o, who: 'Person One' });
  assert.equal(one.title, 'Farm visits, Person One');
  assert.ok(!one.sections[1].table?.head.includes('Person'));
});

test('several forms on one farm the same day are one visit, but two people are two', () => {
  const same = visitLog(
    [farm('A', 'Person One', '2026-12-01')],
    [visit('v1', 'A', 'person one', '2026-12-01'), visit('v2', 'A', 'Person Two', '2026-12-01')],
    [{ pre_sampling_id: 's1', field_survey_id: 'A', surveyor_user_id: 'Person One', sampling_date: '2026-12-01', decision_notes: 'sweet' }]
  );
  assert.deepEqual(same.map((e) => [e.who, e.kinds, e.brix, e.notes]), [
    ['Person One', ['FIRST', 'REPEAT', 'SAMPLING'], 17, 'ok; sweet'],
    ['Person Two', ['REPEAT'], null, 'ok'],
  ]);
});
