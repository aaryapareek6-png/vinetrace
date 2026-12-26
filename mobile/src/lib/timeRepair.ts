// The change history's own rule, and the one-time repair of old times.
// Kept together because the repair has to correct the time on history lines
// too: with the rule on, that stopped the app from opening (22 Dec 2026).
// Pure SQL: `node --test` runs it against a real database.

export const NO_REWRITE_RULE = `
    CREATE TRIGGER IF NOT EXISTS record_edits_no_rewrite BEFORE UPDATE ON record_edits
    WHEN NEW.edit_id IS NOT OLD.edit_id OR NEW.table_name IS NOT OLD.table_name OR NEW.record_id IS NOT OLD.record_id
      OR NEW.column_name IS NOT OLD.column_name OR NEW.old_value IS NOT OLD.old_value OR NEW.new_value IS NOT OLD.new_value
      OR NEW.note IS NOT OLD.note OR NEW.edited_at IS NOT OLD.edited_at OR NEW.edited_by IS NOT OLD.edited_by
    BEGIN SELECT RAISE(ABORT, 'The change history cannot be rewritten.'); END;`;

/**
 * Times fetched from the server had lost their "Z" and showed 5:30 early in
 * India. They are UTC; the Z goes back on. Run all of it in one transaction:
 * the rule is off only inside it. In the history only the time of the change
 * is corrected, never the old and new values.
 */
export function timeRepair(tables: Array<{ name: string; columns: string[] }>): string[] {
  const d = '[0-9]';
  const shape = `${d}${d}${d}${d}-${d}${d}-${d}${d}T${d}${d}:${d}${d}:${d}${d}`;
  const sql = ['DROP TRIGGER IF EXISTS record_edits_no_rewrite'];
  for (const { name, columns } of tables)
    for (const c of columns) {
      if (name === 'record_edits' && c !== 'edited_at') continue;
      // Whole value is a time with no zone after it: "...:50" or "...:50.142".
      sql.push(`UPDATE "${name}" SET "${c}" = strftime('%Y-%m-%dT%H:%M:%fZ', "${c}")
           WHERE ("${c}" GLOB '${shape}' OR ("${c}" GLOB '${shape}.${d}*' AND substr("${c}", 21) NOT GLOB '*[^0-9]*'))
             AND strftime('%s', "${c}") IS NOT NULL`);
    }
  sql.push(NO_REWRITE_RULE, "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('timesFixed', '1')");
  return sql;
}
