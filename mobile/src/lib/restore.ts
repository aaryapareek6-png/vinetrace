// Reading a backup file back in ("Restore from a backup", Admins only).
// Restoring only ADDS records the phone doesn't have: nothing on the phone
// is deleted or overwritten. On a new or reset phone that brings everything
// back; on a phone in use it fills in what is missing. Logins, settings and
// half-filled forms are never restored (backups don't carry passwords), so
// an Admin adds the people again on a new phone.

export type ParseResult =
  | { ok: true; exportedAt: string | null; tables: Record<string, Record<string, unknown>[]> }
  | { ok: false; reason: 'notJson' | 'notOurs' | 'newer' | 'broken' };

/** Backup format versions this app can read. */
const READS_VERSION = 1;

export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'notJson' };
  }
  const d = data as { app?: unknown; version?: unknown; exported_at?: unknown; tables?: unknown };
  if (!d || typeof d !== 'object' || d.app !== 'vinetrace') return { ok: false, reason: 'notOurs' };
  if (typeof d.version !== 'number' || d.version > READS_VERSION) return { ok: false, reason: 'newer' };
  if (!d.tables || typeof d.tables !== 'object') return { ok: false, reason: 'broken' };
  const tables = d.tables as Record<string, unknown>;
  for (const rows of Object.values(tables)) {
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return { ok: false, reason: 'broken' };
  }
  return { ok: true, exportedAt: typeof d.exported_at === 'string' ? d.exported_at : null, tables: tables as Record<string, Record<string, unknown>[]> };
}

/** Never restored: logins, this phone's settings, unsaved forms. */
const NEVER = new Set(['people', 'app_settings', 'form_drafts', 'app_meta', 'error_log']);

/** Parents before children, so every link points at something already there. */
export const ORDER = [
  'farmers_master', 'field_surveys', 'pre_sampling_surveys', 'sampling_purchases', 'pre_harvest_surveys', 'harvest_logs',
  'packhouse_inward', 'weigh_rounds', 'belt_events', 'rejection_marks', 'packing_orders', 'day_rejects', 'day_reject_rounds',
  'packhouse_qc', 'pallet_records', 'pallet_lines', 'container_dispatches', 'dispatch_pallet_mapping', 'cold_chain_logs',
  'importer_qc', 'container_pallet_events', 'packing_materials', 'material_moves', 'precool_rooms', 'farm_visits', 'lab_samples', 'gate_passes', 'plot_ends', 'lot_plans', 'lot_rejects', 'record_edits',
];

export interface RestoreTable {
  table: string;
  columns: string[];
  rows: unknown[][];
}

export interface RestorePlan {
  tables: RestoreTable[];
  /** Tables in the file this phone doesn't have (an older version's). */
  leftOut: string[];
}

/**
 * What to insert: only tables and columns this phone has (`schema`: table →
 * its columns), in parent-first order.
 */
export function planRestore(tables: Record<string, Record<string, unknown>[]>, schema: Record<string, string[]>): RestorePlan {
  const leftOut: string[] = [];
  const out: RestoreTable[] = [];
  for (const [table, rows] of Object.entries(tables)) {
    if (NEVER.has(table)) continue;
    const have = schema[table];
    if (!have) {
      leftOut.push(table);
      continue;
    }
    if (rows.length === 0) continue;
    const columns = have.filter((c) => rows.some((r) => c in r));
    out.push({ table, columns, rows: rows.map((r) => columns.map((c) => (r[c] === undefined ? null : r[c]))) });
  }
  const rank = (t: string) => (ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);
  out.sort((a, b) => rank(a.table) - rank(b.table));
  return { tables: out, leftOut };
}

/** The four counts people recognise, for the "are you sure" summary. */
export function backupCounts(tables: Record<string, unknown[]>) {
  const n = (t: string) => tables[t]?.length ?? 0;
  return { surveys: n('field_surveys'), lots: n('packhouse_inward'), pallets: n('pallet_records'), containers: n('container_dispatches') };
}
