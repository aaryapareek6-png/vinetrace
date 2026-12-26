// Fetching other phones' records (docs/Sync-Design.md). Pure planning: what
// a server reply becomes on this phone. db.ts writes it (applyPulled).

import { ORDER } from './restore.ts';
import { normUsername } from './access.ts';

/** Columns the server keeps for itself. */
const SERVER_ONLY = new Set(['sync_seq', 'sync_at', 'synced_to_server']);

/** "Waiting to send" marks on the phone; a fetched record is already sent. */
const FLAGS = ['sync_status', 'review_sync_status', 'lab_sync_status', 'market_sync_status', 'sent_sync_status'];

/** The one column named differently on the server: server name → phone name. */
const RENAMES: Record<string, Record<string, string>> = {
  dispatch_pallet_mapping: { pallet_position_in_container: 'pallet_position' },
};

/** Each table's ID column(s). */
export function keyOf(table: string): string[] {
  if (table === 'dispatch_pallet_mapping') return ['dispatch_id', 'pallet_id'];
  const special: Record<string, string> = {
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
    precool_rooms: 'room_id',
    farm_visits: 'visit_id',
    lab_samples: 'sample_id',
    gate_passes: 'pass_id',
    plot_ends: 'plot_end_id',
    lot_plans: 'plan_id',
    lot_rejects: 'reject_id',
    packing_materials: 'material_id',
    material_moves: 'move_id',
    packhouse_qc: 'packhouse_qc_id',
    pallet_records: 'pallet_id',
    pallet_lines: 'pallet_line_id',
    container_dispatches: 'dispatch_id',
    cold_chain_logs: 'cold_chain_id',
    importer_qc: 'importer_qc_id',
    container_pallet_events: 'event_id',
    record_edits: 'edit_id',
  };
  return [special[table]];
}

export interface PullTable {
  table: string;
  key: string[];
  columns: string[];
  rows: unknown[][];
  /** Its "waiting to send" marks: a record with one of these set on the phone is not overwritten. */
  flagColumns: string[];
}

// A server time ("…+00:00", "…+05:30") in the phone's own form ("….000Z").
// Most server columns keep no zone; what the phones send them is UTC.
const SERVER_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}:\d{2}|Z)?$/;

function toPhone(v: unknown): unknown {
  if (typeof v === 'boolean') return v ? 1 : 0;
  const time = typeof v === 'string' ? SERVER_TIME.exec(v) : null;
  if (time) {
    const ms = Date.parse(time[2] ? String(v) : `${v}Z`);
    return Number.isNaN(ms) ? v : new Date(ms).toISOString();
  }
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v === undefined ? null : v;
}

/** What to write for a server reply (`changes`: table → rows), given this phone's tables and columns. */
export function planPull(
  changes: Record<string, Record<string, unknown>[]>,
  schema: Record<string, string[]>
): { tables: PullTable[]; unknown: string[]; dropped: boolean } {
  const unknown: string[] = [];
  // Something came that this app version has no place for (pullFrom asks again after an update).
  let dropped = false;
  const out: PullTable[] = [];
  for (const [table, rows] of Object.entries(changes)) {
    if (table === 'staff') continue; // planStaff
    const have = schema[table];
    if (!have) {
      unknown.push(table);
      if (rows.length > 0) dropped = true;
      continue;
    }
    if (rows.length === 0) continue;
    const rename = RENAMES[table] ?? {};
    const mapped = rows.map((r) => {
      const m: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (SERVER_ONLY.has(k)) continue;
        const col = rename[k] ?? k;
        if (v !== null && !have.includes(col)) dropped = true;
        m[col] = toPhone(v);
      }
      return m;
    });
    const flagColumns = FLAGS.filter((f) => have.includes(f));
    const data = have.filter((c) => !FLAGS.includes(c) && mapped.some((m) => c in m));
    const columns = [...data, ...flagColumns];
    out.push({
      table,
      key: keyOf(table),
      columns,
      flagColumns,
      rows: mapped.map((m) => [...data.map((c) => (c in m ? m[c] : null)), ...flagColumns.map(() => 'SYNCED')]),
    });
  }
  const rank = (t: string) => (ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);
  out.sort((a, b) => rank(a.table) - rank(b.table));
  return { tables: out, unknown, dropped };
}

/** A short mark of this phone's tables and columns; it changes when an app update adds any. */
export function schemaShape(schema: Record<string, string[]>): string {
  const text = Object.keys(schema).sort().map((t) => `${t}:${[...schema[t]].sort().join(',')}`).join(';');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h.toString(36)}`;
}

/**
 * Where to fetch from. A phone that fetches before it is updated has to drop
 * what it doesn't know (a new table, a new column) and moves on; once updated
 * it goes back to the first fetch that dropped something. `shape` null: a
 * version that kept no such note ran here, so everything once.
 */
export function pullFrom(saved: { cursor: number; shape: string | null; droppedAt: number | null }, shape: string): number {
  if (saved.shape === shape) return saved.cursor;
  if (saved.shape === null) return 0;
  return saved.droppedAt === null ? saved.cursor : Math.min(saved.cursor, saved.droppedAt);
}

export interface PulledPerson {
  person_id: string;
  username: string;
  full_name: string;
  duties: string;
  is_owner: number;
  is_admin: number;
  active: number;
}

/** The server's staff list as people on this phone (passwords are never fetched). */
export function planStaff(rows: Record<string, unknown>[]): PulledPerson[] {
  return rows.map((r) => ({
    person_id: String(r.person_id),
    username: normUsername(String(r.username ?? '')),
    full_name: String(r.full_name ?? ''),
    duties: String(r.duties ?? ''),
    is_owner: r.is_owner ? 1 : 0,
    is_admin: r.is_admin ? 1 : 0,
    active: r.active ? 1 : 0,
  }));
}

/**
 * Where to ask from next time. A table that hit the row limit was cut off at
 * its last number; every other table returned everything. So it is safe to
 * move up to the lowest cut-off, or past everything when nothing was cut off.
 */
export function nextCursor(since: number, got: Record<string, { count: number; last: number | null }>, limit: number): number {
  const cut = Object.values(got).filter((g) => g.count >= limit && g.last !== null).map((g) => g.last as number);
  if (cut.length > 0) return Math.max(since, Math.min(...cut));
  const lasts = Object.values(got).map((g) => g.last).filter((l): l is number => l !== null);
  return lasts.length ? Math.max(since, ...lasts) : since;
}

/** The internal login address for a username. `.invalid` can never receive mail. */
export const emailFor = (username: string) => `${normUsername(username)}@vinetrace.invalid`;

/**
 * A sync problem in words people can act on (translation key under
 * connectivity.problem.*), or null to show the raw message.
 */
export function syncProblem(message: string): 'notLoggedIn' | 'slipTaken' | 'notAllowed' | 'noSignal' | null {
  if (message === 'notLoggedIn') return 'notLoggedIn';
  if (/uq_inward_slip/i.test(message)) return 'slipTaken';
  if (/row-level security|permission denied|not allowed|42501/i.test(message)) return 'notAllowed';
  if (/network|failed to fetch|timed? ?out/i.test(message)) return 'noSignal';
  return null;
}
