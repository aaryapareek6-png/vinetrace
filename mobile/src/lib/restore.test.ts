import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBackup, planRestore } from './restore.ts';

const file = (tables: Record<string, unknown[]>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ app: 'vinetrace', version: 1, exported_at: '2026-12-20T10:00:00.000Z', tables, ...extra });

test('a backup file from this app is read', () => {
  const r = parseBackup(file({ field_surveys: [{ survey_id: 'a' }] }));
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.exportedAt, '2026-12-20T10:00:00.000Z');
});

test('other files are refused with a reason', () => {
  assert.deepEqual(parseBackup('not json'), { ok: false, reason: 'notJson' });
  assert.deepEqual(parseBackup(JSON.stringify({ app: 'other', version: 1, tables: {} })), { ok: false, reason: 'notOurs' });
  assert.deepEqual(parseBackup(file({}, { version: 99 })), { ok: false, reason: 'newer' });
  assert.deepEqual(parseBackup(file({ field_surveys: 'x' as unknown as unknown[] })), { ok: false, reason: 'broken' });
});

test('plan: logins, settings and drafts are never restored; unknown tables and columns are left out', () => {
  const schema = { field_surveys: ['survey_id', 'farmer_id'], people: ['person_id'], app_settings: ['key'], form_drafts: ['draft_key'] };
  const plan = planRestore(
    {
      field_surveys: [{ survey_id: 'a', farmer_id: 'f', gone_column: 1 }],
      people: [{ person_id: 'p' }],
      app_settings: [{ key: 'k' }],
      form_drafts: [{ draft_key: 'd' }],
      old_table: [{ x: 1 }],
    },
    schema
  );
  assert.deepEqual(plan.tables, [{ table: 'field_surveys', columns: ['survey_id', 'farmer_id'], rows: [['a', 'f']] }]);
  assert.deepEqual(plan.leftOut.sort(), ['old_table']);
});

test('plan: parents come before children, so links are in place', () => {
  const schema = { pallet_lines: ['id'], farmers_master: ['id'], field_surveys: ['id'], packhouse_inward: ['id'] };
  const plan = planRestore(
    { pallet_lines: [{ id: 1 }], packhouse_inward: [{ id: 2 }], field_surveys: [{ id: 3 }], farmers_master: [{ id: 4 }] },
    schema
  );
  assert.deepEqual(plan.tables.map((t) => t.table), ['farmers_master', 'field_surveys', 'packhouse_inward', 'pallet_lines']);
});
