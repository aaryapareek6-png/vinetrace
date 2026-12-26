// Deleting records (main Admin only, decided 21 Dec 2026). The server does the
// delete (supabase/delete.sql: admin_delete) and leaves a deletion notice for
// every record it removed; each phone fetches the notices with its other
// changes and removes the same records from its own copy.
//
// The phone's database does not store the links between records, so LINKS
// mirrors the server's (a test checks the two match). The phone uses it to
// also remove anything of its own still pointing at a deleted record, such as
// a pallet line typed offline on a pallet the Admin has since deleted.

/** Tables the Admin can delete from, with their key column. */
export const DELETABLE: Record<string, string> = {
  farmers_master: 'farmer_id',
  field_surveys: 'survey_id',
  pre_sampling_surveys: 'pre_sampling_id',
  sampling_purchases: 'sampling_purchase_id',
  pre_harvest_surveys: 'pre_harvest_id',
  harvest_logs: 'harvest_id',
  packhouse_inward: 'inward_lot_id',
  weigh_rounds: 'weigh_round_id',
  belt_events: 'belt_event_id',
  rejection_marks: 'mark_id',
  packing_orders: 'packing_order_id',
  day_rejects: 'day_reject_id',
  day_reject_rounds: 'round_id',
  packhouse_qc: 'packhouse_qc_id',
  pallet_records: 'pallet_id',
  pallet_lines: 'pallet_line_id',
  container_dispatches: 'dispatch_id',
  cold_chain_logs: 'cold_chain_id',
  importer_qc: 'importer_qc_id',
  container_pallet_events: 'event_id',
  farm_visits: 'visit_id',
};

/** Tables a deletion notice may name: the deletable ones, plus what only goes along with them. */
const NOTICE_TABLES = new Set([...Object.keys(DELETABLE), 'dispatch_pallet_mapping', 'lab_samples', 'gate_passes', 'plot_ends', 'lot_plans', 'lot_rejects', 'record_edits']);

export interface Link {
  parent: string;
  parentCol: string;
  child: string;
  childCol: string;
}

/** "child.childCol points at parent.parentCol", as in supabase/schema.sql. */
export const LINKS: Link[] = [
  { parent: 'farmers_master', parentCol: 'farmer_id', child: 'field_surveys', childCol: 'farmer_id' },
  { parent: 'field_surveys', parentCol: 'survey_id', child: 'pre_sampling_surveys', childCol: 'field_survey_id' },
  { parent: 'field_surveys', parentCol: 'survey_id', child: 'farm_visits', childCol: 'survey_id' },
  { parent: 'field_surveys', parentCol: 'survey_id', child: 'lab_samples', childCol: 'survey_id' },
  { parent: 'field_surveys', parentCol: 'survey_id', child: 'plot_ends', childCol: 'survey_id' },
  { parent: 'pre_sampling_surveys', parentCol: 'pre_sampling_id', child: 'sampling_purchases', childCol: 'pre_sampling_id' },
  { parent: 'sampling_purchases', parentCol: 'sampling_purchase_id', child: 'pre_harvest_surveys', childCol: 'sampling_purchase_id' },
  { parent: 'pre_harvest_surveys', parentCol: 'pre_harvest_id', child: 'harvest_logs', childCol: 'pre_harvest_id' },
  { parent: 'pre_harvest_surveys', parentCol: 'pre_harvest_id', child: 'gate_passes', childCol: 'pre_harvest_id' },
  { parent: 'harvest_logs', parentCol: 'harvest_id', child: 'packhouse_inward', childCol: 'harvest_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'packhouse_qc', childCol: 'inward_lot_id' },
  { parent: 'packhouse_qc', parentCol: 'packhouse_qc_id', child: 'pallet_records', childCol: 'packhouse_qc_id' },
  { parent: 'pallet_records', parentCol: 'pallet_id', child: 'cold_chain_logs', childCol: 'pallet_id' },
  { parent: 'container_dispatches', parentCol: 'dispatch_id', child: 'dispatch_pallet_mapping', childCol: 'dispatch_id' },
  { parent: 'pallet_records', parentCol: 'pallet_id', child: 'dispatch_pallet_mapping', childCol: 'pallet_id' },
  { parent: 'pallet_records', parentCol: 'pallet_id', child: 'pallet_lines', childCol: 'pallet_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'pallet_lines', childCol: 'inward_lot_id' },
  { parent: 'container_dispatches', parentCol: 'dispatch_id', child: 'container_pallet_events', childCol: 'dispatch_id' },
  { parent: 'pallet_records', parentCol: 'pallet_id', child: 'container_pallet_events', childCol: 'pallet_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'weigh_rounds', childCol: 'inward_lot_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'belt_events', childCol: 'inward_lot_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'lot_plans', childCol: 'inward_lot_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'lot_rejects', childCol: 'inward_lot_id' },
  { parent: 'packhouse_inward', parentCol: 'inward_lot_id', child: 'rejection_marks', childCol: 'inward_lot_id' },
  { parent: 'day_rejects', parentCol: 'day_reject_id', child: 'day_reject_rounds', childCol: 'day_reject_id' },
  { parent: 'packing_materials', parentCol: 'material_id', child: 'material_moves', childCol: 'material_id' },
  { parent: 'container_dispatches', parentCol: 'dispatch_id', child: 'importer_qc', childCol: 'dispatch_id' },
];

export const childrenOf = (table: string): Link[] => LINKS.filter((l) => l.parent === table);

export interface DeleteStep {
  table: string;
  key: Record<string, string>;
}

const SAFE_NAME = /^[a-z_]+$/;

/**
 * Deletion notices from the server → what to remove, in the order the server
 * deleted them (children before parents). Anything not plainly a known table
 * and plain column names is dropped, so a notice can never run odd SQL.
 */
export function planDeletes(rows: Record<string, unknown>[]): DeleteStep[] {
  return [...rows]
    .sort((a, b) => Number(a.delete_id) - Number(b.delete_id))
    .flatMap((r) => {
      const table = String(r.table_name ?? '');
      const raw = r.record_key;
      if (!NOTICE_TABLES.has(table) || !raw || typeof raw !== 'object') return [];
      const entries = Object.entries(raw as Record<string, unknown>);
      if (entries.length === 0 || entries.some(([c, v]) => !SAFE_NAME.test(c) || v === null || v === undefined)) return [];
      return [{ table, key: Object.fromEntries(entries.map(([c, v]) => [c, String(v)])) }];
    });
}

/** The "this will also delete" lines: everything but the record itself, biggest first. */
export function deleteSummary(table: string, counts: Record<string, number>): Array<{ table: string; count: number }> {
  return Object.entries(counts)
    .map(([t, c]) => ({ table: t, count: t === table ? c - 1 : c }))
    .filter((l) => l.count > 0)
    .sort((a, b) => b.count - a.count || a.table.localeCompare(b.table));
}
