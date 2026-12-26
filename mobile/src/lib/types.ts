import type { PalletUse } from './materials';
import type { PackStyle } from './packing';
import type { BeltEventLite } from './belt.ts';
import type { Moisture } from './precool';
import type { SpraySchedule } from './farm.ts';

export interface FarmerRecord {
  farmer_id: string;
  full_name: string;
  phone_number: string;
  village: string;
  taluka: string;
  district: string;
  /** Given after the sample (owner, Dec 2026): null until then. */
  mh_code: string | null;
  ggn_number: string | null;
  total_acreage: number;
  grape_variety: string;
}

export type PcraStatus = 'PENDING' | 'PASSED_EU' | 'PASSED_NON_EU' | 'FAILED';

/** Where the grapes go: Europe or other countries (both need a lab sample), or Russia/Dubai/India (none). */
export type SamplingStatus = 'SAMPLING_EU' | 'SAMPLING_OTHER' | 'NON_SAMPLING';

export type SyncStatus = 'PENDING_SYNC' | 'SYNCED';

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface FieldSurveyRecord {
  survey_id: string;
  farmer_id: string;
  surveyor_user_id: string;
  inspection_date: string; // YYYY-MM-DD
  pulp_brix: number;
  berry_diameter_mm: number;
  color_rating: string;
  visual_defects: string; // comma-separated defect keys
  estimated_yield_tons: number | null;
  expected_harvest_date: string | null; // YYYY-MM-DD
  photo_local_uri: string | null;
  photo_compressed_url: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  lab_sample_id: string | null;
  lab_name: string | null;
  pcra_pdf_local_uri: string | null;
  pcra_pdf_name: string | null;
  pcra_pdf_url: string | null;
  pcra_status: PcraStatus;
  sync_status: SyncStatus;
  created_at: string; // ISO timestamp
  bunches_per_vine: number | null; // "Ghad Sankhya": average export bunches on one plant
  approx_total_bunches: number | null; // plant_count x bunches_per_vine, when both are known
  // The plants on the plot (owner, 23 Dec 2026).
  plants_per_vine: number | null;
  plant_spacing: string | null; // feet, '9 x 5': between rows x between plants
  plant_count: number | null;
  sampling_status: SamplingStatus | null;
  plot_name: string | null; // each plot of a farmer has its own rate (owner, Dec 2026)
  spray_schedule: SpraySchedule | null; // is it followed for Europe
  // Farm approve/reject gate (Trello "Stages" step 2)
  review_status: ReviewStatus;
  review_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null; // ISO timestamp
  review_sync_status: SyncStatus; // review can be synced after the survey row already synced
  // Lab residue result recorded later (the lab replies after the survey).
  lab_sync_status: SyncStatus;
  lab_result_at: string | null;
  // Plot name, market or spray schedule changed after the survey was sent.
  market_sync_status: SyncStatus;
}

// Joined view used by the review list screen: a field survey plus the
// grower details needed to display it without a second lookup.
export interface FieldSurveyWithFarmer extends FieldSurveyRecord {
  farmer_full_name: string;
  farmer_mh_code: string | null;
  farmer_ggn_number: string | null;
  farmer_phone_number: string;
  farmer_village: string;
  farmer_total_acreage: number;
  farmer_grape_variety: string;
  has_pre_sampling: number; // SQLite has no boolean type; 0 or 1
  pre_sampling_id: string | null;
  pre_sampling_decision: PreSamplingDecision | null;
  /** Stage 6: why the plot was dropped at pre-sampling / not bought (may be empty). */
  pre_sampling_notes?: string | null;
  purchase_reason?: string | null;
  has_sampling_purchase: number; // 0 or 1
  sampling_purchase_id: string | null;
  purchase_decision: PurchaseDecision | null;
  has_pre_harvest: number; // 0 or 1
  pre_harvest_id: string | null;
  // From the harvest on, a farm can send several trips; these are
  // "any trip" flags. The trips themselves come from getHarvestTrips().
  harvest_count: number;
  has_harvest: number;
  has_inward: number;
  has_packhouse_qc: number;
  has_trip_awaiting_unloading: number;
  has_lot_awaiting_qc: number;
  /** 'YYYY-MM-DD' from the pre-harvest plan, if there is one. */
  scheduled_harvest_date: string | null;
  /** The day the plot was ended (End plot), unless it was opened again. Its harvest, gate passes and visits are over. */
  plot_ended_date: string | null;
  has_pallet: number;
  /** Some lot passed QC but isn't on any pallet card yet. */
  has_lot_awaiting_pallet: number;
  /** Weighed, waiting to go up for packing. */
  has_lot_in_grids: number;
  /** Up for packing, not on a pallet yet. */
  has_lot_at_packing: number;
  /** Some lot isn't (fully) in a container yet. */
  has_lot_not_loaded: number;
  has_precooling: number;
  has_cold_storage: number;
  has_dispatch: number;
}

/** One harvest trip (truck) and the lot it became at the packhouse. */
export interface HarvestTripRow {
  harvest_id: string;
  pre_harvest_id: string;
  created_at: string;
  team_leader_name: string;
  departure_time: string | null;
  inward_lot_id: string | null;
  l_code: string | null;
  lot_number: string | null;
  net_weight_kg: number | null;
  received_timestamp: string | null;
  assigned_holding_room: string | null;
  sent_to_packing_at: string | null;
  qc_done: number;
  /** 1 once any of this lot's boxes are on a pallet card. */
  on_pallet: number;
  /** The lot's latest belt tap (lib/belt.ts), null before any. */
  belt_event: 'ON' | 'PAUSE' | 'FINISH' | null;
  belt_no: number | null;
  /** Every belt it is on now, "1, 2"; empty when on none. */
  belts_on: string;
  belt_at: string | null;
  belt_reason: string | null;
  vehicle_number: string | null;
  truck_in_at: string | null;
  truck_out_at: string | null;
  rejects_weighed: number;
}

export type PlotGuardType = 'POUCH' | 'PUNNET' | 'MIX';
export type ExpectedProduceQuality = 'EU_PREMIUM' | 'NON_EU_COMMERCIAL' | 'DOMESTIC' | 'LIKELY_DISCARD';
export type PreSamplingDecision = 'FINALIZED' | 'REJECTED';

export interface PreSamplingSurveyRecord {
  pre_sampling_id: string;
  field_survey_id: string;
  surveyor_user_id: string;
  sampling_date: string; // YYYY-MM-DD
  direct_farmer_name_mr: string | null;
  plot_guard_type: PlotGuardType | null;
  sugar_reading: number | null;
  expected_produce_quality: ExpectedProduceQuality | null;
  local_market_percentage: number | null;
  fixed_sampling_date: string | null; // YYYY-MM-DD — date the actual sampling event is fixed for
  decision: PreSamplingDecision;
  decision_notes: string | null;
  notify_sent: boolean;
  sync_status: SyncStatus;
  created_at: string; // ISO timestamp
}

export type PurchaseDecision = 'BOUGHT' | 'NOT_BOUGHT';

export interface SamplingPurchaseRecord {
  sampling_purchase_id: string;
  pre_sampling_id: string;
  representative_name: string;
  registration_number: string | null;
  seal_number: string | null;
  sample_report_ref: string | null;
  decision: PurchaseDecision;
  decision_reason: string;
  rate_per_kg: number | null;
  sms_confirmation_sent: boolean;
  sync_status: SyncStatus;
  created_at: string; // ISO timestamp
}

export type VehicleType = 'INTERNAL' | 'EXTERNAL';

export interface PreHarvestSurveyRecord {
  pre_harvest_id: string;
  sampling_purchase_id: string;
  responsible_person: string;
  vehicle_type: VehicleType | null;
  number_of_men: number | null;
  standard_procedures: string | null;
  harvest_days_from_now: number | null;
  scheduled_harvest_date: string; // YYYY-MM-DD
  /** Crates to take to the farm in all (22 Dec 2026). */
  planned_crates?: number | null;
  gate_pass_number: string | null;
  gate_pass_issued: boolean;
  notes: string | null;
  sync_status: SyncStatus;
  created_at: string; // ISO timestamp
}

// Home screen: what needs action at each pipeline stage. Deliberately
// mirrors the "Start X" actions in ReviewListScreen — every stat is also
// a filter, not just a number.
export type ReviewFilter =
  | 'ALL'
  | 'PENDING_REVIEW'
  | 'AWAITING_PURCHASE'
  | 'PURCHASED'
  | 'AWAITING_PRE_HARVEST'
  | 'RESIDUE_NOT_CLEARED'
  | 'HARVEST_DUE'
  | 'HARVEST_SCHEDULED'
  | 'AWAITING_HARVEST'
  | 'AWAITING_UNLOADING'
  | 'IN_GRIDS'
  | 'AT_PACKING'
  | 'AWAITING_PACKHOUSE_QC'
  | 'AWAITING_PALLETIZATION'
  | 'AWAITING_COLD_CHAIN'
  | 'AWAITING_DISPATCH'
  | 'DISPATCHED'
  | 'REJECTED_OR_NOT_BOUGHT';

/** One load into / take-out of a container (history, insert-only). */
export interface ContainerEventRow {
  event_id: string;
  dispatch_id: string;
  pallet_id: string;
  action: 'LOADED' | 'REMOVED';
  position: number | null;
  event_at: string;
  sync_status: SyncStatus;
  // Joined for display (absent on the sync query).
  container_number?: string;
  pallet_number?: string | null;
  packed_timestamp?: string;
}

/** Home's "Today" section. */
export interface TodaySummary {
  /** Harvests scheduled for today or earlier with no truck out yet. */
  harvestsDue: number;
  /** Harvest trips logged but not yet unloaded at the packhouse. */
  trucksOnTheWay: number;
  lotsReceivedToday: number;
  kgReceivedToday: number;
  /** Lots still in the holding grids: not sent up, no QC. */
  lotsInHolding: number;
  lotsAwaitingQc: number;
  palletsPackedToday: number;
  boxesPackedToday: number;
  containersLoadingToday: number;
  /** Bought farms whose residue result is still pending or failed. */
  residueNotCleared: number;
  /** Harvests scheduled before today that still have no trip. */
  harvestsOverdue: number;
  /** Trips out longer than TRUCK_LATE_HOURS and not unloaded. */
  trucksLate: number;
  /** Lots sent up longer than QC_WAIT_HOURS ago with no QC. */
  qcWaitingLong: number;
  /** When the longest-waiting of those was sent up (ISO), or null. */
  oldestQcWaitSince: string | null;
  /** Lot code of that lot. */
  oldestQcWaitLot: string | null;
  /** Lots sent up to the packhouse, QC not done. */
  lotsAtPacking: number;
  /** Pallets currently loaded in a container. */
  palletsInContainers: number;
}

export interface PipelineStats {
  pendingReview: number;
  awaitingPurchase: number;
  purchased: number;
  awaitingPreHarvest: number;
  harvestScheduled: number;
  awaitingHarvest: number;
  awaitingUnloading: number;
  awaitingPackhouseQc: number;
  awaitingPalletization: number;
  awaitingColdChain: number;
  awaitingDispatch: number;
  dispatched: number;
}

// Stage 6
export interface HarvestLogRecord {
  harvest_id: string;
  pre_harvest_id: string;
  team_leader_name: string;
  instructions: string | null;
  departure_time: string | null;
  arrival_time: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  seal_number: string | null;
  crates_harvested: number | null;
  qc_notes: string | null;
  /** Stage 6: what to watch out for on this trip ('ROT,OTHER'), and the Other note. */
  watch_out?: string | null;
  watch_out_note?: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

// Stage 7
export interface PackhouseInwardRecord {
  inward_lot_id: string;
  harvest_id: string;
  vehicle_number: string;
  crate_count: number;
  gross_weight_kg: number;
  tare_weight_kg: number;
  net_weight_kg: number;
  pulp_temp_celsius: number | null;
  sample_brix: number | null;
  assigned_holding_room: string | null;
  lot_number: string | null;
  ggn_code: string | null;
  mh_code: string | null;
  l_code: string | null;
  sync_status: SyncStatus;
  received_timestamp: string;
  /** Crates sent up from the holding grid to the packhouse (later step). */
  sent_to_packing_at?: string | null;
  sent_sync_status?: SyncStatus;
  /** Weight slip number (suggested, editable to match a paper book). */
  slip_number?: string | null;
  /** "Watch out for" ticks at the gate: comma-joined keys (lib/weighing.ts). */
  watch_out?: string | null;
  watch_out_note?: string | null;
  /** % taken off the weight after crates (7 by default). Null on slips saved before it existed. */
  deduction_pct?: number | null;
  /** When the truck came in at the factory gate and when it left (owner, 23 Dec 2026). */
  truck_in_at?: string | null;
  truck_out_at?: string | null;
}

/** One weighing of a lot's rejects. 0 kg: checked, nothing was rejected. */
export interface LotRejectRecord {
  reject_id: string;
  inward_lot_id: string;
  kg: number;
  weighed_at: string;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** The packhouse supervisor's decision for a lot (lib/lotPlan.ts). One per lot, so its id is the lot's. */
export interface LotPlanRecord {
  plan_id: string;
  inward_lot_id: string;
  /** "1, 2" */
  belts: string | null;
  /** "4.5 kg pouch, 5 kg punnet" */
  packs: string | null;
  sticker: 'WITH' | 'WITHOUT' | 'BOTH' | null;
  note: string | null;
  /** Which lot goes on the belt first (1), second (2)...; null: no order given. */
  run_order: number | null;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** One tap on the belt: on, paused or finished. seq = save order (rowid). */
export interface BeltEventRecord {
  belt_event_id: string;
  inward_lot_id: string;
  belt_no: number;
  event: 'ON' | 'PAUSE' | 'FINISH';
  reason: string | null;
  /** Packing order (stage 3); null until then. */
  packing_order_id: string | null;
  at: string;
  seq: number;
  sync_status: SyncStatus;
  created_at: string;
}

export type RejectionLevel = 'LOW' | 'MODERATE' | 'HIGH';

/** What the owner set ahead for a container: buyer, country, box, how much. */
export interface PackingOrderRecord {
  packing_order_id: string;
  buyer: string;
  country: string;
  box_kg: number | null;
  box_label: string | null;
  pack_style: PackStyle | null;
  target_pallets: number | null;
  target_boxes: number | null;
  /** 'YYYY-MM-DD' */
  due_date: string | null;
  dispatch_id: string | null;
  container_number: string | null;
  notes: string | null;
  /** The size the supervisor packs in this box (owner: XL, L...). */
  size_code?: string | null;
  status: 'OPEN' | 'LOADED';
  sync_status: SyncStatus;
  created_at: string;
}

/** An order with what has been packed for it so far. */
export interface PackingOrderRow extends PackingOrderRecord {
  pallets_packed: number;
  boxes_packed: number;
}

/** A repeat visit to an approved farm, or only the date set for the next one (lib/visits.ts). */
export interface FarmVisitRecord {
  visit_id: string;
  survey_id: string;
  kind: 'VISIT' | 'PLAN';
  /** 'YYYY-MM-DD': the day visited, or the day the plan was made. */
  visit_date: string;
  pulp_brix: number | null;
  berry_diameter_mm: number | null;
  /** Tapped, 'MEALYBUG,SUGAR_CRACK' (data/options.ts DEFECT_OPTIONS). */
  seen?: string | null;
  notes: string | null;
  /** 'YYYY-MM-DD'; null: no more visits. */
  next_date: string | null;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** One lab sample of a farm (owner, 22 Dec 2026): the instructions given to the lab, then what was taken. Yes/no answers: 1, 0, or null (not answered). */
/** One truck sent to a bought plot (lib/gatePass.ts). Its harvest trip, once recorded, has the same id. */
export interface GatePassRecord {
  pass_id: string;
  pre_harvest_id: string;
  pass_no: string;
  pass_date: string; // YYYY-MM-DD
  truck_no: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  crates: number | null;
  lab_seal: string | null;
  /** 'RIPE,SHADE'; null = the usual ones. */
  instructions: string | null;
  instructions_note: string | null;
  cancelled: number;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** A pass with where its truck has got to. */
export interface GatePassRow extends GatePassRecord {
  harvest_id: string | null;
  departure_time: string | null;
  crates_harvested: number | null;
  inward_lot_id: string | null;
  l_code: string | null;
  lot_number: string | null;
  crate_count: number | null;
  net_weight_kg: number | null;
  received_timestamp: string | null;
}

/** A plot closed after its last harvest. One per survey, so its id is the survey's. */
export interface PlotEndRecord {
  plot_end_id: string;
  survey_id: string;
  ended_date: string; // YYYY-MM-DD
  note: string | null;
  /** 1 = opened again. */
  reopened: number;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

export interface LabSampleRecord {
  sample_id: string;
  survey_id: string;
  /** 0: the farmer does not want to sample with us. */
  willing: number;
  /** 'YYYY-MM-DD' the lab was told to come. */
  planned_date: string | null;
  lab_name: string | null;
  /** LabStep keys, 'ONLY_PLOT,SEAL'; null: the usual ones. */
  instructions: string | null;
  instructions_note: string | null;
  /** 'YYYY-MM-DD' the sample was taken; null until then. */
  sample_date: string | null;
  reg_4b: string | null;
  mh_code: string | null;
  slip_no: string | null;
  seal_1: string | null;
  seal_2: string | null;
  seal_3: string | null;
  seal_4: string | null;
  gps_lat: number | null;
  gps_lng: number | null;
  spray_received: number | null;
  map_received: number | null;
  /** Lab charges paid by the farmer. */
  payment_received: number | null;
  payment_method: 'CASH' | 'CHEQUE' | 'OTHER' | null;
  /** Cheque number, or how it was paid. */
  payment_ref: string | null;
  payment_amount: number | null;
  notes: string | null;
  recorded_by: string | null;
  /** Photo of the seals: on this phone until it is sent, then on the server ('bucket/path'). */
  seal_photo_local_uri: string | null;
  seal_photo_url: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** A pre-cooling room as the Admin set it up: lanes A.. and spots 1.. */
export interface PrecoolRoomRecord {
  room_id: string;
  name: string;
  lanes: number;
  spots: number;
  /** 0: taken off the list (its records stay). */
  active: number;
  sync_status: SyncStatus;
  created_at: string;
}

/** A packing material kept in stock: 5 kg box, punnet, pouch, liner... */
export interface PackingMaterialRecord {
  material_id: string;
  name: string;
  /** pcs, boxes, rolls, kg... */
  unit: string | null;
  /** Warn on Home at or under this many. */
  low_at: number | null;
  notes: string | null;
  /** What pallet cards take off this stock (MATERIAL_USES); null: nothing. */
  used_for?: string | null;
  /** Pallets packed from this time on are taken off. */
  auto_from?: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** One delivery (IN), issue (OUT) or stock count (COUNT) of a material. */
export interface MaterialMoveRecord {
  move_id: string;
  material_id: string;
  kind: 'IN' | 'OUT' | 'COUNT';
  qty: number;
  moved_at: string;
  supplier: string | null;
  slip_number: string | null;
  notes: string | null;
  recorded_by: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** A material with its stock worked out from its moves. */
export interface MaterialRow extends PackingMaterialRecord {
  stock: number;
  short: number;
  last_count_at: string | null;
  low: boolean;
  /** Taken off by pallet cards, one entry per pallet. */
  used: PalletUse[];
  unknown_boxes: number;
}

/** Rejects weighed and sold at the end of a day (one buyer, one slip). */
export interface DayRejectRecord {
  day_reject_id: string;
  /** 'YYYY-MM-DD' */
  reject_date: string;
  slip_number: string | null;
  buyer_name: string | null;
  total_kg: number;
  rate_per_kg: number | null;
  notes: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

export interface DayRejectRoundRecord {
  round_id: string;
  day_reject_id: string;
  round_no: number;
  kg: number;
  sync_status: SyncStatus;
  created_at: string;
}

/**
 * The importer's (or their surveyor's) quality report on arrival, typed in
 * from their PDF. One report can cover several of our lots.
 */
export interface ImporterQcRecord {
  importer_qc_id: string;
  dispatch_id: string;
  /** Our inward_lot_ids it covers, comma separated. */
  lot_ids: string;
  report_ref: string | null;
  inspected_on: string | null;
  inspected_by: string | null;
  cartons: number | null;
  /** Their score, 1 excellent to 6 total loss; a range like "3 / 4" is low 3, high 4. */
  score_low: number | null;
  score_high: number | null;
  storage: string | null;
  issues: string | null;
  brix_avg: number | null;
  berry_mm_avg: number | null;
  carton_kg_avg: number | null;
  pulp_c: number | null;
  firm_pct: number | null;
  berry_drop: string | null;
  cracking: string | null;
  shrivel: string | null;
  decay: string | null;
  remarks: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** A supervisor's tap: how much is being cut out of this lot right now. */
export interface RejectionMarkRecord {
  mark_id: string;
  inward_lot_id: string;
  level: RejectionLevel;
  at: string;
  sync_status: SyncStatus;
  created_at: string;
}

/** One time on the scale at the gate. */
export interface WeighRoundRecord {
  weigh_round_id: string;
  inward_lot_id: string;
  round_no: number;
  crates: number;
  gross_kg: number;
  removed_at?: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

// Stages 8-9
export interface PackhouseQcRecord {
  packhouse_qc_id: string;
  inward_lot_id: string;
  berries_rejected_kg: number | null;
  bunch_rejected_kg: number | null;
  conveyor_belt: string | null;
  sticker_printed: boolean;
  notes: string | null;
  /** Readings by the packhouse supervisor (older checks have none). */
  brix?: number | null;
  berry_size_mm?: number | null;
  colour?: string | null;
  pulp_temp_c?: number | null;
  /** Comma-separated defect keys (as on the field survey). */
  defects?: string | null;
  checked_by?: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

// Stages 10-11
export type GradeCategory = 'EU_PREMIUM' | 'NON_EU_COMMERCIAL' | 'DOMESTIC' | 'DISCARD';

// A pallet card, as on the paper card: position number, date/time, who
// signed it, and one or more packing lines (pallet_lines). Pallets are no
// longer tied to a single lot — packhouse_qc_id is only set on pallets
// saved before 2026-12-15, and those were migrated to one pallet line each.
// pallet_number is the "Pallet position No" from the card ("02"): it is the
// slot in the container, so it repeats across containers — always show it
// with its date.
export interface PalletRecord {
  pallet_id: string;
  packhouse_qc_id: string | null;
  pallet_number: string | null;
  signed_by: string | null;
  pulp_temp_celsius: number | null;
  grade_category: GradeCategory | null;
  package_type: string | null;
  total_boxes_packed: number | null;
  antiroom_notes: string | null;
  sync_status: SyncStatus;
  packed_timestamp: string;
  /** The packing order this pallet was packed for (stage 3; null on older pallets). */
  packing_order_id?: string | null;
  /** Boxes this pallet holds (owner: 170, flexible). Null = 170. */
  box_capacity?: number | null;
  /** Boxes on this pallet carry the buyer's label or not. Null = not said. */
  label_state?: 'LABELLED' | 'UNLABELLED' | null;
  /** Kg of one full box with its packing. */
  box_gross_kg?: number | null;
}

// One row of the card's "Pallet packing details" table: which lot (L-code,
// which carries the grower's GGN and MH code), the size column ("L" on the
// paper card — meaning not yet confirmed, assumed berry size), how many
// boxes and which layer (bottom to top).
export interface PalletLineRecord {
  pallet_line_id: string;
  pallet_id: string;
  inward_lot_id: string;
  size_code: string | null;
  boxes: number;
  layer_no: string | null;
  /** Kg in one box (4.5, 5...). Null on lines saved before it was kept. */
  box_kg?: number | null;
  sync_status: SyncStatus;
  created_at: string;
}

/** A lot (one weight slip) with the grower it came from. */
export interface LotRow extends PackhouseInwardRecord {
  farmer_id: string | null;
  farmer_full_name: string | null;
  farmer_mh_code: string | null;
  farmer_ggn_number: string | null;
  farmer_village: string | null;
  farmer_grape_variety: string | null;
  survey_id: string | null;
  inspection_date: string | null;
  pulp_brix_at_survey: number | null;
  berry_diameter_mm: number | null;
  pcra_status: string | null;
  sampling_status: string | null;
  pre_harvest_id: string | null;
  plan_responsible_person: string | null;
  plan_date: string | null;
  plan_men: number | null;
  plan_gate_pass: string | null;
  /** 1 when the lot has had its quality check. */
  qc_done: number;
  lab_name: string | null;
  lab_sample_id: string | null;
  team_leader_name: string | null;
  departure_time: string | null;
  arrival_time: string | null;
  harvest_seal_number: string | null;
  crates_harvested: number | null;
  boxes_on_pallets: number;
  /** Stock (lib/stock.ts): kg packed, boxes with no kg kept, kg rejected at QC. */
  packed_kg: number;
  unweighed_boxes: number;
  rejected_kg: number;
  /** Times rejects were weighed (0 kg counts). */
  rejects_weighed: number;
}

/** A lot on the Packhouse tab: the lot, its latest belt tap and mark, and what to watch out for. */
export interface PackhouseLotRow extends LotRow {
  /** Stage 6: the harvest trip's watch-out ticks and Other note. */
  harvest_watch_out?: string | null;
  harvest_watch_out_note?: string | null;
  latest_event: 'ON' | 'PAUSE' | 'FINISH' | null;
  latest_belt_no: number | null;
  /** Every belt it is on now. */
  belts?: BeltEventLite[];
  latest_at: string | null;
  latest_reason: string | null;
  latest_level: RejectionLevel | null;
  survey_visual_defects: string | null;
  harvest_qc_notes: string | null;
}

/** A pallet with its totals and where it is now. */
export interface PalletRow extends PalletRecord {
  line_boxes: number;
  lot_codes: string | null;
  dispatch_id: string | null;
  pallet_position: number | null;
  container_number: string | null;
  has_precooling: number;
  has_cold_storage: number;
  /** The latest pre-cooling round (null when there is none). */
  pc_id: string | null;
  pc_round: number | null;
  pc_grid: string | null;
  pc_entry: string | null;
  pc_exit: string | null;
  pc_moisture: Moisture | null;
  pc_target: number | null;
  pc_room: string | null;
  /** In a container: marked as the mini pallet (stage 5). */
  is_mini_pallet: number | null;
  device_note: string | null;
}

/** A packing line with its lot and grower, for pallet and container views. */
export interface PalletLineRow extends PalletLineRecord {
  l_code: string | null;
  lot_number: string | null;
  farmer_id: string | null;
  farmer_full_name: string | null;
  farmer_mh_code: string | null;
  farmer_ggn_number: string | null;
  /** GGN / MH code written on the weight slip for this lot. */
  lot_ggn_code: string | null;
  lot_mh_code: string | null;
  farmer_grape_variety: string | null;
  /** When the lot's truck left the farm: its harvest date on the packing list. */
  harvest_departure: string | null;
  pallet_number: string | null;
  packed_timestamp: string;
}

// Stages 12-13
export type ColdChainStage = 'PRE_COOLING' | 'COLD_STORAGE';

export interface ColdChainLogRecord {
  cold_chain_id: string;
  pallet_id: string;
  stage: ColdChainStage;
  grid_position: string | null;
  temp_celsius: number | null;
  entry_time: string | null;
  exit_time: string | null;
  // Stage 4. Null on rows saved before it.
  target_temp_celsius: number | null;
  /** Pre-cooling: the temperature reached when the round was finished. */
  exit_temp_celsius: number | null;
  moisture_level: Moisture | null;
  /** Pre-cooling round, from 1. */
  round_no: number | null;
  /** Pre-cooling room (precool_rooms); the spot is grid_position, like "B3". */
  room_id?: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

// Stage 14. One row per container; its pallets are in
// dispatch_pallet_mapping (ContainerPalletRecord). Before 2026-12-15 the
// local table held one pallet per row; those rows were migrated.
export interface ContainerDispatchRecord {
  dispatch_id: string;
  loading_date: string | null;
  loading_number: string | null;
  destination_market: string;
  container_number: string;
  box_type: string | null;
  reefer_set_temp_celsius: number | null;
  fresh_air_vent_cmh: number | null;
  logger_1_id: string | null;
  logger_2_id: string | null;
  rfid_seal_number: string | null;
  phytosanitary_cert_number: string | null;
  invoice_number: string | null;
  supervisor_name: string | null;
  /** Claim pack: shipping details, often known only after sailing. */
  bill_of_lading?: string | null;
  vessel_voyage?: string | null;
  /** Pallet positions in this container (owner: 21 by default, not fixed). Null = 21. */
  pallet_capacity?: number | null;
  /** For the buyer's packing list (the owner's lists, Dec 2026); all optional. Dates 'YYYY-MM-DD'. */
  consignee?: string | null;
  pol?: string | null;
  pod?: string | null;
  shipping_line?: string | null;
  booking_ref?: string | null;
  etd?: string | null;
  eta?: string | null;
  sender_ref?: string | null;
  container_type?: string | null;
  // Stage 5: approved after sealing; no pallet in or out after this. Null on older containers.
  approved_by?: string | null;
  approved_at?: string | null;
  sync_status: SyncStatus;
  dispatch_timestamp: string;
}

export interface ContainerPalletRecord {
  dispatch_id: string;
  pallet_id: string;
  pallet_position: number;
  sync_status: SyncStatus;
  created_at: string;
  /** Set when the pallet was taken back out; the row is kept as history. */
  removed_at?: string | null;
  /** Stage 5: the mini pallet carrying a device (1), with a short note. */
  is_mini_pallet?: number | null;
  device_note?: string | null;
}

export interface ContainerRow extends ContainerDispatchRecord {
  pallet_count: number;
  box_count: number;
}

/** An approved container for the shipped list and sheet; each list is distinct values joined with '; '. */
export interface ShippedContainerRow extends ContainerRow {
  buyers: string | null;
  farmers: string | null;
  lots: string | null;
}

export type TraceTarget =
  | { kind: 'farmer'; id: string }
  | { kind: 'lot'; id: string }
  | { kind: 'pallet'; id: string }
  | { kind: 'container'; id: string };

export interface TraceSearchResults {
  farmers: FarmerRecord[];
  lots: LotRow[];
  pallets: PalletRow[];
  containers: ContainerRow[];
}
