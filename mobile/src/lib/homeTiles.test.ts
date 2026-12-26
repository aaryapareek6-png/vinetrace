import test from 'node:test';
import assert from 'node:assert/strict';
import { homeTiles, jobOf, tileCounts } from './homeTiles.ts';

const worker = (...d: string[]) => ({ owner: false, can: (x: string) => d.includes(x) }) as never;
const flat = (g: ReturnType<typeof homeTiles>) => g.map((x) => [x.key, ...x.tiles].join(' '));

test('an Admin sees every tool, in the order the grapes travel', () => {
  assert.deepEqual(flat(homeTiles({ owner: true, can: () => true }, true)), [
    'farm visits lab harvest',
    'factory plots slips materials pallets containers',
    'admin documents people',
  ]);
});

test('a worker sees only their own tools, and no empty groups', () => {
  assert.deepEqual(flat(homeTiles(worker('packing'), true)), ['factory materials pallets']);
  assert.deepEqual(flat(homeTiles(worker('weighing'), true)), ['factory plots slips']);
  assert.deepEqual(flat(homeTiles(worker('cold'), true)), ['factory pallets']);
  assert.deepEqual(flat(homeTiles(worker('containers'), true)), ['factory containers']);
  assert.deepEqual(flat(homeTiles(worker('belt'), true)), []);
});

test('farm tools wait for the first farm', () => {
  assert.deepEqual(flat(homeTiles(worker('survey', 'lab', 'cold'), false)), ['factory pallets']);
});

test('jobs are counted on the tile that holds them', () => {
  const todo = [
    { kind: 'visits', surveyId: 'a' }, { kind: 'visits', surveyId: 'b' }, { kind: 'visits' },
    { kind: 'lab', surveyId: 'a' }, { kind: 'cold', palletId: 'p' }, { kind: 'stage', stage: 'pallet' },
    { kind: 'stage', stage: 'unloading' }, { kind: 'containers' }, { kind: 'packhouse' },
  ].map((open) => ({ open })) as never;
  assert.deepEqual(tileCounts(todo), { visits: 2, lab: 1, pallets: 2, containers: 1 });
});

test('the job written on a box is one that opens it', () => {
  for (const key of homeTiles({ owner: true, can: () => true }, true).flatMap((g) => g.tiles)) {
    for (const job of jobOf(key)) assert.ok(homeTiles(worker(job), true).some((g) => g.tiles.includes(key)), `${job} ${key}`);
  }
  assert.deepEqual(jobOf('people'), []);
});
