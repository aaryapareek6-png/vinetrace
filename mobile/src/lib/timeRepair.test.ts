import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { NO_REWRITE_RULE, timeRepair } from './timeRepair.ts';

test('old times are repaired even in the change history, and its rule is back on after', () => {
  const db = new DatabaseSync(':memory:');
  const cols = ['edit_id', 'table_name', 'record_id', 'column_name', 'old_value', 'new_value', 'note', 'edited_at', 'edited_by', 'sync_status'];
  db.exec(`CREATE TABLE record_edits (${cols.join(', ')}); CREATE TABLE lots (id, at, note); CREATE TABLE app_settings (key PRIMARY KEY, value); ${NO_REWRITE_RULE}`);
  db.exec("INSERT INTO record_edits (edit_id, old_value, edited_at) VALUES ('1', '2026-12-20T09:00:00', '2026-12-21T09:00:00.123')");
  db.exec("INSERT INTO lots VALUES ('a', '2026-12-21T09:00:00', 'plain words'), ('b', '2026-12-21T09:00:00.000Z', NULL)");
  // What stopped the app from opening.
  assert.throws(() => db.exec("UPDATE record_edits SET edited_at = 'x'"), /cannot be rewritten/);

  db.exec('BEGIN');
  for (const s of timeRepair([{ name: 'record_edits', columns: cols }, { name: 'lots', columns: ['id', 'at', 'note'] }])) db.exec(s);
  db.exec('COMMIT');

  assert.deepEqual({ ...db.prepare('SELECT old_value, edited_at FROM record_edits').get() }, { old_value: '2026-12-20T09:00:00', edited_at: '2026-12-21T09:00:00.123Z' });
  assert.deepEqual(db.prepare('SELECT at, note FROM lots ORDER BY id').all().map((r) => ({ ...r })), [
    { at: '2026-12-21T09:00:00.000Z', note: 'plain words' },
    { at: '2026-12-21T09:00:00.000Z', note: null },
  ]);
  assert.throws(() => db.exec("UPDATE record_edits SET edited_at = 'x'"), /cannot be rewritten/);
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE key = 'timesFixed'").get()?.value, '1');
});
