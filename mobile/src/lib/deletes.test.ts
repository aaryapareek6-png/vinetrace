import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DELETABLE, LINKS, childrenOf, deleteSummary, planDeletes } from './deletes.ts';

const here = dirname(fileURLToPath(import.meta.url));

test('deletion notices become table + key pairs, oldest first', () => {
  const plan = planDeletes([
    { delete_id: 2, table_name: 'pallet_records', record_key: { pallet_id: 'p1' } },
    { delete_id: 1, table_name: 'pallet_lines', record_key: { pallet_line_id: 'l1' } },
  ]);
  assert.deepEqual(plan, [
    { table: 'pallet_lines', key: { pallet_line_id: 'l1' } },
    { table: 'pallet_records', key: { pallet_id: 'p1' } },
  ]);
});

test('a two-column key (container ↔ pallet) is kept whole', () => {
  const plan = planDeletes([
    { delete_id: 1, table_name: 'dispatch_pallet_mapping', record_key: { dispatch_id: 'd1', pallet_id: 'p1' } },
  ]);
  assert.deepEqual(plan, [{ table: 'dispatch_pallet_mapping', key: { dispatch_id: 'd1', pallet_id: 'p1' } }]);
});

test('notices for unknown tables or odd column names are ignored, never run', () => {
  const plan = planDeletes([
    { delete_id: 1, table_name: 'app_meta', record_key: { key: 'x' } },
    { delete_id: 2, table_name: 'farmers_master', record_key: { 'farmer_id; DROP': 'x' } },
    { delete_id: 3, table_name: 'farmers_master', record_key: {} },
    { delete_id: 4, table_name: 'farmers_master', record_key: { farmer_id: 'f1' } },
  ]);
  assert.deepEqual(plan, [{ table: 'farmers_master', key: { farmer_id: 'f1' } }]);
});

test('record IDs from the server arrive as text even if sent as numbers', () => {
  const plan = planDeletes([{ delete_id: 1, table_name: 'weigh_rounds', record_key: { weigh_round_id: 42 } }]);
  assert.deepEqual(plan, [{ table: 'weigh_rounds', key: { weigh_round_id: '42' } }]);
});

test('a lot (arrival) has its QC, belt, rounds, marks and pallet lines under it', () => {
  const kids = childrenOf('packhouse_inward').map((l) => l.child).sort();
  assert.deepEqual(kids, ['belt_events', 'lot_plans', 'lot_rejects', 'packhouse_qc', 'pallet_lines', 'rejection_marks', 'weigh_rounds']);
});

test('the confirmation lists what else goes, biggest first, without the record itself', () => {
  const lines = deleteSummary('field_surveys', { field_surveys: 1, pre_sampling_surveys: 1, sampling_purchases: 2, record_edits: 3 });
  assert.deepEqual(lines, [
    { table: 'record_edits', count: 3 },
    { table: 'sampling_purchases', count: 2 },
    { table: 'pre_sampling_surveys', count: 1 },
  ]);
});

test('the phone links match the server links in schema.sql', () => {
  const sql = readFileSync(join(here, '../../../supabase/schema.sql'), 'utf8');
  const server = new Set<string>();
  let table = '';
  for (const line of sql.split('\n')) {
    const create = line.match(/create table if not exists (\w+)/);
    if (create) table = create[1];
    const ref = line.match(/^\s*(\w+)\s+varchar\(\d+\)[^,]*references (\w+)\((\w+)\)/);
    if (ref && table) server.add(`${ref[2]}.${ref[3]} <- ${table}.${ref[1]}`);
  }
  const phone = new Set(LINKS.map((l) => `${l.parent}.${l.parentCol} <- ${l.child}.${l.childCol}`));
  assert.deepEqual([...phone].sort(), [...server].sort());
});

test('every table that can be deleted has its key column named', () => {
  for (const [table, pk] of Object.entries(DELETABLE)) assert.match(pk, /^[a-z_]+$/, table);
  assert.equal(DELETABLE.field_surveys, 'survey_id');
});
