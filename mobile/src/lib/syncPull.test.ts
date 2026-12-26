import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPull, planStaff, nextCursor, pullFrom, schemaShape, emailFor, syncProblem } from './syncPull.ts';

const schema = {
  harvest_logs: ['harvest_id', 'pre_harvest_id', 'team_leader_name', 'departure_time', 'sync_status', 'created_at'],
  field_surveys: ['survey_id', 'farmer_id', 'pulp_brix', 'photo_local_uri', 'sync_status', 'review_sync_status', 'lab_sync_status'],
  dispatch_pallet_mapping: ['dispatch_id', 'pallet_id', 'pallet_position', 'removed_at', 'sync_status'],
  pre_sampling_surveys: ['pre_sampling_id', 'notify_sent', 'sync_status'],
};

test('server-only columns are dropped and records arrive as already sent', () => {
  const plan = planPull({ harvest_logs: [{ harvest_id: 'h1', pre_harvest_id: 'p1', team_leader_name: 'A', sync_seq: 7, sync_at: 'x', synced_to_server: true }] }, schema);
  const t = plan.tables[0];
  assert.equal(t.table, 'harvest_logs');
  assert.deepEqual(t.key, ['harvest_id']);
  assert.ok(!t.columns.includes('sync_seq') && !t.columns.includes('synced_to_server'));
  assert.equal(t.rows[0][t.columns.indexOf('sync_status')], 'SYNCED');
});

test('columns only this phone has (photo on the phone) are left alone', () => {
  const plan = planPull({ field_surveys: [{ survey_id: 's1', farmer_id: 'f1', pulp_brix: 18 }] }, schema);
  const t = plan.tables[0];
  assert.ok(!t.columns.includes('photo_local_uri'));
  for (const f of ['sync_status', 'review_sync_status', 'lab_sync_status']) assert.equal(t.rows[0][t.columns.indexOf(f)], 'SYNCED');
  assert.deepEqual(t.flagColumns, ['sync_status', 'review_sync_status', 'lab_sync_status']);
});

test('the one renamed column and the two-part key of container pallets', () => {
  const plan = planPull({ dispatch_pallet_mapping: [{ dispatch_id: 'd', pallet_id: 'p', pallet_position_in_container: 4 }] }, schema);
  const t = plan.tables[0];
  assert.deepEqual(t.key, ['dispatch_id', 'pallet_id']);
  assert.equal(t.rows[0][t.columns.indexOf('pallet_position')], 4);
});

test('yes/no become 1/0 and server times become the phone format', () => {
  const plan = planPull(
    {
      pre_sampling_surveys: [{ pre_sampling_id: 'x', notify_sent: true }],
      harvest_logs: [{ harvest_id: 'h', created_at: '2026-12-21T08:00:00+00:00', departure_time: '2026-12-21T13:30:00.5+05:30' }],
    },
    schema
  );
  const ps = plan.tables.find((t) => t.table === 'pre_sampling_surveys')!;
  assert.equal(ps.rows[0][ps.columns.indexOf('notify_sent')], 1);
  const h = plan.tables.find((t) => t.table === 'harvest_logs')!;
  assert.equal(h.rows[0][h.columns.indexOf('created_at')], '2026-12-21T08:00:00.000Z');
  assert.equal(h.rows[0][h.columns.indexOf('departure_time')], '2026-12-21T08:00:00.500Z');
});

test('parents come before children; tables this phone lacks are reported', () => {
  const plan = planPull({ dispatch_pallet_mapping: [{ dispatch_id: 'd', pallet_id: 'p' }], harvest_logs: [{ harvest_id: 'h' }], future_table: [{ id: 1 }] }, schema);
  assert.deepEqual(plan.tables.map((t) => t.table), ['harvest_logs', 'dispatch_pallet_mapping']);
  assert.deepEqual(plan.unknown, ['future_table']);
});

// The live server's columns are "timestamp" (no zone): it keeps the UTC time
// and drops the Z. Read as local time that is 5:30 early in India.
test('server times without a zone are UTC', () => {
  const plan = planPull({ harvest_logs: [{ harvest_id: 'h', created_at: '2026-12-22T09:04:50.142', departure_time: '2026-12-22T09:04:50' }] }, schema);
  const h = plan.tables[0];
  assert.equal(h.rows[0][h.columns.indexOf('created_at')], '2026-12-22T09:04:50.142Z');
  assert.equal(h.rows[0][h.columns.indexOf('departure_time')], '2026-12-22T09:04:50.000Z');
});

test('records this version cannot keep are noticed', () => {
  assert.equal(planPull({ future_table: [{ id: 1 }] }, schema).dropped, true);
  assert.equal(planPull({ harvest_logs: [{ harvest_id: 'h', new_column: 'x' }] }, schema).dropped, true);
  // An empty new column loses nothing; the server's own columns never count.
  assert.equal(planPull({ harvest_logs: [{ harvest_id: 'h', new_column: null, sync_seq: 4, synced_to_server: true }] }, schema).dropped, false);
  assert.equal(planPull({ future_table: [] }, schema).dropped, false);
});

test('after an app update adds tables or columns, the phone asks again for what it had to drop', () => {
  const shape = schemaShape(schema);
  assert.notEqual(schemaShape({ ...schema, farm_visits: ['visit_id'] }), shape);
  assert.notEqual(schemaShape({ ...schema, harvest_logs: [...schema.harvest_logs, 'x'] }), shape);
  // Same version: carry on.
  assert.equal(pullFrom({ cursor: 900, shape, droppedAt: 400 }, shape), 900);
  // Updated: back to just before the first dropped record, or carry on when none was.
  assert.equal(pullFrom({ cursor: 900, shape: 'older', droppedAt: 400 }, shape), 400);
  assert.equal(pullFrom({ cursor: 900, shape: 'older', droppedAt: null }, shape), 900);
  // First run of this check: earlier versions kept no note, so everything once.
  assert.equal(pullFrom({ cursor: 900, shape: null, droppedAt: null }, shape), 0);
});

test('dates without a time stay as they are', () => {
  const plan = planPull({ harvest_logs: [{ harvest_id: 'h', departure_time: '2026-12-21' }] }, schema);
  const h = plan.tables[0];
  assert.equal(h.rows[0][h.columns.indexOf('departure_time')], '2026-12-21');
});

test('staff from the server become people with no password on this phone yet', () => {
  const people = planStaff([{ person_id: 'p1', username: 'Ravi.K', full_name: 'Ravi', duties: 'belt,packing', is_owner: false, is_admin: true, active: true, sync_seq: 3 }]);
  assert.deepEqual(people, [{ person_id: 'p1', username: 'ravi.k', full_name: 'Ravi', duties: 'belt,packing', is_owner: 0, is_admin: 1, active: 1 }]);
});

test('the fetch position only moves past what every table fully returned', () => {
  assert.equal(nextCursor(10, { a: { count: 3, last: 15 }, b: { count: 0, last: null } }, 300), 15);
  // b was cut off at 300 rows ending at 400; a went to 900: stop at 400.
  assert.equal(nextCursor(10, { a: { count: 5, last: 900 }, b: { count: 300, last: 400 } }, 300), 400);
  assert.equal(nextCursor(10, {}, 300), 10);
});

test('usernames become an address that can never receive mail', () => {
  assert.equal(emailFor(' Ravi.K '), 'ravi.k@vinetrace.invalid');
});

test('sync problems people can act on get plain words', () => {
  assert.equal(syncProblem('notLoggedIn'), 'notLoggedIn');
  assert.equal(syncProblem('l1: duplicate key value violates unique constraint "uq_inward_slip"'), 'slipTaken');
  assert.equal(syncProblem('p1: new row violates row-level security policy for table "pallet_records"'), 'notAllowed');
  assert.equal(syncProblem('fetch: TypeError: Failed to fetch'), 'noSignal');
  assert.equal(syncProblem('something odd'), null);
});

test('the server fetches, numbers and guards every table the phone syncs', async () => {
  const { readFileSync } = await import('node:fs');
  const { ORDER } = await import('./restore.ts');
  const { keyOf } = await import('./syncPull.ts');
  const sql = readFileSync(new URL('../../../supabase/sync.sql', import.meta.url), 'utf8');
  const lists = [...sql.matchAll(/array\[([\s\S]*?)\]/g)].map((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]));
  const numbered = lists.find((l) => l.includes('staff') && l[0] === 'farmers_master')!;
  const fetched = lists.find((l) => l[0] === 'staff')!;
  for (const t of ORDER) {
    assert.ok(numbered.includes(t), `${t} gets change numbers`);
    assert.ok(fetched.includes(t), `${t} is fetched`);
    assert.ok(keyOf(t)[0], `${t} has a key`);
    // Change history: anyone working adds lines. Pre-cooling rooms: only Admins set them up (no job rule).
    if (t !== 'record_edits' && t !== 'precool_rooms') assert.ok(sql.includes(`('${t}','`), `${t} has a job rule`);
  }
});
