// Offline sync engine (Section 9; how it fits together: docs/Sync-Design.md).
//
// Fetch: every record other phones saved comes down in small pages
// ("what changed after N?", pull_changes on the server; planned in
// syncPull.ts, written by db.ts applyPulled). Runs every few minutes.
//
// Pull: farmers_master master data is copied down to local SQLite whenever
// online, so grower search/autofill (Screen 2A) keeps working offline.
//
// Push: field_surveys rows written locally with sync_status = 'PENDING_SYNC'
// are pushed to Supabase when connectivity returns. Photos and PCRA PDFs are
// uploaded to Storage first (if not already), then the row is inserted.
// Field Survey data is append-only per Section 9's conflict rule — mobile
// entry always wins — so this is a plain insert, never an update/merge.
//
// The farm approve/reject gate and Pre-Sampling Survey (v2 slice) push
// separately: a review can happen on a survey that's already synced, which
// needs an UPDATE rather than an INSERT — tracked via review_sync_status
// so it doesn't get confused with the survey row's own sync state.

import { planDeletes } from './deletes';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { fileKind } from './fileKind';
import { decode } from 'base64-arraybuffer';
import { supabase, SYNC_ENABLED } from './supabase';
import {
  dropLostFile,
  logError,
  getPendingSurveys,
  markSurveySynced,
  getPendingReviewSyncs,
  markReviewSynced,
  getPendingLabSyncs,
  getPendingMarketSyncs,
  markMarketSynced,
  markLabSynced,
  getPendingPreSamplingSurveys,
  markPreSamplingSynced,
  getPendingSamplingPurchases,
  markSamplingPurchaseSynced,
  getPendingPreHarvestSurveys,
  markPreHarvestSynced,
  getPendingHarvestLogs,
  markHarvestLogSynced,
  getPendingPackhouseInward,
  markPackhouseInwardSynced,
  getPendingSentToPacking,
  markSentToPackingSynced,
  getPendingPackhouseQc,
  markPackhouseQcSynced,
  getPendingPalletRecords,
  markPalletRecordSynced,
  getPendingColdChainLogs,
  markColdChainLogSynced,
  getPendingContainerDispatches,
  markContainerDispatchSynced,
  getPendingPalletLines,
  markPalletLineSynced,
  getPendingWeighRounds,
  getPendingBeltEvents,
  getPendingRejectionMarks,
  getPendingImporterQc,
  markImporterQcSynced,
  getPendingPackingOrders,
  markPackingOrderSynced,
  getPendingDayRejects,
  markDayRejectSynced,
  getPendingDayRejectRounds,
  markDayRejectRoundSynced,
  getPendingMaterials,
  getPendingRooms,
  getPendingFarmVisits,
  markFarmVisitSynced,
  getPendingLabSamples,
  getPendingGatePasses,
  markGatePassSynced,
  getPendingPlotEnds,
  markPlotEndSynced,
  getPendingLotPlans,
  markLotPlanSynced,
  getPendingLotRejects,
  markLotRejectSynced,
  markLabSampleSynced,
  markRoomSynced,
  markMaterialSynced,
  getPendingMaterialMoves,
  markMaterialMoveSynced,
  markBeltEventSynced,
  markRejectionMarkSynced,
  markWeighRoundSynced,
  getPendingContainerPallets,
  markContainerPalletSynced,
  getPendingContainerEvents,
  markContainerEventSynced,
  getPendingRecordEdits,
  markRecordEditSynced,
  getPendingFarmers,
  markFarmerSynced,
  adoptServerFarmer,
  applyPulled,
  getMeta,
  setMeta,
  getTableColumns,
  applyDeletions,
} from './db';
import { planPull, planStaff, nextCursor, pullFrom, schemaShape } from './syncPull';
import { haveServerLogIn } from './cloudAuth';
import { RecordEditRow } from './editing';
import {
  ColdChainLogRecord,
  ContainerDispatchRecord,
  ContainerPalletRecord,
  ContainerEventRow,
  PalletLineRecord,
  FieldSurveyRecord,
  HarvestLogRecord,
  PackhouseInwardRecord,
  PackhouseQcRecord,
  PalletRecord,
  PreHarvestSurveyRecord,
  PreSamplingSurveyRecord,
  SamplingPurchaseRecord,
  WeighRoundRecord,
  BeltEventRecord,
  RejectionMarkRecord,
  ImporterQcRecord,
  PackingOrderRecord,
  DayRejectRecord,
  DayRejectRoundRecord,
  MaterialMoveRecord,
  FarmVisitRecord,
  LabSampleRecord,
  GatePassRecord,
  PlotEndRecord,
  LotPlanRecord,
  LotRejectRecord,
  PackingMaterialRecord,
  PrecoolRoomRecord,
  FarmerRecord,
} from './types';
import { errorMessage } from './errors';
import { mhCodeOrNull } from './farmer';

// Safety net for every varchar(N) column fed from free-text input: SQLite
// has no length limits, so a value that slips past a UI maxLength (or was
// saved before one existed — this is exactly how survey_id and reviewed_by
// got stuck before) fails every sync attempt forever with "value too long
// for type character varying(N)". Truncating here means even an
// already-stuck local record heals itself on the next sync, not just new
// ones going forward.
// Text is cut to the server's length (supabase/schema.sql), so a long entry
// never leaves a record stuck "waiting to sync" (serverFit.test.ts checks).
function trunc(value: string | null | undefined, max: number): string | null {
  return value === null || value === undefined ? null : String(value).slice(0, max);
}

/** For columns the server requires: an emptied value goes as '' (never null). */
function truncStr(value: string | null | undefined, max: number): string {
  return String(value ?? '').slice(0, max);
}

export interface SyncResult {
  /** Records fetched from other phones this round. */
  pulled: number;
  pushedSurveys: number;
  pushedReviews: number;
  pushedLabResults: number;
  pushedPreSampling: number;
  pushedPurchases: number;
  pushedPreHarvest: number;
  pushedHarvest: number;
  pushedInward: number;
  pushedPackhouseQc: number;
  pushedPallets: number;
  pushedPalletLines: number;
  pushedColdChain: number;
  pushedDispatches: number;
  pushedContainerPallets: number;
  errors: string[];
}

async function pushFarmer(f: FarmerRecord): Promise<void> {
  const { error } = await supabase.from('farmers_master').upsert({
    farmer_id: f.farmer_id,
    full_name: truncStr(f.full_name, 128),
    phone_number: truncStr(f.phone_number, 15),
    village: truncStr(f.village, 64),
    taluka: truncStr(f.taluka, 64),
    district: truncStr(f.district, 64),
    mh_code: trunc(mhCodeOrNull(f.mh_code), 32),
    ggn_number: trunc(f.ggn_number, 13),
    total_acreage: f.total_acreage,
    grape_variety: truncStr(f.grape_variety, 32),
  }, { onConflict: 'farmer_id' });
  if (error && error.code === '23505' && f.mh_code && /mh_code/.test(`${error.message} ${error.details ?? ''}`)) {
    // Same farmer registered on another phone first: use that one.
    const { data, error: findError } = await supabase
      .from('farmers_master')
      .select('farmer_id, full_name, phone_number, village, taluka, district, mh_code, ggn_number, total_acreage, grape_variety')
      .eq('mh_code', truncStr(mhCodeOrNull(f.mh_code), 32))
      .maybeSingle();
    if (findError) throw findError;
    if (data) {
      await adoptServerFarmer(f.farmer_id, data as FarmerRecord);
      return;
    }
  }
  if (error) throw error;
  await markFarmerSynced(f);
}

const PULL_CURSOR = 'sync.cursor';
/** This phone's tables and columns at the last fetch, and the first fetch that had to drop something. */
const PULL_SHAPE = 'sync.shape';
const PULL_DROPPED = 'sync.droppedAt';
/** Rows per table per request: a page stays small on a weak signal. */
const PULL_LIMIT = 300;
/** At most this many pages per round; the rest comes next round. */
const PULL_PAGES = 20;

type PullReply = {
  rows: Record<string, Record<string, unknown>[]>;
  got: Record<string, { count: number; last: number | null }>;
};

/** Fetches what other phones saved since last time. */
async function pullChanges(): Promise<{ written: number; failed: string[] }> {
  const schema = await getTableColumns();
  const shape = schemaShape(schema);
  const savedShape = await getMeta(PULL_SHAPE);
  const savedDrop = await getMeta(PULL_DROPPED);
  let droppedAt = savedDrop ? Number(savedDrop) : null;
  let since = pullFrom({ cursor: Number((await getMeta(PULL_CURSOR)) ?? 0) || 0, shape: savedShape, droppedAt }, shape);
  if (savedShape !== shape) {
    // The new starting point first: if the app closes in between, it only fetches again.
    await setMeta(PULL_CURSOR, String(since));
    await setMeta(PULL_DROPPED, '');
    await setMeta(PULL_SHAPE, shape);
    droppedAt = null;
  }
  let written = 0;
  const failed: string[] = [];
  for (let page = 0; page < PULL_PAGES; page++) {
    const { data, error } = await supabase.rpc('pull_changes', { since, max_rows: PULL_LIMIT });
    if (error) throw error;
    const reply = data as PullReply;
    // Deletion notices are not records: take them out, apply them after the
    // records of this page (the server only notes a delete after the record).
    const { deleted_records: notices = [], ...changes } = reply.rows ?? {};
    const plan = planPull(changes, schema);
    if (plan.dropped && droppedAt === null) {
      droppedAt = since;
      await setMeta(PULL_DROPPED, String(since));
    }
    const r = await applyPulled(plan.tables, planStaff(changes.staff ?? []));
    written += r.written;
    failed.push(...r.failed);
    written += await applyDeletions(planDeletes(notices));
    const next = nextCursor(since, reply.got ?? {}, PULL_LIMIT);
    await setMeta(PULL_CURSOR, String(next));
    const more = Object.values(reply.got ?? {}).some((g) => g.count >= PULL_LIMIT);
    if (!more || next === since) break;
    since = next;
  }
  return { written, failed };
}

export type DeleteProblem = 'noSignal' | 'notAllowed' | 'notFound' | 'server';

/**
 * Main Admin only. really = false: how many records would go, per table (for
 * the confirmation). really = true: delete them on the server, then on this
 * phone at once; other phones follow on their next fetch.
 */
export async function adminDelete(
  table: string,
  id: string,
  really: boolean
): Promise<{ counts: Record<string, number> } | { problem: DeleteProblem }> {
  if (!SYNC_ENABLED || !(await haveServerLogIn())) return { problem: 'noSignal' };
  try {
    const { data, error } = await supabase.rpc('admin_delete', { t: table, id, really });
    if (error) {
      console.warn('admin_delete', error.code, error.message);
      if (error.code === '42501') return { problem: 'notAllowed' };
      if (error.code === 'P0002') return { problem: 'notFound' };
      if (/fetch|network/i.test(error.message)) return { problem: 'noSignal' };
      return { problem: 'server' };
    }
    const reply = data as { counts?: Record<string, number>; deleted?: Array<{ table: string; key: Record<string, unknown> }> };
    if (really && reply.deleted) {
      await applyDeletions(
        planDeletes(reply.deleted.map((d, i) => ({ delete_id: i, table_name: d.table, record_key: d.key })))
      );
    }
    return { counts: reply.counts ?? {} };
  } catch (e) {
    console.warn('admin_delete failed', errorMessage(e));
    return { problem: 'noSignal' };
  }
}

/** The photo or report itself, or null when this device no longer has it. */
async function readLocal(uri: string): Promise<ArrayBuffer | null> {
  const kind = fileKind(uri, Platform.OS === 'web');
  if (kind === 'gone') return null;
  // The web keeps photos and reports as data: addresses, and has no file system to read.
  if (kind === 'inline') return decode(uri.slice(uri.indexOf(',') + 1));
  if (kind === 'page') {
    try {
      return await (await fetch(uri)).arrayBuffer();
    } catch {
      return null;
    }
  }
  if (uri.startsWith('file:') && !(await FileSystem.getInfoAsync(uri)).exists) return null;
  // fetch(uri).blob() is unreliable for local file:// URIs in React
  // Native (fails with a generic "Network request failed") — reading as
  // base64 and decoding to an ArrayBuffer is the approach Supabase's own
  // Expo/RN upload docs recommend.
  return decode(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
}

/**
 * The file waiting to go with a record. One that is gone for good is forgotten
 * and noted, so the record itself still goes instead of waiting for ever.
 */
async function waitingFile(
  column: Parameters<typeof dropLostFile>[0],
  id: string,
  uri: string | null
): Promise<{ file: ArrayBuffer | null; lost: boolean }> {
  if (!uri) return { file: null, lost: false };
  const file = await readLocal(uri);
  if (!file) {
    await dropLostFile(column, id, uri);
    await logError('sync', `${id}: ${column} is no longer on this device, sent without it`);
  }
  return { file, lost: !file };
}

async function uploadFile(
  bucket: string,
  arrayBuffer: ArrayBuffer,
  remotePath: string,
  contentType: string
): Promise<string> {
  const { error } = await supabase.storage
    .from(bucket)
    .upload(remotePath, arrayBuffer, { contentType, upsert: true });
  if (error) throw error;
  // Storage is private: keep where the file is, not a public link.
  return `${bucket}/${remotePath}`;
}

/** Each report gets its own name, so a new one never writes over an older one. */
const uploadReport = (survey: FieldSurveyRecord, file: ArrayBuffer) =>
  uploadFile('pcra-reports', file, `${survey.survey_id}-${Date.now().toString(36)}.pdf`, 'application/pdf');

async function pushSurvey(survey: FieldSurveyRecord): Promise<void> {
  let photoUrl = survey.photo_compressed_url;
  const photo = await waitingFile('photo_local_uri', survey.survey_id, photoUrl ? null : survey.photo_local_uri);
  if (photo.file) photoUrl = await uploadFile('survey-photos', photo.file, `${survey.survey_id}.jpg`, 'image/jpeg');

  let pdfUrl = survey.pcra_pdf_url;
  const report = await waitingFile('pcra_pdf_local_uri', survey.survey_id, pdfUrl ? null : survey.pcra_pdf_local_uri);
  if (report.file) pdfUrl = await uploadReport(survey, report.file);
  if (report.lost) survey = { ...survey, pcra_pdf_local_uri: null, pcra_pdf_name: null };

  const defects = survey.visual_defects ? survey.visual_defects : null;

  const { error } = await supabase.from('field_surveys').upsert({
    survey_id: survey.survey_id,
    farmer_id: survey.farmer_id,
    surveyor_user_id: trunc(survey.surveyor_user_id, 32),
    inspection_date: survey.inspection_date,
    pulp_brix: survey.pulp_brix,
    berry_diameter_mm: survey.berry_diameter_mm,
    color_rating: survey.color_rating,
    visual_defects: defects,
    estimated_yield_tons: survey.estimated_yield_tons,
    expected_harvest_date: survey.expected_harvest_date,
    // A lost file never empties the copy another phone may have sent.
    ...(photo.lost ? {} : { photo_compressed_url: photoUrl }),
    gps_lat: survey.gps_lat,
    gps_lng: survey.gps_lng,
    lab_sample_id: trunc(survey.lab_sample_id, 32),
    lab_name: trunc(survey.lab_name, 128),
    ...(report.lost ? {} : { pcra_pdf_url: pdfUrl }),
    pcra_status: survey.pcra_status,
    bunches_per_vine: survey.bunches_per_vine,
    approx_total_bunches: survey.approx_total_bunches,
    sampling_status: survey.sampling_status,
    plot_name: trunc(survey.plot_name, 64),
    spray_schedule: survey.spray_schedule,
    plants_per_vine: survey.plants_per_vine,
    plant_spacing: trunc(survey.plant_spacing, 16),
    plant_count: survey.plant_count,
    synced_to_server: true,
    // Covers the (rare) case a survey was reviewed locally before it ever
    // synced — the review rides along in this same insert.
    review_status: survey.review_status,
    review_notes: survey.review_notes,
    reviewed_by: trunc(survey.reviewed_by, 128),
    reviewed_at: survey.reviewed_at,
  }, { onConflict: 'survey_id' });
  if (error) throw error;

  await markSurveySynced(survey.survey_id, {
    photo_compressed_url: photoUrl,
    pcra_pdf_url: pdfUrl,
  });
  if (survey.review_sync_status === 'PENDING_SYNC') {
    await markReviewSynced(survey.survey_id);
  }
  if (survey.lab_sync_status === 'PENDING_SYNC') {
    await markLabSynced(survey, pdfUrl);
  }
  if (survey.market_sync_status === 'PENDING_SYNC') {
    await markMarketSynced(survey);
  }
}

// Plot name, market or spray schedule changed after the survey was sent. Only
// these columns, so a newer lab result or approval is never put back.
async function pushMarket(survey: FieldSurveyRecord): Promise<void> {
  const { error } = await supabase
    .from('field_surveys')
    .update({
      plot_name: trunc(survey.plot_name, 64),
      sampling_status: survey.sampling_status,
      spray_schedule: survey.spray_schedule,
    })
    .eq('survey_id', survey.survey_id);
  if (error) throw error;
  await markMarketSynced(survey);
}

// Lab residue result recorded after the survey already synced.
async function pushLabResult(survey: FieldSurveyRecord): Promise<void> {
  const report = await waitingFile('pcra_pdf_local_uri', survey.survey_id, survey.pcra_pdf_url ? null : survey.pcra_pdf_local_uri);
  if (report.lost) survey = { ...survey, pcra_pdf_local_uri: null, pcra_pdf_name: null };
  const { error } = await supabase
    .from('field_surveys')
    .update({
      pcra_status: survey.pcra_status,
      lab_name: trunc(survey.lab_name, 128),
      lab_sample_id: trunc(survey.lab_sample_id, 32),
      // Empty until a new report is up, or after "take another sample", so nobody opens the old one by mistake.
      ...(survey.pcra_pdf_local_uri || survey.pcra_status === 'PENDING' ? { pcra_pdf_url: survey.pcra_pdf_url } : {}),
    })
    .eq('survey_id', survey.survey_id);
  if (error) throw error;
  // The result first: a large report on a weak signal must not hold it back.
  let pdfUrl = survey.pcra_pdf_url;
  if (report.file) {
    pdfUrl = await uploadReport(survey, report.file);
    const { error: e2 } = await supabase.from('field_surveys').update({ pcra_pdf_url: pdfUrl }).eq('survey_id', survey.survey_id);
    if (e2) throw e2;
  }
  await markLabSynced(survey, pdfUrl);
}

async function pushReview(survey: FieldSurveyRecord): Promise<void> {
  const { error } = await supabase
    .from('field_surveys')
    .update({
      review_status: survey.review_status,
      review_notes: survey.review_notes,
      reviewed_by: trunc(survey.reviewed_by, 128),
      reviewed_at: survey.reviewed_at,
    })
    .eq('survey_id', survey.survey_id);
  if (error) throw error;
  await markReviewSynced(survey.survey_id);
}

async function pushPreSampling(record: PreSamplingSurveyRecord): Promise<void> {
  const { error } = await supabase.from('pre_sampling_surveys').upsert({
    pre_sampling_id: record.pre_sampling_id,
    field_survey_id: record.field_survey_id,
    surveyor_user_id: trunc(record.surveyor_user_id, 32),
    sampling_date: record.sampling_date,
    direct_farmer_name_mr: trunc(record.direct_farmer_name_mr, 128),
    plot_guard_type: record.plot_guard_type,
    sugar_reading: record.sugar_reading,
    expected_produce_quality: record.expected_produce_quality,
    local_market_percentage: record.local_market_percentage,
    fixed_sampling_date: record.fixed_sampling_date,
    decision: record.decision,
    decision_notes: record.decision_notes,
    notify_sent: record.notify_sent,
    synced_to_server: true,
  }, { onConflict: 'pre_sampling_id' });
  if (error) throw error;
  await markPreSamplingSynced(record.pre_sampling_id);
}

async function pushSamplingPurchase(record: SamplingPurchaseRecord): Promise<void> {
  const { error } = await supabase.from('sampling_purchases').upsert({
    sampling_purchase_id: record.sampling_purchase_id,
    pre_sampling_id: record.pre_sampling_id,
    representative_name: truncStr(record.representative_name, 128),
    registration_number: trunc(record.registration_number, 64),
    seal_number: trunc(record.seal_number, 64),
    sample_report_ref: trunc(record.sample_report_ref, 64),
    decision: record.decision,
    decision_reason: record.decision_reason,
    rate_per_kg: record.rate_per_kg,
    sms_confirmation_sent: record.sms_confirmation_sent,
    synced_to_server: true,
  }, { onConflict: 'sampling_purchase_id' });
  if (error) throw error;
  await markSamplingPurchaseSynced(record.sampling_purchase_id);
}

async function pushPreHarvest(record: PreHarvestSurveyRecord): Promise<void> {
  // Upsert: a plan corrected later (Correct) is sent again.
  const { error } = await supabase.from('pre_harvest_surveys').upsert({
    pre_harvest_id: record.pre_harvest_id,
    sampling_purchase_id: record.sampling_purchase_id,
    responsible_person: truncStr(record.responsible_person, 128),
    vehicle_type: record.vehicle_type,
    number_of_men: record.number_of_men,
    standard_procedures: record.standard_procedures,
    harvest_days_from_now: record.harvest_days_from_now,
    scheduled_harvest_date: record.scheduled_harvest_date,
    gate_pass_number: trunc(record.gate_pass_number, 64),
    gate_pass_issued: record.gate_pass_issued,
    planned_crates: record.planned_crates ?? null,
    notes: record.notes,
    synced_to_server: true,
  }, { onConflict: 'pre_harvest_id' });
  if (error) throw error;
  await markPreHarvestSynced(record.pre_harvest_id);
}

async function pushHarvestLog(r: HarvestLogRecord): Promise<void> {
  const { error } = await supabase.from('harvest_logs').upsert({
    harvest_id: r.harvest_id,
    pre_harvest_id: r.pre_harvest_id,
    team_leader_name: truncStr(r.team_leader_name, 128),
    instructions: r.instructions,
    departure_time: r.departure_time,
    arrival_time: r.arrival_time,
    gps_lat: r.gps_lat,
    gps_lng: r.gps_lng,
    seal_number: trunc(r.seal_number, 64),
    crates_harvested: r.crates_harvested,
    qc_notes: r.qc_notes,
    watch_out: trunc(r.watch_out ?? null, 128),
    watch_out_note: trunc(r.watch_out_note ?? null, 256),
    created_at: r.created_at,
    synced_to_server: true,
  }, { onConflict: 'harvest_id' });
  if (error) throw error;
  await markHarvestLogSynced(r.harvest_id);
}

async function pushPackhouseInward(r: PackhouseInwardRecord): Promise<void> {
  const { error } = await supabase.from('packhouse_inward').upsert({
    inward_lot_id: r.inward_lot_id,
    harvest_id: r.harvest_id,
    vehicle_number: truncStr(r.vehicle_number, 20),
    crate_count: r.crate_count,
    gross_weight_kg: r.gross_weight_kg,
    tare_weight_kg: r.tare_weight_kg,
    net_weight_kg: r.net_weight_kg,
    pulp_temp_celsius: r.pulp_temp_celsius,
    sample_brix: r.sample_brix,
    assigned_holding_room: r.assigned_holding_room,
    lot_number: trunc(r.lot_number, 64),
    ggn_code: trunc(r.ggn_code, 13),
    mh_code: trunc(r.mh_code, 32),
    l_code: trunc(r.l_code, 64),
    sent_to_packing_at: r.sent_to_packing_at ?? null,
    slip_number: trunc(r.slip_number ?? null, 16),
    watch_out: trunc(r.watch_out ?? null, 256),
    watch_out_note: trunc(r.watch_out_note ?? null, 256),
    deduction_pct: r.deduction_pct ?? null,
    // Without it the server put its own time, and that came back to every phone.
    received_timestamp: r.received_timestamp,
    truck_in_at: r.truck_in_at ?? null,
    truck_out_at: r.truck_out_at ?? null,
    synced_to_server: true,
  }, { onConflict: 'inward_lot_id' });
  if (error) throw error;
  await markPackhouseInwardSynced(r.inward_lot_id);
  if (r.sent_sync_status === 'PENDING_SYNC') await markSentToPackingSynced(r.inward_lot_id);
}

async function pushBeltEvent(r: BeltEventRecord): Promise<void> {
  const { error } = await supabase.from('belt_events').upsert({
    belt_event_id: r.belt_event_id,
    inward_lot_id: r.inward_lot_id,
    belt_no: r.belt_no,
    event: r.event,
    reason: r.reason ? r.reason.slice(0, 128) : null,
    packing_order_id: r.packing_order_id ?? null,
    at: r.at,
    created_at: r.created_at,
  }, { onConflict: 'belt_event_id' });
  if (error) throw error;
  await markBeltEventSynced(r.belt_event_id);
}

async function pushRejectionMark(r: RejectionMarkRecord): Promise<void> {
  const { error } = await supabase.from('rejection_marks').upsert({
    mark_id: r.mark_id,
    inward_lot_id: r.inward_lot_id,
    level: r.level,
    at: r.at,
    created_at: r.created_at,
  }, { onConflict: 'mark_id' });
  if (error) throw error;
  await markRejectionMarkSynced(r.mark_id);
}

async function pushImporterQc(r: ImporterQcRecord): Promise<void> {
  const { error } = await supabase.from('importer_qc').upsert({
    importer_qc_id: r.importer_qc_id,
    dispatch_id: r.dispatch_id,
    lot_ids: trunc(r.lot_ids, 1024),
    report_ref: trunc(r.report_ref, 64),
    inspected_on: r.inspected_on,
    inspected_by: trunc(r.inspected_by, 128),
    cartons: r.cartons,
    score_low: r.score_low,
    score_high: r.score_high,
    storage: trunc(r.storage, 16),
    issues: trunc(r.issues, 256),
    brix_avg: r.brix_avg,
    berry_mm_avg: r.berry_mm_avg,
    carton_kg_avg: r.carton_kg_avg,
    pulp_c: r.pulp_c,
    firm_pct: r.firm_pct,
    berry_drop: trunc(r.berry_drop, 64),
    cracking: trunc(r.cracking, 64),
    shrivel: trunc(r.shrivel, 64),
    decay: trunc(r.decay, 64),
    remarks: trunc(r.remarks, 1024),
    created_at: r.created_at,
  }, { onConflict: 'importer_qc_id' });
  if (error) throw error;
  await markImporterQcSynced(r.importer_qc_id);
}

async function pushWeighRound(r: WeighRoundRecord): Promise<void> {
  const { error } = await supabase.from('weigh_rounds').upsert({
    weigh_round_id: r.weigh_round_id,
    inward_lot_id: r.inward_lot_id,
    round_no: r.round_no,
    crates: r.crates,
    gross_kg: r.gross_kg,
    removed_at: r.removed_at ?? null,
    created_at: r.created_at,
  }, { onConflict: 'weigh_round_id' });
  if (error) throw error;
  await markWeighRoundSynced(r.weigh_round_id);
}

// Sent up to the packhouse, or the truck left, after the lot row already synced.
// Only what this phone knows: an empty time never wipes another phone's.
async function pushSentToPacking(r: PackhouseInwardRecord): Promise<void> {
  const { error } = await supabase
    .from('packhouse_inward')
    .update({
      ...(r.sent_to_packing_at ? { sent_to_packing_at: r.sent_to_packing_at } : {}),
      ...(r.truck_out_at ? { truck_out_at: r.truck_out_at } : {}),
    })
    .eq('inward_lot_id', r.inward_lot_id);
  if (error) throw error;
  await markSentToPackingSynced(r.inward_lot_id);
}

async function pushPackhouseQc(r: PackhouseQcRecord): Promise<void> {
  const { error } = await supabase.from('packhouse_qc').upsert({
    packhouse_qc_id: r.packhouse_qc_id,
    inward_lot_id: r.inward_lot_id,
    berries_rejected_kg: r.berries_rejected_kg,
    bunch_rejected_kg: r.bunch_rejected_kg,
    conveyor_belt: trunc(r.conveyor_belt, 16),
    sticker_printed: r.sticker_printed,
    notes: r.notes,
    brix: r.brix ?? null,
    berry_size_mm: r.berry_size_mm ?? null,
    colour: trunc(r.colour, 32),
    pulp_temp_c: r.pulp_temp_c ?? null,
    defects: trunc(r.defects, 128),
    checked_by: trunc(r.checked_by, 128),
    created_at: r.created_at,
    synced_to_server: true,
  }, { onConflict: 'packhouse_qc_id' });
  if (error) throw error;
  await markPackhouseQcSynced(r.packhouse_qc_id);
}

async function pushPackingOrder(r: PackingOrderRecord): Promise<void> {
  const { error } = await supabase.from('packing_orders').upsert({
    packing_order_id: r.packing_order_id,
    buyer: trunc(r.buyer, 128),
    country: trunc(r.country, 64),
    box_kg: r.box_kg,
    box_label: trunc(r.box_label, 64),
    pack_style: r.pack_style,
    target_pallets: r.target_pallets,
    target_boxes: r.target_boxes,
    due_date: r.due_date,
    dispatch_id: r.dispatch_id,
    container_number: trunc(r.container_number, 11),
    notes: trunc(r.notes, 256),
    size_code: trunc(r.size_code ?? null, 16),
    status: r.status,
    created_at: r.created_at,
  }, { onConflict: 'packing_order_id' });
  if (error) throw error;
  await markPackingOrderSynced(r.packing_order_id, { status: r.status });
}

async function pushDayReject(r: DayRejectRecord): Promise<void> {
  const { error } = await supabase.from('day_rejects').upsert({
    day_reject_id: r.day_reject_id,
    reject_date: r.reject_date,
    slip_number: trunc(r.slip_number, 16),
    buyer_name: trunc(r.buyer_name, 128),
    total_kg: r.total_kg,
    rate_per_kg: r.rate_per_kg,
    notes: trunc(r.notes, 256),
    created_at: r.created_at,
  }, { onConflict: 'day_reject_id' });
  if (error) throw error;
  await markDayRejectSynced(r.day_reject_id);
}

async function pushDayRejectRound(r: DayRejectRoundRecord): Promise<void> {
  const { error } = await supabase.from('day_reject_rounds').upsert({
    round_id: r.round_id,
    day_reject_id: r.day_reject_id,
    round_no: r.round_no,
    kg: r.kg,
    created_at: r.created_at,
  }, { onConflict: 'round_id' });
  if (error) throw error;
  await markDayRejectRoundSynced(r.round_id);
}

async function pushLabSample(r: LabSampleRecord): Promise<void> {
  const yes = (v: number | null) => (v === null ? null : Boolean(v));
  let photoUrl = r.seal_photo_url;
  const photo = await waitingFile('seal_photo_local_uri', r.sample_id, photoUrl ? null : r.seal_photo_local_uri);
  if (photo.lost) r = { ...r, seal_photo_local_uri: null };
  if (photo.file) {
    photoUrl = await uploadFile('survey-photos', photo.file, `seal-${r.sample_id}-${Date.now().toString(36)}.jpg`, 'image/jpeg');
  }
  const { error } = await supabase.from('lab_samples').upsert({
    sample_id: r.sample_id,
    survey_id: r.survey_id,
    willing: Boolean(r.willing),
    planned_date: r.planned_date,
    lab_name: trunc(r.lab_name, 128),
    instructions: trunc(r.instructions, 256),
    instructions_note: trunc(r.instructions_note, 256),
    sample_date: r.sample_date,
    reg_4b: trunc(r.reg_4b, 64),
    mh_code: trunc(r.mh_code, 32),
    slip_no: trunc(r.slip_no, 32),
    seal_1: trunc(r.seal_1, 32),
    seal_2: trunc(r.seal_2, 32),
    seal_3: trunc(r.seal_3, 32),
    seal_4: trunc(r.seal_4, 32),
    gps_lat: r.gps_lat,
    gps_lng: r.gps_lng,
    spray_received: yes(r.spray_received),
    map_received: yes(r.map_received),
    payment_received: yes(r.payment_received),
    payment_method: r.payment_method,
    payment_ref: trunc(r.payment_ref, 64),
    payment_amount: r.payment_amount,
    notes: trunc(r.notes, 512),
    recorded_by: trunc(r.recorded_by, 128),
    ...(photo.lost ? {} : { seal_photo_url: photoUrl }),
    created_at: r.created_at,
  }, { onConflict: 'sample_id' });
  if (error) throw error;
  await markLabSampleSynced(r, photoUrl);
}

async function pushGatePass(r: GatePassRecord): Promise<void> {
  const { error } = await supabase.from('gate_passes').upsert({
    pass_id: r.pass_id,
    pre_harvest_id: r.pre_harvest_id,
    pass_no: truncStr(r.pass_no, 16),
    pass_date: r.pass_date,
    truck_no: trunc(r.truck_no, 20),
    driver_name: trunc(r.driver_name, 128),
    driver_phone: trunc(r.driver_phone, 20),
    crates: r.crates,
    lab_seal: trunc(r.lab_seal, 160),
    instructions: trunc(r.instructions, 256),
    instructions_note: trunc(r.instructions_note, 256),
    cancelled: Boolean(r.cancelled),
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'pass_id' });
  if (error) throw error;
  await markGatePassSynced(r);
}

async function pushPlotEnd(r: PlotEndRecord): Promise<void> {
  const { error } = await supabase.from('plot_ends').upsert({
    plot_end_id: r.plot_end_id,
    survey_id: r.survey_id,
    ended_date: r.ended_date,
    note: trunc(r.note, 256),
    reopened: Boolean(r.reopened),
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'plot_end_id' });
  if (error) throw error;
  await markPlotEndSynced(r);
}

async function pushLotReject(r: LotRejectRecord): Promise<void> {
  const { error } = await supabase.from('lot_rejects').upsert({
    reject_id: r.reject_id,
    inward_lot_id: r.inward_lot_id,
    kg: r.kg,
    weighed_at: r.weighed_at,
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'reject_id' });
  if (error) throw error;
  await markLotRejectSynced(r.reject_id);
}

async function pushLotPlan(r: LotPlanRecord): Promise<void> {
  const { error } = await supabase.from('lot_plans').upsert({
    plan_id: r.plan_id,
    inward_lot_id: r.inward_lot_id,
    belts: trunc(r.belts, 32),
    packs: trunc(r.packs, 128),
    sticker: r.sticker,
    note: trunc(r.note, 256),
    run_order: r.run_order ?? null,
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'plan_id' });
  if (error) throw error;
  await markLotPlanSynced(r);
}

async function pushFarmVisit(r: FarmVisitRecord): Promise<void> {
  const { error } = await supabase.from('farm_visits').upsert({
    visit_id: r.visit_id,
    survey_id: r.survey_id,
    kind: r.kind,
    visit_date: r.visit_date,
    pulp_brix: r.pulp_brix,
    berry_diameter_mm: r.berry_diameter_mm,
    seen: trunc(r.seen ?? null, 128),
    notes: trunc(r.notes, 512),
    next_date: r.next_date,
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'visit_id' });
  if (error) throw error;
  await markFarmVisitSynced(r);
}

async function pushRoom(r: PrecoolRoomRecord): Promise<void> {
  const { error } = await supabase.from('precool_rooms').upsert({
    room_id: r.room_id,
    name: trunc(r.name, 64),
    lanes: r.lanes,
    spots: r.spots,
    active: r.active,
    created_at: r.created_at,
  }, { onConflict: 'room_id' });
  if (error) throw error;
  await markRoomSynced(r.room_id, { name: r.name, lanes: r.lanes, spots: r.spots, active: r.active });
}

async function pushMaterial(r: PackingMaterialRecord): Promise<void> {
  const { error } = await supabase.from('packing_materials').upsert({
    material_id: r.material_id,
    name: trunc(r.name, 64),
    unit: trunc(r.unit, 16),
    low_at: r.low_at,
    notes: trunc(r.notes, 256),
    used_for: r.used_for ?? null,
    auto_from: r.auto_from ?? null,
    created_at: r.created_at,
  }, { onConflict: 'material_id' });
  if (error) throw error;
  await markMaterialSynced(r.material_id, { name: r.name, low_at: r.low_at, used_for: r.used_for, auto_from: r.auto_from });
}

async function pushMaterialMove(r: MaterialMoveRecord): Promise<void> {
  const { error } = await supabase.from('material_moves').upsert({
    move_id: r.move_id,
    material_id: r.material_id,
    kind: r.kind,
    qty: r.qty,
    moved_at: r.moved_at,
    supplier: trunc(r.supplier, 128),
    slip_number: trunc(r.slip_number, 32),
    notes: trunc(r.notes, 256),
    recorded_by: trunc(r.recorded_by, 128),
    created_at: r.created_at,
  }, { onConflict: 'move_id' });
  if (error) throw error;
  await markMaterialMoveSynced(r.move_id);
}

async function pushPalletRecord(r: PalletRecord): Promise<void> {
  const { error } = await supabase.from('pallet_records').upsert({
    pallet_id: r.pallet_id,
    packhouse_qc_id: r.packhouse_qc_id,
    grade_category: r.grade_category,
    package_type: trunc(r.package_type, 64),
    total_boxes_packed: r.total_boxes_packed,
    antiroom_notes: r.antiroom_notes,
    pallet_number: trunc(r.pallet_number, 16),
    signed_by: trunc(r.signed_by, 128),
    pulp_temp_celsius: r.pulp_temp_celsius,
    packed_timestamp: r.packed_timestamp,
    packing_order_id: r.packing_order_id ?? null,
    box_capacity: r.box_capacity ?? null,
    label_state: r.label_state ?? null,
    box_gross_kg: r.box_gross_kg ?? null,
    synced_to_server: true,
  }, { onConflict: 'pallet_id' });
  if (error) throw error;
  await markPalletRecordSynced(r.pallet_id);
}

async function pushPalletLine(r: PalletLineRecord): Promise<void> {
  const { error } = await supabase.from('pallet_lines').upsert({
    pallet_line_id: r.pallet_line_id,
    pallet_id: r.pallet_id,
    inward_lot_id: r.inward_lot_id,
    size_code: trunc(r.size_code, 16),
    boxes: r.boxes,
    layer_no: trunc(r.layer_no, 16),
    box_kg: r.box_kg ?? null,
    created_at: r.created_at,
  }, { onConflict: 'pallet_line_id' });
  if (error) throw error;
  await markPalletLineSynced(r.pallet_line_id);
}

async function pushContainerPallet(r: ContainerPalletRecord): Promise<void> {
  // Upsert: the same row comes back when a pallet is taken out of a
  // container (removed_at set) or loaded back in (removed_at cleared).
  const { error } = await supabase.from('dispatch_pallet_mapping').upsert(
    {
      dispatch_id: r.dispatch_id,
      pallet_id: r.pallet_id,
      pallet_position_in_container: r.pallet_position,
      created_at: r.created_at,
      removed_at: r.removed_at ?? null,
      is_mini_pallet: r.is_mini_pallet ?? null,
      device_note: trunc(r.device_note ?? null, 128),
    },
    { onConflict: 'dispatch_id,pallet_id' }
  );
  if (error) throw error;
  await markContainerPalletSynced(r.dispatch_id, r.pallet_id, {
    is_mini_pallet: r.is_mini_pallet ?? null,
    device_note: r.device_note ?? null,
    removed_at: r.removed_at ?? null,
  });
}

async function pushColdChainLog(r: ColdChainLogRecord): Promise<void> {
  const { error } = await supabase.from('cold_chain_logs').upsert({
    cold_chain_id: r.cold_chain_id,
    pallet_id: r.pallet_id,
    stage: r.stage,
    grid_position: trunc(r.grid_position, 32),
    temp_celsius: r.temp_celsius,
    entry_time: r.entry_time,
    exit_time: r.exit_time,
    target_temp_celsius: r.target_temp_celsius ?? null,
    exit_temp_celsius: r.exit_temp_celsius ?? null,
    moisture_level: r.moisture_level ?? null,
    round_no: r.round_no ?? null,
    room_id: trunc(r.room_id ?? null, 32),
    created_at: r.created_at,
    synced_to_server: true,
  }, { onConflict: 'cold_chain_id' });
  if (error) throw error;
  await markColdChainLogSynced(r.cold_chain_id, r.exit_time);
}

async function pushContainerDispatch(r: ContainerDispatchRecord): Promise<void> {
  const { error } = await supabase.from('container_dispatches').upsert({
    dispatch_id: r.dispatch_id,
    loading_date: r.loading_date,
    loading_number: trunc(r.loading_number, 64),
    destination_market: truncStr(r.destination_market, 64),
    container_number: truncStr(r.container_number, 11),
    box_type: trunc(r.box_type, 64),
    reefer_set_temp_celsius: r.reefer_set_temp_celsius,
    fresh_air_vent_cmh: r.fresh_air_vent_cmh,
    logger_1_id: trunc(r.logger_1_id, 32),
    logger_2_id: trunc(r.logger_2_id, 32),
    rfid_seal_number: trunc(r.rfid_seal_number, 32),
    phytosanitary_cert_number: trunc(r.phytosanitary_cert_number, 64),
    invoice_number: trunc(r.invoice_number, 64),
    supervisor_name: trunc(r.supervisor_name, 128),
    bill_of_lading: trunc(r.bill_of_lading ?? null, 64),
    vessel_voyage: trunc(r.vessel_voyage ?? null, 64),
    pallet_capacity: r.pallet_capacity ?? null,
    consignee: trunc(r.consignee ?? null, 255),
    pol: trunc(r.pol ?? null, 64),
    pod: trunc(r.pod ?? null, 64),
    shipping_line: trunc(r.shipping_line ?? null, 64),
    booking_ref: trunc(r.booking_ref ?? null, 64),
    etd: r.etd ?? null,
    eta: r.eta ?? null,
    sender_ref: trunc(r.sender_ref ?? null, 64),
    container_type: trunc(r.container_type ?? null, 32),
    approved_by: trunc(r.approved_by ?? null, 128),
    approved_at: r.approved_at ?? null,
    dispatch_timestamp: r.dispatch_timestamp,
    synced_to_server: true,
  }, { onConflict: 'dispatch_id' });
  if (error) throw error;
  await markContainerDispatchSynced(r.dispatch_id, { approved_at: r.approved_at ?? null, approved_by: r.approved_by ?? null });
}

async function pushRecordEdit(r: RecordEditRow): Promise<void> {
  // History is add-only on the server: a line already there is left as it is.
  const { error } = await supabase.from('record_edits').upsert({
    edit_id: r.edit_id,
    table_name: r.table_name,
    record_id: r.record_id,
    column_name: r.column_name,
    old_value: r.old_value,
    new_value: r.new_value,
    note: r.note,
    edited_at: r.edited_at,
    edited_by: trunc(r.edited_by, 128),
  }, { onConflict: 'edit_id', ignoreDuplicates: true });
  if (error) throw error;
  await markRecordEditSynced(r.edit_id);
}

async function pushContainerEvent(r: ContainerEventRow): Promise<void> {
  const { error } = await supabase.from('container_pallet_events').upsert({
    event_id: r.event_id,
    dispatch_id: r.dispatch_id,
    pallet_id: r.pallet_id,
    action: r.action,
    position: r.position,
    event_at: r.event_at,
  }, { onConflict: 'event_id', ignoreDuplicates: true });
  if (error) throw error;
  await markContainerEventSynced(r.event_id);
}

async function pushAll<T>(
  items: T[],
  push: (item: T) => Promise<void>,
  idOf: (item: T) => string
): Promise<{ pushed: number; errors: string[] }> {
  let pushed = 0;
  const errors: string[] = [];
  for (const item of items) {
    try {
      await push(item);
      pushed += 1;
    } catch (e) {
      errors.push(`${idOf(item)}: ${errorMessage(e)}`);
    }
  }
  return { pushed, errors };
}

/** `push`: send what waits. `pull`: fetch other phones' records. When each is due: syncTiming.ts. */
export async function runSync(opts: { push?: boolean; pull?: boolean } = {}): Promise<SyncResult> {
  const errors: string[] = [];
  const nothing = (why?: string): SyncResult => ({
    pulled: 0, pushedSurveys: 0, pushedReviews: 0, pushedLabResults: 0, pushedPreSampling: 0,
    pushedPurchases: 0, pushedPreHarvest: 0, pushedHarvest: 0, pushedInward: 0,
    pushedPackhouseQc: 0, pushedPallets: 0, pushedPalletLines: 0, pushedColdChain: 0,
    pushedDispatches: 0, pushedContainerPallets: 0,
    errors: why ? [why] : [],
  });
  // Local-only mode (see supabase.ts): nothing to send or fetch.
  if (!SYNC_ENABLED) return nothing();
  // Sending and fetching need the logged-in person's server login.
  if (!(await haveServerLogIn())) return nothing('notLoggedIn');

  const fetchOthers = async (): Promise<number> => {
    if (!opts.pull) return 0;
    try {
      const r = await pullChanges();
      errors.push(...r.failed.map((f) => `fetched ${f}`));
      return r.written;
    } catch (e) {
      errors.push(`fetch: ${errorMessage(e)}`);
      return 0;
    }
  };
  if (opts.push === false) {
    const pulled = await fetchOthers();
    return { ...nothing(), pulled, errors };
  }

  // Farmers added on this phone first: surveys point at them.
  // A refused farmer (say, MH code already on the server from another
  // phone) stays pending and is reported, else his surveys fail with no cause.
  const farmers = await pushAll(await getPendingFarmers(), pushFarmer, (f) => f.farmer_id);
  const surveys = await pushAll(await getPendingSurveys(), pushSurvey, (s) => s.survey_id);
  const reviews = await pushAll(await getPendingReviewSyncs(), pushReview, (s) => s.survey_id);
  const labResults = await pushAll(await getPendingLabSyncs(), pushLabResult, (s) => s.survey_id);
  const markets = await pushAll(await getPendingMarketSyncs(), pushMarket, (s) => s.survey_id);
  const preSampling = await pushAll(
    await getPendingPreSamplingSurveys(),
    pushPreSampling,
    (p) => p.pre_sampling_id
  );
  const purchases = await pushAll(
    await getPendingSamplingPurchases(),
    pushSamplingPurchase,
    (p) => p.sampling_purchase_id
  );
  const preHarvest = await pushAll(
    await getPendingPreHarvestSurveys(),
    pushPreHarvest,
    (p) => p.pre_harvest_id
  );
  const harvest = await pushAll(await getPendingHarvestLogs(), pushHarvestLog, (r) => r.harvest_id);
  const inward = await pushAll(await getPendingPackhouseInward(), pushPackhouseInward, (r) => r.inward_lot_id);
  const weighRounds = await pushAll(await getPendingWeighRounds(), pushWeighRound, (r) => r.weigh_round_id);
  const sentUp = await pushAll(await getPendingSentToPacking(), pushSentToPacking, (r) => r.inward_lot_id);
  // Orders before the belt taps and pallets that point at them.
  const packingOrders = await pushAll(await getPendingPackingOrders(), pushPackingOrder, (r) => r.packing_order_id);
  const dayRejects = await pushAll(await getPendingDayRejects(), pushDayReject, (r) => r.day_reject_id);
  const dayRejectRounds = await pushAll(await getPendingDayRejectRounds(), pushDayRejectRound, (r) => r.round_id);
  const farmVisits = await pushAll(await getPendingFarmVisits(), pushFarmVisit, (r) => r.visit_id);
  const gatePasses = await pushAll(await getPendingGatePasses(), pushGatePass, (r) => r.pass_id);
  const plotEnds = await pushAll(await getPendingPlotEnds(), pushPlotEnd, (r) => r.plot_end_id);
  const lotPlans = await pushAll(await getPendingLotPlans(), pushLotPlan, (r) => r.plan_id);
  const lotRejects = await pushAll(await getPendingLotRejects(), pushLotReject, (r) => r.reject_id);
  const labSamples = await pushAll(await getPendingLabSamples(), pushLabSample, (r) => r.sample_id);
  const rooms = await pushAll(await getPendingRooms(), pushRoom, (r) => r.room_id);
  const materials = await pushAll(await getPendingMaterials(), pushMaterial, (r) => r.material_id);
  const materialMoves = await pushAll(await getPendingMaterialMoves(), pushMaterialMove, (r) => r.move_id);
  const beltEvents = await pushAll(await getPendingBeltEvents(), pushBeltEvent, (r) => r.belt_event_id);
  const rejectionMarks = await pushAll(await getPendingRejectionMarks(), pushRejectionMark, (r) => r.mark_id);
  const packhouseQc = await pushAll(await getPendingPackhouseQc(), pushPackhouseQc, (r) => r.packhouse_qc_id);
  // Parents before children: pallet before its lines and cold-chain logs,
  // container before the pallets loaded into it.
  const pallets = await pushAll(await getPendingPalletRecords(), pushPalletRecord, (r) => r.pallet_id);
  const palletLines = await pushAll(await getPendingPalletLines(), pushPalletLine, (r) => r.pallet_line_id);
  const coldChain = await pushAll(await getPendingColdChainLogs(), pushColdChainLog, (r) => r.cold_chain_id);
  const dispatches = await pushAll(await getPendingContainerDispatches(), pushContainerDispatch, (r) => r.dispatch_id);
  const containerPallets = await pushAll(
    await getPendingContainerPallets(),
    pushContainerPallet,
    (r) => `${r.dispatch_id}/${r.pallet_id}`
  );
  const containerEvents = await pushAll(await getPendingContainerEvents(), pushContainerEvent, (r) => r.event_id);
  // After the containers they belong to.
  const importerQc = await pushAll(await getPendingImporterQc(), pushImporterQc, (r) => r.importer_qc_id);
  // After the edited rows themselves (pushed above as upserts).
  const recordEdits = await pushAll(await getPendingRecordEdits(), pushRecordEdit, (r) => r.edit_id);

  // Fetch after sending, so this phone's own changes are already up.
  const pulled = await fetchOthers();

  return {
    pulled,
    pushedSurveys: surveys.pushed,
    pushedReviews: reviews.pushed,
    pushedLabResults: labResults.pushed,
    pushedPreSampling: preSampling.pushed,
    pushedPurchases: purchases.pushed,
    pushedPreHarvest: preHarvest.pushed,
    pushedHarvest: harvest.pushed,
    pushedInward: inward.pushed,
    pushedPackhouseQc: packhouseQc.pushed,
    pushedPallets: pallets.pushed,
    pushedPalletLines: palletLines.pushed,
    pushedColdChain: coldChain.pushed,
    pushedDispatches: dispatches.pushed,
    pushedContainerPallets: containerPallets.pushed,
    errors: [
      ...errors,
      ...farmers.errors,
      ...surveys.errors,
      ...reviews.errors,
      ...labResults.errors,
      ...markets.errors,
      ...preSampling.errors,
      ...purchases.errors,
      ...preHarvest.errors,
      ...harvest.errors,
      ...inward.errors,
      ...weighRounds.errors,
      ...sentUp.errors,
      ...beltEvents.errors,
      ...rejectionMarks.errors,
      ...packingOrders.errors,
      ...dayRejects.errors,
      ...dayRejectRounds.errors,
      ...farmVisits.errors,
      ...labSamples.errors,
      ...gatePasses.errors,
      ...plotEnds.errors,
      ...lotPlans.errors,
      ...lotRejects.errors,
      ...rooms.errors,
      ...materials.errors,
      ...materialMoves.errors,
      ...containerEvents.errors,
      ...importerQc.errors,
      ...recordEdits.errors,
      ...packhouseQc.errors,
      ...pallets.errors,
      ...palletLines.errors,
      ...coldChain.errors,
      ...dispatches.errors,
      ...containerPallets.errors,
    ],
  };
}
