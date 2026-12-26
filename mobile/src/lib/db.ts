// On-device SQLite (Section 8/9): the primary, always-available copy of
// data. Every save writes here first — Supabase is a mirror this device
// pushes to and pulls from when connectivity allows, never a dependency
// for the save action itself.

import type { Moisture } from './precool';
import * as SQLite from 'expo-sqlite';
import {
  PrecoolRoomRecord,
  FarmVisitRecord,
  LabSampleRecord,
  GatePassRecord,
  GatePassRow,
  PlotEndRecord,
  LotPlanRecord,
  LotRejectRecord,
  MaterialMoveRecord,
  MaterialRow,
  PackingMaterialRecord,
  ColdChainLogRecord,
  ContainerDispatchRecord,
  ContainerPalletRecord,
  ContainerRow,
  ShippedContainerRow,
  FarmerRecord,
  FieldSurveyRecord,
  FieldSurveyWithFarmer,
  HarvestLogRecord,
  HarvestTripRow,
  LotRow,
  PackhouseInwardRecord,
  WeighRoundRecord,
  BeltEventRecord,
  RejectionMarkRecord,
  ImporterQcRecord,
  RejectionLevel,
  PackingOrderRecord,
  PackingOrderRow,
  DayRejectRecord,
  DayRejectRoundRecord,
  PackhouseLotRow,
  PackhouseQcRecord,
  PalletLineRecord,
  PalletLineRow,
  PalletRecord,
  PalletRow,
  ContainerEventRow,
  PcraStatus,
  TodaySummary,
  TraceSearchResults,
  PipelineStats,
  PreHarvestSurveyRecord,
  PreSamplingSurveyRecord,
  ReviewStatus,
  SamplingPurchaseRecord,
} from './types';
import { EditSchema, FieldChange, RecordEditRow } from './editing';
import { visitLog, type SamplingVisit, type VisitEntry } from './visitLog';
import { listedOnPackhouse, lotBelts, type LotBelts } from './belt';
import { sameOrder } from './packing';
import { newSurveyId } from './id';
import { forBackup } from './backupFilter';
import { seasonRange } from './season';
import type { SlipDbRow } from './slipCheck';
import type { RestoreTable } from './restore';
import type { PullTable, PulledPerson } from './syncPull';
import { DELETABLE, childrenOf, type DeleteStep } from './deletes';
import { normalizeMhCode } from './farmer';
import type { RegisterDbRow } from './reports';
import type { FarmerPurchaseRow } from './costSheet';
import type { ClaimLot } from './claimPack';
import { normUsername, type Person } from './access';
import { WeighRoundInput, nextSlipNumber, netWeightKg, sameSlipNumber, sumRounds } from './weighing';
import { workNow, workNowIso } from './clock';
import { lotCodeFor, nextPalletNumber } from './codes';
import { isLow, stockWithPallets, type PackedLine } from './materials';
import { DEFAULT_ROOM } from './precoolRoom';
import { redact } from './errorLog';
import { NO_REWRITE_RULE, timeRepair } from './timeRepair';
import { lotBalance, lotsTogether } from './stock';

const DB_NAME = 'vinetrace.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync(DB_NAME);
  }
  return dbPromise;
}

async function columnExists(db: SQLite.SQLiteDatabase, table: string, column: string): Promise<boolean> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.some((r) => r.name === column);
}

async function ensureColumn(
  db: SQLite.SQLiteDatabase,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  if (!(await columnExists(db, table, column))) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function columnIsNotNull(db: SQLite.SQLiteDatabase, table: string, column: string): Promise<boolean> {
  const rows = await db.getAllAsync<{ name: string; notnull: number }>(`PRAGMA table_info(${table})`);
  return rows.some((r) => r.name === column && r.notnull === 1);
}

// 2026-12-15, Phase 1: pallets hold several lots (the paper pallet card has
// rows for several growers), and a container holds many pallets. Devices
// that ran an earlier build have pallet_records.packhouse_qc_id NOT NULL
// and one pallet per container_dispatches row. SQLite can't drop NOT NULL
// or a column in place, so those two tables are rebuilt with every row
// copied across. Nothing is deleted: each old pallet becomes a pallet with
// one packing line, each old dispatch row becomes a container plus a
// pallet mapping. Safe to run on every start — each step checks first.
// Dec 2026 (owner): the MH code is given after the sample, so a farmer is
// added without one. SQLite can't drop NOT NULL in place: the table is
// rebuilt with every row copied across. Runs once; safe on every start.
async function makeMhCodeOptional(db: SQLite.SQLiteDatabase): Promise<void> {
  if (!(await columnIsNotNull(db, 'farmers_master', 'mh_code'))) return;
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      CREATE TABLE farmers_master_v2 (
        farmer_id TEXT PRIMARY KEY, full_name TEXT NOT NULL, phone_number TEXT NOT NULL,
        village TEXT NOT NULL, taluka TEXT NOT NULL, district TEXT NOT NULL, mh_code TEXT,
        ggn_number TEXT, total_acreage REAL NOT NULL, grape_variety TEXT NOT NULL, sync_status TEXT
      );
      INSERT INTO farmers_master_v2 (farmer_id, full_name, phone_number, village, taluka, district,
        mh_code, ggn_number, total_acreage, grape_variety, sync_status)
        SELECT farmer_id, full_name, phone_number, village, taluka, district,
          mh_code, ggn_number, total_acreage, grape_variety, sync_status
        FROM farmers_master;
      DROP TABLE farmers_master;
      ALTER TABLE farmers_master_v2 RENAME TO farmers_master;
    `);
  });
}

async function migrateToLotPalletContainerModel(db: SQLite.SQLiteDatabase): Promise<void> {
  await ensureColumn(db, 'pallet_records', 'pallet_number', 'TEXT');
  await ensureColumn(db, 'pallet_records', 'signed_by', 'TEXT');
  await ensureColumn(db, 'pallet_records', 'pulp_temp_celsius', 'REAL');

  if (await columnIsNotNull(db, 'pallet_records', 'packhouse_qc_id')) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE pallet_records_v2 (
          pallet_id TEXT PRIMARY KEY, packhouse_qc_id TEXT, grade_category TEXT,
          package_type TEXT, total_boxes_packed INTEGER, antiroom_notes TEXT,
          sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', packed_timestamp TEXT NOT NULL,
          pallet_number TEXT, signed_by TEXT, pulp_temp_celsius REAL
        );
        INSERT INTO pallet_records_v2 (pallet_id, packhouse_qc_id, grade_category, package_type,
          total_boxes_packed, antiroom_notes, sync_status, packed_timestamp, pallet_number, signed_by, pulp_temp_celsius)
          SELECT pallet_id, packhouse_qc_id, grade_category, package_type, total_boxes_packed,
            antiroom_notes, sync_status, packed_timestamp, pallet_number, signed_by, pulp_temp_celsius
          FROM pallet_records;
        DROP TABLE pallet_records;
        ALTER TABLE pallet_records_v2 RENAME TO pallet_records;
      `);
    });
  }

  // Old single-lot pallets -> one packing line each (only if not done yet).
  const legacyPallets = await db.getAllAsync<{
    pallet_id: string;
    inward_lot_id: string;
    total_boxes_packed: number | null;
    packed_timestamp: string;
  }>(`
    SELECT pr.pallet_id, pq.inward_lot_id, pr.total_boxes_packed, pr.packed_timestamp
    FROM pallet_records pr
    JOIN packhouse_qc pq ON pq.packhouse_qc_id = pr.packhouse_qc_id
    WHERE NOT EXISTS (SELECT 1 FROM pallet_lines pl WHERE pl.pallet_id = pr.pallet_id)
  `);
  for (const p of legacyPallets) {
    await db.runAsync(
      `INSERT INTO pallet_lines (pallet_line_id, pallet_id, inward_lot_id, size_code, boxes, layer_no, sync_status, created_at)
       VALUES (?, ?, ?, NULL, ?, NULL, 'PENDING_SYNC', ?)`,
      [`m${p.pallet_id}`.slice(0, 32), p.pallet_id, p.inward_lot_id, p.total_boxes_packed ?? 0, p.packed_timestamp]
    );
  }

  if (await columnExists(db, 'container_dispatches', 'pallet_id')) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        INSERT OR IGNORE INTO dispatch_pallet_mapping (dispatch_id, pallet_id, pallet_position, sync_status, created_at)
          SELECT dispatch_id, pallet_id, pallet_position, 'PENDING_SYNC', dispatch_timestamp
          FROM container_dispatches WHERE pallet_id IS NOT NULL AND pallet_id <> '';
        CREATE TABLE container_dispatches_v2 (
          dispatch_id TEXT PRIMARY KEY, loading_date TEXT, loading_number TEXT,
          destination_market TEXT NOT NULL, container_number TEXT NOT NULL, box_type TEXT,
          reefer_set_temp_celsius REAL, fresh_air_vent_cmh INTEGER, logger_1_id TEXT, logger_2_id TEXT,
          rfid_seal_number TEXT, phytosanitary_cert_number TEXT, invoice_number TEXT, supervisor_name TEXT,
          sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', dispatch_timestamp TEXT NOT NULL
        );
        INSERT INTO container_dispatches_v2 SELECT dispatch_id, loading_date, loading_number,
          destination_market, container_number, box_type, reefer_set_temp_celsius, fresh_air_vent_cmh,
          logger_1_id, logger_2_id, rfid_seal_number, phytosanitary_cert_number, invoice_number,
          supervisor_name, sync_status, dispatch_timestamp
          FROM container_dispatches;
        DROP TABLE container_dispatches;
        ALTER TABLE container_dispatches_v2 RENAME TO container_dispatches;
      `);
    });
  }
}

export async function initDb(): Promise<void> {
  const db = await getDb();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS farmers_master (
      farmer_id      TEXT PRIMARY KEY,
      full_name      TEXT NOT NULL,
      phone_number   TEXT NOT NULL,
      village        TEXT NOT NULL,
      taluka         TEXT NOT NULL,
      district       TEXT NOT NULL,
      mh_code        TEXT,
      ggn_number     TEXT,
      total_acreage  REAL NOT NULL,
      grape_variety  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS field_surveys (
      survey_id             TEXT PRIMARY KEY,
      farmer_id              TEXT NOT NULL,
      surveyor_user_id       TEXT NOT NULL,
      inspection_date        TEXT NOT NULL,
      pulp_brix               REAL NOT NULL,
      berry_diameter_mm        REAL NOT NULL,
      color_rating              TEXT NOT NULL,
      visual_defects             TEXT,
      estimated_yield_tons        REAL,
      expected_harvest_date        TEXT,
      photo_local_uri                TEXT,
      photo_compressed_url            TEXT,
      gps_lat                          REAL,
      gps_lng                           REAL,
      lab_sample_id                     TEXT,
      lab_name                           TEXT,
      pcra_pdf_local_uri                  TEXT,
      pcra_pdf_name                        TEXT,
      pcra_pdf_url                          TEXT,
      pcra_status                            TEXT NOT NULL DEFAULT 'PENDING',
      sync_status                             TEXT NOT NULL DEFAULT 'PENDING_SYNC',
      created_at                               TEXT NOT NULL,
      review_status                             TEXT NOT NULL DEFAULT 'PENDING',
      review_notes                               TEXT,
      reviewed_by                                 TEXT,
      reviewed_at                                  TEXT,
      review_sync_status                            TEXT NOT NULL DEFAULT 'SYNCED',
      bunches_per_vine                              REAL,
      approx_total_bunches                          REAL,
      sampling_status                               TEXT
    );

    CREATE TABLE IF NOT EXISTS pre_sampling_surveys (
      pre_sampling_id           TEXT PRIMARY KEY,
      field_survey_id            TEXT NOT NULL,
      surveyor_user_id             TEXT NOT NULL,
      sampling_date                  TEXT NOT NULL,
      direct_farmer_name_mr            TEXT,
      plot_guard_type                    TEXT,
      sugar_reading                        REAL,
      expected_produce_quality              TEXT,
      local_market_percentage                 REAL,
      fixed_sampling_date                       TEXT,
      decision                                  TEXT NOT NULL,
      decision_notes                              TEXT,
      notify_sent                                   INTEGER NOT NULL DEFAULT 0,
      sync_status                                    TEXT NOT NULL DEFAULT 'PENDING_SYNC',
      created_at                                      TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sampling_purchases (
      sampling_purchase_id  TEXT PRIMARY KEY,
      pre_sampling_id         TEXT NOT NULL,
      representative_name       TEXT NOT NULL,
      registration_number         TEXT,
      seal_number                    TEXT,
      sample_report_ref                TEXT,
      decision                           TEXT NOT NULL,
      decision_reason                      TEXT NOT NULL,
      rate_per_kg                            REAL,
      sms_confirmation_sent                    INTEGER NOT NULL DEFAULT 0,
      sync_status                                TEXT NOT NULL DEFAULT 'PENDING_SYNC',
      created_at                                   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pre_harvest_surveys (
      pre_harvest_id          TEXT PRIMARY KEY,
      sampling_purchase_id      TEXT NOT NULL,
      responsible_person          TEXT NOT NULL,
      vehicle_type                   TEXT,
      number_of_men                    INTEGER,
      standard_procedures                 TEXT,
      harvest_days_from_now                  INTEGER,
      scheduled_harvest_date                    TEXT NOT NULL,
      gate_pass_number                            TEXT,
      gate_pass_issued                               INTEGER NOT NULL DEFAULT 0,
      notes                                             TEXT,
      sync_status                                         TEXT NOT NULL DEFAULT 'PENDING_SYNC',
      created_at                                             TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS harvest_logs (
      harvest_id TEXT PRIMARY KEY, pre_harvest_id TEXT NOT NULL, team_leader_name TEXT NOT NULL,
      instructions TEXT, departure_time TEXT, arrival_time TEXT, gps_lat REAL, gps_lng REAL,
      seal_number TEXT, crates_harvested INTEGER, qc_notes TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS packhouse_inward (
      inward_lot_id TEXT PRIMARY KEY, harvest_id TEXT NOT NULL, vehicle_number TEXT NOT NULL,
      crate_count INTEGER NOT NULL, gross_weight_kg REAL NOT NULL, tare_weight_kg REAL NOT NULL DEFAULT 1.2,
      net_weight_kg REAL NOT NULL, pulp_temp_celsius REAL, sample_brix REAL, assigned_holding_room TEXT,
      lot_number TEXT, ggn_code TEXT, mh_code TEXT, l_code TEXT,
      slip_number TEXT, watch_out TEXT, watch_out_note TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', received_timestamp TEXT NOT NULL
    );

    -- One time on the scale at the gate: a set of crates and their weight.
    -- The lot's crate_count / gross_weight_kg are the sums of its rounds.
    -- A round taken out in a correction keeps its row (removed_at set).
    CREATE TABLE IF NOT EXISTS weigh_rounds (
      weigh_round_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, round_no INTEGER NOT NULL,
      crates INTEGER NOT NULL, gross_kg REAL NOT NULL, removed_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_weigh_rounds_lot ON weigh_rounds(inward_lot_id);

    CREATE TABLE IF NOT EXISTS belt_events (
      belt_event_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, belt_no INTEGER NOT NULL,
      event TEXT NOT NULL, reason TEXT, packing_order_id TEXT, at TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_belt_events_lot ON belt_events(inward_lot_id);

    CREATE TABLE IF NOT EXISTS rejection_marks (
      mark_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, level TEXT NOT NULL, at TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rejection_marks_lot ON rejection_marks(inward_lot_id);

    CREATE TABLE IF NOT EXISTS packing_orders (
      packing_order_id TEXT PRIMARY KEY, buyer TEXT NOT NULL, country TEXT NOT NULL,
      box_kg REAL, box_label TEXT, pack_style TEXT, target_pallets INTEGER, target_boxes INTEGER,
      due_date TEXT, dispatch_id TEXT, container_number TEXT, notes TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS day_rejects (
      day_reject_id TEXT PRIMARY KEY, reject_date TEXT NOT NULL, slip_number TEXT, buyer_name TEXT,
      total_kg REAL NOT NULL, rate_per_kg REAL, notes TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_day_rejects_date ON day_rejects(reject_date);

    CREATE TABLE IF NOT EXISTS farm_visits (
      visit_id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, kind TEXT NOT NULL, visit_date TEXT NOT NULL,
      pulp_brix REAL, berry_diameter_mm REAL, notes TEXT, next_date TEXT, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_farm_visits_survey ON farm_visits(survey_id);

    CREATE TABLE IF NOT EXISTS gate_passes (
      pass_id TEXT PRIMARY KEY, pre_harvest_id TEXT NOT NULL, pass_no TEXT NOT NULL, pass_date TEXT NOT NULL,
      truck_no TEXT, driver_name TEXT, driver_phone TEXT, crates INTEGER, lab_seal TEXT,
      instructions TEXT, instructions_note TEXT, cancelled INTEGER NOT NULL DEFAULT 0, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gate_passes_plan ON gate_passes(pre_harvest_id);

    CREATE TABLE IF NOT EXISTS lot_plans (
      plan_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, belts TEXT, packs TEXT, sticker TEXT, note TEXT, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lot_rejects (
      reject_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, kg REAL NOT NULL, weighed_at TEXT NOT NULL, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lot_rejects_lot ON lot_rejects(inward_lot_id);

    CREATE TABLE IF NOT EXISTS plot_ends (
      plot_end_id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, ended_date TEXT NOT NULL, note TEXT,
      reopened INTEGER NOT NULL DEFAULT 0, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_samples (
      sample_id TEXT PRIMARY KEY, survey_id TEXT NOT NULL, willing INTEGER NOT NULL DEFAULT 1,
      planned_date TEXT, lab_name TEXT, instructions TEXT, instructions_note TEXT,
      sample_date TEXT, reg_4b TEXT, mh_code TEXT, slip_no TEXT,
      seal_1 TEXT, seal_2 TEXT, seal_3 TEXT, seal_4 TEXT, gps_lat REAL, gps_lng REAL,
      spray_received INTEGER, map_received INTEGER,
      payment_received INTEGER, payment_method TEXT, payment_ref TEXT, payment_amount REAL,
      notes TEXT, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lab_samples_survey ON lab_samples(survey_id);

    CREATE TABLE IF NOT EXISTS precool_rooms (
      room_id TEXT PRIMARY KEY, name TEXT NOT NULL, lanes INTEGER NOT NULL, spots INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS packing_materials (
      material_id TEXT PRIMARY KEY, name TEXT NOT NULL, unit TEXT, low_at REAL, notes TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS material_moves (
      move_id TEXT PRIMARY KEY, material_id TEXT NOT NULL, kind TEXT NOT NULL, qty REAL NOT NULL, moved_at TEXT NOT NULL,
      supplier TEXT, slip_number TEXT, notes TEXT, recorded_by TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_material_moves_material ON material_moves(material_id, moved_at);

    CREATE TABLE IF NOT EXISTS day_reject_rounds (
      round_id TEXT PRIMARY KEY, day_reject_id TEXT NOT NULL, round_no INTEGER NOT NULL, kg REAL NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_day_reject_rounds_parent ON day_reject_rounds(day_reject_id);

    CREATE TABLE IF NOT EXISTS packhouse_qc (
      packhouse_qc_id TEXT PRIMARY KEY, inward_lot_id TEXT NOT NULL, berries_rejected_kg REAL,
      bunch_rejected_kg REAL, conveyor_belt TEXT, sticker_printed INTEGER NOT NULL DEFAULT 0, notes TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pallet_records (
      pallet_id TEXT PRIMARY KEY, packhouse_qc_id TEXT, grade_category TEXT,
      package_type TEXT, total_boxes_packed INTEGER, antiroom_notes TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', packed_timestamp TEXT NOT NULL,
      pallet_number TEXT, signed_by TEXT, pulp_temp_celsius REAL
    );

    CREATE TABLE IF NOT EXISTS pallet_lines (
      pallet_line_id TEXT PRIMARY KEY, pallet_id TEXT NOT NULL, inward_lot_id TEXT NOT NULL,
      size_code TEXT, boxes INTEGER NOT NULL, layer_no TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pallet_lines_pallet ON pallet_lines(pallet_id);
    CREATE INDEX IF NOT EXISTS idx_pallet_lines_lot ON pallet_lines(inward_lot_id);

    CREATE TABLE IF NOT EXISTS dispatch_pallet_mapping (
      dispatch_id TEXT NOT NULL, pallet_id TEXT NOT NULL, pallet_position INTEGER NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL,
      removed_at TEXT,
      PRIMARY KEY (dispatch_id, pallet_id)
    );

    CREATE TABLE IF NOT EXISTS cold_chain_logs (
      cold_chain_id TEXT PRIMARY KEY, pallet_id TEXT NOT NULL, stage TEXT NOT NULL,
      grid_position TEXT, temp_celsius REAL, entry_time TEXT, exit_time TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS container_dispatches (
      dispatch_id TEXT PRIMARY KEY, loading_date TEXT, loading_number TEXT,
      destination_market TEXT NOT NULL, container_number TEXT NOT NULL, box_type TEXT,
      reefer_set_temp_celsius REAL, fresh_air_vent_cmh INTEGER, logger_1_id TEXT, logger_2_id TEXT,
      rfid_seal_number TEXT, phytosanitary_cert_number TEXT, invoice_number TEXT, supervisor_name TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', dispatch_timestamp TEXT NOT NULL
    );
  `);

  await migrateToLotPalletContainerModel(db);

  // A pallet taken back out of a container keeps its row (removed_at set)
  // so the history isn't lost. Everything that asks "what is loaded where"
  // reads this view, which only has pallets still inside.
  await ensureColumn(db, 'dispatch_pallet_mapping', 'removed_at', 'TEXT');
  // Owner settings for exports (columns, company name, cost rates): key → JSON.
  await db.execAsync(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  await db.execAsync(`CREATE TABLE IF NOT EXISTS importer_qc (
      importer_qc_id TEXT PRIMARY KEY, dispatch_id TEXT NOT NULL, lot_ids TEXT NOT NULL,
      report_ref TEXT, inspected_on TEXT, inspected_by TEXT, cartons INTEGER, score_low REAL, score_high REAL,
      storage TEXT, issues TEXT, brix_avg REAL, berry_mm_avg REAL, carton_kg_avg REAL, pulp_c REAL, firm_pct REAL,
      berry_drop TEXT, cracking TEXT, shrivel TEXT, decay TEXT, remarks TEXT,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_importer_qc_dispatch ON importer_qc(dispatch_id);`);
  // People who can log in, and what each may do (lib/access.ts). Local for
  // now: the server's own logins replace the password columns later.
  await db.execAsync(`CREATE TABLE IF NOT EXISTS people (
      person_id TEXT PRIMARY KEY, full_name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, salt TEXT NOT NULL, duties TEXT NOT NULL DEFAULT '',
      is_owner INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );`);
  await db.execAsync(`
    CREATE VIEW IF NOT EXISTS loaded_pallets AS
      SELECT * FROM dispatch_pallet_mapping WHERE removed_at IS NULL;
  `);

  // Full load / take-out history (the mapping row only keeps the latest
  // state). Insert-only. Backfilled once from existing mapping rows; a
  // take-out-and-reload done before this existed shows only its latest load.
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS container_pallet_events (
      event_id TEXT PRIMARY KEY, dispatch_id TEXT NOT NULL, pallet_id TEXT NOT NULL,
      action TEXT NOT NULL, position INTEGER, event_at TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC'
    );
    CREATE INDEX IF NOT EXISTS idx_cpe_pallet ON container_pallet_events(pallet_id);
    CREATE INDEX IF NOT EXISTS idx_cpe_dispatch ON container_pallet_events(dispatch_id);
  `);
  const hasEvents = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) as n FROM container_pallet_events');
  if (!hasEvents?.n) {
    await db.execAsync(`
      INSERT INTO container_pallet_events (event_id, dispatch_id, pallet_id, action, position, event_at, sync_status)
        SELECT lower(hex(randomblob(16))), dispatch_id, pallet_id, 'LOADED', pallet_position, created_at, 'PENDING_SYNC'
        FROM dispatch_pallet_mapping;
      INSERT INTO container_pallet_events (event_id, dispatch_id, pallet_id, action, position, event_at, sync_status)
        SELECT lower(hex(randomblob(16))), dispatch_id, pallet_id, 'REMOVED', pallet_position, removed_at, 'PENDING_SYNC'
        FROM dispatch_pallet_mapping WHERE removed_at IS NOT NULL;
    `);
  }

  // History of corrections to saved records (see lib/editing.ts).
  // Insert-only; old and new are stored as display text.
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS record_edits (
      edit_id TEXT PRIMARY KEY, table_name TEXT NOT NULL, record_id TEXT NOT NULL,
      column_name TEXT NOT NULL, old_value TEXT, new_value TEXT, note TEXT,
      edited_at TEXT NOT NULL, sync_status TEXT NOT NULL DEFAULT 'PENDING_SYNC'
    );
    CREATE INDEX IF NOT EXISTS idx_record_edits_record ON record_edits(table_name, record_id);
  `);
  // Who made each change (the logged-in person's name). Older rows: null.
  await ensureColumn(db, 'record_edits', 'edited_by', 'TEXT');
  await ensureColumn(db, 'container_pallet_events', 'done_by', 'TEXT');
  // Co-admins: full access, given and taken only by the main Admin (people.is_owner).
  await ensureColumn(db, 'people', 'is_admin', 'INTEGER NOT NULL DEFAULT 0');
  // Lot codes are the workers' choice (owner, 21 Dec 2026): a repeat is only
  // asked about, so the old one-code-per-lot rule is removed. Every lot keeps
  // its own ID underneath, so tracing never mixes two lots up.
  await db.execAsync('DROP INDEX IF EXISTS uq_inward_lot_code');
  // Crash notes (security list 38): short, secrets blanked (lib/errorLog.ts).
  await db.execAsync(`CREATE TABLE IF NOT EXISTS error_log (
    error_id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL
  );`);
  // Big seasons (security list 11): look-ups by link and by date stay fast.
  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_surveys_farmer ON field_surveys(farmer_id);
    CREATE INDEX IF NOT EXISTS idx_surveys_date ON field_surveys(inspection_date);
    CREATE INDEX IF NOT EXISTS idx_presampling_survey ON pre_sampling_surveys(field_survey_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_presampling ON sampling_purchases(pre_sampling_id);
    CREATE INDEX IF NOT EXISTS idx_preharvest_purchase ON pre_harvest_surveys(sampling_purchase_id);
    CREATE INDEX IF NOT EXISTS idx_harvest_plan ON harvest_logs(pre_harvest_id);
    CREATE INDEX IF NOT EXISTS idx_inward_harvest ON packhouse_inward(harvest_id);
    CREATE INDEX IF NOT EXISTS idx_inward_received ON packhouse_inward(received_timestamp);
    CREATE INDEX IF NOT EXISTS idx_qc_lot ON packhouse_qc(inward_lot_id);
    CREATE INDEX IF NOT EXISTS idx_pallets_packed ON pallet_records(packed_timestamp);
    CREATE INDEX IF NOT EXISTS idx_mapping_pallet ON dispatch_pallet_mapping(pallet_id);
    CREATE INDEX IF NOT EXISTS idx_cold_pallet ON cold_chain_logs(pallet_id);
    CREATE INDEX IF NOT EXISTS idx_containers_time ON container_dispatches(dispatch_timestamp);
  `);
  // A slip number used twice: the database itself refuses a second one (the
  // screen also checks first). Skipped if old data already has a repeat.
  for (const sql of [
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inward_slip ON packhouse_inward(UPPER(REPLACE(slip_number, ' ', '')))
       WHERE slip_number IS NOT NULL AND TRIM(slip_number) <> ''`,
  ]) {
    try {
      await db.execAsync(sql);
    } catch (e) {
      console.warn('Duplicate guard not added: repeated numbers already saved', e);
    }
  }
  // The change history can only grow: no line can be removed or rewritten
  // (only its "sent to the server" mark may change). One exception: while
  // applyDeletions removes records the main Admin deleted, it holds a row in
  // delete_permit, and their history goes with them.
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS delete_permit (held INTEGER PRIMARY KEY);
    DELETE FROM delete_permit;
    DROP TRIGGER IF EXISTS record_edits_no_delete;
    CREATE TRIGGER record_edits_no_delete BEFORE DELETE ON record_edits
    WHEN NOT EXISTS (SELECT 1 FROM delete_permit)
    BEGIN SELECT RAISE(ABORT, 'The change history cannot be deleted.'); END;
    ${NO_REWRITE_RULE}
  `);
  // People changes stay on this phone: never sent with the other history.
  await db.runAsync("UPDATE record_edits SET sync_status = 'LOCAL_ONLY' WHERE table_name = 'people' AND sync_status = 'PENDING_SYNC'");

  // Half-filled forms, saved as you type so nothing is lost when someone
  // switches tab, presses Back or the app closes (lib/useDraft.tsx). One
  // row per form; deleted when the form is saved or thrown away. Never synced.
  // app_meta: small settings kept on this phone (e.g. last backup time).
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS form_drafts (
      draft_key TEXT PRIMARY KEY, title_key TEXT NOT NULL, detail TEXT NOT NULL,
      open_json TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT);
  `);

  // Devices that installed the app before this v2 slice have a field_surveys
  // table without the review_* columns — "CREATE TABLE IF NOT EXISTS" above
  // is a no-op against their existing table, so patch it explicitly.
  await ensureColumn(db, 'field_surveys', 'review_status', "TEXT NOT NULL DEFAULT 'PENDING'");
  await ensureColumn(db, 'field_surveys', 'review_notes', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'reviewed_by', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'reviewed_at', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'review_sync_status', "TEXT NOT NULL DEFAULT 'SYNCED'");
  await ensureColumn(db, 'field_surveys', 'bunches_per_vine', 'REAL');
  await ensureColumn(db, 'field_surveys', 'approx_total_bunches', 'REAL');
  await ensureColumn(db, 'field_surveys', 'sampling_status', 'TEXT');
  // Lab residue result recorded after the survey (the lab replies days
  // later). Synced as an UPDATE, like the review decision.
  await ensureColumn(db, 'field_surveys', 'lab_sync_status', "TEXT NOT NULL DEFAULT 'SYNCED'");
  await ensureColumn(db, 'field_surveys', 'lab_result_at', 'TEXT');
  // The owner's new flow (22 Dec 2026): plot name, spray schedule, and their own
  // "waiting to send" mark, so a market change never sends an old lab result.
  await ensureColumn(db, 'field_surveys', 'plot_name', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'spray_schedule', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'market_sync_status', "TEXT NOT NULL DEFAULT 'SYNCED'");
  // When a lot's crates were sent up from the holding grid to the packhouse.
  await ensureColumn(db, 'packhouse_inward', 'sent_to_packing_at', 'TEXT');
  // Quality check readings (owner, 21 Dec 2026): recorded by the packhouse supervisor.
  for (const [col, type] of [['brix', 'REAL'], ['berry_size_mm', 'REAL'], ['colour', 'TEXT'], ['pulp_temp_c', 'REAL'], ['defects', 'TEXT'], ['checked_by', 'TEXT']]) {
    await ensureColumn(db, 'packhouse_qc', col, type);
  }
  await ensureColumn(db, 'packhouse_inward', 'sent_sync_status', "TEXT NOT NULL DEFAULT 'SYNCED'");
  await ensureColumn(db, 'packhouse_inward', 'slip_number', 'TEXT');
  await ensureColumn(db, 'packhouse_inward', 'watch_out', 'TEXT');
  await ensureColumn(db, 'packhouse_inward', 'watch_out_note', 'TEXT');
  await ensureColumn(db, 'packhouse_inward', 'deduction_pct', 'REAL');
  await ensureColumn(db, 'packhouse_inward', 'truck_in_at', 'TEXT');
  await ensureColumn(db, 'packhouse_inward', 'truck_out_at', 'TEXT');
  await ensureColumn(db, 'pre_sampling_surveys', 'fixed_sampling_date', 'TEXT');
  await ensureColumn(db, 'pallet_records', 'packing_order_id', 'TEXT');
  // Dec 2026 (owner): packing floor.
  await ensureColumn(db, 'pallet_records', 'box_capacity', 'INTEGER');
  await ensureColumn(db, 'pallet_lines', 'box_kg', 'REAL');
  await ensureColumn(db, 'packing_orders', 'size_code', 'TEXT');
  await ensureColumn(db, 'farm_visits', 'seen', 'TEXT');
  // 25 Dec 2026 (owner): which lot goes first, second, third.
  await ensureColumn(db, 'lot_plans', 'run_order', 'INTEGER');
  // 23 Dec 2026 (owner): the plants on the plot, and the photo of the lab seals.
  await ensureColumn(db, 'field_surveys', 'plants_per_vine', 'REAL');
  await ensureColumn(db, 'field_surveys', 'plant_spacing', 'TEXT');
  await ensureColumn(db, 'field_surveys', 'plant_count', 'INTEGER');
  await ensureColumn(db, 'lab_samples', 'seal_photo_local_uri', 'TEXT');
  await ensureColumn(db, 'lab_samples', 'seal_photo_url', 'TEXT');
  // Stage 4: pre-cooling in rounds, started and finished separately.
  await ensureColumn(db, 'cold_chain_logs', 'target_temp_celsius', 'REAL');
  await ensureColumn(db, 'cold_chain_logs', 'exit_temp_celsius', 'REAL');
  await ensureColumn(db, 'cold_chain_logs', 'moisture_level', 'TEXT');
  await ensureColumn(db, 'cold_chain_logs', 'round_no', 'INTEGER');
  await ensureColumn(db, 'cold_chain_logs', 'room_id', 'TEXT');
  // Stage 5: mini pallet mark, container approval.
  await ensureColumn(db, 'dispatch_pallet_mapping', 'is_mini_pallet', 'INTEGER');
  await ensureColumn(db, 'dispatch_pallet_mapping', 'device_note', 'TEXT');
  await ensureColumn(db, 'container_dispatches', 'approved_by', 'TEXT');
  await ensureColumn(db, 'container_dispatches', 'approved_at', 'TEXT');
  await ensureColumn(db, 'container_dispatches', 'bill_of_lading', 'TEXT');
  await ensureColumn(db, 'container_dispatches', 'vessel_voyage', 'TEXT');
  await ensureColumn(db, 'container_dispatches', 'pallet_capacity', 'INTEGER');
  // Buyer's packing list (owner, 22 Dec 2026).
  for (const c of ['consignee', 'pol', 'pod', 'shipping_line', 'booking_ref', 'etd', 'eta', 'sender_ref', 'container_type'])
    await ensureColumn(db, 'container_dispatches', c, 'TEXT');
  await ensureColumn(db, 'pallet_records', 'label_state', 'TEXT');
  await ensureColumn(db, 'pallet_records', 'box_gross_kg', 'REAL');
  // Packing material taken off by pallet cards (22 Dec 2026).
  await ensureColumn(db, 'packing_materials', 'used_for', 'TEXT');
  await ensureColumn(db, 'packing_materials', 'auto_from', 'TEXT');
  // Stage 6: harvest watch-out; farmers added on the phone are pushed.
  await ensureColumn(db, 'pre_harvest_surveys', 'planned_crates', 'INTEGER');
  await ensureColumn(db, 'harvest_logs', 'watch_out', 'TEXT');
  await ensureColumn(db, 'harvest_logs', 'watch_out_note', 'TEXT');
  await ensureColumn(db, 'farmers_master', 'sync_status', 'TEXT');
  await makeMhCodeOptional(db);
  // Never worth keeping the app shut for: it is tried again at the next start.
  try {
    await fixTimesWithoutZone(db);
  } catch (e) {
    await db.execAsync(NO_REWRITE_RULE);
    await db.runAsync('INSERT INTO error_log (at, kind, message) VALUES (?, ?, ?)', [new Date().toISOString(), 'time repair', String(e).slice(0, 300)]);
  }

  // One-time cleanup: an earlier build of newSurveyId() produced 33-char
  // IDs, one over the server's varchar(32) limit on survey_id, so any such
  // row saved before the fix can never sync — every push attempt fails
  // with "value too long for type character varying(32)" forever. The new
  // generator always produces exactly 32 chars, so this only ever matches
  // pre-fix leftovers, never a real survey.
  await db.runAsync("DELETE FROM field_surveys WHERE length(survey_id) > 32");

  // Total bunches used to be bunches on one vine x acres, which leaves out
  // vines per acre (5 bunches on 1.8 acres gave 9). It is no longer worked
  // out, so clear the wrong numbers saved before. Bunches on one vine stays.
  // New surveys save it empty, so this only touches old rows.
  await db.runAsync('UPDATE field_surveys SET approx_total_bunches = NULL WHERE approx_total_bunches IS NOT NULL');
}

/** A farmer added on this phone (stage 6): sent to the server on the next sync. */
export async function insertFarmer(f: FarmerRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO farmers_master
      (farmer_id, full_name, phone_number, village, taluka, district, mh_code, ggn_number, total_acreage, grape_variety, sync_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC')`,
    [f.farmer_id, f.full_name, f.phone_number, f.village, f.taluka, f.district, f.mh_code, f.ggn_number, f.total_acreage, f.grape_variety]
  );
}
/** Is this MH code on another farmer? Case and spaces ignored. */
export async function farmerCodeInUse(mh: string, exceptId?: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM farmers_master
     WHERE UPPER(REPLACE(TRIM(mh_code), ' ', '')) = ? AND farmer_id IS NOT ?`,
    [normalizeMhCode(mh), exceptId ?? null]
  );
  return (row?.n ?? 0) > 0;
}
/** Other farmers with this GGN (one family's plots share one), by name. */
export async function farmersWithGgn(ggn: string, exceptId?: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ full_name: string }>(
    'SELECT full_name FROM farmers_master WHERE TRIM(ggn_number) = ? AND farmer_id IS NOT ? ORDER BY full_name',
    [ggn.trim(), exceptId ?? null]
  );
  return rows.map((r) => r.full_name);
}
/** Is this GGN on another farmer? */
export async function farmerGgnInUse(ggn: string, exceptId?: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM farmers_master WHERE TRIM(ggn_number) = ? AND farmer_id IS NOT ?',
    [ggn.trim(), exceptId ?? null]
  );
  return (row?.n ?? 0) > 0;
}
export async function getPendingFarmers(): Promise<FarmerRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FarmerRecord>("SELECT * FROM farmers_master WHERE sync_status = 'PENDING_SYNC'");
}
/** `sent`: as pushed; a correction made during the push keeps the row waiting. */
/**
 * Two phones registered the same farmer (same MH code) before either had sent
 * it; the server kept the first. This phone takes the server's farmer and
 * moves its own surveys onto it, so nothing stays stuck "waiting to sync".
 */
export async function adoptServerFarmer(localId: string, server: FarmerRecord): Promise<void> {
  if (localId === server.farmer_id) return;
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE field_surveys SET farmer_id = ? WHERE farmer_id = ?', [server.farmer_id, localId]);
    await db.runAsync('DELETE FROM farmers_master WHERE farmer_id = ?', [localId]);
    await db.runAsync(
      `INSERT INTO farmers_master (farmer_id, full_name, phone_number, village, taluka, district, mh_code, ggn_number,
         total_acreage, grape_variety, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED')
       ON CONFLICT(farmer_id) DO NOTHING`,
      [server.farmer_id, server.full_name, server.phone_number, server.village, server.taluka, server.district ?? '',
        server.mh_code, server.ggn_number, server.total_acreage, server.grape_variety]
    );
  });
}

export async function markFarmerSynced(sent: FarmerRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE farmers_master SET sync_status = 'SYNCED'
     WHERE farmer_id = ? AND full_name IS ? AND phone_number IS ? AND village IS ? AND taluka IS ? AND district IS ?
       AND mh_code IS ? AND ggn_number IS ? AND total_acreage IS ? AND grape_variety IS ?`,
    [sent.farmer_id, sent.full_name, sent.phone_number, sent.village, sent.taluka, sent.district, sent.mh_code,
      sent.ggn_number, sent.total_acreage, sent.grape_variety]
  );
}

export async function upsertFarmers(farmers: FarmerRecord[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const f of farmers) {
      await db.runAsync(
        `INSERT INTO farmers_master
          (farmer_id, full_name, phone_number, village, taluka, district, mh_code, ggn_number, total_acreage, grape_variety)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(farmer_id) DO UPDATE SET
           full_name=excluded.full_name,
           phone_number=excluded.phone_number,
           village=excluded.village,
           taluka=excluded.taluka,
           district=excluded.district,
           mh_code=excluded.mh_code,
           ggn_number=excluded.ggn_number,
           total_acreage=excluded.total_acreage,
           grape_variety=excluded.grape_variety
         -- A farmer added or corrected on this phone and not yet sent keeps its own copy.
         WHERE farmers_master.sync_status IS NOT 'PENDING_SYNC'`,
        [
          f.farmer_id,
          f.full_name,
          f.phone_number,
          f.village,
          f.taluka,
          f.district,
          f.mh_code,
          f.ggn_number,
          f.total_acreage,
          f.grape_variety,
        ]
      );
    }
  });
}

export async function searchFarmers(query: string): Promise<FarmerRecord[]> {
  const db = await getDb();
  const like = `%${query.trim()}%`;
  if (!query.trim()) {
    return db.getAllAsync<FarmerRecord>(
      'SELECT * FROM farmers_master ORDER BY full_name LIMIT 20'
    );
  }
  return db.getAllAsync<FarmerRecord>(
    `SELECT * FROM farmers_master
     WHERE full_name LIKE ? OR mh_code LIKE ?
     ORDER BY full_name LIMIT 20`,
    [like, like]
  );
}

/** Every farmer, by name (the Documents picker). */
export async function getAllFarmers(): Promise<FarmerRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FarmerRecord>('SELECT * FROM farmers_master ORDER BY full_name');
}

export async function getFarmerById(farmerId: string): Promise<FarmerRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<FarmerRecord>(
    'SELECT * FROM farmers_master WHERE farmer_id = ?',
    [farmerId]
  );
  return row ?? null;
}

// review_* fields are never set by the caller — a brand-new survey always
// starts at review_status='PENDING', so insertFieldSurvey sets that itself.
export type NewFieldSurvey = Omit<
  FieldSurveyRecord,
  'review_status' | 'review_notes' | 'reviewed_by' | 'reviewed_at' | 'review_sync_status' | 'lab_sync_status' | 'lab_result_at' | 'market_sync_status'
>;

export async function insertFieldSurvey(record: NewFieldSurvey): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO field_surveys (
      survey_id, farmer_id, surveyor_user_id, inspection_date, pulp_brix,
      berry_diameter_mm, color_rating, visual_defects, estimated_yield_tons,
      expected_harvest_date, photo_local_uri, photo_compressed_url, gps_lat, gps_lng,
      lab_sample_id, lab_name, pcra_pdf_local_uri, pcra_pdf_name, pcra_pdf_url,
      pcra_status, sync_status, created_at, review_status, review_sync_status,
      bunches_per_vine, approx_total_bunches, sampling_status, plot_name, spray_schedule,
      plants_per_vine, plant_spacing, plant_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.survey_id,
      record.farmer_id,
      record.surveyor_user_id,
      record.inspection_date,
      record.pulp_brix,
      record.berry_diameter_mm,
      record.color_rating,
      record.visual_defects,
      record.estimated_yield_tons,
      record.expected_harvest_date,
      record.photo_local_uri,
      record.photo_compressed_url,
      record.gps_lat,
      record.gps_lng,
      record.lab_sample_id,
      record.lab_name,
      record.pcra_pdf_local_uri,
      record.pcra_pdf_name,
      record.pcra_pdf_url,
      record.pcra_status,
      record.sync_status,
      record.created_at,
      'PENDING',
      'SYNCED',
      record.bunches_per_vine,
      record.approx_total_bunches,
      record.sampling_status,
      record.plot_name,
      record.spray_schedule,
      record.plants_per_vine,
      record.plant_spacing,
      record.plant_count,
    ]
  );
}

export async function getPendingSurveys(): Promise<FieldSurveyRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyRecord>(
    "SELECT * FROM field_surveys WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at"
  );
}

export async function countPendingSurveys(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT
       (SELECT COUNT(*) FROM field_surveys WHERE sync_status = 'PENDING_SYNC' OR review_sync_status = 'PENDING_SYNC' OR lab_sync_status = 'PENDING_SYNC' OR market_sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM pre_sampling_surveys WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM sampling_purchases WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM pre_harvest_surveys WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM harvest_logs WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM farmers_master WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM packhouse_inward WHERE sync_status = 'PENDING_SYNC' OR sent_sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM weigh_rounds WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM belt_events WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM rejection_marks WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM importer_qc WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM packing_orders WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM day_rejects WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM day_reject_rounds WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM farm_visits WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM lab_samples WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM gate_passes WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM plot_ends WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM lot_plans WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM lot_rejects WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM precool_rooms WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM packing_materials WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM material_moves WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM packhouse_qc WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM pallet_records WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM cold_chain_logs WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM container_dispatches WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM pallet_lines WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM dispatch_pallet_mapping WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM container_pallet_events WHERE sync_status = 'PENDING_SYNC') +
       (SELECT COUNT(*) FROM record_edits WHERE sync_status = 'PENDING_SYNC') as n`
  );
  return row?.n ?? 0;
}

export async function markSurveySynced(
  surveyId: string,
  updates: { photo_compressed_url?: string | null; pcra_pdf_url?: string | null }
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE field_surveys SET
       sync_status = 'SYNCED',
       photo_compressed_url = COALESCE(?, photo_compressed_url),
       pcra_pdf_url = COALESCE(?, pcra_pdf_url),
       pcra_pdf_local_uri = CASE WHEN ? IS NULL THEN pcra_pdf_local_uri END
     WHERE survey_id = ?`,
    [updates.photo_compressed_url ?? null, updates.pcra_pdf_url ?? null, updates.pcra_pdf_url ?? null, surveyId]
  );
}

/** A photo or report this device can no longer read: forgotten here, unless a new one was put in its place meanwhile. */
export async function dropLostFile(
  column: 'photo_local_uri' | 'pcra_pdf_local_uri' | 'seal_photo_local_uri',
  id: string,
  uri: string
): Promise<void> {
  const db = await getDb();
  const [table, key] = column === 'seal_photo_local_uri' ? ['lab_samples', 'sample_id'] : ['field_surveys', 'survey_id'];
  const name = column === 'pcra_pdf_local_uri' ? ', pcra_pdf_name = NULL' : '';
  await db.runAsync(`UPDATE ${table} SET ${column} = NULL${name} WHERE ${key} = ? AND ${column} = ?`, [id, uri]);
}

export async function getAllSurveys(): Promise<FieldSurveyRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyRecord>(
    'SELECT * FROM field_surveys ORDER BY created_at DESC'
  );
}

// Uses a single WITH chain, LEFT JOINing one stage at a time off the
// previous stage's ID, rather than re-walking the full join path per flag
// (which is what the earlier per-field correlated-subquery version did,
// and which stopped scaling once stages 6-14 were added).
// From the harvest onward a farm can have several trips (one truck = one
// harvest log = one lot), so those stages are "any trip" / "some trip
// still waiting" flags rather than single IDs. getHarvestTrips() lists them.
/** The harvest plan's plot was ended (and not opened again), so nothing more is picked for it. */
const PLOT_ENDED = (ph: string) => `EXISTS (SELECT 1 FROM plot_ends pe
             JOIN pre_sampling_surveys pes ON pes.field_survey_id = pe.survey_id
             JOIN sampling_purchases pep ON pep.pre_sampling_id = pes.pre_sampling_id
             WHERE pep.sampling_purchase_id = ${ph}.sampling_purchase_id AND NOT pe.reopened)`;

const SURVEY_CHAIN_SQL = `
  WITH chain AS (
    SELECT fs.*, fm.full_name as farmer_full_name, fm.mh_code as farmer_mh_code,
      fm.ggn_number as farmer_ggn_number,
      fm.phone_number as farmer_phone_number, fm.village as farmer_village,
      fm.total_acreage as farmer_total_acreage, fm.grape_variety as farmer_grape_variety,
      ps.pre_sampling_id, ps.decision as pre_sampling_decision, ps.decision_notes as pre_sampling_notes,
      sp.sampling_purchase_id, sp.decision as purchase_decision, sp.decision_reason as purchase_reason,
      ph.pre_harvest_id, ph.scheduled_harvest_date,
      (SELECT pe.ended_date FROM plot_ends pe WHERE pe.survey_id = fs.survey_id AND NOT pe.reopened) as plot_ended_date
    FROM field_surveys fs
    JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
    LEFT JOIN pre_sampling_surveys ps ON ps.field_survey_id = fs.survey_id
    LEFT JOIN sampling_purchases sp ON sp.pre_sampling_id = ps.pre_sampling_id
    LEFT JOIN pre_harvest_surveys ph ON ph.sampling_purchase_id = sp.sampling_purchase_id
  ),
  trips AS (
    SELECT hl.pre_harvest_id, hl.harvest_id, pi.inward_lot_id, pi.sent_to_packing_at,
      EXISTS(SELECT 1 FROM packhouse_qc pq WHERE pq.inward_lot_id = pi.inward_lot_id) as qc_done,
      EXISTS(SELECT 1 FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id) as on_pallet
    FROM harvest_logs hl
    LEFT JOIN packhouse_inward pi ON pi.harvest_id = hl.harvest_id
  ),
  survey_pallets AS (
    SELECT DISTINCT t.pre_harvest_id, pl.pallet_id
    FROM trips t JOIN pallet_lines pl ON pl.inward_lot_id = t.inward_lot_id
  )
  SELECT chain.*,
    (pre_sampling_id IS NOT NULL) as has_pre_sampling,
    (sampling_purchase_id IS NOT NULL) as has_sampling_purchase,
    (pre_harvest_id IS NOT NULL) as has_pre_harvest,
    (SELECT COUNT(DISTINCT t.harvest_id) FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id) as harvest_count,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id) as has_harvest,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.inward_lot_id IS NOT NULL) as has_inward,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.qc_done) as has_packhouse_qc,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.inward_lot_id IS NULL) as has_trip_awaiting_unloading,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id
             AND t.inward_lot_id IS NOT NULL AND NOT t.qc_done) as has_lot_awaiting_qc,
    EXISTS(SELECT 1 FROM survey_pallets s WHERE s.pre_harvest_id = chain.pre_harvest_id) as has_pallet,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.qc_done AND t.sent_to_packing_at IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM pallet_lines pl WHERE pl.inward_lot_id = t.inward_lot_id)) as has_lot_awaiting_pallet,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.inward_lot_id IS NOT NULL
             AND t.sent_to_packing_at IS NULL AND NOT t.on_pallet) as has_lot_in_grids,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id
             AND t.sent_to_packing_at IS NOT NULL AND NOT t.on_pallet) as has_lot_at_packing,
    EXISTS(SELECT 1 FROM trips t WHERE t.pre_harvest_id = chain.pre_harvest_id AND t.inward_lot_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM pallet_lines pl JOIN loaded_pallets m ON m.pallet_id = pl.pallet_id
                             WHERE pl.inward_lot_id = t.inward_lot_id)) as has_lot_not_loaded,
    EXISTS(SELECT 1 FROM survey_pallets s JOIN cold_chain_logs cc ON cc.pallet_id = s.pallet_id
             WHERE s.pre_harvest_id = chain.pre_harvest_id AND cc.stage = 'PRE_COOLING') as has_precooling,
    EXISTS(SELECT 1 FROM survey_pallets s JOIN cold_chain_logs cc ON cc.pallet_id = s.pallet_id
             WHERE s.pre_harvest_id = chain.pre_harvest_id AND cc.stage = 'COLD_STORAGE') as has_cold_storage,
    EXISTS(SELECT 1 FROM survey_pallets s JOIN loaded_pallets m ON m.pallet_id = s.pallet_id
             WHERE s.pre_harvest_id = chain.pre_harvest_id) as has_dispatch
  FROM chain
`;

// The quality check is done at the gate now (25 Dec 2026), so it no longer says
// where a lot is. Packed: finished on the belt; lots from before the belt
// existed have no belt taps, and their quality check says it.
const PACKED_SQL = `(COALESCE((SELECT be.event FROM belt_events be WHERE be.inward_lot_id = pi.inward_lot_id ORDER BY be.at DESC, be.rowid DESC LIMIT 1),
        CASE WHEN EXISTS (SELECT 1 FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id) THEN 'FINISH' ELSE '' END) = 'FINISH')`;
const ON_PALLET_SQL = 'EXISTS (SELECT 1 FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id)';

// Old quality checks held the rejected kg; since 23 Dec 2026 each weighing is its own row.
const REJECTS_WEIGHED_SQL = `((SELECT COUNT(*) FROM lot_rejects lr WHERE lr.inward_lot_id = pi.inward_lot_id)
      + (SELECT COUNT(*) FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id AND (q.berries_rejected_kg IS NOT NULL OR q.bunch_rejected_kg IS NOT NULL)))`;

/**
 * Every harvest trip (truck), oldest first, with the lot it became at the
 * packhouse and whether QC is done. The survey list groups these by
 * pre_harvest_id.
 */
export async function getHarvestTrips(): Promise<HarvestTripRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<HarvestTripRow>(`
    SELECT hl.harvest_id, hl.pre_harvest_id, hl.created_at, hl.team_leader_name, hl.departure_time,
      pi.inward_lot_id, pi.l_code, pi.lot_number, pi.net_weight_kg, pi.received_timestamp,
      pi.assigned_holding_room, pi.sent_to_packing_at, pi.vehicle_number, pi.truck_in_at, pi.truck_out_at,
      ${REJECTS_WEIGHED_SQL} as rejects_weighed,
      EXISTS(SELECT 1 FROM packhouse_qc pq WHERE pq.inward_lot_id = pi.inward_lot_id) as qc_done,
      EXISTS(SELECT 1 FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id) as on_pallet
    FROM harvest_logs hl
    LEFT JOIN packhouse_inward pi ON pi.harvest_id = hl.harvest_id
    ORDER BY hl.created_at
  `);
  const belts = await getLotBelts();
  return rows.map((r) => {
    const b = r.inward_lot_id ? belts[r.inward_lot_id] : undefined;
    return {
      ...r,
      belt_event: b?.event ?? null,
      belt_no: b?.tap.belt_no ?? null,
      belts_on: b?.on.map((e) => e.belt_no).join(', ') ?? '',
      belt_at: b?.tap.at ?? null,
      belt_reason: b?.tap.reason ?? null,
    };
  });
}

/** All surveys, or one season's (by survey date; lib/season.ts). */
export async function getAllSurveysWithFarmer(season?: number | null): Promise<FieldSurveyWithFarmer[]> {
  const db = await getDb();
  if (season == null) return db.getAllAsync<FieldSurveyWithFarmer>(`${SURVEY_CHAIN_SQL} ORDER BY created_at DESC`);
  const { from, to } = seasonRange(season);
  return db.getAllAsync<FieldSurveyWithFarmer>(
    `SELECT * FROM (${SURVEY_CHAIN_SQL}) WHERE COALESCE(inspection_date, created_at) >= ? AND COALESCE(inspection_date, created_at) < ?
     ORDER BY created_at DESC`,
    [from, to]
  );
}

/** The oldest date anything was recorded, for the list of seasons. */
export async function getOldestRecordDate(): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ d: string | null }>(
    `SELECT MIN(d) AS d FROM (
       SELECT MIN(COALESCE(inspection_date, created_at)) AS d FROM field_surveys
       UNION ALL SELECT MIN(packed_timestamp) FROM pallet_records
       UNION ALL SELECT MIN(COALESCE(loading_date, dispatch_timestamp)) FROM container_dispatches)`
  );
  return row?.d ?? null;
}

// Screen 8 (Section 5) — basic record lookup: match on farmer name/MH code,
// optionally narrowed by inspection date range. Intentionally minimal (no
// saved filters, no cross-record joins) per the spec's v1 scope.
export async function searchSurveys(
  query: string,
  dateFrom: string | null,
  dateTo: string | null
): Promise<FieldSurveyWithFarmer[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: string[] = [];

  const trimmed = query.trim();
  if (trimmed !== '') {
    conditions.push('(farmer_full_name LIKE ? OR farmer_mh_code LIKE ?)');
    params.push(`%${trimmed}%`, `%${trimmed}%`);
  }
  if (dateFrom) {
    conditions.push('inspection_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo) {
    conditions.push('inspection_date <= ?');
    params.push(dateTo);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db.getAllAsync<FieldSurveyWithFarmer>(
    `${SURVEY_CHAIN_SQL} ${where} ORDER BY created_at DESC`,
    params
  );
}

// Home screen stats — one count per pipeline stage, each one also usable
// as a ReviewListScreen filter (see ReviewFilter). Computed from local
// SQLite so the Home screen works offline like everything else.
/**
 * The season-day view on Home. "Today" is the phone's local day: stored
 * timestamps are UTC ISO strings, so they're compared against the local
 * day's start/end converted to ISO; stored dates ('YYYY-MM-DD') are
 * compared against the local date string.
 */
/** Home flags a truck as late after this long out (owner to confirm). */
export const TRUCK_LATE_HOURS = 6;
/** Home flags a lot sent up to packing with no QC after this long. */
export const QC_WAIT_HOURS = 2;

export async function getTodaySummary(now = new Date()): Promise<TodaySummary> {
  const db = await getDb();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const today = `${start.getFullYear()}-${p(start.getMonth() + 1)}-${p(start.getDate())}`;
  const from = start.toISOString();
  const to = end.toISOString();
  const truckCutoff = new Date(now.getTime() - TRUCK_LATE_HOURS * 3600 * 1000).toISOString();
  const qcCutoff = new Date(now.getTime() - QC_WAIT_HOURS * 3600 * 1000).toISOString();
  const row = await db.getFirstAsync<TodaySummary>(
    `SELECT
      (SELECT COUNT(*) FROM pre_harvest_surveys ph
         WHERE substr(ph.scheduled_harvest_date, 1, 10) <= ?
           AND NOT EXISTS (SELECT 1 FROM harvest_logs hl WHERE hl.pre_harvest_id = ph.pre_harvest_id)
           AND NOT ${PLOT_ENDED('ph')}
      ) as harvestsDue,
      (SELECT COUNT(*) FROM harvest_logs hl
         WHERE NOT EXISTS (SELECT 1 FROM packhouse_inward pi WHERE pi.harvest_id = hl.harvest_id)
      ) as trucksOnTheWay,
      (SELECT COUNT(*) FROM packhouse_inward WHERE received_timestamp >= ? AND received_timestamp < ?) as lotsReceivedToday,
      (SELECT COALESCE(SUM(net_weight_kg), 0) FROM packhouse_inward WHERE received_timestamp >= ? AND received_timestamp < ?) as kgReceivedToday,
      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE pi.sent_to_packing_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id)
      ) as lotsInHolding,
      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE NOT EXISTS (SELECT 1 FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id)
      ) as lotsAwaitingQc,
      (SELECT COUNT(*) FROM pallet_records WHERE packed_timestamp >= ? AND packed_timestamp < ?) as palletsPackedToday,
      (SELECT COALESCE(SUM(pl.boxes), 0) FROM pallet_lines pl JOIN pallet_records pr ON pr.pallet_id = pl.pallet_id
         WHERE pr.packed_timestamp >= ? AND pr.packed_timestamp < ?) as boxesPackedToday,
      (SELECT COUNT(*) FROM container_dispatches WHERE substr(loading_date, 1, 10) = ?) as containersLoadingToday,
      (SELECT COUNT(*) FROM field_surveys fs
         JOIN pre_sampling_surveys ps ON ps.field_survey_id = fs.survey_id
         JOIN sampling_purchases sp ON sp.pre_sampling_id = ps.pre_sampling_id
         WHERE sp.decision = 'BOUGHT'
           AND (fs.pcra_status = 'FAILED'
             OR (fs.pcra_status = 'PENDING' AND COALESCE(fs.sampling_status, '') <> 'NON_SAMPLING'))
      ) as residueNotCleared,
      (SELECT COUNT(*) FROM pre_harvest_surveys ph
         WHERE substr(ph.scheduled_harvest_date, 1, 10) < ?
           AND NOT EXISTS (SELECT 1 FROM harvest_logs hl WHERE hl.pre_harvest_id = ph.pre_harvest_id)
           AND NOT ${PLOT_ENDED('ph')}
      ) as harvestsOverdue,
      (SELECT COUNT(*) FROM harvest_logs hl
         WHERE NOT EXISTS (SELECT 1 FROM packhouse_inward pi WHERE pi.harvest_id = hl.harvest_id)
           AND COALESCE(hl.departure_time, hl.created_at) < ?
      ) as trucksLate,
      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE pi.sent_to_packing_at IS NOT NULL AND pi.sent_to_packing_at < ?
           AND NOT EXISTS (SELECT 1 FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id)
      ) as qcWaitingLong,
      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE pi.sent_to_packing_at IS NOT NULL AND NOT ${ON_PALLET_SQL} AND NOT ${PACKED_SQL}
      ) as lotsAtPacking,
      (SELECT COUNT(*) FROM loaded_pallets m JOIN container_dispatches c ON c.dispatch_id = m.dispatch_id
         WHERE c.approved_at IS NULL) as palletsInContainers`,
    [today, from, to, from, to, from, to, from, to, today, today, truckCutoff, qcCutoff]
  );
  const oldest = await db.getFirstAsync<{ sent_to_packing_at: string; code: string }>(
    `SELECT pi.sent_to_packing_at, COALESCE(pi.l_code, pi.lot_number, '?') as code FROM packhouse_inward pi
     WHERE pi.sent_to_packing_at IS NOT NULL AND pi.sent_to_packing_at < ?
       AND NOT EXISTS (SELECT 1 FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id)
     ORDER BY pi.sent_to_packing_at LIMIT 1`,
    [qcCutoff]
  );
  const base = row ?? {
    harvestsDue: 0, trucksOnTheWay: 0, lotsReceivedToday: 0, kgReceivedToday: 0, lotsInHolding: 0, lotsAwaitingQc: 0,
    palletsPackedToday: 0, boxesPackedToday: 0, containersLoadingToday: 0, residueNotCleared: 0,
    harvestsOverdue: 0, trucksLate: 0, qcWaitingLong: 0, lotsAtPacking: 0, palletsInContainers: 0,
  };
  return {
    ...base,
    oldestQcWaitSince: oldest?.sent_to_packing_at ?? null,
    oldestQcWaitLot: oldest?.code ?? null,
  };
}

export async function getPipelineStats(): Promise<PipelineStats> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    pending_review: number;
    awaiting_purchase: number;
    purchased: number;
    awaiting_pre_harvest: number;
    harvest_scheduled: number;
    awaiting_harvest: number;
    awaiting_unloading: number;
    awaiting_packhouse_qc: number;
    awaiting_palletization: number;
    awaiting_cold_chain: number;
    awaiting_dispatch: number;
    dispatched: number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM field_surveys WHERE review_status = 'PENDING') as pending_review,

      -- Selected, plot not approved and rate not fixed yet.
      (SELECT COUNT(*) FROM field_surveys fs
         WHERE fs.review_status = 'APPROVED'
           AND NOT EXISTS (SELECT 1 FROM pre_sampling_surveys ps
                             LEFT JOIN sampling_purchases sp ON sp.pre_sampling_id = ps.pre_sampling_id
                             WHERE ps.field_survey_id = fs.survey_id
                               AND (ps.decision = 'REJECTED' OR sp.sampling_purchase_id IS NOT NULL))
      ) as awaiting_purchase,

      (SELECT COUNT(*) FROM sampling_purchases) as purchased,

      (SELECT COUNT(*) FROM sampling_purchases sp
         WHERE sp.decision = 'BOUGHT'
           AND NOT EXISTS (SELECT 1 FROM pre_harvest_surveys ph WHERE ph.sampling_purchase_id = sp.sampling_purchase_id)
      ) as awaiting_pre_harvest,

      (SELECT COUNT(*) FROM pre_harvest_surveys) as harvest_scheduled,

      (SELECT COUNT(*) FROM pre_harvest_surveys ph
         WHERE NOT EXISTS (SELECT 1 FROM harvest_logs hl WHERE hl.pre_harvest_id = ph.pre_harvest_id)
           AND NOT ${PLOT_ENDED('ph')}
      ) as awaiting_harvest,

      (SELECT COUNT(*) FROM harvest_logs hl
         WHERE NOT EXISTS (SELECT 1 FROM packhouse_inward pi WHERE pi.harvest_id = hl.harvest_id)
      ) as awaiting_unloading,

      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE NOT EXISTS (SELECT 1 FROM packhouse_qc pq WHERE pq.inward_lot_id = pi.inward_lot_id)
      ) as awaiting_packhouse_qc,

      -- Packed, not on any pallet card yet.
      (SELECT COUNT(*) FROM packhouse_inward pi
         WHERE pi.sent_to_packing_at IS NOT NULL AND NOT ${ON_PALLET_SQL} AND ${PACKED_SQL}
      ) as awaiting_palletization,

      -- Pallets not yet in cold storage and not yet loaded.
      (SELECT COUNT(*) FROM pallet_records pr
         WHERE NOT EXISTS (SELECT 1 FROM cold_chain_logs cc WHERE cc.pallet_id = pr.pallet_id AND cc.stage = 'COLD_STORAGE')
           AND NOT EXISTS (SELECT 1 FROM loaded_pallets m WHERE m.pallet_id = pr.pallet_id)
      ) as awaiting_cold_chain,

      -- Pallets in cold storage, not yet loaded into a container.
      (SELECT COUNT(*) FROM pallet_records pr
         WHERE EXISTS (SELECT 1 FROM cold_chain_logs cc WHERE cc.pallet_id = pr.pallet_id AND cc.stage = 'COLD_STORAGE')
           AND NOT EXISTS (SELECT 1 FROM loaded_pallets m WHERE m.pallet_id = pr.pallet_id)
      ) as awaiting_dispatch,

      (SELECT COUNT(*) FROM container_dispatches) as dispatched
  `);
  return {
    pendingReview: row?.pending_review ?? 0,
    awaitingPurchase: row?.awaiting_purchase ?? 0,
    purchased: row?.purchased ?? 0,
    awaitingPreHarvest: row?.awaiting_pre_harvest ?? 0,
    harvestScheduled: row?.harvest_scheduled ?? 0,
    awaitingHarvest: row?.awaiting_harvest ?? 0,
    awaitingUnloading: row?.awaiting_unloading ?? 0,
    awaitingPackhouseQc: row?.awaiting_packhouse_qc ?? 0,
    awaitingPalletization: row?.awaiting_palletization ?? 0,
    awaitingColdChain: row?.awaiting_cold_chain ?? 0,
    awaitingDispatch: row?.awaiting_dispatch ?? 0,
    dispatched: row?.dispatched ?? 0,
  };
}

// Approved surveys that don't already have a pre-sampling survey attached —
// what the Pre-Sampling Survey picker offers (Trello "Stages" step 3 only
// applies to farms already approved in step 2).
export async function getApprovedSurveysAwaitingPreSampling(): Promise<FieldSurveyWithFarmer[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyWithFarmer>(`
    SELECT fs.*, fm.full_name as farmer_full_name, fm.mh_code as farmer_mh_code
    FROM field_surveys fs
    JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
    WHERE fs.review_status = 'APPROVED'
      AND NOT EXISTS (
        SELECT 1 FROM pre_sampling_surveys ps WHERE ps.field_survey_id = fs.survey_id
      )
    ORDER BY fs.created_at DESC
  `);
}

/** Who approved or rejected a survey last on this phone, to fill in the name next time. */
export async function getLastReviewerName(): Promise<string> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ reviewed_by: string }>(
    "SELECT reviewed_by FROM field_surveys WHERE reviewed_by IS NOT NULL AND reviewed_by <> '' ORDER BY reviewed_at DESC LIMIT 1"
  );
  return row?.reviewed_by ?? '';
}

export async function applyReview(
  surveyId: string,
  status: ReviewStatus,
  notes: string | null,
  reviewedBy: string
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE field_surveys SET
       review_status = ?,
       review_notes = ?,
       reviewed_by = ?,
       reviewed_at = ?,
       review_sync_status = 'PENDING_SYNC'
     WHERE survey_id = ?`,
    [status, notes, reviewedBy, workNowIso(), surveyId]
  );
}

export async function getPendingReviewSyncs(): Promise<FieldSurveyRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyRecord>(
    // Only surveys already synced need a separate UPDATE push — a survey
    // still PENDING_SYNC will carry its review fields in the initial INSERT.
    "SELECT * FROM field_surveys WHERE review_sync_status = 'PENDING_SYNC' AND sync_status = 'SYNCED'"
  );
}

// The person logged in on this phone, written on every change-history line.
let actor: string | null = null;
let actorId = '';
export function setCurrentActor(name: string | null, personId = ''): void {
  actor = name;
  actorId = personId;
}
/** Half-filled forms belong to the person who started them: others never see them. */
const myDraftKey = (key: string) => `${actorId}|${key}`;
function currentActor(): string | null {
  return actor;
}

/** Record the lab's residue result (and lab details) on a field survey. Every change is kept in the history. */
export async function applyLabResult(
  surveyId: string,
  status: PcraStatus,
  labName: string | null,
  labSampleId: string | null,
  /** A new report file; null takes the report off (a new sample); left out: keep the one there is. */
  report?: { uri: string; name: string } | null
): Promise<void> {
  const db = await getDb();
  const before = await db.getFirstAsync<Pick<FieldSurveyRecord, 'pcra_status' | 'lab_name' | 'lab_sample_id' | 'pcra_pdf_name' | 'pcra_pdf_url'>>(
    'SELECT pcra_status, lab_name, lab_sample_id, pcra_pdf_name, pcra_pdf_url FROM field_surveys WHERE survey_id = ?',
    [surveyId]
  );
  const now = new Date().toISOString();
  const changes: Array<[string, string | null, string | null]> = [
    ['pcra_status', before?.pcra_status ?? null, status],
    ['lab_name', before?.lab_name ?? null, labName],
    ['lab_sample_id', before?.lab_sample_id ?? null, labSampleId],
  ];
  // The old file stays on the server; the history says where it is.
  if (report !== undefined) changes.push(['pcra_pdf_url', before?.pcra_pdf_url ?? before?.pcra_pdf_name ?? null, report?.name ?? null]);
  for (const [col, from, to] of changes) {
    if ((from ?? '') === (to ?? '')) continue;
    await db.runAsync(
      `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
       VALUES (lower(hex(randomblob(16))), 'field_surveys', ?, ?, ?, ?, NULL, ?, 'PENDING_SYNC', ?)`,
      [surveyId, col, from, to, now, currentActor()]
    );
  }
  await db.runAsync(
    `UPDATE field_surveys SET pcra_status = ?, lab_name = ?, lab_sample_id = ?, lab_result_at = ?,
       lab_sync_status = 'PENDING_SYNC'
     WHERE survey_id = ?`,
    [status, labName, labSampleId, workNowIso(), surveyId]
  );
  if (report !== undefined) {
    await db.runAsync('UPDATE field_surveys SET pcra_pdf_local_uri = ?, pcra_pdf_name = ?, pcra_pdf_url = NULL WHERE survey_id = ?', [
      report?.uri ?? null,
      report?.name ?? null,
      surveyId,
    ]);
  }
}
/** A farm's plot name, market and spray schedule: may change at any later visit. Every change is kept in the history. */
export async function applyFarmDetails(
  surveyId: string,
  next: Pick<FieldSurveyRecord, 'plot_name' | 'sampling_status' | 'spray_schedule'>
): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const before = await db.getFirstAsync<typeof next>('SELECT plot_name, sampling_status, spray_schedule FROM field_surveys WHERE survey_id = ?', [surveyId]);
    if (!before) return;
    const now = new Date().toISOString();
    const changed = (['plot_name', 'sampling_status', 'spray_schedule'] as const).filter((c) => (before[c] ?? '') !== (next[c] ?? ''));
    if (changed.length === 0) return;
    for (const col of changed) {
      await db.runAsync(
        `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
         VALUES (lower(hex(randomblob(16))), 'field_surveys', ?, ?, ?, ?, NULL, ?, 'PENDING_SYNC', ?)`,
        [surveyId, col, before[col], next[col], now, currentActor()]
      );
    }
    await db.runAsync("UPDATE field_surveys SET plot_name = ?, sampling_status = ?, spray_schedule = ?, market_sync_status = 'PENDING_SYNC' WHERE survey_id = ?", [
      next.plot_name, next.sampling_status, next.spray_schedule, surveyId,
    ]);
  });
}

export async function getPendingMarketSyncs(): Promise<FieldSurveyRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyRecord>("SELECT * FROM field_surveys WHERE market_sync_status = 'PENDING_SYNC' AND sync_status = 'SYNCED'");
}

/** Sent, unless it was changed again while sending. */
export async function markMarketSynced(s: FieldSurveyRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE field_surveys SET market_sync_status = 'SYNCED' WHERE survey_id = ? AND plot_name IS ? AND sampling_status IS ? AND spray_schedule IS ?",
    [s.survey_id, s.plot_name, s.sampling_status, s.spray_schedule]
  );
}

/** A farmer's named plots, and when each was last surveyed. */
export async function getPlotsOf(farmerId: string): Promise<Array<{ plot_name: string; last: string }>> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT plot_name, MAX(inspection_date) AS last FROM field_surveys
     WHERE farmer_id = ? AND TRIM(COALESCE(plot_name, '')) <> '' GROUP BY plot_name ORDER BY plot_name`,
    [farmerId]
  );
}

export async function getPendingLabSyncs(): Promise<FieldSurveyRecord[]> {
  const db = await getDb();
  // As with reviews: a survey not yet pushed carries the new values in its own INSERT.
  return db.getAllAsync<FieldSurveyRecord>(
    "SELECT * FROM field_surveys WHERE lab_sync_status = 'PENDING_SYNC' AND sync_status = 'SYNCED'"
  );
}
/** Only if the result was not changed while it was being sent. The report now lives on the server, so the copy on this phone goes. */
export async function markLabSynced(sent: FieldSurveyRecord, pdfUrl: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE field_surveys SET lab_sync_status = 'SYNCED', pcra_pdf_url = ?, pcra_pdf_local_uri = CASE WHEN ? IS NULL THEN pcra_pdf_local_uri END
     WHERE survey_id = ? AND pcra_status = ? AND lab_name IS ? AND lab_sample_id IS ? AND pcra_pdf_name IS ?`,
    [pdfUrl, pdfUrl, sent.survey_id, sent.pcra_status, sent.lab_name, sent.lab_sample_id, sent.pcra_pdf_name]
  );
}

export async function markReviewSynced(surveyId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE field_surveys SET review_sync_status = 'SYNCED' WHERE survey_id = ?",
    [surveyId]
  );
}

export async function insertPreSamplingSurvey(record: PreSamplingSurveyRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO pre_sampling_surveys (
      pre_sampling_id, field_survey_id, surveyor_user_id, sampling_date,
      direct_farmer_name_mr, plot_guard_type, sugar_reading, expected_produce_quality,
      local_market_percentage, fixed_sampling_date, decision, decision_notes, notify_sent, sync_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.pre_sampling_id,
      record.field_survey_id,
      record.surveyor_user_id,
      record.sampling_date,
      record.direct_farmer_name_mr,
      record.plot_guard_type,
      record.sugar_reading,
      record.expected_produce_quality,
      record.local_market_percentage,
      record.fixed_sampling_date,
      record.decision,
      record.decision_notes,
      record.notify_sent ? 1 : 0,
      record.sync_status,
      record.created_at,
    ]
  );
}

export async function getPendingPreSamplingSurveys(): Promise<PreSamplingSurveyRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    "SELECT * FROM pre_sampling_surveys WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at"
  );
  return rows.map((r) => ({ ...r, notify_sent: Boolean(r.notify_sent) } as PreSamplingSurveyRecord));
}

export async function markPreSamplingSynced(preSamplingId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE pre_sampling_surveys SET sync_status = 'SYNCED' WHERE pre_sampling_id = ?",
    [preSamplingId]
  );
}

export async function insertSamplingPurchase(record: SamplingPurchaseRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sampling_purchases (
      sampling_purchase_id, pre_sampling_id, representative_name, registration_number,
      seal_number, sample_report_ref, decision, decision_reason, rate_per_kg,
      sms_confirmation_sent, sync_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.sampling_purchase_id,
      record.pre_sampling_id,
      record.representative_name,
      record.registration_number,
      record.seal_number,
      record.sample_report_ref,
      record.decision,
      record.decision_reason,
      record.rate_per_kg,
      record.sms_confirmation_sent ? 1 : 0,
      record.sync_status,
      record.created_at,
    ]
  );
}

export async function getPendingSamplingPurchases(): Promise<SamplingPurchaseRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    "SELECT * FROM sampling_purchases WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at"
  );
  return rows.map(
    (r) => ({ ...r, sms_confirmation_sent: Boolean(r.sms_confirmation_sent) } as SamplingPurchaseRecord)
  );
}

export async function markSamplingPurchaseSynced(samplingPurchaseId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE sampling_purchases SET sync_status = 'SYNCED' WHERE sampling_purchase_id = ?",
    [samplingPurchaseId]
  );
}

/**
 * Approve a plot with its rate, or refuse it, in one go (lib/farmDecision.ts).
 * Writes both records the two older forms made, so everything after them works
 * as before. False: someone has already decided this plot.
 */
export async function saveFarmDecision(r: {
  survey_id: string;
  by: string;
  /** 'YYYY-MM-DD' */
  day: string;
  decision: SamplingPurchaseRecord['decision'];
  reason: string;
  rate: number | null;
  registration_number: string | null;
  sample_report_ref: string | null;
}): Promise<boolean> {
  const db = await getDb();
  let saved = true;
  await db.withTransactionAsync(async () => {
    const before = await db.getFirstAsync<{ pre_sampling_id: string; sampling_purchase_id: string | null }>(
      `SELECT ps.pre_sampling_id, sp.sampling_purchase_id FROM pre_sampling_surveys ps
       LEFT JOIN sampling_purchases sp ON sp.pre_sampling_id = ps.pre_sampling_id
       WHERE ps.field_survey_id = ? ORDER BY sp.sampling_purchase_id IS NULL LIMIT 1`,
      [r.survey_id]
    );
    if (before?.sampling_purchase_id) {
      saved = false;
      return;
    }
    const made = { sync_status: 'PENDING_SYNC' as const, created_at: new Date().toISOString() };
    const visitId = before?.pre_sampling_id ?? newSurveyId();
    if (!before) {
      await insertPreSamplingSurvey({
        pre_sampling_id: visitId,
        field_survey_id: r.survey_id,
        surveyor_user_id: r.by,
        sampling_date: r.day,
        direct_farmer_name_mr: null,
        plot_guard_type: null,
        sugar_reading: null,
        expected_produce_quality: null,
        local_market_percentage: null,
        fixed_sampling_date: null,
        decision: 'FINALIZED',
        decision_notes: null,
        notify_sent: false,
        ...made,
      });
    }
    await insertSamplingPurchase({
      sampling_purchase_id: newSurveyId(),
      pre_sampling_id: visitId,
      representative_name: r.by,
      registration_number: r.registration_number,
      seal_number: null,
      sample_report_ref: r.sample_report_ref,
      decision: r.decision,
      decision_reason: r.decision === 'BOUGHT' ? '' : r.reason,
      rate_per_kg: r.decision === 'BOUGHT' ? r.rate : null,
      sms_confirmation_sent: false,
      ...made,
    });
  });
  return saved;
}

export async function insertPreHarvestSurvey(record: PreHarvestSurveyRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO pre_harvest_surveys (
      pre_harvest_id, sampling_purchase_id, responsible_person, vehicle_type,
      number_of_men, standard_procedures, harvest_days_from_now, scheduled_harvest_date,
      gate_pass_number, gate_pass_issued, notes, planned_crates, sync_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.pre_harvest_id,
      record.sampling_purchase_id,
      record.responsible_person,
      record.vehicle_type,
      record.number_of_men,
      record.standard_procedures,
      record.harvest_days_from_now,
      record.scheduled_harvest_date,
      record.gate_pass_number,
      record.gate_pass_issued ? 1 : 0,
      record.notes,
      record.planned_crates ?? null,
      record.sync_status,
      record.created_at,
    ]
  );
}

export async function getPendingPreHarvestSurveys(): Promise<PreHarvestSurveyRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    "SELECT * FROM pre_harvest_surveys WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at"
  );
  return rows.map((r) => ({ ...r, gate_pass_issued: Boolean(r.gate_pass_issued) } as PreHarvestSurveyRecord));
}

export async function markPreHarvestSynced(preHarvestId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE pre_harvest_surveys SET sync_status = 'SYNCED' WHERE pre_harvest_id = ?",
    [preHarvestId]
  );
  return;
}

// --- Stages 6-14: harvest_logs, packhouse_inward, packhouse_qc,
// pallet_records, cold_chain_logs, container_dispatches. Same
// insert/getPending/markSynced shape as every table above.

export async function insertHarvestLog(r: HarvestLogRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO harvest_logs (harvest_id, pre_harvest_id, team_leader_name, instructions,
      departure_time, arrival_time, gps_lat, gps_lng, seal_number, crates_harvested, qc_notes,
      watch_out, watch_out_note, sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.harvest_id, r.pre_harvest_id, r.team_leader_name, r.instructions, r.departure_time,
      r.arrival_time, r.gps_lat, r.gps_lng, r.seal_number, r.crates_harvested, r.qc_notes,
      r.watch_out ?? null, r.watch_out_note ?? null, r.sync_status, r.created_at]
  );
}
export async function getPendingHarvestLogs(): Promise<HarvestLogRecord[]> {
  const db = await getDb();
  return db.getAllAsync<HarvestLogRecord>("SELECT * FROM harvest_logs WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
export async function markHarvestLogSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE harvest_logs SET sync_status = 'SYNCED' WHERE harvest_id = ?", [id]);
}

/** Saves the weight slip and its rounds together (rounds numbered from 1). */
/** `check`: the quality check done on the same page, saved with the slip or not at all. */
export async function insertPackhouseInward(r: PackhouseInwardRecord, rounds: WeighRoundInput[], check?: PackhouseQcRecord | null): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO packhouse_inward (inward_lot_id, harvest_id, vehicle_number, crate_count,
        gross_weight_kg, tare_weight_kg, net_weight_kg, pulp_temp_celsius, sample_brix,
        assigned_holding_room, lot_number, ggn_code, mh_code, l_code, slip_number, watch_out,
        watch_out_note, sync_status, received_timestamp, deduction_pct, truck_in_at, truck_out_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.inward_lot_id, r.harvest_id, r.vehicle_number, r.crate_count, r.gross_weight_kg,
        r.tare_weight_kg, r.net_weight_kg, r.pulp_temp_celsius, r.sample_brix, r.assigned_holding_room,
        r.lot_number, r.ggn_code, r.mh_code, r.l_code, r.slip_number ?? null, r.watch_out ?? null,
        r.watch_out_note ?? null, r.sync_status, r.received_timestamp, r.deduction_pct ?? null,
        r.truck_in_at ?? null, r.truck_out_at ?? null]
    );
    for (let i = 0; i < rounds.length; i++) {
      await db.runAsync(
        `INSERT INTO weigh_rounds (weigh_round_id, inward_lot_id, round_no, crates, gross_kg, sync_status, created_at)
         VALUES (?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
        [newSurveyId(), r.inward_lot_id, i + 1, rounds[i].crates, rounds[i].grossKg, r.received_timestamp]
      );
    }
    if (check) await insertPackhouseQc(check);
  });
}

/** Suggested slip number: one more than the highest used so far. Editable. */
export async function suggestNextSlipNumber(): Promise<string> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ s: string | null }>('SELECT slip_number AS s FROM packhouse_inward');
  return nextSlipNumber(rows.map((x) => x.s));
}

/** Is this slip number already on another lot? ("457" and "0457" are the same.) */
export async function slipNumberInUse(num: string, exceptLotId?: string): Promise<boolean> {
  if (!num.trim()) return false;
  const db = await getDb();
  const rows = await db.getAllAsync<{ s: string }>(
    'SELECT slip_number AS s FROM packhouse_inward WHERE slip_number IS NOT NULL AND inward_lot_id <> ?',
    [exceptLotId ?? '']
  );
  return rows.some((x) => sameSlipNumber(x.s, num));
}

/** The lot's rounds on the scale, in order (taken-out rounds left out). */
export async function getWeighRounds(inwardLotId: string): Promise<WeighRoundRecord[]> {
  const db = await getDb();
  return db.getAllAsync<WeighRoundRecord>(
    'SELECT * FROM weigh_rounds WHERE inward_lot_id = ? AND removed_at IS NULL ORDER BY round_no',
    [inwardLotId]
  );
}

/**
 * Corrects a lot's rounds. Every changed, added or taken-out round is logged
 * in record_edits (column round_<n>_crates / round_<n>_kg), then the lot's
 * totals and grapes-only weight are recalculated and logged too.
 */
export async function replaceWeighRounds(inwardLotId: string, rounds: WeighRoundInput[], note: string | null): Promise<void> {
  const db = await getDb();
  const lot = await db.getFirstAsync<PackhouseInwardRecord>('SELECT * FROM packhouse_inward WHERE inward_lot_id = ?', [inwardLotId]);
  if (!lot) throw new Error('Record not found.');
  const old = await getWeighRounds(inwardLotId);
  const now = new Date().toISOString();
  const logs: Array<{ col: string; from: string | null; to: string | null }> = [];
  const n = Math.max(old.length, rounds.length);
  for (let i = 0; i < n; i++) {
    const o = old[i];
    const r = rounds[i];
    const no = i + 1;
    if (!o || !r || o.crates !== r.crates) logs.push({ col: `round_${no}_crates`, from: o ? String(o.crates) : null, to: r ? String(r.crates) : null });
    if (!o || !r || Math.abs(o.gross_kg - r.grossKg) > 0.005) logs.push({ col: `round_${no}_kg`, from: o ? String(o.gross_kg) : null, to: r ? String(r.grossKg) : null });
  }
  if (logs.length === 0) return;
  const total = sumRounds(rounds);
  const net = netWeightKg(total.grossKg, total.crates, lot.tare_weight_kg, lot.deduction_pct ?? null);
  const fmt = (x: number) => String(Math.round(x * 100) / 100);
  if (lot.crate_count !== total.crates) logs.push({ col: 'crate_count', from: String(lot.crate_count), to: String(total.crates) });
  if (Math.abs(lot.gross_weight_kg - total.grossKg) > 0.005) logs.push({ col: 'gross_weight_kg', from: fmt(lot.gross_weight_kg), to: fmt(total.grossKg) });
  if (Math.abs(lot.net_weight_kg - net) > 0.005) logs.push({ col: 'net_weight_kg', from: fmt(lot.net_weight_kg), to: fmt(net) });
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < n; i++) {
      const o = old[i];
      const r = rounds[i];
      if (o && r) {
        await db.runAsync(
          "UPDATE weigh_rounds SET crates = ?, gross_kg = ?, sync_status = 'PENDING_SYNC' WHERE weigh_round_id = ?",
          [r.crates, r.grossKg, o.weigh_round_id]
        );
      } else if (o) {
        await db.runAsync("UPDATE weigh_rounds SET removed_at = ?, sync_status = 'PENDING_SYNC' WHERE weigh_round_id = ?", [now, o.weigh_round_id]);
      } else if (r) {
        await db.runAsync(
          `INSERT INTO weigh_rounds (weigh_round_id, inward_lot_id, round_no, crates, gross_kg, sync_status, created_at)
           VALUES (?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
          [newSurveyId(), inwardLotId, i + 1, r.crates, r.grossKg, now]
        );
      }
    }
    await db.runAsync(
      `UPDATE packhouse_inward SET crate_count = ?, gross_weight_kg = ?, net_weight_kg = ?, sync_status = 'PENDING_SYNC'
       WHERE inward_lot_id = ?`,
      [total.crates, total.grossKg, net, inwardLotId]
    );
    for (const l of logs) {
      await db.runAsync(
        `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
         VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
        [l.col.startsWith('round_') ? 'weigh_rounds' : 'packhouse_inward', inwardLotId, l.col, l.from, l.to, note, now, currentActor()]
      );
    }
  });
}

// ---- The belt (stage 2) ----------------------------------------------------

/**
 * Taps saved together share one time and keep their order (rowid). The first
 * ON of a lot also sets sent_to_packing_at, so Home's counts and the "QC
 * waiting" warning keep working.
 */
export async function addBeltEvents(
  events: Array<{
    inward_lot_id: string;
    belt_no: number;
    event: BeltEventRecord['event'];
    reason?: string | null;
    packing_order_id?: string | null;
  }>
): Promise<string[]> {
  const db = await getDb();
  const at = workNowIso();
  const created = new Date().toISOString();
  const ids = events.map(() => newSurveyId());
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      await db.runAsync(
        `INSERT INTO belt_events (belt_event_id, inward_lot_id, belt_no, event, reason, packing_order_id, at, sync_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
        [ids[i], e.inward_lot_id, e.belt_no, e.event, e.reason ?? null, e.packing_order_id ?? null, at, created]
      );
      if (e.event === 'ON') {
        await db.runAsync(
          `UPDATE packhouse_inward SET sent_to_packing_at = ?, sent_sync_status = 'PENDING_SYNC'
           WHERE inward_lot_id = ? AND sent_to_packing_at IS NULL`,
          [at, e.inward_lot_id]
        );
      }
    }
  });
  return ids;
}
/** The reason typed right after a pause: part of the same tap, not a correction. */
export async function setBeltEventReason(
  beltEventId: string,
  reason: string | null,
  packingOrderId: string | null = null
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE belt_events SET reason = ?, packing_order_id = ?, sync_status = 'PENDING_SYNC' WHERE belt_event_id = ?",
    [reason, packingOrderId, beltEventId]
  );
}
export async function getBeltEvents(inwardLotId: string): Promise<BeltEventRecord[]> {
  const db = await getDb();
  return db.getAllAsync<BeltEventRecord>(
    'SELECT *, rowid AS seq FROM belt_events WHERE inward_lot_id = ? ORDER BY at, rowid',
    [inwardLotId]
  );
}
/** Where every lot that has been on a belt stands (lib/belt.ts), by lot id. */
export async function getLotBelts(): Promise<Record<string, LotBelts & { tap: BeltEventRecord }>> {
  const db = await getDb();
  const rows = await db.getAllAsync<BeltEventRecord>('SELECT *, rowid AS seq FROM belt_events ORDER BY at, rowid');
  const byLot = new Map<string, BeltEventRecord[]>();
  for (const r of rows) {
    const list = byLot.get(r.inward_lot_id);
    if (list) list.push(r);
    else byLot.set(r.inward_lot_id, [r]);
  }
  return Object.fromEntries([...byLot].map(([id, list]) => [id, lotBelts(list) as LotBelts & { tap: BeltEventRecord }]));
}
/** The belt last used, so Put on belt suggests it. */
export async function getLastBeltNo(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ b: number }>(
    "SELECT belt_no AS b FROM belt_events WHERE event = 'ON' ORDER BY at DESC, rowid DESC LIMIT 1"
  );
  return row?.b ?? 1;
}
export async function addRejectionMark(inwardLotId: string, level: RejectionLevel): Promise<void> {
  const db = await getDb();
  const at = workNowIso();
  await db.runAsync(
    `INSERT INTO rejection_marks (mark_id, inward_lot_id, level, at, sync_status, created_at)
     VALUES (?, ?, ?, ?, 'PENDING_SYNC', ?)`,
    [newSurveyId(), inwardLotId, level, at, new Date().toISOString()]
  );
}
export async function getRejectionMarks(inwardLotId: string): Promise<RejectionMarkRecord[]> {
  const db = await getDb();
  return db.getAllAsync<RejectionMarkRecord>(
    'SELECT * FROM rejection_marks WHERE inward_lot_id = ? ORDER BY at, rowid',
    [inwardLotId]
  );
}
/**
 * Lots for the Packhouse tab (rule: listedOnPackhouse in lib/belt.ts). A lot
 * on a belt stays even when some boxes are on a pallet already; lots sent up
 * before the belt existed have no taps and are left out.
 */
export async function getPackhouseLots(): Promise<PackhouseLotRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PackhouseLotRow>(
    `SELECT * FROM (
       SELECT lot.*,
         (SELECT rm.level FROM rejection_marks rm WHERE rm.inward_lot_id = lot.inward_lot_id
            ORDER BY rm.at DESC, rm.rowid DESC LIMIT 1) AS latest_level,
         (SELECT fs2.visual_defects FROM harvest_logs hl2
            JOIN pre_harvest_surveys ph2 ON ph2.pre_harvest_id = hl2.pre_harvest_id
            JOIN sampling_purchases sp2 ON sp2.sampling_purchase_id = ph2.sampling_purchase_id
            JOIN pre_sampling_surveys ps2 ON ps2.pre_sampling_id = sp2.pre_sampling_id
            JOIN field_surveys fs2 ON fs2.survey_id = ps2.field_survey_id
            WHERE hl2.harvest_id = lot.harvest_id) AS survey_visual_defects,
         (SELECT hl3.qc_notes FROM harvest_logs hl3 WHERE hl3.harvest_id = lot.harvest_id) AS harvest_qc_notes,
         (SELECT hl4.watch_out FROM harvest_logs hl4 WHERE hl4.harvest_id = lot.harvest_id) AS harvest_watch_out,
         (SELECT hl4.watch_out_note FROM harvest_logs hl4 WHERE hl4.harvest_id = lot.harvest_id) AS harvest_watch_out_note
       FROM (${LOT_SQL}) lot
     ) x
     ORDER BY x.received_timestamp`
  );
  const belts = await getLotBelts();
  return rows
    .map((l) => {
      const b = belts[l.inward_lot_id];
      return { ...l, latest_event: b?.event ?? null, latest_belt_no: b?.tap.belt_no ?? null, latest_at: b?.tap.at ?? null, latest_reason: b?.tap.reason ?? null, belts: b?.on ?? [] };
    })
    .filter((l) => listedOnPackhouse({ event: l.latest_event, sentUp: !!l.sent_to_packing_at, onPallet: l.boxes_on_pallets > 0 }));
}
/** One lot with its watch-out data (Packhouse tab row shape), finished or not. */
export async function getPackhouseLot(inwardLotId: string): Promise<PackhouseLotRow | null> {
  const db = await getDb();
  return db.getFirstAsync<PackhouseLotRow>(
    `SELECT lot.*,
       (SELECT fs2.visual_defects FROM harvest_logs hl2
          JOIN pre_harvest_surveys ph2 ON ph2.pre_harvest_id = hl2.pre_harvest_id
          JOIN sampling_purchases sp2 ON sp2.sampling_purchase_id = ph2.sampling_purchase_id
          JOIN pre_sampling_surveys ps2 ON ps2.pre_sampling_id = sp2.pre_sampling_id
          JOIN field_surveys fs2 ON fs2.survey_id = ps2.field_survey_id
          WHERE hl2.harvest_id = lot.harvest_id) AS survey_visual_defects,
       (SELECT hl3.qc_notes FROM harvest_logs hl3 WHERE hl3.harvest_id = lot.harvest_id) AS harvest_qc_notes,
       (SELECT hl4.watch_out FROM harvest_logs hl4 WHERE hl4.harvest_id = lot.harvest_id) AS harvest_watch_out,
       (SELECT hl4.watch_out_note FROM harvest_logs hl4 WHERE hl4.harvest_id = lot.harvest_id) AS harvest_watch_out_note,
       NULL AS latest_event, NULL AS latest_belt_no, NULL AS latest_at,
       NULL AS latest_reason, NULL AS latest_level
     FROM (${LOT_SQL}) lot WHERE lot.inward_lot_id = ?`,
    [inwardLotId]
  );
}
/** The farm a lot came from, so its quality check opens like it does from Farms. */
export async function getSurveyForLot(inwardLotId: string): Promise<FieldSurveyWithFarmer | null> {
  const db = await getDb();
  return db.getFirstAsync<FieldSurveyWithFarmer>(
    `SELECT * FROM (${SURVEY_CHAIN_SQL}) s
     WHERE s.pre_harvest_id = (SELECT hl.pre_harvest_id FROM packhouse_inward pi
                               JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
                               WHERE pi.inward_lot_id = ?)`,
    [inwardLotId]
  );
}
export async function getPendingBeltEvents(): Promise<BeltEventRecord[]> {
  const db = await getDb();
  return db.getAllAsync<BeltEventRecord>(
    "SELECT *, rowid AS seq FROM belt_events WHERE sync_status = 'PENDING_SYNC' ORDER BY at, rowid"
  );
}
export async function markBeltEventSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE belt_events SET sync_status = 'SYNCED' WHERE belt_event_id = ?", [id]);
}
export async function getPendingRejectionMarks(): Promise<RejectionMarkRecord[]> {
  const db = await getDb();
  return db.getAllAsync<RejectionMarkRecord>(
    "SELECT * FROM rejection_marks WHERE sync_status = 'PENDING_SYNC' ORDER BY at, rowid"
  );
}
export async function markRejectionMarkSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE rejection_marks SET sync_status = 'SYNCED' WHERE mark_id = ?", [id]);
}

// ---- Packing orders and the day's rejects (stage 3) ------------------------

/** One row per kind of box: a buyer who wants three boxes gets three, saved together. */
export async function insertPackingOrders(orders: PackingOrderRecord[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const o of orders) await insertPackingOrder(db, o);
  });
}
async function insertPackingOrder(db: SQLite.SQLiteDatabase, o: PackingOrderRecord): Promise<void> {
  await db.runAsync(
    `INSERT INTO packing_orders (packing_order_id, buyer, country, box_kg, box_label, pack_style, target_pallets,
       target_boxes, due_date, dispatch_id, container_number, notes, status, sync_status, created_at, size_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [o.packing_order_id, o.buyer, o.country, o.box_kg, o.box_label, o.pack_style, o.target_pallets, o.target_boxes,
      o.due_date, o.dispatch_id, o.container_number, o.notes, o.status, o.sync_status, o.created_at, o.size_code ?? null]
  );
}
/** Orders with what is packed for them: pallets carrying the order, and the boxes on those pallets. */
export async function getPackingOrders(openOnly: boolean): Promise<PackingOrderRow[]> {
  const db = await getDb();
  return db.getAllAsync<PackingOrderRow>(
    `SELECT o.*,
       (SELECT COUNT(*) FROM pallet_records p WHERE p.packing_order_id = o.packing_order_id) AS pallets_packed,
       (SELECT COALESCE(SUM(pl.boxes), 0) FROM pallet_lines pl
          JOIN pallet_records p ON p.pallet_id = pl.pallet_id
         WHERE p.packing_order_id = o.packing_order_id) AS boxes_packed
     FROM packing_orders o
     ${openOnly ? "WHERE o.status = 'OPEN'" : ''}
     ORDER BY o.due_date IS NULL, o.due_date, o.created_at`
  );
}
export async function getPackingOrder(id: string): Promise<PackingOrderRecord | null> {
  const db = await getDb();
  return db.getFirstAsync<PackingOrderRecord>('SELECT * FROM packing_orders WHERE packing_order_id = ?', [id]);
}
/** A container started from an order takes every box of that order still waiting for a container. */
export async function linkOrderToContainer(orderId: string, dispatchId: string, containerNumber: string): Promise<void> {
  const open = await getPackingOrders(true);
  const picked = open.find((o) => o.packing_order_id === orderId);
  const others = picked ? open.filter((o) => o !== picked && !o.dispatch_id && sameOrder(o, picked)) : [];
  for (const id of [orderId, ...others.map((o) => o.packing_order_id)]) await linkOneOrder(id, dispatchId, containerNumber);
}
/** The order points at the container, and takes its number if it had none. Logged. */
async function linkOneOrder(orderId: string, dispatchId: string, containerNumber: string): Promise<void> {
  const db = await getDb();
  const o = await getPackingOrder(orderId);
  if (!o) return;
  const changes: Array<{ col: string; from: string | null; to: string }> = [];
  if (o.dispatch_id !== dispatchId) {
    // Logged as container numbers, which people can read, not ids.
    const old = o.dispatch_id
      ? await db.getFirstAsync<{ n: string }>('SELECT container_number AS n FROM container_dispatches WHERE dispatch_id = ?', [o.dispatch_id])
      : null;
    changes.push({ col: 'dispatch_id', from: old?.n ?? o.dispatch_id, to: dispatchId });
  }
  if (!o.container_number) changes.push({ col: 'container_number', from: null, to: containerNumber });
  if (changes.length === 0) return;
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const c of changes) {
      await db.runAsync(
        `UPDATE packing_orders SET ${c.col} = ?, sync_status = 'PENDING_SYNC' WHERE packing_order_id = ?`,
        [c.to, orderId]
      );
      await db.runAsync(
        `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
         VALUES (lower(hex(randomblob(16))), 'packing_orders', ?, ?, ?, ?, NULL, ?, 'PENDING_SYNC', ?)`,
        [orderId, c.col, c.from, c.col === 'dispatch_id' ? containerNumber : c.to, now, currentActor()]
      );
    }
  });
}
/** One entry and its rounds together; the total is the rounds added up. */
export async function insertDayReject(r: DayRejectRecord, roundsKg: number[]): Promise<void> {
  const db = await getDb();
  const total = Math.round(roundsKg.reduce((a, b) => a + b, 0) * 100) / 100;
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO day_rejects (day_reject_id, reject_date, slip_number, buyer_name, total_kg, rate_per_kg, notes, sync_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [r.day_reject_id, r.reject_date, r.slip_number, r.buyer_name, total, r.rate_per_kg, r.notes, r.sync_status, r.created_at]
    );
    for (let i = 0; i < roundsKg.length; i++) {
      await db.runAsync(
        `INSERT INTO day_reject_rounds (round_id, day_reject_id, round_no, kg, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'PENDING_SYNC', ?)`,
        [newSurveyId(), r.day_reject_id, i + 1, roundsKg[i], r.created_at]
      );
    }
  });
}
export async function getDayRejects(date: string): Promise<DayRejectRecord[]> {
  const db = await getDb();
  return db.getAllAsync<DayRejectRecord>('SELECT * FROM day_rejects WHERE reject_date = ? ORDER BY created_at, rowid', [date]);
}
/** Entries dated on or after `fromDay` ('YYYY-MM-DD'), oldest first. */
export async function getDayRejectsSince(fromDay: string): Promise<DayRejectRecord[]> {
  const db = await getDb();
  return db.getAllAsync<DayRejectRecord>('SELECT * FROM day_rejects WHERE reject_date >= ? ORDER BY reject_date, created_at, rowid', [
    fromDay,
  ]);
}
export async function getDayRejectRounds(dayRejectId: string): Promise<DayRejectRoundRecord[]> {
  const db = await getDb();
  return db.getAllAsync<DayRejectRoundRecord>('SELECT * FROM day_reject_rounds WHERE day_reject_id = ? ORDER BY round_no', [dayRejectId]);
}
export async function getRejectSlipNumbers(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ s: string }>('SELECT slip_number AS s FROM day_rejects WHERE slip_number IS NOT NULL');
  return rows.map((r) => r.s);
}
/** Each pallet line of a lot with its order's kg per box (null when the pallet has no order or the box no kg). */
export async function getPackOutLines(inwardLotId: string): Promise<Array<{ boxes: number; boxKg: number | null }>> {
  const db = await getDb();
  return db.getAllAsync<{ boxes: number; boxKg: number | null }>(
    `SELECT pl.boxes AS boxes, o.box_kg AS boxKg
       FROM pallet_lines pl
       JOIN pallet_records p ON p.pallet_id = pl.pallet_id
       LEFT JOIN packing_orders o ON o.packing_order_id = p.packing_order_id
      WHERE pl.inward_lot_id = ?`,
    [inwardLotId]
  );
}
async function recomputeDayRejectTotal(db: SQLite.SQLiteDatabase, dayRejectId: string, note: string | null, now: string): Promise<void> {
  const before = await db.getFirstAsync<{ total_kg: number }>('SELECT total_kg FROM day_rejects WHERE day_reject_id = ?', [dayRejectId]);
  const sum = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(SUM(kg), 0) AS n FROM day_reject_rounds WHERE day_reject_id = ?', [
    dayRejectId,
  ]);
  if (!before || !sum) return;
  const total = Math.round(sum.n * 100) / 100;
  if (Math.abs(before.total_kg - total) <= 0.005) return;
  await db.runAsync("UPDATE day_rejects SET total_kg = ?, sync_status = 'PENDING_SYNC' WHERE day_reject_id = ?", [total, dayRejectId]);
  await db.runAsync(
    `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
     VALUES (lower(hex(randomblob(16))), 'day_rejects', ?, 'total_kg', ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
    [dayRejectId, String(Math.round(before.total_kg * 100) / 100), String(total), note, now, currentActor()]
  );
}
export async function getPendingPackingOrders(): Promise<PackingOrderRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PackingOrderRecord>("SELECT * FROM packing_orders WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
/** `sent`: as pushed; approving or undoing a container during the push changes the status and keeps the row waiting. */
export async function markPackingOrderSynced(id: string, sent: { status: string }): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE packing_orders SET sync_status = 'SYNCED' WHERE packing_order_id = ? AND status = ?", [id, sent.status]);
}
export async function getPendingDayRejects(): Promise<DayRejectRecord[]> {
  const db = await getDb();
  return db.getAllAsync<DayRejectRecord>("SELECT * FROM day_rejects WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
export async function markDayRejectSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE day_rejects SET sync_status = 'SYNCED' WHERE day_reject_id = ?", [id]);
}
export async function getPendingDayRejectRounds(): Promise<DayRejectRoundRecord[]> {
  const db = await getDb();
  return db.getAllAsync<DayRejectRoundRecord>("SELECT * FROM day_reject_rounds WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at, round_no");
}
export async function markDayRejectRoundSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE day_reject_rounds SET sync_status = 'SYNCED' WHERE round_id = ?", [id]);
}

export async function getPendingWeighRounds(): Promise<WeighRoundRecord[]> {
  const db = await getDb();
  return db.getAllAsync<WeighRoundRecord>("SELECT * FROM weigh_rounds WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
export async function markWeighRoundSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE weigh_rounds SET sync_status = 'SYNCED' WHERE weigh_round_id = ?", [id]);
}
export async function getPendingPackhouseInward(): Promise<PackhouseInwardRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PackhouseInwardRecord>("SELECT * FROM packhouse_inward WHERE sync_status = 'PENDING_SYNC' ORDER BY received_timestamp");
}
// "Same as last entry" (Section 15A #4) — carry forward repetitive fields
// instead of re-typing them for every vehicle/crate.
export async function getLastPackhouseInward(): Promise<PackhouseInwardRecord | null> {
  const db = await getDb();
  return db.getFirstAsync<PackhouseInwardRecord>(
    'SELECT * FROM packhouse_inward ORDER BY received_timestamp DESC LIMIT 1'
  );
}
/** The truck left the factory. Only this time is sent, never the whole slip. */
export async function saveTruckOut(inwardLotId: string, at: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE packhouse_inward SET truck_out_at = ?, sent_sync_status = 'PENDING_SYNC' WHERE inward_lot_id = ?", [at, inwardLotId]);
}
/** The lot's crates went up from the holding grid to the packhouse. */
export async function markLotSentToPacking(inwardLotId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE packhouse_inward SET sent_to_packing_at = ?, sent_sync_status = 'PENDING_SYNC'
     WHERE inward_lot_id = ? AND sent_to_packing_at IS NULL`,
    [workNowIso(), inwardLotId]
  );
}
export async function getPendingSentToPacking(): Promise<PackhouseInwardRecord[]> {
  const db = await getDb();
  // A lot not pushed yet carries the time in its own INSERT.
  return db.getAllAsync<PackhouseInwardRecord>(
    "SELECT * FROM packhouse_inward WHERE sent_sync_status = 'PENDING_SYNC' AND sync_status = 'SYNCED'"
  );
}
export async function markSentToPackingSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE packhouse_inward SET sent_sync_status = 'SYNCED' WHERE inward_lot_id = ?", [id]);
}
export async function markPackhouseInwardSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE packhouse_inward SET sync_status = 'SYNCED' WHERE inward_lot_id = ?", [id]);
}

export async function insertPackhouseQc(r: PackhouseQcRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO packhouse_qc (packhouse_qc_id, inward_lot_id, berries_rejected_kg, bunch_rejected_kg,
      conveyor_belt, sticker_printed, notes, brix, berry_size_mm, colour, pulp_temp_c, defects, checked_by,
      sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.packhouse_qc_id, r.inward_lot_id, r.berries_rejected_kg, r.bunch_rejected_kg, r.conveyor_belt,
      r.sticker_printed ? 1 : 0, r.notes, r.brix ?? null, r.berry_size_mm ?? null, r.colour ?? null,
      r.pulp_temp_c ?? null, r.defects ?? null, r.checked_by ?? null, r.sync_status, r.created_at]
  );
}
export async function getPendingPackhouseQc(): Promise<PackhouseQcRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>("SELECT * FROM packhouse_qc WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
  return rows.map((r) => ({ ...r, sticker_printed: Boolean(r.sticker_printed) } as PackhouseQcRecord));
}
export async function getLastPackhouseQc(): Promise<PackhouseQcRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Record<string, unknown>>(
    'SELECT * FROM packhouse_qc ORDER BY created_at DESC LIMIT 1'
  );
  return row ? ({ ...row, sticker_printed: Boolean(row.sticker_printed) } as PackhouseQcRecord) : null;
}
export async function markPackhouseQcSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE packhouse_qc SET sync_status = 'SYNCED' WHERE packhouse_qc_id = ?", [id]);
}

// --- Pallet cards (Phase 1). A pallet and its packing lines are saved in
// one transaction, so a card is never half-saved.

export async function insertPalletCard(pallet: PalletRecord, lines: PalletLineRecord[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO pallet_records (pallet_id, packhouse_qc_id, grade_category, package_type,
        total_boxes_packed, antiroom_notes, sync_status, packed_timestamp, pallet_number, signed_by, pulp_temp_celsius,
        packing_order_id, box_capacity, label_state, box_gross_kg)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [pallet.pallet_id, pallet.packhouse_qc_id, pallet.grade_category, pallet.package_type,
        pallet.total_boxes_packed, pallet.antiroom_notes, pallet.sync_status, pallet.packed_timestamp,
        pallet.pallet_number, pallet.signed_by, pallet.pulp_temp_celsius, pallet.packing_order_id ?? null, pallet.box_capacity ?? null,
        pallet.label_state ?? null, pallet.box_gross_kg ?? null]
    );
    for (const l of lines) {
      await db.runAsync(
        `INSERT INTO pallet_lines (pallet_line_id, pallet_id, inward_lot_id, size_code, boxes, layer_no, sync_status, created_at, box_kg)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [l.pallet_line_id, l.pallet_id, l.inward_lot_id, l.size_code, l.boxes, l.layer_no, l.sync_status, l.created_at, l.box_kg ?? null]
      );
    }
  });
}
export async function getPendingPalletRecords(): Promise<PalletRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PalletRecord>("SELECT * FROM pallet_records WHERE sync_status = 'PENDING_SYNC' ORDER BY packed_timestamp");
}
export async function getLastPalletRecord(): Promise<PalletRecord | null> {
  const db = await getDb();
  return db.getFirstAsync<PalletRecord>('SELECT * FROM pallet_records ORDER BY packed_timestamp DESC LIMIT 1');
}
export async function markPalletRecordSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE pallet_records SET sync_status = 'SYNCED' WHERE pallet_id = ?", [id]);
}
export async function getPendingPalletLines(): Promise<PalletLineRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PalletLineRecord>("SELECT * FROM pallet_lines WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
export async function markPalletLineSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE pallet_lines SET sync_status = 'SYNCED' WHERE pallet_line_id = ?", [id]);
}

/**
 * Suggested pallet number for a new card: the one after the last pallet
 * made, 1 to 1000 in a row and then 1 again (owner's rule). Editable.
 */
export async function suggestNextPalletNumber(): Promise<string> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: string | null }>(
    'SELECT pallet_number AS n FROM pallet_records ORDER BY rowid DESC LIMIT 1' // the last one saved
  );
  return nextPalletNumber(row?.n ?? null);
}

/**
 * Suggested L-code for a new lot: week number + day of the week of the
 * weighing day (owner's rule; a second lot that day gets a letter). Editable.
 */
export async function suggestNextLCode(day: Date = workNow()): Promise<string> {
  const db = await getDb();
  const base = lotCodeFor(day, []);
  const rows = await db.getAllAsync<{ l_code: string }>(
    'SELECT l_code FROM packhouse_inward WHERE UPPER(l_code) LIKE ?',
    [`${base}%`]
  );
  return lotCodeFor(day, rows.map((r) => r.l_code));
}

// A lot with everything upstream of it: grower, field survey, harvest trip.
// Packing floor (owner, Dec 2026): kg packed (boxes x kg per box), boxes with
// no weight kept, and kg rejected (weighed per lot, plus old quality checks). Used with lib/stock.ts.
const LOT_STOCK_SQL = `
    (SELECT COALESCE(SUM(pl.boxes * pl.box_kg), 0) FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id AND pl.box_kg > 0) as packed_kg,
    (SELECT COALESCE(SUM(pl.boxes), 0) FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id AND (pl.box_kg IS NULL OR pl.box_kg <= 0)) as unweighed_boxes,
    (SELECT COALESCE(SUM(COALESCE(q.berries_rejected_kg, 0) + COALESCE(q.bunch_rejected_kg, 0)), 0) FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id)
      + (SELECT COALESCE(SUM(lr.kg), 0) FROM lot_rejects lr WHERE lr.inward_lot_id = pi.inward_lot_id) as rejected_kg,
    ${REJECTS_WEIGHED_SQL} as rejects_weighed`;

/**
 * Lots received since a time, newest first, with their stock figures; one
 * farmer's lots that count as one (lotsTogether) in one group. An older lot
 * comes along when its group reaches into the time.
 */
export async function getStockGroups(sinceIso: string): Promise<LotRow[][]> {
  const db = await getDb();
  const lots = await db.getAllAsync<LotRow>(`${LOT_SQL} ORDER BY pi.received_timestamp DESC`);
  return lotsTogether(lots).filter((g) => g.some((l) => l.received_timestamp >= sinceIso));
}

/** The lots whose weight counts together with this one, itself included. */
export async function getLotsTogether(inwardLotId: string): Promise<LotRow[]> {
  const lot = await getLot(inwardLotId);
  if (!lot) return [];
  if (!lot.farmer_id) return [lot];
  return lotsTogether(await getLotsForFarmer(lot.farmer_id)).find((g) => g.some((l) => l.inward_lot_id === inwardLotId)) ?? [lot];
}

/** Lots whose packed + rejected kg don't come to what came in (lotBalance), newest first, for Home. */
export async function getUnbalancedLots(sinceIso: string): Promise<Array<{ lots: LotRow[]; balance: 'EXTRA' | 'MISSING' }>> {
  // More packed than came in stays until put right; a shortage is news for two weeks.
  const [groups, belts] = await Promise.all([getStockGroups('0000'), getLotBelts()]);
  return groups.flatMap((lots) => {
    const balance = lotBalance(lots, lots.every((l) => belts[l.inward_lot_id]?.event === 'FINISH'));
    return balance && (balance === 'EXTRA' || lots.some((l) => l.received_timestamp >= sinceIso)) ? [{ lots, balance }] : [];
  });
}

const LOT_SQL = `
  SELECT pi.*,
    fm.farmer_id, fm.full_name as farmer_full_name, fm.mh_code as farmer_mh_code,
    fm.ggn_number as farmer_ggn_number, fm.village as farmer_village, fm.grape_variety as farmer_grape_variety,
    fs.survey_id, fs.inspection_date, fs.pulp_brix as pulp_brix_at_survey, fs.berry_diameter_mm,
    fs.pcra_status, fs.sampling_status, fs.lab_name, fs.lab_sample_id,
    hl.team_leader_name, hl.departure_time, hl.arrival_time, hl.seal_number as harvest_seal_number,
    ph.pre_harvest_id, ph.responsible_person as plan_responsible_person, ph.scheduled_harvest_date as plan_date,
    ph.number_of_men as plan_men, ph.gate_pass_number as plan_gate_pass,
    hl.crates_harvested,
    EXISTS(SELECT 1 FROM packhouse_qc pq WHERE pq.inward_lot_id = pi.inward_lot_id) as qc_done,
    (SELECT COALESCE(SUM(pl.boxes), 0) FROM pallet_lines pl WHERE pl.inward_lot_id = pi.inward_lot_id) as boxes_on_pallets,
    ${LOT_STOCK_SQL}
  FROM packhouse_inward pi
  LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
  LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
  LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
  LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
  LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
  LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
`;

/** Lots for the pallet card picker, newest first. */
export async function getRecentLots(limit = 100): Promise<LotRow[]> {
  const db = await getDb();
  return db.getAllAsync<LotRow>(`${LOT_SQL} ORDER BY pi.received_timestamp DESC LIMIT ?`, [limit]);
}
export async function getLot(inwardLotId: string): Promise<LotRow | null> {
  const db = await getDb();
  return db.getFirstAsync<LotRow>(`${LOT_SQL} WHERE pi.inward_lot_id = ?`, [inwardLotId]);
}
export async function getLotsForFarmer(farmerId: string): Promise<LotRow[]> {
  const db = await getDb();
  return db.getAllAsync<LotRow>(`${LOT_SQL} WHERE fm.farmer_id = ? ORDER BY pi.received_timestamp DESC`, [farmerId]);
}
export async function getQcForLot(inwardLotId: string): Promise<PackhouseQcRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    'SELECT * FROM packhouse_qc WHERE inward_lot_id = ? ORDER BY created_at',
    [inwardLotId]
  );
  return rows.map((r) => ({ ...r, sticker_printed: Boolean(r.sticker_printed) } as PackhouseQcRecord));
}

const PALLET_SQL = `
  SELECT pr.*,
    (SELECT COALESCE(SUM(pl.boxes), 0) FROM pallet_lines pl WHERE pl.pallet_id = pr.pallet_id) as line_boxes,
    (SELECT GROUP_CONCAT(code, ', ') FROM (
       SELECT DISTINCT COALESCE(pi.l_code, pi.lot_number, '?') as code
       FROM pallet_lines pl JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
       WHERE pl.pallet_id = pr.pallet_id)) as lot_codes,
    m.dispatch_id, m.pallet_position, m.is_mini_pallet, m.device_note, cd.container_number,
    EXISTS(SELECT 1 FROM cold_chain_logs cc WHERE cc.pallet_id = pr.pallet_id AND cc.stage = 'PRE_COOLING') as has_precooling,
    EXISTS(SELECT 1 FROM cold_chain_logs cc WHERE cc.pallet_id = pr.pallet_id AND cc.stage = 'COLD_STORAGE') as has_cold_storage,
    pc.cold_chain_id as pc_id, pc.round_no as pc_round, pc.grid_position as pc_grid, pc.entry_time as pc_entry,
    pc.exit_time as pc_exit, pc.moisture_level as pc_moisture, pc.target_temp_celsius as pc_target, pc.room_id as pc_room
  FROM pallet_records pr
  LEFT JOIN loaded_pallets m ON m.pallet_id = pr.pallet_id
  LEFT JOIN container_dispatches cd ON cd.dispatch_id = m.dispatch_id
  LEFT JOIN cold_chain_logs pc ON pc.cold_chain_id = (
    SELECT x.cold_chain_id FROM cold_chain_logs x WHERE x.pallet_id = pr.pallet_id AND x.stage = 'PRE_COOLING'
    ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1)
`;

/**
 * Pallets packed in a season (null: all), newest first. Pallets not yet in a
 * container always come too, whatever the season: their work is still open.
 */
export async function getPallets(season: number | null = null): Promise<PalletRow[]> {
  const db = await getDb();
  if (season == null) return db.getAllAsync<PalletRow>(`${PALLET_SQL} ORDER BY pr.packed_timestamp DESC`);
  const { from, to } = seasonRange(season);
  return db.getAllAsync<PalletRow>(
    `${PALLET_SQL} WHERE (pr.packed_timestamp >= ? AND pr.packed_timestamp < ?) OR m.dispatch_id IS NULL
     ORDER BY pr.packed_timestamp DESC`,
    [from, to]
  );
}
/** Pallets that can still be loaded: not in any container yet. */
export async function getUnloadedPallets(): Promise<PalletRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletRow>(
    `${PALLET_SQL} WHERE m.dispatch_id IS NULL ORDER BY CAST(pr.pallet_number AS INTEGER), pr.packed_timestamp`
  );
}
export async function getPallet(palletId: string): Promise<PalletRow | null> {
  const db = await getDb();
  return db.getFirstAsync<PalletRow>(`${PALLET_SQL} WHERE pr.pallet_id = ?`, [palletId]);
}

const PALLET_LINE_SQL = `
  SELECT pl.*, pi.l_code, pi.lot_number, pi.ggn_code as lot_ggn_code, pi.mh_code as lot_mh_code,
    pr.pallet_number, pr.packed_timestamp,
    fm.farmer_id, fm.full_name as farmer_full_name, fm.mh_code as farmer_mh_code, fm.ggn_number as farmer_ggn_number,
    fm.grape_variety as farmer_grape_variety, hl.departure_time as harvest_departure
  FROM pallet_lines pl
  JOIN pallet_records pr ON pr.pallet_id = pl.pallet_id
  LEFT JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
  LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
  LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
  LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
  LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
  LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
  LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
`;

export async function getPalletLines(palletId: string): Promise<PalletLineRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletLineRow>(`${PALLET_LINE_SQL} WHERE pl.pallet_id = ? ORDER BY pl.created_at`, [palletId]);
}
/** Every pallet a lot was packed onto (one row per packing line). */
export async function getPalletLinesForLot(inwardLotId: string): Promise<PalletLineRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletLineRow>(
    `${PALLET_LINE_SQL} WHERE pl.inward_lot_id = ? ORDER BY pr.packed_timestamp`,
    [inwardLotId]
  );
}
export async function getColdChainForPallet(palletId: string): Promise<ColdChainLogRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ColdChainLogRecord>(
    'SELECT * FROM cold_chain_logs WHERE pallet_id = ? ORDER BY created_at',
    [palletId]
  );
}

export async function insertColdChainLog(r: ColdChainLogRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO cold_chain_logs (cold_chain_id, pallet_id, stage, grid_position, temp_celsius,
      entry_time, exit_time, target_temp_celsius, exit_temp_celsius, moisture_level, round_no, room_id,
      sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.cold_chain_id, r.pallet_id, r.stage, r.grid_position, r.temp_celsius, r.entry_time,
      r.exit_time, r.target_temp_celsius, r.exit_temp_celsius, r.moisture_level, r.round_no, r.room_id ?? null,
      r.sync_status, r.created_at]
  );
}
/** A pallet's pre-cooling rounds, oldest first. */
export async function getPreCoolRounds(palletId: string): Promise<ColdChainLogRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ColdChainLogRecord>(
    "SELECT * FROM cold_chain_logs WHERE pallet_id = ? AND stage = 'PRE_COOLING' ORDER BY created_at, rowid",
    [palletId]
  );
}
/**
 * Finishes a pre-cooling round: fills its empty exit columns. Returns false
 * when the round was already finished (double tap, another phone, an old
 * draft), so the first finish is never overwritten. Later changes go
 * through Correct, with history.
 */
export async function finishPreCooling(
  id: string,
  f: { exit_time: string; exit_temp_celsius: number | null; moisture_level: Moisture }
): Promise<boolean> {
  const db = await getDb();
  const res = await db.runAsync(
    `UPDATE cold_chain_logs SET exit_time = ?, exit_temp_celsius = ?, moisture_level = ?, sync_status = 'PENDING_SYNC'
     WHERE cold_chain_id = ? AND exit_time IS NULL`,
    [f.exit_time, f.exit_temp_celsius, f.moisture_level, id]
  );
  return res.changes > 0;
}
export async function getPendingColdChainLogs(): Promise<ColdChainLogRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ColdChainLogRecord>("SELECT * FROM cold_chain_logs WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}
/**
 * `sentExitTime`: the exit time in the copy that was sent. Finish can fill
 * it while the push is on its way; then the row stays waiting, so the
 * finish is sent next time instead of being lost.
 */
export async function markColdChainLogSynced(id: string, sentExitTime: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE cold_chain_logs SET sync_status = 'SYNCED' WHERE cold_chain_id = ? AND exit_time IS ?", [
    id,
    sentExitTime,
  ]);
}

export async function insertContainerDispatch(r: ContainerDispatchRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO container_dispatches (dispatch_id, loading_date, loading_number, destination_market,
      container_number, box_type, reefer_set_temp_celsius, fresh_air_vent_cmh, logger_1_id, logger_2_id,
      rfid_seal_number, phytosanitary_cert_number, invoice_number, supervisor_name,
      bill_of_lading, vessel_voyage, pallet_capacity,
      sync_status, dispatch_timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.dispatch_id, r.loading_date, r.loading_number, r.destination_market, r.container_number,
      r.box_type, r.reefer_set_temp_celsius, r.fresh_air_vent_cmh, r.logger_1_id, r.logger_2_id,
      r.rfid_seal_number, r.phytosanitary_cert_number, r.invoice_number, r.supervisor_name,
      r.bill_of_lading ?? null, r.vessel_voyage ?? null, r.pallet_capacity ?? null,
      r.sync_status, r.dispatch_timestamp]
  );
}

const CONTAINER_SQL = `
  SELECT cd.*,
    (SELECT COUNT(*) FROM loaded_pallets m WHERE m.dispatch_id = cd.dispatch_id) as pallet_count,
    (SELECT COALESCE(SUM(pl.boxes), 0) FROM loaded_pallets m
       JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
       WHERE m.dispatch_id = cd.dispatch_id) as box_count
  FROM container_dispatches cd
`;

/** Containers loaded in a season (null: all); ones not yet approved always come too. */
export async function getContainers(season: number | null = null): Promise<ContainerRow[]> {
  const db = await getDb();
  if (season == null) return db.getAllAsync<ContainerRow>(`${CONTAINER_SQL} ORDER BY cd.dispatch_timestamp DESC`);
  const { from, to } = seasonRange(season);
  return db.getAllAsync<ContainerRow>(
    `${CONTAINER_SQL} WHERE (COALESCE(cd.loading_date, cd.dispatch_timestamp) >= ? AND COALESCE(cd.loading_date, cd.dispatch_timestamp) < ?)
       OR cd.approved_at IS NULL
     ORDER BY cd.dispatch_timestamp DESC`,
    [from, to]
  );
}
/** Approved containers, newest approval first, with their buyers, farmers and lots. */
export async function getShippedContainers(): Promise<ShippedContainerRow[]> {
  const db = await getDb();
  return db.getAllAsync<ShippedContainerRow>(`
    SELECT c.*,
      (SELECT GROUP_CONCAT(b, '; ') FROM (SELECT DISTINCT o.buyer AS b FROM packing_orders o WHERE o.dispatch_id = c.dispatch_id)) AS buyers,
      (SELECT GROUP_CONCAT(f, '; ') FROM (
         SELECT DISTINCT fm.full_name AS f
         FROM loaded_pallets m
         JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
         JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
         JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
         JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
         JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
         JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
         JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
         JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
         WHERE m.dispatch_id = c.dispatch_id)) AS farmers,
      (SELECT GROUP_CONCAT(l, '; ') FROM (
         SELECT DISTINCT COALESCE(pi.l_code, pi.lot_number) AS l
         FROM loaded_pallets m
         JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
         JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
         WHERE m.dispatch_id = c.dispatch_id)) AS lots
    FROM (${CONTAINER_SQL}) c
    WHERE c.approved_at IS NOT NULL
    ORDER BY c.approved_at DESC`);
}

/** One change in the change history, as Correct writes it (no note: done by the app's own action). */
async function logChange(
  db: SQLite.SQLiteDatabase,
  table: string,
  id: string,
  col: string,
  from: string | null,
  to: string | null,
  at: string
): Promise<void> {
  await db.runAsync(
    `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, NULL, ?, 'PENDING_SYNC', ?)`,
    [table, id, col, from, to, at, currentActor()]
  );
}

/**
 * Marks one pallet in the container as the mini pallet with a device (or
 * clears it). One per container: marking a pallet unmarks any other. Logged
 * in the container's history as "Pallet 13: GPS logger".
 */
export async function setMiniPallet(dispatchId: string, palletId: string, mini: boolean, note: string | null): Promise<void> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ pallet_id: string; pallet_number: string | null; is_mini_pallet: number | null; device_note: string | null }>(
    `SELECT m.pallet_id, pr.pallet_number, m.is_mini_pallet, m.device_note
     FROM loaded_pallets m JOIN pallet_records pr ON pr.pallet_id = m.pallet_id WHERE m.dispatch_id = ?`,
    [dispatchId]
  );
  const text = (r: { pallet_number: string | null; is_mini_pallet: number | null; device_note: string | null } | undefined) =>
    r && r.is_mini_pallet
      ? `Pallet ${r.pallet_number ?? '—'}${r.device_note ? `: ${r.device_note}` : ''}`
      : null;
  const before = rows.find((r) => r.is_mini_pallet) ;
  const target = rows.find((r) => r.pallet_id === palletId);
  if (!target) return;
  const cleanNote = mini ? note?.trim() || null : null;
  const after = mini ? { ...target, is_mini_pallet: 1, device_note: cleanNote } : undefined;
  const from = text(before);
  const to = text(after);
  if (from === to) return;
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE dispatch_pallet_mapping SET is_mini_pallet = NULL, device_note = NULL, sync_status = 'PENDING_SYNC'
       WHERE dispatch_id = ? AND removed_at IS NULL AND is_mini_pallet IS NOT NULL`,
      [dispatchId]
    );
    if (mini) {
      await db.runAsync(
        `UPDATE dispatch_pallet_mapping SET is_mini_pallet = 1, device_note = ?, sync_status = 'PENDING_SYNC'
         WHERE dispatch_id = ? AND pallet_id = ? AND removed_at IS NULL`,
        [cleanNote, dispatchId, palletId]
      );
    }
    await logChange(db, 'container_dispatches', dispatchId, 'mini_pallet', from, to, now);
  });
}

/** Thrown when approving a container someone already approved (a stale page). */
export class ContainerAlreadyApprovedError extends Error {
  constructor() {
    super('This container is already approved.');
    this.name = 'ContainerAlreadyApprovedError';
  }
}

/**
 * Approves a sealed container: no pallet in or out after this. Its open
 * packing orders turn Loaded. All logged with the same time, which is how
 * undoApproval finds the orders this approval turned Loaded.
 */
export async function approveContainer(dispatchId: string, by: string, at: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    const c = await db.getFirstAsync<{ approved_at: string | null }>(
      'SELECT approved_at FROM container_dispatches WHERE dispatch_id = ?',
      [dispatchId]
    );
    if (!c) return;
    if (c.approved_at) throw new ContainerAlreadyApprovedError();
    const orders = await db.getAllAsync<{ packing_order_id: string }>(
      "SELECT packing_order_id FROM packing_orders WHERE dispatch_id = ? AND status = 'OPEN'",
      [dispatchId]
    );
    await db.runAsync(
      "UPDATE container_dispatches SET approved_by = ?, approved_at = ?, sync_status = 'PENDING_SYNC' WHERE dispatch_id = ?",
      [by, at, dispatchId]
    );
    await logChange(db, 'container_dispatches', dispatchId, 'approved_by', null, by, now);
    await logChange(db, 'container_dispatches', dispatchId, 'approved_at', null, at, now);
    for (const o of orders) {
      await db.runAsync("UPDATE packing_orders SET status = 'LOADED', sync_status = 'PENDING_SYNC' WHERE packing_order_id = ?", [
        o.packing_order_id,
      ]);
      await logChange(db, 'packing_orders', o.packing_order_id, 'status', 'OPEN', 'LOADED', now);
    }
  });
}

/**
 * Undoes a wrong approval: pallets can go in and out again. Only the orders
 * this approval turned Loaded go back to Open: their latest status change
 * is OPEN to LOADED, logged at the very moment of the approval's own log
 * row (not a later correction of the approval time).
 */
export async function undoApproval(dispatchId: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    const c = await db.getFirstAsync<{ approved_by: string | null; approved_at: string | null }>(
      'SELECT approved_by, approved_at FROM container_dispatches WHERE dispatch_id = ?',
      [dispatchId]
    );
    if (!c?.approved_at) return; // already undone (a second tap or a stale page)
    const approval = await db.getFirstAsync<{ at: string }>(
      `SELECT edited_at AS at FROM record_edits
       WHERE table_name = 'container_dispatches' AND record_id = ? AND column_name = 'approved_at'
         AND old_value IS NULL AND new_value IS NOT NULL
       ORDER BY edited_at DESC, rowid DESC LIMIT 1`,
      [dispatchId]
    );
    const orders = approval
      ? await db.getAllAsync<{ packing_order_id: string }>(
          `SELECT o.packing_order_id FROM packing_orders o
           JOIN record_edits e ON e.rowid = (
             SELECT x.rowid FROM record_edits x
             WHERE x.table_name = 'packing_orders' AND x.record_id = o.packing_order_id AND x.column_name = 'status'
             ORDER BY x.edited_at DESC, x.rowid DESC LIMIT 1)
           WHERE o.dispatch_id = ? AND o.status = 'LOADED'
             AND e.old_value = 'OPEN' AND e.new_value = 'LOADED' AND e.edited_at = ?`,
          [dispatchId, approval.at]
        )
      : [];
    await db.runAsync(
      "UPDATE container_dispatches SET approved_by = NULL, approved_at = NULL, sync_status = 'PENDING_SYNC' WHERE dispatch_id = ?",
      [dispatchId]
    );
    await logChange(db, 'container_dispatches', dispatchId, 'approved_by', c.approved_by, null, now);
    await logChange(db, 'container_dispatches', dispatchId, 'approved_at', c.approved_at, null, now);
    for (const o of orders) {
      await db.runAsync("UPDATE packing_orders SET status = 'OPEN', sync_status = 'PENDING_SYNC' WHERE packing_order_id = ?", [
        o.packing_order_id,
      ]);
      await logChange(db, 'packing_orders', o.packing_order_id, 'status', 'LOADED', 'OPEN', now);
    }
  });
}

export async function getContainer(dispatchId: string): Promise<ContainerRow | null> {
  const db = await getDb();
  return db.getFirstAsync<ContainerRow>(`${CONTAINER_SQL} WHERE cd.dispatch_id = ?`, [dispatchId]);
}
export async function getContainerPallets(dispatchId: string): Promise<PalletRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletRow>(`${PALLET_SQL} WHERE m.dispatch_id = ? ORDER BY m.pallet_position`, [dispatchId]);
}
/** Every packing line inside a container: the growers and lots it holds. */
export async function getContainerLines(dispatchId: string): Promise<PalletLineRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletLineRow>(
    `${PALLET_LINE_SQL} JOIN loaded_pallets m ON m.pallet_id = pl.pallet_id
     WHERE m.dispatch_id = ? ORDER BY m.pallet_position, pl.created_at`,
    [dispatchId]
  );
}
/** Load a pallet into a container. A pallet can only be in one container. */
/** Thrown when a pallet would go in or out of an approved container. */
export class ContainerApprovedError extends Error {
  constructor() {
    super('This container is approved. Undo the approval to change its pallets.');
    this.name = 'ContainerApprovedError';
  }
}
async function refuseIfApproved(db: SQLite.SQLiteDatabase, dispatchId: string): Promise<void> {
  const c = await db.getFirstAsync<{ approved_at: string | null }>(
    'SELECT approved_at FROM container_dispatches WHERE dispatch_id = ?',
    [dispatchId]
  );
  if (c?.approved_at) throw new ContainerApprovedError();
}

export async function addPalletToContainer(r: ContainerPalletRecord): Promise<void> {
  const db = await getDb();
  // Not only hidden buttons: a stale screen or another way in is refused too.
  await refuseIfApproved(db, r.dispatch_id);
  const existing = await db.getFirstAsync<{ dispatch_id: string }>(
    'SELECT dispatch_id FROM loaded_pallets WHERE pallet_id = ?',
    [r.pallet_id]
  );
  if (existing) throw new Error('This pallet is already loaded in a container.');
  // Loading a pallet back into a container it was taken out of reuses that row.
  await db.runAsync(
    `INSERT INTO dispatch_pallet_mapping (dispatch_id, pallet_id, pallet_position, sync_status, created_at, removed_at)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT(dispatch_id, pallet_id) DO UPDATE SET
       pallet_position = excluded.pallet_position, sync_status = excluded.sync_status,
       created_at = excluded.created_at, removed_at = NULL,
       is_mini_pallet = NULL, device_note = NULL`,
    [r.dispatch_id, r.pallet_id, r.pallet_position, r.sync_status, r.created_at]
  );
  await logContainerEvent(r.dispatch_id, r.pallet_id, 'LOADED', r.pallet_position, r.created_at);
}
// --- Correcting saved records (lib/editing.ts) ---------------------------

/** The current row of a record about to be edited. */
export async function getEditableRecord(schema: EditSchema, id: string): Promise<Record<string, unknown> | null> {
  const db = await getDb();
  return db.getFirstAsync<Record<string, unknown>>(
    `SELECT * FROM ${schema.table} WHERE ${schema.pk} = ?`,
    [id]
  );
}

/**
 * Save corrections: update the row (plus derived columns), mark it to sync
 * again, and log one history row per changed field. All or nothing.
 */
export async function applyRecordEdit(
  schema: EditSchema,
  id: string,
  changes: FieldChange[],
  note: string | null
): Promise<void> {
  if (changes.length === 0) return;
  const db = await getDb();
  const current = await getEditableRecord(schema, id);
  if (!current) throw new Error('Record not found.');
  const merged: Record<string, unknown> = { ...current };
  for (const c of changes) merged[c.col] = c.value;
  const set: Record<string, unknown> = {};
  for (const c of changes) set[c.col] = c.value;
  // Recalculated columns (e.g. net weight) are saved too, and logged when
  // they have a label, so the history shows every value that moved.
  const logged = [...changes];
  if (schema.derive) {
    const derived = schema.derive(merged);
    Object.assign(set, derived);
    for (const [col, labelKey] of Object.entries(schema.derivedLabels ?? {})) {
      const before = current[col] ?? null;
      const after = derived[col] ?? null;
      const num = (x: unknown) => (typeof x === 'number' ? String(Math.round(x * 100) / 100) : x === null ? null : String(x));
      const moved =
        typeof before === 'number' && typeof after === 'number' ? Math.abs(before - after) > 0.005 : String(before) !== String(after);
      if (labelKey && moved) logged.push({ col, value: after, oldText: num(before), newText: num(after) });
    }
  }
  const cols = Object.keys(set);
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE ${schema.table} SET ${cols.map((c) => `${c} = ?`).join(', ')}, sync_status = 'PENDING_SYNC'
       WHERE ${schema.pk} = ?`,
      [...cols.map((c) => set[c] as SQLite.SQLiteBindValue), id]
    );
    // A day's rejects total is the sum of its rounds: a corrected round moves it, logged.
    if (schema.table === 'day_reject_rounds') {
      await recomputeDayRejectTotal(db, String(current.day_reject_id), note, now);
    }
    // The same for a pallet: its total is the sum of its rows.
    if (schema.table === 'pallet_lines') {
      await db.runAsync(
        `UPDATE pallet_records SET total_boxes_packed = (SELECT SUM(boxes) FROM pallet_lines WHERE pallet_id = pallet_records.pallet_id), sync_status = 'PENDING_SYNC'
         WHERE pallet_id = ?`,
        [String(current.pallet_id)]
      );
    }
    for (const c of logged) {
      await db.runAsync(
        `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
         VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
        [schema.table, id, c.col, c.oldText, c.newText, note, now, currentActor()]
      );
    }
  });
}

/** Change history for the given records, newest first. */
export async function getEditsFor(records: Array<{ table: string; id: string }>): Promise<RecordEditRow[]> {
  if (records.length === 0) return [];
  const db = await getDb();
  const where = records.map(() => '(table_name = ? AND record_id = ?)').join(' OR ');
  return db.getAllAsync<RecordEditRow>(
    `SELECT * FROM record_edits WHERE ${where} ORDER BY edited_at DESC, column_name`,
    records.flatMap((r) => [r.table, r.id])
  );
}
export async function getPendingRecordEdits(): Promise<RecordEditRow[]> {
  const db = await getDb();
  return db.getAllAsync<RecordEditRow>("SELECT * FROM record_edits WHERE sync_status = 'PENDING_SYNC' ORDER BY edited_at");
}
export async function markRecordEditSynced(editId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE record_edits SET sync_status = 'SYNCED' WHERE edit_id = ?", [editId]);
}

/** Take a pallet back out of a container. The row is kept, marked removed. */
export async function removePalletFromContainer(dispatchId: string, palletId: string): Promise<void> {
  const db = await getDb();
  await refuseIfApproved(db, dispatchId);
  const row = await db.getFirstAsync<{ pallet_position: number | null }>(
    'SELECT pallet_position FROM loaded_pallets WHERE dispatch_id = ? AND pallet_id = ?',
    [dispatchId, palletId]
  );
  if (!row) return;
  const now = workNowIso();
  await db.runAsync(
    `UPDATE dispatch_pallet_mapping SET removed_at = ?, is_mini_pallet = NULL, device_note = NULL, sync_status = 'PENDING_SYNC'
     WHERE dispatch_id = ? AND pallet_id = ? AND removed_at IS NULL`,
    [now, dispatchId, palletId]
  );
  await logContainerEvent(dispatchId, palletId, 'REMOVED', row.pallet_position, now);
}

async function logContainerEvent(
  dispatchId: string,
  palletId: string,
  action: 'LOADED' | 'REMOVED',
  position: number | null,
  at: string
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO container_pallet_events (event_id, dispatch_id, pallet_id, action, position, event_at, sync_status, done_by)
     VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
    [dispatchId, palletId, action, position, at, currentActor()]
  );
}
const CONTAINER_EVENT_SQL = `
  SELECT e.*, cd.container_number, pr.pallet_number, pr.packed_timestamp
  FROM container_pallet_events e
  JOIN container_dispatches cd ON cd.dispatch_id = e.dispatch_id
  JOIN pallet_records pr ON pr.pallet_id = e.pallet_id
`;
/** Every load / take-out for one pallet, oldest first. */
export async function getPalletContainerHistory(palletId: string): Promise<ContainerEventRow[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerEventRow>(
    `${CONTAINER_EVENT_SQL} WHERE e.pallet_id = ? ORDER BY e.event_at, e.action`,
    [palletId]
  );
}
/** Every load / take-out for one container, oldest first. */
export async function getContainerHistory(dispatchId: string): Promise<ContainerEventRow[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerEventRow>(
    `${CONTAINER_EVENT_SQL} WHERE e.dispatch_id = ? ORDER BY e.event_at, e.action`,
    [dispatchId]
  );
}
export async function getPendingContainerEvents(): Promise<ContainerEventRow[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerEventRow>(
    "SELECT * FROM container_pallet_events WHERE sync_status = 'PENDING_SYNC' ORDER BY event_at"
  );
}
export async function markContainerEventSynced(eventId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE container_pallet_events SET sync_status = 'SYNCED' WHERE event_id = ?", [eventId]);
}
export async function getPendingContainerPallets(): Promise<ContainerPalletRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerPalletRecord>(
    "SELECT * FROM dispatch_pallet_mapping WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at"
  );
}
/** `sent`: the copy that was pushed; a row changed since (mini mark, taken out) stays waiting. */
export async function markContainerPalletSynced(
  dispatchId: string,
  palletId: string,
  sent: { is_mini_pallet: number | null; device_note: string | null; removed_at: string | null }
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE dispatch_pallet_mapping SET sync_status = 'SYNCED'
     WHERE dispatch_id = ? AND pallet_id = ? AND is_mini_pallet IS ? AND device_note IS ? AND removed_at IS ?`,
    [dispatchId, palletId, sent.is_mini_pallet, sent.device_note, sent.removed_at]
  );
}

// --- Trace (Phase 1). One search box that finds farmers, lots, pallets and
// containers. MH codes are matched with dashes and spaces ignored, because
// the paper card writes "MH06124743401" while other records use dashes.
export async function searchTrace(query: string): Promise<TraceSearchResults> {
  const db = await getDb();
  const q = query.trim();
  if (q === '') return { farmers: [], lots: [], pallets: [], containers: [] };
  const like = `%${q}%`;
  const compact = `%${q.replace(/[\s-]/g, '')}%`;
  const normMh = (col: string) => `REPLACE(REPLACE(${col}, '-', ''), ' ', '')`;
  const digitsOnly = /^\d+$/.test(q) ? q : '';

  const [farmers, lots, pallets, containers] = await Promise.all([
    db.getAllAsync<FarmerRecord>(
      `SELECT * FROM farmers_master
       WHERE full_name LIKE ? OR ${normMh('mh_code')} LIKE ? OR ggn_number LIKE ?
       ORDER BY full_name LIMIT 20`,
      [like, compact, like]
    ),
    db.getAllAsync<LotRow>(
      // A slip number matches the way sameSlipNumber does: 457 finds 0457.
      `${LOT_SQL} WHERE ${normMh("COALESCE(pi.l_code, '')")} LIKE ? OR pi.lot_number LIKE ?
         OR ${normMh("COALESCE(pi.mh_code, '')")} LIKE ? OR pi.ggn_code LIKE ?
         OR UPPER(REPLACE(COALESCE(pi.slip_number, ''), ' ', '')) = ?
         OR (? <> '' AND pi.slip_number <> '' AND pi.slip_number NOT GLOB '*[^0-9]*'
             AND CAST(pi.slip_number AS INTEGER) = CAST(? AS INTEGER))
       ORDER BY pi.received_timestamp DESC LIMIT 20`,
      [compact, like, compact, like, q.toUpperCase().replace(/\s+/g, ''), digitsOnly, digitsOnly]
    ),
    db.getAllAsync<PalletRow>(
      `${PALLET_SQL} WHERE pr.pallet_number = ? OR CAST(pr.pallet_number AS INTEGER) = CAST(? AS INTEGER)
       ORDER BY pr.packed_timestamp DESC LIMIT 20`,
      [q, q.replace(/\D/g, '') || '-1']
    ),
    db.getAllAsync<ContainerRow>(
      `${CONTAINER_SQL} WHERE cd.container_number LIKE ? OR cd.invoice_number LIKE ?
       ORDER BY cd.dispatch_timestamp DESC LIMIT 20`,
      [like, like]
    ),
  ]);
  return { farmers, lots, pallets, containers };
}

/** What Trace shows before anything is typed: the newest containers, pallets and lots. */
export async function getRecentTrace(): Promise<TraceSearchResults> {
  const db = await getDb();
  const [lots, pallets, containers] = await Promise.all([
    db.getAllAsync<LotRow>(`${LOT_SQL} ORDER BY pi.received_timestamp DESC LIMIT 5`),
    db.getAllAsync<PalletRow>(`${PALLET_SQL} ORDER BY pr.packed_timestamp DESC LIMIT 3`),
    db.getAllAsync<ContainerRow>(`${CONTAINER_SQL} ORDER BY cd.dispatch_timestamp DESC LIMIT 3`),
  ]);
  return { farmers: [], lots, pallets, containers };
}

/** Field surveys for one grower, newest first (trace view of a farmer). */
export async function getSurveysForFarmer(farmerId: string): Promise<FieldSurveyWithFarmer[]> {
  const db = await getDb();
  return db.getAllAsync<FieldSurveyWithFarmer>(
    `${SURVEY_CHAIN_SQL} WHERE farmer_id = ? ORDER BY created_at DESC`,
    [farmerId]
  );
}

/** The day fixed for the lab sample on the sample visit, if one was made. */
export async function getFixedSamplingDate(surveyId: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ d: string | null }>(
    'SELECT fixed_sampling_date AS d FROM pre_sampling_surveys WHERE field_survey_id = ? ORDER BY created_at DESC LIMIT 1',
    [surveyId]
  );
  return row?.d ?? null;
}

const LAB_SAMPLE_COLS = [
  'sample_id', 'survey_id', 'willing', 'planned_date', 'lab_name', 'instructions', 'instructions_note', 'sample_date', 'reg_4b', 'mh_code',
  'slip_no', 'seal_1', 'seal_2', 'seal_3', 'seal_4', 'gps_lat', 'gps_lng', 'spray_received', 'map_received', 'payment_received',
  'payment_method', 'payment_ref', 'payment_amount', 'notes', 'recorded_by', 'created_at',
] as const;

/** Every lab sample, or one farm's; newest first. */
export async function getLabSamples(surveyId?: string): Promise<LabSampleRecord[]> {
  const db = await getDb();
  return db.getAllAsync<LabSampleRecord>(
    `SELECT * FROM lab_samples ${surveyId ? 'WHERE survey_id = ?' : ''} ORDER BY created_at DESC`,
    surveyId ? [surveyId] : []
  );
}

/**
 * Adds a sample or saves over it (it is filled in over several days). Filling
 * an empty box is not a correction; changing a filled one goes in the history.
 */
export async function saveLabSample(
  r: Omit<LabSampleRecord, 'seal_photo_local_uri' | 'seal_photo_url'>,
  /** A new photo of the seals on this phone; null takes it away; left out: as it was. */
  sealPhoto?: string | null
): Promise<void> {
  await saveWithHistory('lab_samples', LAB_SAMPLE_COLS, r, (col) => col === 'willing' || col.endsWith('_received'));
  if (sealPhoto === undefined) return;
  // Not in the history: a photo is far too big for it.
  const db = await getDb();
  await db.runAsync("UPDATE lab_samples SET seal_photo_local_uri = ?, seal_photo_url = NULL, sync_status = 'PENDING_SYNC' WHERE sample_id = ?", [sealPhoto, r.sample_id]);
}

/** Adds a record, or changes it with every changed filled box in the history. cols[0] is its key. */
async function saveWithHistory<C extends string>(
  table: 'lab_samples' | 'gate_passes' | 'plot_ends' | 'lot_plans',
  cols: readonly C[],
  r: Record<C, string | number | null>,
  yesNo: (col: string) => boolean
): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    const before = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM ${table} WHERE ${cols[0]} = ?`, [r[cols[0]]]);
    const text = (v: unknown) => (v === null || v === undefined ? null : String(v));
    const shown = (col: string, v: unknown) => (v !== null && yesNo(col) ? (v ? 'Yes' : 'No') : text(v));
    if (before) {
      const now = new Date().toISOString();
      for (const col of cols) {
        if (col === 'recorded_by' || before[col] === null || text(before[col]) === text(r[col])) continue;
        await db.runAsync(
          `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
           VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, NULL, ?, 'PENDING_SYNC', ?)`,
          [table, r[cols[0]], col, shown(col, before[col]), shown(col, r[col]), now, currentActor()]
        );
      }
    }
    await db.runAsync(
      `INSERT INTO ${table} (${cols.join(', ')}, sync_status) VALUES (${cols.map(() => '?').join(', ')}, 'PENDING_SYNC')
       ON CONFLICT(${cols[0]}) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}, sync_status = 'PENDING_SYNC'`,
      cols.map((c) => r[c])
    );
  });
}

// --- Gate passes (lib/gatePass.ts) ---

const GATE_PASS_COLS = [
  'pass_id', 'pre_harvest_id', 'pass_no', 'pass_date', 'truck_no', 'driver_name', 'driver_phone', 'crates', 'lab_seal',
  'instructions', 'instructions_note', 'cancelled', 'recorded_by', 'created_at',
] as const;

const GATE_PASS_SQL = `
  SELECT gp.*, hl.harvest_id, hl.departure_time, hl.crates_harvested,
    pi.inward_lot_id, pi.l_code, pi.lot_number, pi.crate_count, pi.net_weight_kg, pi.received_timestamp
  FROM gate_passes gp
  LEFT JOIN harvest_logs hl ON hl.harvest_id = gp.pass_id
  LEFT JOIN packhouse_inward pi ON pi.harvest_id = hl.harvest_id`;

/** Every gate pass with where its truck has got to, newest first. */
export async function getGatePasses(): Promise<GatePassRow[]> {
  const db = await getDb();
  return db.getAllAsync<GatePassRow>(`${GATE_PASS_SQL} ORDER BY gp.pass_date DESC, gp.created_at DESC`);
}

/** The pass a harvest trip came from, if it had one. */
export async function getGatePass(id: string): Promise<GatePassRow | null> {
  const db = await getDb();
  return db.getFirstAsync<GatePassRow>(`${GATE_PASS_SQL} WHERE gp.pass_id = ?`, [id]);
}

export async function suggestNextPassNumber(): Promise<string> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ s: string | null }>('SELECT pass_no AS s FROM gate_passes');
  return nextSlipNumber(rows.map((x) => x.s));
}

export async function saveGatePass(r: GatePassRecord): Promise<void> {
  await saveWithHistory('gate_passes', GATE_PASS_COLS, r, (col) => col === 'cancelled');
}

export async function getPendingGatePasses(): Promise<GatePassRecord[]> {
  const db = await getDb();
  return db.getAllAsync<GatePassRecord>("SELECT * FROM gate_passes WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

/** Only if nothing was changed while it was being sent. */
export async function markGatePassSynced(r: GatePassRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE gate_passes SET sync_status = 'SYNCED' WHERE ${GATE_PASS_COLS.map((c) => `${c} IS ?`).join(' AND ')}`,
    GATE_PASS_COLS.map((c) => r[c])
  );
}

const PLOT_END_COLS = ['plot_end_id', 'survey_id', 'ended_date', 'note', 'reopened', 'recorded_by', 'created_at'] as const;

export async function getPlotEnds(): Promise<PlotEndRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PlotEndRecord>('SELECT * FROM plot_ends');
}

export async function savePlotEnd(r: PlotEndRecord): Promise<void> {
  await saveWithHistory('plot_ends', PLOT_END_COLS, r, (col) => col === 'reopened');
}

export async function getPendingPlotEnds(): Promise<PlotEndRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PlotEndRecord>("SELECT * FROM plot_ends WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markPlotEndSynced(r: PlotEndRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE plot_ends SET sync_status = 'SYNCED' WHERE ${PLOT_END_COLS.map((c) => `${c} IS ?`).join(' AND ')}`,
    PLOT_END_COLS.map((c) => r[c])
  );
}

const LOT_PLAN_COLS = ['plan_id', 'inward_lot_id', 'belts', 'packs', 'sticker', 'note', 'run_order', 'recorded_by', 'created_at'] as const;

/** The supervisor's decisions, by lot id. */
export async function getLotPlans(): Promise<Record<string, LotPlanRecord>> {
  const db = await getDb();
  const rows = await db.getAllAsync<LotPlanRecord>('SELECT * FROM lot_plans');
  return Object.fromEntries(rows.map((r) => [r.inward_lot_id, r]));
}

export async function getLotPlan(inwardLotId: string): Promise<LotPlanRecord | null> {
  const db = await getDb();
  return db.getFirstAsync<LotPlanRecord>('SELECT * FROM lot_plans WHERE inward_lot_id = ?', [inwardLotId]);
}

export async function saveLotPlan(r: LotPlanRecord): Promise<void> {
  await saveWithHistory('lot_plans', LOT_PLAN_COLS, r, () => false);
}

/**
 * The order the waiting lots go in: `ordered` first to last, every other lot
 * in `waiting` without a place. Not in the history: it changes all day.
 */
export async function saveRunOrder(ordered: string[], waiting: string[]): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const id of new Set([...ordered, ...waiting])) {
      const place = ordered.includes(id) ? ordered.indexOf(id) + 1 : null;
      const before = await db.getFirstAsync<{ run_order: number | null }>('SELECT run_order FROM lot_plans WHERE plan_id = ?', [id]);
      if ((before?.run_order ?? null) === place) continue;
      await db.runAsync(
        `INSERT INTO lot_plans (plan_id, inward_lot_id, run_order, recorded_by, sync_status, created_at) VALUES (?, ?, ?, ?, 'PENDING_SYNC', ?)
         ON CONFLICT(plan_id) DO UPDATE SET run_order = excluded.run_order, sync_status = 'PENDING_SYNC'`,
        [id, id, place, currentActor(), now]
      );
    }
  });
}

export async function getPendingLotPlans(): Promise<LotPlanRecord[]> {
  const db = await getDb();
  return db.getAllAsync<LotPlanRecord>("SELECT * FROM lot_plans WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markLotPlanSynced(r: LotPlanRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE lot_plans SET sync_status = 'SYNCED' WHERE ${LOT_PLAN_COLS.map((c) => `${c} IS ?`).join(' AND ')}`,
    LOT_PLAN_COLS.map((c) => r[c])
  );
}

export async function getLotRejects(inwardLotId: string): Promise<LotRejectRecord[]> {
  const db = await getDb();
  return db.getAllAsync<LotRejectRecord>('SELECT * FROM lot_rejects WHERE inward_lot_id = ? ORDER BY weighed_at, rowid', [inwardLotId]);
}

export async function addLotReject(r: LotRejectRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO lot_rejects (reject_id, inward_lot_id, kg, weighed_at, recorded_by, sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [r.reject_id, r.inward_lot_id, r.kg, r.weighed_at, r.recorded_by, r.sync_status, r.created_at]
  );
}

export async function getPendingLotRejects(): Promise<LotRejectRecord[]> {
  const db = await getDb();
  return db.getAllAsync<LotRejectRecord>("SELECT * FROM lot_rejects WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markLotRejectSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE lot_rejects SET sync_status = 'SYNCED' WHERE reject_id = ?", [id]);
}

export async function getHarvestPlans(): Promise<PreHarvestSurveyRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PreHarvestSurveyRecord>('SELECT * FROM pre_harvest_surveys');
  return rows.map((r) => ({ ...r, gate_pass_issued: Boolean(r.gate_pass_issued) }));
}

export async function getPendingLabSamples(): Promise<LabSampleRecord[]> {
  const db = await getDb();
  return db.getAllAsync<LabSampleRecord>("SELECT * FROM lab_samples WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

/** Only if nothing was changed while it was being sent. */
export async function markLabSampleSynced(r: LabSampleRecord, photoUrl: string | null): Promise<void> {
  const db = await getDb();
  // The photo is on the server now: kept there, not twice.
  await db.runAsync(
    `UPDATE lab_samples SET sync_status = 'SYNCED', seal_photo_url = ?, seal_photo_local_uri = CASE WHEN ? IS NULL THEN seal_photo_local_uri END
     WHERE seal_photo_local_uri IS ? AND ${LAB_SAMPLE_COLS.map((c) => `${c} IS ?`).join(' AND ')}`,
    [photoUrl, photoUrl, r.seal_photo_local_uri, ...LAB_SAMPLE_COLS.map((c) => r[c])]
  );
}
/** Forward trace: every packing line holding this grower's grapes. */
export async function getPalletLinesForFarmer(farmerId: string): Promise<PalletLineRow[]> {
  const db = await getDb();
  return db.getAllAsync<PalletLineRow>(
    `${PALLET_LINE_SQL} WHERE fm.farmer_id = ? ORDER BY pr.packed_timestamp DESC`,
    [farmerId]
  );
}
/** Containers that hold any of this grower's grapes. */
export async function getContainersForFarmer(farmerId: string): Promise<ContainerRow[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerRow>(
    `${CONTAINER_SQL} WHERE cd.dispatch_id IN (
       SELECT m.dispatch_id FROM loaded_pallets m
       JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
       JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
       JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
       JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
       JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
       JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
       JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
       WHERE fs.farmer_id = ?
     ) ORDER BY cd.dispatch_timestamp DESC`,
    [farmerId]
  );
}
/** Container(s) a single pallet was loaded into (at most one). */
export async function getContainersForPallet(palletId: string): Promise<ContainerRow[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerRow>(
    `${CONTAINER_SQL} WHERE cd.dispatch_id IN (SELECT dispatch_id FROM loaded_pallets WHERE pallet_id = ?)`,
    [palletId]
  );
}
export async function getPendingContainerDispatches(): Promise<ContainerDispatchRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ContainerDispatchRecord>("SELECT * FROM container_dispatches WHERE sync_status = 'PENDING_SYNC' ORDER BY dispatch_timestamp");
}
/** `sent`: as pushed; approving, undoing or correcting the approver during the push keeps the row waiting. */
export async function markContainerDispatchSynced(
  id: string,
  sent: { approved_at: string | null; approved_by: string | null }
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE container_dispatches SET sync_status = 'SYNCED' WHERE dispatch_id = ? AND approved_at IS ? AND approved_by IS ?",
    [id, sent.approved_at, sent.approved_by]
  );
}

// ---------------------------------------------------------------------------
// Drafts (half-filled forms) and phone backup

export interface DraftRow {
  draft_key: string;
  title_key: string;
  detail: string;
  open_json: string;
  data: string;
  updated_at: string;
}

export async function getDraft(key: string): Promise<DraftRow | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<DraftRow>('SELECT * FROM form_drafts WHERE draft_key = ?', [myDraftKey(key)]);
  return row ? { ...row, draft_key: key } : null;
}

export async function getDrafts(): Promise<DraftRow[]> {
  const db = await getDb();
  const prefix = myDraftKey('');
  const rows = await db.getAllAsync<DraftRow>(
    'SELECT * FROM form_drafts WHERE substr(draft_key, 1, ?) = ? ORDER BY updated_at',
    [prefix.length, prefix]
  );
  return rows.map((r) => ({ ...r, draft_key: r.draft_key.slice(prefix.length) }));
}

export async function saveDraft(row: Omit<DraftRow, 'updated_at'>): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO form_drafts (draft_key, title_key, detail, open_json, data, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(draft_key) DO UPDATE SET title_key = excluded.title_key, detail = excluded.detail,
       open_json = excluded.open_json, data = excluded.data, updated_at = excluded.updated_at`,
    [myDraftKey(row.draft_key), row.title_key, row.detail, row.open_json, row.data, new Date().toISOString()]
  );
}

export async function deleteDraft(key: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM form_drafts WHERE draft_key = ?', [myDraftKey(key)]);
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM app_meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

/** Every table on this phone, every row: the backup file's contents. */
export async function dumpAllTables(): Promise<{ tables: Record<string, unknown[]>; recordCount: number }> {
  const db = await getDb();
  const names = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  const tables: Record<string, unknown[]> = {};
  let recordCount = 0;
  for (const { name } of names) {
    // Passwords and login state are left out (lib/backupFilter.ts).
    tables[name] = forBackup(name, await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM "${name}"`));
    if (name !== 'form_drafts' && name !== 'app_meta' && name !== 'farmers_master') recordCount += tables[name].length;
  }
  return { tables, recordCount };
}

/** Saved work on this phone (not counting the farmer list): is there anything to lose? */
export async function countSavedRecords(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM field_surveys) + (SELECT COUNT(*) FROM packhouse_inward)
       + (SELECT COUNT(*) FROM pallet_records) + (SELECT COUNT(*) FROM container_dispatches) as n`
  );
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Recent values: shown as one-tap buttons under a box (TextInputField `recent`).
// Names are never filled in by themselves; the person taps their own name.

export type RecentSource =
  | 'people'
  | 'teamLeader'
  | 'vehicle'
  | 'tare'
  | 'conveyor'
  | 'packageType'
  | 'destination'
  | 'boxType'
  | 'labName'
  | 'spacing'
  | 'driver'
  | 'orderBuyer'
  | 'rejectBuyer'
  | 'inspector'
  | 'village'
  | 'taluka'
  | 'district'
  | 'variety'
  | 'boxLabel'
  | 'size'
  | 'materialSupplier'
  | 'consignee'
  | 'pol'
  | 'pod'
  | 'shippingLine'
  | 'containerType';

// value expression + time column per table. Fixed list: never built from input.
const RECENT_SQL: Record<RecentSource, string> = {
  consignee: 'SELECT consignee AS v, dispatch_timestamp AS at FROM container_dispatches',
  pol: 'SELECT pol AS v, dispatch_timestamp AS at FROM container_dispatches',
  pod: 'SELECT pod AS v, dispatch_timestamp AS at FROM container_dispatches',
  shippingLine: 'SELECT shipping_line AS v, dispatch_timestamp AS at FROM container_dispatches',
  containerType: 'SELECT container_type AS v, dispatch_timestamp AS at FROM container_dispatches',
  materialSupplier: 'SELECT supplier AS v, created_at AS at FROM material_moves',
  // Everyone who has used this phone, whatever form they filled.
  people: `
    SELECT surveyor_user_id AS v, created_at AS at FROM field_surveys
    UNION ALL SELECT reviewed_by, reviewed_at FROM field_surveys
    UNION ALL SELECT recorded_by, created_at FROM farm_visits WHERE kind = 'VISIT'
    UNION ALL SELECT recorded_by, created_at FROM lab_samples
    UNION ALL SELECT recorded_by, created_at FROM gate_passes
    UNION ALL SELECT recorded_by, created_at FROM plot_ends
    UNION ALL SELECT recorded_by, created_at FROM lot_plans
    UNION ALL SELECT recorded_by, created_at FROM lot_rejects
    UNION ALL SELECT surveyor_user_id, created_at FROM pre_sampling_surveys
    UNION ALL SELECT representative_name, created_at FROM sampling_purchases
    UNION ALL SELECT responsible_person, created_at FROM pre_harvest_surveys
    UNION ALL SELECT signed_by, packed_timestamp FROM pallet_records
    UNION ALL SELECT supervisor_name, dispatch_timestamp FROM container_dispatches
    UNION ALL SELECT approved_by, approved_at FROM container_dispatches`,
  // Harvest crew leaders are not app users: their own list.
  teamLeader: 'SELECT team_leader_name AS v, created_at AS at FROM harvest_logs',
  vehicle: `
    SELECT vehicle_number AS v, received_timestamp AS at FROM packhouse_inward
    UNION ALL SELECT truck_no, created_at FROM gate_passes`,
  driver: 'SELECT driver_name AS v, created_at AS at FROM gate_passes',
  tare: "SELECT printf('%.2f', tare_weight_kg) AS v, received_timestamp AS at FROM packhouse_inward",
  conveyor: 'SELECT conveyor_belt AS v, created_at AS at FROM packhouse_qc',
  packageType: 'SELECT package_type AS v, packed_timestamp AS at FROM pallet_records',
  destination: `
    SELECT destination_market AS v, dispatch_timestamp AS at FROM container_dispatches
    UNION ALL SELECT country, created_at FROM packing_orders`,
  boxType: 'SELECT box_type AS v, dispatch_timestamp AS at FROM container_dispatches',
  labName: 'SELECT lab_name AS v, created_at AS at FROM field_surveys UNION ALL SELECT lab_name, created_at FROM lab_samples',
  spacing: 'SELECT plant_spacing AS v, created_at AS at FROM field_surveys',
  // Importers on orders and local buyers of rejects are different people.
  orderBuyer: 'SELECT buyer AS v, created_at AS at FROM packing_orders',
  rejectBuyer: 'SELECT buyer_name AS v, created_at AS at FROM day_rejects',
  inspector: 'SELECT inspected_by AS v, created_at AS at FROM importer_qc',
  // Farmers have no saved time: newest added (rowid) first.
  village: 'SELECT village AS v, rowid AS at FROM farmers_master',
  taluka: 'SELECT taluka AS v, rowid AS at FROM farmers_master',
  district: 'SELECT district AS v, rowid AS at FROM farmers_master',
  variety: 'SELECT grape_variety AS v, rowid AS at FROM farmers_master',
  boxLabel: 'SELECT box_label AS v, created_at AS at FROM packing_orders',
  size: `SELECT size_code AS v, created_at AS at FROM pallet_lines
    UNION ALL SELECT size_code, created_at FROM packing_orders`,
};

/** The last few different values typed in this kind of box, newest first. */
export async function getRecentValues(source: RecentSource, limit = 60): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ v: string }>(
    `SELECT TRIM(v) AS v, MAX(at) AS at FROM (${RECENT_SQL[source]})
     WHERE TRIM(COALESCE(v, '')) <> ''
     GROUP BY LOWER(TRIM(v)) ORDER BY at DESC LIMIT ?`,
    [limit]
  );
  return rows.map((r) => r.v);
}

// ---------------------------------------------------------------------------
// Save checks (lib/checks.ts): past values on this phone and things already
// in use. Fixed queries only.

export type NumberSource =
  | 'gross'
  | 'crates'
  | 'tare'
  | 'lineBoxes'
  | 'harvestCrates'
  | 'preCoolTemp'
  | 'coldTemp'
  | 'reeferTemp'
  | 'rejectKg';

const NUMBER_SQL: Record<NumberSource, string> = {
  gross: 'SELECT gross_weight_kg AS n FROM packhouse_inward ORDER BY received_timestamp DESC',
  crates: 'SELECT crate_count AS n FROM packhouse_inward ORDER BY received_timestamp DESC',
  tare: 'SELECT tare_weight_kg AS n FROM packhouse_inward ORDER BY received_timestamp DESC',
  lineBoxes: 'SELECT boxes AS n FROM pallet_lines ORDER BY created_at DESC',
  harvestCrates: 'SELECT crates_harvested AS n FROM harvest_logs WHERE crates_harvested IS NOT NULL ORDER BY created_at DESC',
  // Since stage 4 the reading is taken at Finish (exit_temp_celsius); older rows have it at entry.
  preCoolTemp:
    "SELECT COALESCE(exit_temp_celsius, temp_celsius) AS n FROM cold_chain_logs WHERE stage = 'PRE_COOLING' AND COALESCE(exit_temp_celsius, temp_celsius) IS NOT NULL ORDER BY created_at DESC",
  coldTemp: "SELECT temp_celsius AS n FROM cold_chain_logs WHERE stage = 'COLD_STORAGE' AND temp_celsius IS NOT NULL ORDER BY created_at DESC",
  reeferTemp: 'SELECT reefer_set_temp_celsius AS n FROM container_dispatches WHERE reefer_set_temp_celsius IS NOT NULL ORDER BY dispatch_timestamp DESC',
  rejectKg: 'SELECT total_kg AS n FROM day_rejects ORDER BY created_at DESC',
};

/** The last values saved in this kind of box (newest first). */
export async function getRecentNumbers(source: NumberSource, limit = 20): Promise<number[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ n: number | null }>(`SELECT n FROM (${NUMBER_SQL[source]} LIMIT ?)`, [limit]);
  return rows.map((r) => r.n).filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
}

/** Crates the harvest trip recorded (null if not written down). */
export async function getHarvestCrates(harvestId: string): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number | null }>('SELECT crates_harvested AS n FROM harvest_logs WHERE harvest_id = ?', [harvestId]);
  return row?.n ?? null;
}

/** When the truck of this harvest trip left the farm. */
export async function getHarvestDeparture(harvestId: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ t: string | null }>('SELECT departure_time AS t FROM harvest_logs WHERE harvest_id = ?', [harvestId]);
  return row?.t ?? null;
}
/** Is this lot code (L-code) already on another lot? */
export async function lotCodeInUse(code: string, exceptLotId?: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM packhouse_inward
     WHERE UPPER(REPLACE(COALESCE(l_code, lot_number, ''), ' ', '')) = UPPER(REPLACE(?, ' ', ''))
       AND inward_lot_id <> ?`,
    [code.trim(), exceptLotId ?? '']
  );
  return (row?.n ?? 0) > 0;
}

/** A pallet with this number still waiting in the packhouse (not in a container). */
export async function palletNumberWaiting(num: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM pallet_records pr
     WHERE NOT EXISTS (SELECT 1 FROM loaded_pallets m WHERE m.pallet_id = pr.pallet_id)
       AND (pr.pallet_number = ? OR CAST(pr.pallet_number AS INTEGER) = CAST(? AS INTEGER))`,
    [num.trim(), num.replace(/\D/g, '') || '-1']
  );
  return (row?.n ?? 0) > 0;
}

/** The loading date of an earlier container with this number, if any. */
export async function containerNumberUsed(num: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ d: string | null }>(
    'SELECT COALESCE(loading_date, dispatch_timestamp) AS d FROM container_dispatches WHERE container_number = ? ORDER BY dispatch_timestamp DESC LIMIT 1',
    [num]
  );
  return row ? row.d ?? '' : null;
}

/** Net weight of a lot, for the quality check's thrown-out kg. */
export async function getLotNetWeight(lotId: string): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number | null }>('SELECT net_weight_kg AS n FROM packhouse_inward WHERE inward_lot_id = ?', [lotId]);
  return row?.n ?? null;
}

/** The lots on a pallet with what loading needs to know about them. */
export async function getPalletLotChecks(palletId: string): Promise<
  Array<{ code: string; pcra_status: string | null; sampling_status: string | null; ggn: string | null }>
> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT DISTINCT COALESCE(pi.l_code, pi.lot_number, '?') as code, fs.pcra_status, fs.sampling_status,
       COALESCE(pi.ggn_code, fm.ggn_number) as ggn
     FROM pallet_lines pl
     JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
     LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
     LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
     LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
     LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
     LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
     LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
     WHERE pl.pallet_id = ?`,
    [palletId]
  );
}

// ---- Exports and reports ------------------------------------------------------

/** An owner setting saved on this phone (JSON), or the fallback. */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key]);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}
export async function setSetting(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, JSON.stringify(value)]
  );
}

/**
 * One row per packing line (a pallet and one lot) for pallets packed from
 * `from` to `to` (YYYY-MM-DD, inclusive), or every pallet when both are null.
 * Readings (pre-cooling, cold room) belong to the pallet and repeat per lot.
 */
export async function getRegisterRows(from: string | null, to: string | null): Promise<RegisterDbRow[]> {
  const db = await getDb();
  const where = from && to ? 'WHERE date(pr.packed_timestamp, \'localtime\') BETWEEN ? AND ?' : '';
  return db.getAllAsync<RegisterDbRow>(
    `SELECT pr.pallet_id, pr.pallet_number, pr.packed_timestamp, pr.antiroom_notes, pr.grade_category,
       pl.size_code, pl.boxes, pi.l_code, pi.lot_number, pi.ggn_code AS lot_ggn, pi.mh_code AS lot_mh,
       fm.full_name AS farmer_name, fm.mh_code AS farmer_mh, fm.ggn_number AS farmer_ggn, fm.grape_variety,
       fs.lab_sample_id,
       o.buyer, o.country AS order_country, o.box_kg, o.box_label, o.pack_style,
       m.pallet_position, c.container_number, c.destination_market, c.invoice_number, c.loading_date, c.approved_at,
       pc.temp_celsius AS pc_temp, pc.exit_temp_celsius AS pc_exit_temp, pc.entry_time AS pc_in, pc.exit_time AS pc_out,
       pc.moisture_level AS pc_moisture,
       cs.temp_celsius AS cs_temp, cs.entry_time AS cs_in, cs.moisture_level AS cs_moisture
     FROM pallet_lines pl
     JOIN pallet_records pr ON pr.pallet_id = pl.pallet_id
     LEFT JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
     LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
     LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
     LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
     LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
     LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
     LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
     LEFT JOIN packing_orders o ON o.packing_order_id = pr.packing_order_id
     LEFT JOIN loaded_pallets m ON m.pallet_id = pr.pallet_id
     LEFT JOIN container_dispatches c ON c.dispatch_id = m.dispatch_id
     LEFT JOIN cold_chain_logs pc ON pc.cold_chain_id = (
       SELECT x.cold_chain_id FROM cold_chain_logs x WHERE x.pallet_id = pr.pallet_id AND x.stage = 'PRE_COOLING'
       ORDER BY COALESCE(x.exit_time, x.entry_time, x.created_at) DESC LIMIT 1)
     LEFT JOIN cold_chain_logs cs ON cs.cold_chain_id = (
       SELECT x.cold_chain_id FROM cold_chain_logs x WHERE x.pallet_id = pr.pallet_id AND x.stage = 'COLD_STORAGE'
       ORDER BY COALESCE(x.entry_time, x.created_at) DESC LIMIT 1)
     ${where}
     ORDER BY pr.packed_timestamp, pr.pallet_number, pl.created_at`,
    from && to ? [from, to] : []
  );
}

/**
 * Farms bought and the grapes received from each, for the cost sheet: one
 * row per purchase with kg received from `from` to `to` (all when null).
 */
export async function getFarmerPurchases(from: string | null, to: string | null): Promise<FarmerPurchaseRow[]> {
  const db = await getDb();
  const range = from && to ? "AND date(pi.received_timestamp, 'localtime') BETWEEN ? AND ?" : '';
  return db.getAllAsync<FarmerPurchaseRow>(
    `SELECT MIN(date(pi.received_timestamp, 'localtime')) AS date, COALESCE(fm.full_name, '') AS farmer,
       SUM(pi.net_weight_kg) AS kg, sp.rate_per_kg AS rate
     FROM packhouse_inward pi
     JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
     JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
     JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
     JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
     JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
     LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
     WHERE 1 = 1 ${range}
     GROUP BY sp.sampling_purchase_id
     ORDER BY date, farmer`,
    from && to ? [from, to] : []
  );
}

/** Every weight slip with its farmer and rate, newest first ("Check farmers and slips"). */
export async function getSlipCheckRows(): Promise<SlipDbRow[]> {
  const db = await getDb();
  const slips = await db.getAllAsync<Omit<SlipDbRow, 'rounds'>>(
    `SELECT pi.inward_lot_id, pi.received_timestamp, pi.slip_number, COALESCE(pi.l_code, pi.lot_number) AS lot, pi.vehicle_number,
       pi.crate_count, pi.gross_weight_kg, pi.tare_weight_kg, pi.deduction_pct, pi.net_weight_kg,
       pi.ggn_code AS slip_ggn, pi.mh_code AS slip_mh, hl.crates_harvested, sp.sampling_purchase_id, sp.rate_per_kg, fs.farmer_id, fs.survey_id, fs.plot_name
     FROM packhouse_inward pi
     LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
     LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
     LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
     LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
     LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
     ORDER BY pi.received_timestamp DESC`
  );
  const rounds = await db.getAllAsync<{ inward_lot_id: string; crates: number; kg: number }>(
    'SELECT inward_lot_id, crates, gross_kg AS kg FROM weigh_rounds WHERE removed_at IS NULL ORDER BY round_no'
  );
  const of = new Map<string, SlipDbRow['rounds']>();
  for (const r of rounds) of.set(r.inward_lot_id, [...(of.get(r.inward_lot_id) ?? []), { crates: r.crates, kg: r.kg }]);
  return slips.map((s) => ({ ...s, rounds: of.get(s.inward_lot_id) ?? [] }));
}

/** Each lot in a container, with where and when it came from (claim pack). */
export async function getClaimLots(dispatchId: string): Promise<ClaimLot[]> {
  const db = await getDb();
  return db.getAllAsync<ClaimLot>(
    `SELECT pi.inward_lot_id, COALESCE(pi.l_code, pi.lot_number) AS lot, pi.received_timestamp, pi.pulp_temp_celsius AS gate_pulp,
       pi.sample_brix, pi.net_weight_kg, hl.departure_time AS harvest_time,
       fm.full_name AS farmer, COALESCE(pi.mh_code, fm.mh_code) AS mh_code, COALESCE(pi.ggn_code, fm.ggn_number) AS ggn,
       fm.grape_variety AS variety, fs.lab_sample_id, fs.pcra_status, fs.sampling_status,
       SUM(pl.boxes) AS boxes,
       (SELECT q.berries_rejected_kg FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id ORDER BY q.created_at DESC LIMIT 1) AS qc_berries_kg,
       (SELECT q.bunch_rejected_kg FROM packhouse_qc q WHERE q.inward_lot_id = pi.inward_lot_id ORDER BY q.created_at DESC LIMIT 1) AS qc_bunch_kg,
       (SELECT r.level FROM rejection_marks r WHERE r.inward_lot_id = pi.inward_lot_id ORDER BY r.at DESC LIMIT 1) AS rejection_level
     FROM loaded_pallets m
     JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
     JOIN packhouse_inward pi ON pi.inward_lot_id = pl.inward_lot_id
     LEFT JOIN harvest_logs hl ON hl.harvest_id = pi.harvest_id
     LEFT JOIN pre_harvest_surveys ph ON ph.pre_harvest_id = hl.pre_harvest_id
     LEFT JOIN sampling_purchases sp ON sp.sampling_purchase_id = ph.sampling_purchase_id
     LEFT JOIN pre_sampling_surveys ps ON ps.pre_sampling_id = sp.pre_sampling_id
     LEFT JOIN field_surveys fs ON fs.survey_id = ps.field_survey_id
     LEFT JOIN farmers_master fm ON fm.farmer_id = fs.farmer_id
     WHERE m.dispatch_id = ?
     GROUP BY pi.inward_lot_id
     ORDER BY pi.received_timestamp`,
    [dispatchId]
  );
}

/** Every cold chain reading of the pallets in a container. */
export async function getClaimColdChain(dispatchId: string): Promise<ColdChainLogRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ColdChainLogRecord>(
    `SELECT x.* FROM cold_chain_logs x JOIN loaded_pallets m ON m.pallet_id = x.pallet_id
     WHERE m.dispatch_id = ? ORDER BY COALESCE(x.entry_time, x.created_at)`,
    [dispatchId]
  );
}

/** Buyers and packs of the pallets in a container (claim pack). */
export async function getClaimOrders(dispatchId: string): Promise<{ buyers: string[]; packs: string[] }> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ buyer: string; box_kg: number | null; box_label: string | null; pack_style: string | null }>(
    `SELECT DISTINCT po.buyer, po.box_kg, po.box_label, po.pack_style
     FROM loaded_pallets m JOIN pallet_records pr ON pr.pallet_id = m.pallet_id
     JOIN packing_orders po ON po.packing_order_id = pr.packing_order_id
     WHERE m.dispatch_id = ?`,
    [dispatchId]
  );
  const packOf = (r: (typeof rows)[number]) =>
    [r.box_kg ? `${r.box_kg} kg` : '', r.box_label ?? '', r.pack_style ?? ''].filter(Boolean).join(' ');
  return {
    buyers: [...new Set(rows.map((r) => r.buyer).filter(Boolean))],
    packs: [...new Set(rows.map(packOf).filter(Boolean))],
  };
}

// ---------------------------------------------------------------------------
// Importer QC reports (typed in from the importer's PDF).
// ---------------------------------------------------------------------------

const QC_FIELDS = [
  'dispatch_id', 'lot_ids', 'report_ref', 'inspected_on', 'inspected_by', 'cartons', 'score_low', 'score_high',
  'storage', 'issues', 'brix_avg', 'berry_mm_avg', 'carton_kg_avg', 'pulp_c', 'firm_pct',
  'berry_drop', 'cracking', 'shrivel', 'decay', 'remarks',
] as const;

export async function addImporterQc(r: Omit<ImporterQcRecord, 'importer_qc_id' | 'sync_status' | 'created_at'>): Promise<string> {
  const db = await getDb();
  const id = newSurveyId();
  await db.runAsync(
    `INSERT INTO importer_qc (importer_qc_id, ${QC_FIELDS.join(', ')}, sync_status, created_at)
     VALUES (?, ${QC_FIELDS.map(() => '?').join(', ')}, 'PENDING_SYNC', ?)`,
    [id, ...QC_FIELDS.map((f) => r[f] ?? null), new Date().toISOString()]
  );
  return id;
}

export async function getImporterQc(dispatchId: string | null): Promise<ImporterQcRecord[]> {
  const db = await getDb();
  return dispatchId
    ? db.getAllAsync<ImporterQcRecord>('SELECT * FROM importer_qc WHERE dispatch_id = ? ORDER BY inspected_on, created_at', [dispatchId])
    : db.getAllAsync<ImporterQcRecord>('SELECT * FROM importer_qc ORDER BY inspected_on, created_at');
}

export async function getPendingImporterQc(): Promise<ImporterQcRecord[]> {
  const db = await getDb();
  return db.getAllAsync<ImporterQcRecord>("SELECT * FROM importer_qc WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markImporterQcSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE importer_qc SET sync_status = 'SYNCED' WHERE importer_qc_id = ?", [id]);
}

/** The nominal box weight of each lot's packing in a container, by lot id. */
export async function getLotBoxKg(dispatchId: string): Promise<Record<string, number>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ lot: string; kg: number | null }>(
    `SELECT pl.inward_lot_id AS lot, MAX(po.box_kg) AS kg
     FROM loaded_pallets m JOIN pallet_lines pl ON pl.pallet_id = m.pallet_id
     JOIN pallet_records pr ON pr.pallet_id = m.pallet_id
     JOIN packing_orders po ON po.packing_order_id = pr.packing_order_id
     WHERE m.dispatch_id = ? GROUP BY pl.inward_lot_id`,
    [dispatchId]
  );
  const out: Record<string, number> = {};
  for (const r of rows) if (r.kg) out[r.lot] = r.kg;
  return out;
}

// ---------------------------------------------------------------------------
// People and logins (lib/access.ts has the rules, lib/auth.ts the hashing).
// ---------------------------------------------------------------------------

export interface PersonRow extends Person {
  password_hash: string;
  salt: string;
  created_at: string;
  updated_at: string;
}

const PERSON_COLS = 'person_id, full_name, username, duties, is_owner, is_admin, active';

export async function countPeople(): Promise<number> {
  const db = await getDb();
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM people'))?.n ?? 0;
}

export async function getPersonForLogin(username: string): Promise<PersonRow | null> {
  const db = await getDb();
  return db.getFirstAsync<PersonRow>('SELECT * FROM people WHERE username = ?', [normUsername(username)]);
}

export async function getPerson(id: string): Promise<Person | null> {
  const db = await getDb();
  return db.getFirstAsync<Person>(`SELECT ${PERSON_COLS} FROM people WHERE person_id = ?`, [id]);
}

export async function listPeople(): Promise<Person[]> {
  const db = await getDb();
  return db.getAllAsync<Person>(`SELECT ${PERSON_COLS} FROM people ORDER BY is_owner DESC, is_admin DESC, active DESC, full_name COLLATE NOCASE`);
}

export async function usernameTaken(username: string, exceptId?: string): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ person_id: string }>('SELECT person_id FROM people WHERE username = ?', [normUsername(username)]);
  return !!row && row.person_id !== exceptId;
}

export async function addPerson(
  p: { full_name: string; username: string; duties: string; is_owner?: boolean; password_hash: string; salt: string; person_id?: string },
  byName: string
): Promise<string> {
  const db = await getDb();
  // The server's ID when the person was made there first (sync on).
  const id = p.person_id ?? newSurveyId();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO people (person_id, full_name, username, password_hash, salt, duties, is_owner, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [id, p.full_name.trim(), normUsername(p.username), p.password_hash, p.salt, p.duties, p.is_owner ? 1 : 0, now, now]
  );
  await logPersonChange(db, id, 'added', null, p.full_name.trim(), byName, now);
  return id;
}

async function logPersonChange(db: SQLite.SQLiteDatabase, id: string, col: string, from: string | null, to: string | null, byName: string, at: string) {
  await db.runAsync(
    `INSERT INTO record_edits (edit_id, table_name, record_id, column_name, old_value, new_value, note, edited_at, sync_status, edited_by)
     VALUES (lower(hex(randomblob(16))), 'people', ?, ?, ?, ?, ?, ?, 'LOCAL_ONLY', ?)`,
    [id, col, from, to, `By ${byName}`, at, currentActor()]
  );
}

/** Change a person's name, username, duties or blocked state; each change is logged. */
export async function updatePerson(
  id: string,
  changes: Partial<Pick<Person, 'full_name' | 'username' | 'duties' | 'active' | 'is_admin'>>,
  byName: string
): Promise<void> {
  const db = await getDb();
  const current = await getPerson(id);
  if (!current) throw new Error('Person not found.');
  const now = new Date().toISOString();
  const next = { ...changes, ...(changes.username !== undefined ? { username: normUsername(changes.username) } : {}) };
  await db.withTransactionAsync(async () => {
    for (const [col, value] of Object.entries(next)) {
      const before = (current as unknown as Record<string, unknown>)[col];
      if (value === undefined || String(before) === String(value)) continue;
      await db.runAsync(`UPDATE people SET ${col} = ?, updated_at = ? WHERE person_id = ?`, [value as string | number, now, id]);
      await logPersonChange(db, id, col, before === null ? null : String(before), String(value), byName, now);
    }
  });
}

export async function setPersonPassword(id: string, password_hash: string, salt: string, byName: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync('UPDATE people SET password_hash = ?, salt = ?, updated_at = ? WHERE person_id = ?', [password_hash, salt, now, id]);
  // The password itself never goes into the history.
  await logPersonChange(db, id, 'password', null, 'changed', byName, now);
}

export async function getPersonHistory(id: string): Promise<RecordEditRow[]> {
  return getEditsFor([{ table: 'people', id }]);
}

// ---------------------------------------------------------------------------
// Restore from a backup (lib/restore.ts decides what; this only adds).

/** Every table on this phone with its columns. */
/**
 * One-time repair (22 Dec 2026): times fetched from the server had lost their
 * "Z", so they showed 5:30 early in India. They are UTC; the Z goes back on.
 * The phone's own times always have it, so they are not touched.
 */
async function fixTimesWithoutZone(db: SQLite.SQLiteDatabase): Promise<void> {
  if (await db.getFirstAsync("SELECT 1 FROM app_settings WHERE key = 'timesFixed' AND value = '1'")) return;
  const names = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  const tables: Array<{ name: string; columns: string[] }> = [];
  for (const { name } of names)
    tables.push({ name, columns: (await db.getAllAsync<{ name: string }>(`PRAGMA table_info("${name}")`)).map((c) => c.name) });
  await db.withTransactionAsync(async () => {
    for (const sql of timeRepair(tables)) await db.execAsync(sql);
  });
}

export async function getTableColumns(): Promise<Record<string, string[]>> {
  const db = await getDb();
  const names = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  const out: Record<string, string[]> = {};
  for (const { name } of names) {
    out[name] = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info("${name}")`)).map((c) => c.name);
  }
  return out;
}

/**
 * Adds the planned rows in one go (all or nothing). A row whose ID (or lot
 * code, slip number) is already on the phone is skipped, never overwritten.
 */
export async function restoreRows(plan: RestoreTable[]): Promise<{ added: number; skipped: number }> {
  const db = await getDb();
  let added = 0;
  let skipped = 0;
  await db.withTransactionAsync(async () => {
    for (const t of plan) {
      const sql = `INSERT OR IGNORE INTO "${t.table}" (${t.columns.map((c) => `"${c}"`).join(', ')})
                   VALUES (${t.columns.map(() => '?').join(', ')})`;
      for (const row of t.rows) {
        const r = await db.runAsync(sql, row as SQLite.SQLiteBindValue[]);
        if (r.changes > 0) added += 1;
        else skipped += 1;
      }
    }
  });
  return { added, skipped };
}

/**
 * Writes records fetched from the server (lib/syncPull.ts), all in one go.
 * A record changed on this phone and not yet sent is kept as it is: this
 * phone's change goes up next and wins. A record the phone refuses (say, a
 * slip number already on another local lot) is skipped and reported.
 */
export async function applyPulled(tables: PullTable[], people: PulledPerson[]): Promise<{ written: number; kept: number; failed: string[] }> {
  const db = await getDb();
  let written = 0;
  let kept = 0;
  const failed: string[] = [];
  await db.withTransactionAsync(async () => {
    for (const t of tables) {
      const q = (c: string) => `"${c}"`;
      const where = t.key.map((k) => `${q(k)} = ?`).join(' AND ');
      const waiting = t.flagColumns.length
        ? `SELECT 1 FROM ${q(t.table)} WHERE ${where} AND (${t.flagColumns.map((f) => `${q(f)} = 'PENDING_SYNC'`).join(' OR ')})`
        : null;
      const update = t.columns.filter((c) => !t.key.includes(c));
      const sql = `INSERT INTO ${q(t.table)} (${t.columns.map(q).join(', ')}) VALUES (${t.columns.map(() => '?').join(', ')})
        ON CONFLICT(${t.key.map(q).join(', ')}) DO ${
        update.length
          ? // The newest records come more than once (supabase/fast-sync.sql): only a real change counts.
            `UPDATE SET ${update.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')} WHERE ${update.map((c) => `${q(t.table)}.${q(c)} IS NOT excluded.${q(c)}`).join(' OR ')}`
          : 'NOTHING'
      }`;
      const keyAt = t.key.map((k) => t.columns.indexOf(k));
      for (const row of t.rows) {
        const id = keyAt.map((i) => row[i] as SQLite.SQLiteBindValue);
        try {
          if (waiting && (await db.getFirstAsync(waiting, id))) {
            kept += 1;
            continue;
          }
          written += (await db.runAsync(sql, row as SQLite.SQLiteBindValue[])).changes;
        } catch (e) {
          failed.push(`${t.table}/${id.join('/')}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    const now = new Date().toISOString();
    for (const p of people) {
      try {
        // Passwords are never fetched: a person new to this phone logs in online once.
        const r = await db.runAsync(
          `INSERT INTO people (person_id, full_name, username, password_hash, salt, duties, is_owner, is_admin, active, created_at, updated_at)
           VALUES (?, ?, ?, '', '', ?, ?, ?, ?, ?, ?)
           ON CONFLICT(person_id) DO UPDATE SET full_name = excluded.full_name, username = excluded.username, duties = excluded.duties,
             is_owner = excluded.is_owner, is_admin = excluded.is_admin, active = excluded.active, updated_at = excluded.updated_at
           WHERE people.full_name IS NOT excluded.full_name OR people.username IS NOT excluded.username OR people.duties IS NOT excluded.duties
             OR people.is_owner IS NOT excluded.is_owner OR people.is_admin IS NOT excluded.is_admin OR people.active IS NOT excluded.active`,
          [p.person_id, p.full_name, p.username, p.duties, p.is_owner, p.is_admin, p.active, now, now]
        );
        written += r.changes;
      } catch (e) {
        failed.push(`people/${p.person_id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  });
  return { written, kept, failed };
}

/**
 * Removes records the main Admin deleted (deletion notices from the server, in
 * the server's order), their change history, and anything of this phone's own
 * still pointing at them (say a pallet line typed offline on a pallet since
 * deleted), all the way down the links. Runs even over unsent changes: the
 * Admin's delete wins.
 */
export async function applyDeletions(steps: DeleteStep[]): Promise<number> {
  if (steps.length === 0) return 0;
  const db = await getDb();
  const have = await getTableColumns();
  const q = (c: string) => `"${c}"`;
  let removed = 0;
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO delete_permit (held) VALUES (1)');
    // table → key values removed, to follow the links from.
    const gone = new Map<string, Set<string>>();
    const note = (table: string, value: string) => {
      if (!gone.has(table)) gone.set(table, new Set());
      gone.get(table)!.add(value);
    };
    const dropHistory = async (table: string, id: string) => {
      if (table !== 'record_edits' && have.record_edits) {
        await db.runAsync('DELETE FROM record_edits WHERE table_name = ? AND record_id = ?', [table, id]);
      }
    };
    for (const s of steps) {
      const cols = Object.keys(s.key);
      if (!have[s.table] || cols.some((c) => !have[s.table].includes(c))) continue;
      const r = await db.runAsync(
        `DELETE FROM ${q(s.table)} WHERE ${cols.map((c) => `${q(c)} = ?`).join(' AND ')}`,
        cols.map((c) => s.key[c])
      );
      removed += r.changes;
      if (cols.length === 1) {
        note(s.table, s.key[cols[0]]);
        await dropHistory(s.table, s.key[cols[0]]);
      }
    }
    // Follow the links for this phone's own leftovers.
    const todo = [...gone.keys()];
    while (todo.length > 0) {
      const parent = todo.shift()!;
      const values = [...(gone.get(parent) ?? [])];
      if (values.length === 0) continue;
      for (const link of childrenOf(parent)) {
        const cols = have[link.child];
        if (!cols || !cols.includes(link.childCol)) continue;
        const marks = values.map(() => '?').join(', ');
        const pk = DELETABLE[link.child];
        if (pk && cols.includes(pk)) {
          const rows = await db.getAllAsync<Record<string, string>>(
            `SELECT ${q(pk)} AS id FROM ${q(link.child)} WHERE ${q(link.childCol)} IN (${marks})`,
            values
          );
          if (rows.length === 0) continue;
          const before = gone.get(link.child)?.size ?? 0;
          for (const row of rows) {
            note(link.child, String(row.id));
            await dropHistory(link.child, String(row.id));
          }
          if ((gone.get(link.child)?.size ?? 0) > before) todo.push(link.child);
        }
        const r = await db.runAsync(`DELETE FROM ${q(link.child)} WHERE ${q(link.childCol)} IN (${marks})`, values);
        removed += r.changes;
      }
    }
    await db.runAsync('DELETE FROM delete_permit');
  });
  return removed;
}

/** Keeps a person's server login in step on this phone (after an online log-in or password change). */
export async function savePersonFromServer(p: PulledPerson, password_hash: string, salt: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO people (person_id, full_name, username, password_hash, salt, duties, is_owner, is_admin, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(person_id) DO UPDATE SET full_name = excluded.full_name, username = excluded.username, password_hash = excluded.password_hash,
       salt = excluded.salt, duties = excluded.duties, is_owner = excluded.is_owner, is_admin = excluded.is_admin,
       active = excluded.active, updated_at = excluded.updated_at`,
    [p.person_id, p.full_name, p.username, password_hash, salt, p.duties, p.is_owner, p.is_admin, p.active, now, now]
  );
}

/** A crash note: secrets blanked, only the latest 500 kept. Never throws. */
export async function logError(kind: string, message: string): Promise<void> {
  try {
    const db = await getDb();
    await db.runAsync('INSERT INTO error_log (at, kind, message) VALUES (?, ?, ?)', [new Date().toISOString(), kind, redact(message)]);
    await db.runAsync('DELETE FROM error_log WHERE error_id <= (SELECT MAX(error_id) - 500 FROM error_log)');
  } catch {
    // Logging must never cause a second failure.
  }
}

export async function countErrors(): Promise<number> {
  const db = await getDb();
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM error_log'))?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Packing material stock (owner, Dec 2026). See materials.ts.
// ---------------------------------------------------------------------------

export async function insertMaterial(r: PackingMaterialRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO packing_materials (material_id, name, unit, low_at, notes, used_for, auto_from, sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
    [r.material_id, r.name, r.unit, r.low_at, r.notes, r.used_for ?? null, r.auto_from ?? null, r.created_at]
  );
}

export async function updateMaterial(id: string, v: Pick<PackingMaterialRecord, 'name' | 'unit' | 'low_at' | 'notes' | 'used_for' | 'auto_from'>): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE packing_materials SET name = ?, unit = ?, low_at = ?, notes = ?, used_for = ?, auto_from = ?, sync_status = 'PENDING_SYNC' WHERE material_id = ?`,
    [v.name, v.unit, v.low_at, v.notes, v.used_for ?? null, v.auto_from ?? null, id]
  );
}

// --- Repeat farm visits (lib/visits.ts) ----------------------------------

export async function insertFarmVisit(r: FarmVisitRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO farm_visits (visit_id, survey_id, kind, visit_date, pulp_brix, berry_diameter_mm, notes, next_date, recorded_by, sync_status, created_at, seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?, ?)`,
    [r.visit_id, r.survey_id, r.kind, r.visit_date, r.pulp_brix, r.berry_diameter_mm, r.notes, r.next_date, r.recorded_by, r.created_at, r.seen ?? null]
  );
}

/** Every visit and plan, or one farmer's; newest visit first. */
/** Every farm visit with who made it (lib/visitLog.ts). */
export async function getVisitLog(): Promise<VisitEntry[]> {
  const db = await getDb();
  const [farms, visits, sampling] = await Promise.all([
    getAllSurveysWithFarmer(),
    getFarmVisits(),
    db.getAllAsync<SamplingVisit>(`SELECT pre_sampling_id, field_survey_id, surveyor_user_id, sampling_date, decision_notes FROM pre_sampling_surveys
       -- Rows made by the approve-and-rate form hold no visit.
       WHERE COALESCE(plot_guard_type, sugar_reading, expected_produce_quality, local_market_percentage, fixed_sampling_date, direct_farmer_name_mr, decision_notes) IS NOT NULL
          OR NOT EXISTS (SELECT 1 FROM sampling_purchases sp WHERE sp.pre_sampling_id = pre_sampling_surveys.pre_sampling_id)`),
  ]);
  return visitLog(farms, visits, sampling);
}

export async function getFarmVisits(farmerId?: string): Promise<FarmVisitRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FarmVisitRecord>(
    `SELECT * FROM farm_visits ${farmerId ? 'WHERE survey_id IN (SELECT survey_id FROM field_surveys WHERE farmer_id = ?)' : ''}
     ORDER BY visit_date DESC, created_at DESC`,
    farmerId ? [farmerId] : []
  );
}

export async function getPendingFarmVisits(): Promise<FarmVisitRecord[]> {
  const db = await getDb();
  return db.getAllAsync<FarmVisitRecord>("SELECT * FROM farm_visits WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

/** Only if nothing was corrected while it was being sent. */
export async function markFarmVisitSynced(r: FarmVisitRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE farm_visits SET sync_status = 'SYNCED' WHERE visit_id = ? AND visit_date = ? AND pulp_brix IS ? AND berry_diameter_mm IS ?
       AND notes IS ? AND next_date IS ? AND recorded_by IS ? AND seen IS ?`,
    [r.visit_id, r.visit_date, r.pulp_brix, r.berry_diameter_mm, r.notes, r.next_date, r.recorded_by, r.seen ?? null]
  );
}

export async function insertMaterialMove(r: MaterialMoveRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO material_moves (move_id, material_id, kind, qty, moved_at, supplier, slip_number, notes, recorded_by, sync_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_SYNC', ?)`,
    [r.move_id, r.material_id, r.kind, r.qty, r.moved_at, r.supplier, r.slip_number, r.notes, r.recorded_by, r.created_at]
  );
}

/** Every material with its stock, by name. */
export async function getMaterials(): Promise<MaterialRow[]> {
  const db = await getDb();
  const [materials, moves] = await Promise.all([
    db.getAllAsync<PackingMaterialRecord>('SELECT * FROM packing_materials ORDER BY name COLLATE NOCASE'),
    db.getAllAsync<Pick<MaterialMoveRecord, 'material_id' | 'kind' | 'qty' | 'moved_at'>>('SELECT material_id, kind, qty, moved_at FROM material_moves'),
  ]);
  const from = materials.reduce<string | null>((a, m) => (m.used_for && m.auto_from && (a === null || m.auto_from < a) ? m.auto_from : a), null);
  const lines = from === null ? [] : await db.getAllAsync<PackedLine>(
    `SELECT pl.pallet_id, pr.packed_timestamp, pr.package_type, pl.boxes, pl.box_kg
     FROM pallet_lines pl JOIN pallet_records pr ON pr.pallet_id = pl.pallet_id WHERE pr.packed_timestamp >= ?`,
    [from]
  );
  const by = new Map<string, typeof moves>();
  for (const m of moves) (by.get(m.material_id) ?? by.set(m.material_id, []).get(m.material_id)!).push(m);
  return materials.map((m) => {
    const s = stockWithPallets(by.get(m.material_id) ?? [], m, lines);
    return { ...m, stock: s.qty, short: s.short, last_count_at: s.lastCount?.at ?? null, low: s.known && isLow(s.qty, m.low_at), used: s.used, unknown_boxes: s.unknownBoxes };
  });
}

/** Materials at or under their warning level, for Home. */
export async function getLowMaterials(): Promise<MaterialRow[]> {
  return (await getMaterials()).filter((m) => m.low);
}

export async function getMaterialMoves(materialId: string): Promise<MaterialMoveRecord[]> {
  const db = await getDb();
  return db.getAllAsync<MaterialMoveRecord>('SELECT * FROM material_moves WHERE material_id = ? ORDER BY moved_at DESC, created_at DESC', [materialId]);
}

/** Moves since a time (null: all), oldest first, for the Documents report. */
export async function getMaterialMovesSince(sinceIso: string | null): Promise<MaterialMoveRecord[]> {
  const db = await getDb();
  return db.getAllAsync<MaterialMoveRecord>('SELECT * FROM material_moves WHERE moved_at >= ? ORDER BY moved_at, created_at', [sinceIso ?? '0000']);
}

export async function getPendingMaterials(): Promise<PackingMaterialRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PackingMaterialRecord>("SELECT * FROM packing_materials WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markMaterialSynced(id: string, sent: Pick<PackingMaterialRecord, 'name' | 'low_at' | 'used_for' | 'auto_from'>): Promise<void> {
  const db = await getDb();
  // Only if not changed again while sending.
  await db.runAsync(
    "UPDATE packing_materials SET sync_status = 'SYNCED' WHERE material_id = ? AND name = ? AND low_at IS ? AND used_for IS ? AND auto_from IS ?",
    [id, sent.name, sent.low_at, sent.used_for ?? null, sent.auto_from ?? null]
  );
}

export async function getPendingMaterialMoves(): Promise<MaterialMoveRecord[]> {
  const db = await getDb();
  return db.getAllAsync<MaterialMoveRecord>("SELECT * FROM material_moves WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markMaterialMoveSynced(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE material_moves SET sync_status = 'SYNCED' WHERE move_id = ?", [id]);
}

// ---------------------------------------------------------------------------
// Pre-cooling rooms (owner, Dec 2026). See precoolRoom.ts.
// ---------------------------------------------------------------------------

/** Rooms in use, first made first. None saved yet: the default A1 to B5 room (not stored). */
export async function getRooms(): Promise<PrecoolRoomRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PrecoolRoomRecord>('SELECT * FROM precool_rooms WHERE active = 1 ORDER BY created_at, rowid');
  if (rows.length > 0) return rows;
  return [{ ...DEFAULT_ROOM, active: 1, sync_status: 'SYNCED', created_at: '2026-01-01T00:00:00.000Z' }];
}

/** Add or change a room (the default room is stored the first time it is saved). */
export async function saveRoom(r: Pick<PrecoolRoomRecord, 'room_id' | 'name' | 'lanes' | 'spots' | 'active' | 'created_at'>): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO precool_rooms (room_id, name, lanes, spots, active, sync_status, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING_SYNC', ?)
     ON CONFLICT(room_id) DO UPDATE SET name = excluded.name, lanes = excluded.lanes, spots = excluded.spots,
       active = excluded.active, sync_status = 'PENDING_SYNC'`,
    [r.room_id, r.name, r.lanes, r.spots, r.active, r.created_at]
  );
}

export async function getPendingRooms(): Promise<PrecoolRoomRecord[]> {
  const db = await getDb();
  return db.getAllAsync<PrecoolRoomRecord>("SELECT * FROM precool_rooms WHERE sync_status = 'PENDING_SYNC' ORDER BY created_at");
}

export async function markRoomSynced(id: string, sent: { name: string; lanes: number; spots: number; active: number }): Promise<void> {
  const db = await getDb();
  // Only if not changed again while sending.
  await db.runAsync(
    "UPDATE precool_rooms SET sync_status = 'SYNCED' WHERE room_id = ? AND name = ? AND lanes = ? AND spots = ? AND active = ?",
    [id, sent.name, sent.lanes, sent.spots, sent.active]
  );
}
