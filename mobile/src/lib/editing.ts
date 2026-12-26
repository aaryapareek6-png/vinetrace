// Correcting saved records. One field list per kind of record drives a
// shared edit screen (screens/edit/EditRecordScreen). A save updates the row
// and writes one record_edits row per changed field (old -> new, when, why),
// so nothing is silently overwritten. Rows are never deleted.
import { COLOR_RATING_OPTIONS, DEFECT_OPTIONS } from '../data/options.ts';
import type { RecentSource } from './db.ts';

export type EditKind =
  | 'harvestPlan'
  | 'harvest'
  | 'farmer'
  | 'weightSlip'
  | 'beltEvent'
  | 'rejectionMark'
  | 'packingOrder'
  | 'dayReject'
  | 'dayRejectRound'
  | 'lotReject'
  | 'qc'
  | 'pallet'
  | 'palletLine'
  | 'coldChain'
  | 'container'
  | 'shipping'
  | 'importerQc'
  | 'farmVisit'
  | 'purchase';

export type FieldType =
  | 'text'
  | 'int'
  | 'decimal'
  | 'datetime' // stored as an ISO timestamp
  | 'date' // stored as 'YYYY-MM-DD'
  | 'grids' // holding grids A-F, stored 'A,C'
  | 'lot' // an inward lot, picked from the list
  | 'grade' // GRADE_OPTIONS key
  | 'containerNo' // ISO 6346, e.g. MSKU1234567
  | 'watchOut' // "watch out for" ticks, stored 'ROT,OTHER'
  | 'choice' // one of `options`, stored as its key
  | 'multi' // any of `options`, stored 'A,B'; 'NONE' goes alone
  | 'packingOrder'; // a packing order's id, or empty for none

export interface EditField {
  col: string;
  labelKey: string;
  type: FieldType;
  required?: boolean;
  maxLength?: number;
  upper?: boolean;
  /** A lot code: refused when another lot already has it. */
  uniqueLotCode?: boolean;
  /** A weight slip number: refused when another lot already has it. */
  uniqueSlipNumber?: boolean;
  /** A farmer's MH code / GGN: refused when another farmer has it (stage 6). */
  uniqueFarmerCode?: boolean;
  uniqueGgn?: boolean;
  /** Optional on old records, but once filled in it cannot be cleared. */
  keepOnceSet?: boolean;
  /** Totals that come from the weighing rounds: hidden when the lot has rounds. */
  fromRounds?: boolean;
  /** For 'choice': the keys and their labels. */
  options?: Array<{ key: string; labelKey: string }>;
  /** Old columns no longer filled in: shown only when the record has a value. */
  onlyIfSet?: boolean;
  /** Dates: stay empty until tapped, instead of showing today. */
  startsEmpty?: boolean;
  /** Numbers: the smallest allowed (the server refuses less). */
  min?: number;
  /** A temperature: must fit the server's decimal(3,1), -99.9 to 99.9 (as `storableTemp` in precool.ts). */
  temp?: boolean;
  /** Numbers: the largest the server keeps (decimal size, see serverFit.test.ts). */
  max?: number;
  /** Text: past entries offered as tap-chips. */
  recent?: RecentSource;
}

export interface EditSchema {
  table: string;
  pk: string;
  titleKey: string;
  fields: EditField[];
  /** Columns computed from the edited values (saved alongside, not shown). */
  derive?: (v: Record<string, unknown>) => Record<string, unknown>;
  /** Computed columns that also go in the change history, with their label. */
  derivedLabels?: Record<string, string>;
}

/** A number under the field's smallest allowed value. */
export function belowMin(f: EditField, n: number): boolean {
  return f.min !== undefined && n < f.min;
}
/** A number over the field's largest allowed value. */
export function aboveMax(f: EditField, n: number): boolean {
  return f.max !== undefined && n > f.max;
}
/** A temperature the server could not keep. */
export function outOfTempRange(f: EditField, n: number): boolean {
  return !!f.temp && Math.abs(n) > 99.9;
}

export const HOLDING_GRIDS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const CONTAINER_NO = /^[A-Z]{4}\d{7}$/;

/** A changed column's name for the history. Two forms can share a table (container, shipping). */
export function columnLabelKey(table: string, col: string): string | null {
  if (table === 'lab_samples') return `labs.col.${col}`;
  if (table === 'gate_passes') return `gate.col.${col}`;
  if (table === 'plot_ends') return `end.col.${col}`;
  if (table === 'lot_plans') return `plan.col.${col}`;
  const forms = Object.values(EDIT_SCHEMAS).filter((s) => s.table === table);
  for (const s of forms) {
    const key = s.fields.find((f) => f.col === col)?.labelKey ?? s.derivedLabels?.[col];
    if (key) return key;
  }
  return null;
}

export const EDIT_SCHEMAS: Record<EditKind, EditSchema> = {
  // The harvest plan. Skipping it saves an empty plan dated today, which is
  // filled in here later.
  harvestPlan: {
    table: 'pre_harvest_surveys',
    pk: 'pre_harvest_id',
    titleKey: 'edit.title.harvestPlan',
    fields: [
      { col: 'responsible_person', labelKey: 'preHarvest.responsiblePerson', type: 'text', maxLength: 128 },
      { col: 'scheduled_harvest_date', labelKey: 'preHarvest.scheduledDate', type: 'date', required: true },
      { col: 'planned_crates', labelKey: 'preHarvest.plannedCrates', type: 'int', min: 0 },
      { col: 'number_of_men', labelKey: 'preHarvest.numberOfMen', type: 'int', min: 0 },
      { col: 'standard_procedures', labelKey: 'preHarvest.standardProcedures', type: 'text', onlyIfSet: true },
      { col: 'gate_pass_number', labelKey: 'preHarvest.gatePassNumber', type: 'text', maxLength: 64, onlyIfSet: true },
      { col: 'notes', labelKey: 'preHarvest.notes', type: 'text' },
    ],
  },
  harvest: {
    table: 'harvest_logs',
    pk: 'harvest_id',
    titleKey: 'edit.title.harvest',
    fields: [
      { col: 'team_leader_name', labelKey: 'harvest.teamLeader', type: 'text', required: true, maxLength: 128, recent: 'teamLeader' },
      { col: 'instructions', labelKey: 'harvest.instructions', type: 'text' },
      { col: 'departure_time', labelKey: 'harvest.departureTime', type: 'datetime' },
      { col: 'arrival_time', labelKey: 'harvest.arrivalTime', type: 'datetime' },
      { col: 'seal_number', labelKey: 'harvest.sealNumber', type: 'text', maxLength: 64 },
      { col: 'crates_harvested', labelKey: 'harvest.cratesHarvested', type: 'int', min: 0 },
      { col: 'qc_notes', labelKey: 'harvest.qcNotes', type: 'text' },
      { col: 'watch_out', labelKey: 'weightSlip.watchOut', type: 'watchOut', onlyIfSet: true },
      { col: 'watch_out_note', labelKey: 'weightSlip.watchOutNote', type: 'text', maxLength: 256, onlyIfSet: true },
    ],
  },
  farmer: {
    table: 'farmers_master',
    pk: 'farmer_id',
    titleKey: 'edit.title.farmer',
    fields: [
      { col: 'full_name', labelKey: 'farmer.name', type: 'text', required: true, maxLength: 128 },
      { col: 'phone_number', labelKey: 'farmer.phone', type: 'text', required: true, maxLength: 15 },
      { col: 'village', labelKey: 'farmer.village', type: 'text', required: true, maxLength: 64, recent: 'village' },
      { col: 'taluka', labelKey: 'farmer.taluka', type: 'text', required: true, maxLength: 64, recent: 'taluka' },
      { col: 'district', labelKey: 'farmer.district', type: 'text', required: true, maxLength: 64, recent: 'district' },
      { col: 'mh_code', labelKey: 'farmer.mhCode', type: 'text', maxLength: 32, upper: true, uniqueFarmerCode: true }, // given after the sample
      { col: 'ggn_number', labelKey: 'farmer.ggn', type: 'text', maxLength: 13 }, // a family's plots share one GGN
      { col: 'total_acreage', labelKey: 'farmer.acres', type: 'decimal', required: true, min: 0.01, max: 999.99 },
      { col: 'grape_variety', labelKey: 'farmer.variety', type: 'text', required: true, maxLength: 32 },
    ],
  },
  weightSlip: {
    table: 'packhouse_inward',
    pk: 'inward_lot_id',
    titleKey: 'edit.title.weightSlip',
    fields: [
      // Lots saved before slip numbers have none: left empty, not forced.
      { col: 'slip_number', labelKey: 'weightSlip.slipNumber', type: 'text', maxLength: 16, upper: true, uniqueSlipNumber: true, keepOnceSet: true },
      { col: 'received_timestamp', labelKey: 'edit.receivedAt', type: 'datetime', required: true },
      { col: 'vehicle_number', labelKey: 'weightSlip.vehicleNumber', type: 'text', required: true, maxLength: 20, recent: 'vehicle' },
      { col: 'truck_in_at', labelKey: 'truck.in', type: 'datetime', startsEmpty: true },
      { col: 'truck_out_at', labelKey: 'truck.out', type: 'datetime', startsEmpty: true },
      { col: 'crate_count', labelKey: 'weightSlip.crateCount', type: 'int', required: true, fromRounds: true, min: 0 },
      { col: 'gross_weight_kg', labelKey: 'weightSlip.grossWeight', type: 'decimal', required: true, fromRounds: true, min: 0 },
      { col: 'tare_weight_kg', labelKey: 'weightSlip.tareWeight', type: 'decimal', required: true, min: 0 },
      { col: 'deduction_pct', labelKey: 'weightSlip.deduction', type: 'decimal', min: 0, max: 99.99 },
      { col: 'pulp_temp_celsius', labelKey: 'weightSlip.pulpTemp', type: 'decimal', temp: true },
      { col: 'sample_brix', labelKey: 'weightSlip.sampleBrix', type: 'decimal', max: 999.9 },
      { col: 'assigned_holding_room', labelKey: 'weightSlip.holdingRoom', type: 'grids' },
      { col: 'l_code', labelKey: 'weightSlip.lotCode', type: 'text', required: true, maxLength: 64, upper: true }, // workers' choice: repeats allowed
      { col: 'ggn_code', labelKey: 'weightSlip.ggnCode', type: 'text', maxLength: 13 },
      { col: 'mh_code', labelKey: 'weightSlip.mhCode', type: 'text', maxLength: 32, upper: true },
      { col: 'watch_out', labelKey: 'weightSlip.watchOut', type: 'watchOut' },
      { col: 'watch_out_note', labelKey: 'weightSlip.watchOutNote', type: 'text', maxLength: 256 },
    ],
    // Net weight follows the slip's formula; lot_number mirrors the L-code
    // (same as when the slip is first saved).
    derive: (v) => {
      const afterCrates = Number(v.gross_weight_kg) - Number(v.crate_count) * Number(v.tare_weight_kg);
      const pct = v.deduction_pct === null || v.deduction_pct === undefined || v.deduction_pct === '' ? 0 : Number(v.deduction_pct);
      const net = Math.max(0, Math.round(afterCrates * (1 - pct / 100) * 100) / 100);
      return { net_weight_kg: net, lot_number: v.l_code };
    },
    derivedLabels: { net_weight_kg: 'trace.netWeight' },
  },
  // The price agreed with the farmer when buying.
  purchase: {
    table: 'sampling_purchases',
    pk: 'sampling_purchase_id',
    titleKey: 'edit.title.purchase',
    fields: [{ col: 'rate_per_kg', labelKey: 'purchase.ratePerKg', type: 'decimal', min: 0, max: 99999.99 }],
  },
  // A belt tap. A wrong tap (Finished for Paused) is put right here.
  farmVisit: {
    table: 'farm_visits',
    pk: 'visit_id',
    titleKey: 'edit.title.farmVisit',
    fields: [
      { col: 'visit_date', labelKey: 'visit.date', type: 'date', required: true },
      { col: 'recorded_by', labelKey: 'visit.by', type: 'text', maxLength: 128, recent: 'people' },
      { col: 'pulp_brix', labelKey: 'review.brix', type: 'decimal', min: 0, max: 999.9 },
      { col: 'berry_diameter_mm', labelKey: 'review.diameter', type: 'decimal', min: 0, max: 999.9 },
      { col: 'seen', labelKey: 'visit.seen', type: 'multi', options: DEFECT_OPTIONS },
      { col: 'notes', labelKey: 'visit.notes', type: 'text', maxLength: 512 },
      { col: 'next_date', labelKey: 'visit.next', type: 'date', startsEmpty: true },
    ],
  },
  beltEvent: {
    table: 'belt_events',
    pk: 'belt_event_id',
    titleKey: 'edit.title.beltEvent',
    fields: [
      {
        col: 'event',
        labelKey: 'belt.eventLabel',
        type: 'choice',
        required: true,
        options: [
          { key: 'ON', labelKey: 'belt.event.ON' },
          { key: 'PAUSE', labelKey: 'belt.event.PAUSE' },
          { key: 'FINISH', labelKey: 'belt.event.FINISH' },
        ],
      },
      { col: 'belt_no', labelKey: 'belt.beltNo', type: 'int', required: true, min: 1 },
      { col: 'at', labelKey: 'belt.at', type: 'datetime', required: true },
      { col: 'reason', labelKey: 'belt.reason', type: 'text', maxLength: 128 },
    ],
  },
  rejectionMark: {
    table: 'rejection_marks',
    pk: 'mark_id',
    titleKey: 'edit.title.rejectionMark',
    fields: [
      {
        col: 'level',
        labelKey: 'belt.level',
        type: 'choice',
        required: true,
        options: [
          { key: 'LOW', labelKey: 'belt.level.LOW' },
          { key: 'MODERATE', labelKey: 'belt.level.MODERATE' },
          { key: 'HIGH', labelKey: 'belt.level.HIGH' },
        ],
      },
      { col: 'at', labelKey: 'belt.at', type: 'datetime', required: true },
    ],
  },
  importerQc: {
    table: 'importer_qc',
    pk: 'importer_qc_id',
    titleKey: 'edit.title.importerQc',
    fields: [
      { col: 'report_ref', labelKey: 'iqc.reportRef', type: 'text', maxLength: 64 },
      { col: 'inspected_on', labelKey: 'iqc.inspectedOn', type: 'date' },
      { col: 'inspected_by', labelKey: 'iqc.inspectedBy', type: 'text', maxLength: 128 },
      { col: 'cartons', labelKey: 'iqc.cartons', type: 'int', min: 0 },
      { col: 'score_low', labelKey: 'iqc.scoreLow', type: 'decimal', min: 1, max: 99.9 },
      { col: 'score_high', labelKey: 'iqc.scoreHigh', type: 'decimal', min: 1, max: 99.9 },
      {
        col: 'storage',
        labelKey: 'iqc.storage',
        type: 'choice',
        options: [
          { key: 'SHORT', labelKey: 'iqc.storage.SHORT' },
          { key: 'NORMAL', labelKey: 'iqc.storage.NORMAL' },
          { key: 'LONG', labelKey: 'iqc.storage.LONG' },
        ],
      },
      { col: 'issues', labelKey: 'iqc.issues', type: 'text', maxLength: 256 },
      { col: 'brix_avg', labelKey: 'iqc.brix', type: 'decimal', min: 0, max: 999.9 },
      { col: 'berry_mm_avg', labelKey: 'iqc.berryMm', type: 'decimal', min: 0, max: 999.9 },
      { col: 'carton_kg_avg', labelKey: 'iqc.cartonKg', type: 'decimal', min: 0, max: 999.99 },
      { col: 'pulp_c', labelKey: 'iqc.pulp', type: 'decimal', temp: true },
      { col: 'firm_pct', labelKey: 'iqc.firm', type: 'decimal', min: 0, max: 999.9 },
      { col: 'berry_drop', labelKey: 'iqc.berryDrop', type: 'text', maxLength: 64 },
      { col: 'cracking', labelKey: 'iqc.cracking', type: 'text', maxLength: 64 },
      { col: 'shrivel', labelKey: 'iqc.shrivel', type: 'text', maxLength: 64 },
      { col: 'decay', labelKey: 'iqc.decay', type: 'text', maxLength: 64 },
      { col: 'remarks', labelKey: 'iqc.remarks', type: 'text', maxLength: 1024 },
    ],
  },
  packingOrder: {
    table: 'packing_orders',
    pk: 'packing_order_id',
    titleKey: 'edit.title.packingOrder',
    fields: [
      { col: 'buyer', labelKey: 'order.buyer', type: 'text', required: true, maxLength: 128 },
      { col: 'country', labelKey: 'order.country', type: 'text', required: true, maxLength: 64 },
      { col: 'box_kg', labelKey: 'order.boxKg', type: 'decimal', min: 0.1 },
      { col: 'box_label', labelKey: 'order.boxLabel', type: 'text', maxLength: 64 },
      { col: 'size_code', labelKey: 'order.size', type: 'text', maxLength: 16, upper: true, recent: 'size' },
      {
        col: 'pack_style',
        labelKey: 'order.packStyle',
        type: 'choice',
        options: [
          { key: 'POUCH', labelKey: 'order.style.POUCH' },
          { key: 'PUNNET', labelKey: 'order.style.PUNNET' },
          { key: 'OTHER', labelKey: 'order.style.OTHER' },
        ],
      },
      { col: 'target_pallets', labelKey: 'order.targetPallets', type: 'int', min: 1 },
      { col: 'target_boxes', labelKey: 'order.targetBoxes', type: 'int', min: 1 },
      { col: 'due_date', labelKey: 'order.dueDate', type: 'date' },
      { col: 'container_number', labelKey: 'dispatch.containerNumber', type: 'containerNo' },
      { col: 'notes', labelKey: 'order.notes', type: 'text', maxLength: 256 },
      {
        col: 'status',
        labelKey: 'order.statusLabel',
        type: 'choice',
        required: true,
        options: [
          { key: 'OPEN', labelKey: 'order.status.OPEN' },
          { key: 'LOADED', labelKey: 'order.status.LOADED' },
        ],
      },
    ],
    // Set when a container is started from the order (logged, not edited here).
    derivedLabels: { dispatch_id: 'order.linkedContainer' },
  },
  dayReject: {
    table: 'day_rejects',
    pk: 'day_reject_id',
    titleKey: 'edit.title.dayReject',
    fields: [
      { col: 'reject_date', labelKey: 'rejects.date', type: 'date', required: true },
      { col: 'slip_number', labelKey: 'rejects.slip', type: 'text', maxLength: 16 },
      { col: 'buyer_name', labelKey: 'rejects.buyer', type: 'text', maxLength: 128 },
      { col: 'rate_per_kg', labelKey: 'rejects.rate', type: 'decimal', min: 0 },
      { col: 'notes', labelKey: 'rejects.notes', type: 'text', maxLength: 256 },
    ],
    // The total follows the rounds (a corrected round moves it, logged).
    derivedLabels: { total_kg: 'rejects.totalKg' },
  },
  lotReject: {
    table: 'lot_rejects',
    pk: 'reject_id',
    titleKey: 'edit.title.lotReject',
    fields: [
      { col: 'kg', labelKey: 'lotRejects.kg', type: 'decimal', required: true, min: 0 },
      { col: 'weighed_at', labelKey: 'lotRejects.at', type: 'datetime', required: true },
    ],
  },
  dayRejectRound: {
    table: 'day_reject_rounds',
    pk: 'round_id',
    titleKey: 'edit.title.dayRejectRound',
    fields: [{ col: 'kg', labelKey: 'rejects.kg', type: 'decimal', required: true, min: 0.01 }],
  },
  qc: {
    table: 'packhouse_qc',
    pk: 'packhouse_qc_id',
    titleKey: 'edit.title.qc',
    fields: [
      // No longer asked (the supervisor marks a level instead); kept for old checks.
      { col: 'berries_rejected_kg', labelKey: 'packhouseQc.berriesRejected', type: 'decimal', onlyIfSet: true, min: 0 },
      { col: 'bunch_rejected_kg', labelKey: 'packhouseQc.bunchRejected', type: 'decimal', onlyIfSet: true, min: 0 },
      { col: 'conveyor_belt', labelKey: 'packhouseQc.conveyorBelt', type: 'text', maxLength: 16 },
      { col: 'brix', labelKey: 'packhouseQc.brix', type: 'decimal', max: 999.99 },
      { col: 'berry_size_mm', labelKey: 'packhouseQc.berrySize', type: 'decimal', max: 999.99 },
      { col: 'colour', labelKey: 'packhouseQc.colour', type: 'choice', options: COLOR_RATING_OPTIONS },
      { col: 'pulp_temp_c', labelKey: 'packhouseQc.pulpTemp', type: 'decimal', max: 999.99 },
      { col: 'defects', labelKey: 'packhouseQc.defects', type: 'multi', options: DEFECT_OPTIONS },
      { col: 'checked_by', labelKey: 'packhouseQc.checkedBy', type: 'text', maxLength: 128 },
      { col: 'notes', labelKey: 'packhouseQc.notes', type: 'text' },
    ],
  },
  pallet: {
    table: 'pallet_records',
    pk: 'pallet_id',
    titleKey: 'edit.title.pallet',
    fields: [
      { col: 'pallet_number', labelKey: 'pallet.number', type: 'text', required: true, maxLength: 8 },
      { col: 'packed_timestamp', labelKey: 'pallet.dateTime', type: 'datetime', required: true },
      { col: 'signed_by', labelKey: 'pallet.signedBy', type: 'text', maxLength: 128 },
      { col: 'pulp_temp_celsius', labelKey: 'pallet.pulpTemp', type: 'decimal', temp: true },
      { col: 'grade_category', labelKey: 'palletization.gradeCategory', type: 'grade' },
      { col: 'package_type', labelKey: 'palletization.packageType', type: 'text', maxLength: 64 },
      { col: 'box_capacity', labelKey: 'pallet.capacity', type: 'int', min: 1, max: 999 },
      { col: 'box_gross_kg', labelKey: 'pallet.boxGrossKg', type: 'decimal', min: 0.01, max: 9999.99 },
      {
        col: 'label_state',
        labelKey: 'pallet.labelState',
        type: 'choice',
        options: [
          { key: 'LABELLED', labelKey: 'pallet.label.LABELLED' },
          { key: 'UNLABELLED', labelKey: 'pallet.label.UNLABELLED' },
        ],
      },
      { col: 'packing_order_id', labelKey: 'pallet.order', type: 'packingOrder' },
      { col: 'antiroom_notes', labelKey: 'palletization.antiroomNotes', type: 'text' },
    ],
  },
  palletLine: {
    table: 'pallet_lines',
    pk: 'pallet_line_id',
    titleKey: 'edit.title.palletLine',
    fields: [
      { col: 'inward_lot_id', labelKey: 'pallet.lot', type: 'lot', required: true },
      { col: 'box_kg', labelKey: 'pallet.boxKg', type: 'decimal', min: 0.01, max: 9999.99, keepOnceSet: true },
      { col: 'size_code', labelKey: 'pallet.size', type: 'text', maxLength: 8, upper: true, recent: 'size' },
      { col: 'boxes', labelKey: 'pallet.boxes', type: 'int', required: true, min: 1 },
      { col: 'layer_no', labelKey: 'pallet.layer', type: 'text', maxLength: 16 },
    ],
  },
  coldChain: {
    table: 'cold_chain_logs',
    pk: 'cold_chain_id',
    titleKey: 'edit.title.coldChain',
    fields: [
      { col: 'grid_position', labelKey: 'coldChain.gridPosition', type: 'text', maxLength: 32 },
      { col: 'temp_celsius', labelKey: 'coldChain.temp', type: 'decimal', temp: true },
      { col: 'target_temp_celsius', labelKey: 'coldChain.targetTemp', type: 'decimal', temp: true },
      { col: 'entry_time', labelKey: 'coldChain.entryTime', type: 'datetime' },
      // Filled by Finish pre-cooling; shown here once it has been.
      { col: 'exit_time', labelKey: 'coldChain.exitTime', type: 'datetime', onlyIfSet: true },
      { col: 'exit_temp_celsius', labelKey: 'coldChain.exitTemp', type: 'decimal', onlyIfSet: true, temp: true },
      {
        col: 'moisture_level',
        labelKey: 'coldChain.moisture',
        type: 'choice',
        onlyIfSet: true,
        options: [
          { key: 'NONE', labelKey: 'coldChain.moisture.NONE' },
          { key: 'LOW', labelKey: 'coldChain.moisture.LOW' },
          { key: 'MODERATE', labelKey: 'coldChain.moisture.MODERATE' },
          { key: 'HIGH', labelKey: 'coldChain.moisture.HIGH' },
        ],
      },
    ],
  },
  container: {
    table: 'container_dispatches',
    pk: 'dispatch_id',
    titleKey: 'edit.title.container',
    fields: [
      { col: 'container_number', labelKey: 'dispatch.containerNumber', type: 'containerNo', required: true },
      { col: 'destination_market', labelKey: 'dispatch.destinationMarket', type: 'text', required: true, maxLength: 64 },
      { col: 'loading_date', labelKey: 'dispatch.loadingDate', type: 'date' },
      { col: 'loading_number', labelKey: 'dispatch.loadingNumber', type: 'text', maxLength: 64 },
      { col: 'box_type', labelKey: 'dispatch.boxType', type: 'text', maxLength: 64 },
      { col: 'reefer_set_temp_celsius', labelKey: 'dispatch.reeferTemp', type: 'decimal', temp: true },
      { col: 'fresh_air_vent_cmh', labelKey: 'dispatch.freshAirVent', type: 'int' },
      { col: 'logger_1_id', labelKey: 'dispatch.logger1', type: 'text', maxLength: 32 },
      { col: 'logger_2_id', labelKey: 'dispatch.logger2', type: 'text', maxLength: 32 },
      { col: 'rfid_seal_number', labelKey: 'dispatch.rfidSeal', type: 'text', maxLength: 32 },
      { col: 'phytosanitary_cert_number', labelKey: 'dispatch.phytoCert', type: 'text', maxLength: 64, onlyIfSet: true },
      { col: 'invoice_number', labelKey: 'dispatch.invoiceNumber', type: 'text', maxLength: 64 },
      { col: 'bill_of_lading', labelKey: 'dispatch.billOfLading', type: 'text', maxLength: 64, onlyIfSet: true },
      { col: 'vessel_voyage', labelKey: 'dispatch.vesselVoyage', type: 'text', maxLength: 64, onlyIfSet: true },
      { col: 'pallet_capacity', labelKey: 'container.palletCapacity', type: 'int', min: 1, max: 99 },
      { col: 'supervisor_name', labelKey: 'dispatch.supervisorName', type: 'text', maxLength: 128 },
      // Set by "Approve container"; correctable once set, with history.
      { col: 'approved_by', labelKey: 'container.approvedBy', type: 'text', maxLength: 128, onlyIfSet: true, keepOnceSet: true },
      { col: 'approved_at', labelKey: 'container.approvedAt', type: 'datetime', onlyIfSet: true, keepOnceSet: true },
    ],
    // The mini pallet mark is logged on the container (lib/db.ts setMiniPallet).
    derivedLabels: { mini_pallet: 'container.miniPallet' },
  },
  // The same container row: what the buyer's packing list needs, often known
  // only after sailing. The Containers job fills it, not only Admins.
  shipping: {
    table: 'container_dispatches',
    pk: 'dispatch_id',
    titleKey: 'shipping.title',
    fields: [
      { col: 'consignee', labelKey: 'shipping.consignee', type: 'text', maxLength: 255, recent: 'consignee' },
      { col: 'vessel_voyage', labelKey: 'dispatch.vesselVoyage', type: 'text', maxLength: 64 },
      { col: 'shipping_line', labelKey: 'shipping.line', type: 'text', maxLength: 64, recent: 'shippingLine' },
      { col: 'booking_ref', labelKey: 'shipping.bookingRef', type: 'text', maxLength: 64 },
      { col: 'sender_ref', labelKey: 'shipping.senderRef', type: 'text', maxLength: 64 },
      { col: 'pol', labelKey: 'shipping.pol', type: 'text', maxLength: 64, recent: 'pol' },
      { col: 'pod', labelKey: 'shipping.pod', type: 'text', maxLength: 64, recent: 'pod' },
      { col: 'etd', labelKey: 'shipping.etd', type: 'date', startsEmpty: true },
      { col: 'eta', labelKey: 'shipping.eta', type: 'date', startsEmpty: true },
      { col: 'container_type', labelKey: 'shipping.containerType', type: 'text', maxLength: 32, recent: 'containerType' },
      { col: 'phytosanitary_cert_number', labelKey: 'shipping.phc', type: 'text', maxLength: 64 },
      { col: 'rfid_seal_number', labelKey: 'dispatch.rfidSeal', type: 'text', maxLength: 32 },
      { col: 'logger_1_id', labelKey: 'dispatch.logger1', type: 'text', maxLength: 32 },
      { col: 'logger_2_id', labelKey: 'dispatch.logger2', type: 'text', maxLength: 32 },
    ],
  },
};

/** One saved change, as shown in a record's history. */
export interface RecordEditRow {
  edit_id: string;
  table_name: string;
  record_id: string;
  column_name: string;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  edited_at: string;
  /** Who made the change (older rows: none). */
  edited_by?: string | null;
  sync_status: 'PENDING_SYNC' | 'SYNCED' | 'LOCAL_ONLY';
}

/** A field change ready to save: the stored value plus how to show it. */
export interface FieldChange {
  col: string;
  value: unknown;
  oldText: string | null;
  newText: string | null;
}
