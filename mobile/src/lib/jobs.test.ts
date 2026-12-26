import test from 'node:test';
import assert from 'node:assert/strict';
import { DUTIES } from './access.ts';
import { allJobs, byTitle, jobFor, jobsOf, mayTrace, onePerFarm, simpleView } from './jobs.ts';

const who = (duties: string, owner = 0, admin = 0) => ({ duties, is_owner: owner, is_admin: admin });
const names = (d: string) => jobsOf(who(d)).map((j) => j.job);

test('Admins and co-admins keep the full app, everyone else gets the simple view', () => {
  assert.ok(!simpleView(who('', 1)));
  assert.ok(!simpleView(who('lab', 0, 1)));
  assert.ok(simpleView(who('lab')));
  assert.ok(!simpleView(null));
});

test('one box per job, in the order the grapes travel', () => {
  assert.deepEqual(names('lab'), ['lab']);
  assert.deepEqual(names('packing,weighing,survey'), ['survey', 'weighing', 'packing']);
  assert.deepEqual(names(''), []);
});

test('the laboratory opens the laboratory and nothing else', () => {
  assert.deepEqual(jobsOf(who('lab'))[0].tools, ['lab']);
  assert.ok(!mayTrace(who('lab')));
  assert.ok(mayTrace(who('reports')) && mayTrace(who('', 1)));
});

test('Prices shows rates inside another job, and is a box only when alone', () => {
  assert.deepEqual(names('weighing,prices'), ['weighing']);
  assert.deepEqual(jobsOf(who('weighing,prices'))[0].tools, ['slips', 'plots']);
  assert.deepEqual(names('lab,prices'), ['lab', 'prices']);
  assert.deepEqual(names('survey,farmers'), ['survey']);
  assert.deepEqual(names('farmers'), ['farmers']);
});

test('nobody with a job ticked is left with an empty app', () => {
  for (const d of DUTIES) assert.equal(jobsOf(who(d)).length, 1, d);
});

test('work of two jobs shows once', () => {
  assert.equal(jobFor(['lab', 'buying'], jobsOf(who('lab,buying'))), 'lab');
  assert.equal(jobFor(['lab', 'buying'], jobsOf(who('buying'))), 'buying');
  assert.equal(jobFor(['cold'], jobsOf(who('lab'))), null);
});

test('waiting work is grouped under its heading', () => {
  const g = byTitle([{ titleKey: 'a', n: 1 }, { titleKey: 'b', n: 2 }, { titleKey: 'a', n: 3 }]);
  assert.deepEqual(g.map((x) => [x.titleKey, x.items.length]), [['a', 2], ['b', 1]]);
});

test('one line for several farms becomes one line per farm, others stay', () => {
  const rows = onePerFarm([{ key: 'r', detail: '2', open: 'list', farms: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }, { key: 'x', detail: 'X', open: 'x' }], (_i, id) => `farm ${id}`);
  assert.deepEqual(rows.map((r) => [r.key, r.detail, r.open]), [['r:a', 'A', 'farm a'], ['r:b', 'B', 'farm b'], ['x', 'X', 'x']]);
});

test('every duty that can be ticked is listed once', () => {
  assert.deepEqual(allJobs().map((j) => j.job).sort(), [...DUTIES].sort());
});
