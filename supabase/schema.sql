-- AFTER running this file, always run security.sql too (access lockdown).
-- VineTrace — Supabase schema (v1 slice: Field Survey only)
--
-- Tables mirror Section 8 of the Master Build Spec exactly, with three
-- additions flagged as assumptions (see README.md "What I assumed"):
--   field_surveys.visual_defects  -- Screen 2B's defects checklist has no
--                                     column in the spec's schema
--   field_surveys.lab_name        -- Screen 2D's lab name field has no
--                                     column in the spec's schema
--   field_surveys.gps_lat/gps_lng -- Screen 2A's "GPS Coordinates" display
--                                     has no source column anywhere in the
--                                     spec's schema; captured live per survey
--
-- v2 slice (2026-08-12): farm approve/reject gate + Pre-Sampling Survey,
-- based on the business owner's own walkthrough of the real season process
-- (Trello card "Stages") — not present anywhere in the original written
-- spec, since it wasn't captured there yet. See README "What changed in
-- the second slice" for the full reasoning.
--
-- RLS is intentionally left OFF on both tables for this vertical slice —
-- there is no login/auth system yet (Screen 0 is a later build step per
-- Section 11). Do NOT ship this to real field use without adding RLS
-- policies tied to Section 13.2's auth system first.
--
-- NOTE: Supabase now enables RLS by default on new tables in the public
-- schema even when created via raw SQL (not just the dashboard UI), so an
-- explicit DISABLE is required below — it does not default to off.

create table if not exists farmers_master (
  farmer_id      varchar(32)  primary key,
  full_name      varchar(128) not null,
  phone_number   varchar(15)  not null,
  village        varchar(64)  not null,
  taluka         varchar(64)  not null,
  district       varchar(64)  default 'Nashik',
  mh_code        varchar(32)  unique not null,
  ggn_number     varchar(13),  -- one family's plots share one GGN
  total_acreage  decimal(5,2) not null,
  grape_variety  varchar(32)  not null,
  created_at     timestamp    default current_timestamp
);

create table if not exists field_surveys (
  survey_id             varchar(32) primary key,
  farmer_id             varchar(32) references farmers_master(farmer_id),
  surveyor_user_id      varchar(32) not null,
  inspection_date       date not null,
  pulp_brix             decimal(4,1) not null check (pulp_brix >= 0),
  berry_diameter_mm     decimal(4,1) not null check (berry_diameter_mm >= 0),
  color_rating          varchar(32) not null,
  visual_defects        text,                          -- ADDED: comma-separated checklist values (see note above)
  estimated_yield_tons  decimal(6,2) check (estimated_yield_tons is null or estimated_yield_tons >= 0),
  expected_harvest_date date,
  photo_compressed_url  varchar(255),
  gps_lat               decimal(9,6),                   -- ADDED
  gps_lng               decimal(9,6),                    -- ADDED
  lab_sample_id         varchar(32),
  lab_name              varchar(128),                    -- ADDED
  pcra_status           varchar(32) default 'PENDING' check (pcra_status in
                          ('PENDING','PASSED_EU','PASSED_NON_EU','FAILED')),
  pcra_pdf_url           varchar(255),
  synced_to_server       boolean default false,
  created_at              timestamp default current_timestamp
);

create index if not exists idx_field_surveys_farmer on field_surveys(farmer_id);
create index if not exists idx_field_surveys_date on field_surveys(inspection_date);

-- ADDED (simplified field survey pass): "Ghad Sankhya" (bunches per vine,
-- with an approx total derived from acreage) and Sampling Status
-- (Sampling/Europe vs Non-Sampling/Russia-Dubai-Domestic) — real field
-- names given directly by the business owner, not from the written spec.
alter table field_surveys add column if not exists bunches_per_vine decimal(6,2);
alter table field_surveys add column if not exists approx_total_bunches decimal(10,2);
alter table field_surveys add column if not exists sampling_status varchar(20);
-- The owner's new flow (22 Dec 2026): survey-flow.sql.
alter table field_surveys add column if not exists plot_name varchar(64);
alter table field_surveys add column if not exists spray_schedule varchar(8);
-- The plants on the plot (owner, 23 Dec 2026): survey-lab.sql.
alter table field_surveys add column if not exists plants_per_vine decimal(6,2);
alter table field_surveys add column if not exists plant_spacing varchar(16);
alter table field_surveys add column if not exists plant_count integer;

-- ADDED (v2): the farm approve/reject gate — Trello "Stages" step 2: "the
-- farms are selected based on the village and a farmer can be rejected or
-- approved in this stage". Lives on field_surveys rather than a separate
-- table since it's a one-time decision per survey visit, not a repeating
-- record.
--
-- Uses ALTER TABLE ADD COLUMN IF NOT EXISTS rather than folding into the
-- CREATE TABLE above: this project already has a live table with real
-- rows, and "create table if not exists" is a no-op against an existing
-- table — it does NOT retroactively add new columns. Every future column
-- addition to an existing table in this file should follow this pattern,
-- not the CREATE TABLE block.
alter table field_surveys add column if not exists review_status varchar(16) default 'PENDING';
alter table field_surveys add column if not exists review_notes text;
alter table field_surveys add column if not exists reviewed_by varchar(128);
alter table field_surveys add column if not exists reviewed_at timestamp;

do $$ begin
  if not exists (
    select 1 from pg_constraint where conname = 'field_surveys_review_status_check'
  ) then
    alter table field_surveys add constraint field_surveys_review_status_check
      check (review_status in ('PENDING','APPROVED','REJECTED'));
  end if;
end $$;

create index if not exists idx_field_surveys_review_status on field_surveys(review_status);

-- Pre-Sampling Survey — Trello "Stages" step 3, which the business owner
-- called "the main stage where the plot is finalized or not... very
-- important stage". Fields match the legacy Form 02 ground truth in
-- Section 6 of the master spec. Only meaningful against an APPROVED
-- field_surveys row (enforced in the app, not the DB, since v1 has no
-- auth/roles to gate this with a trigger yet).
create table if not exists pre_sampling_surveys (
  pre_sampling_id      varchar(32) primary key,
  field_survey_id       varchar(32) references field_surveys(survey_id),
  surveyor_user_id       varchar(32) not null,
  sampling_date            date not null,

  -- Legacy Form 02 fields (Section 6), verbatim:
  direct_farmer_name_mr     varchar(128),               -- "Direct sampling survey farmer name (Marathi field)"
  plot_guard_type             varchar(16) check (plot_guard_type in ('POUCH','PUNNET','MIX')),
  sugar_reading                 decimal(4,1) check (sugar_reading is null or (sugar_reading >= 0)),
  expected_produce_quality        varchar(32) check (expected_produce_quality in
                                    ('EU_PREMIUM','NON_EU_COMMERCIAL','DOMESTIC','LIKELY_DISCARD')),
  local_market_percentage           decimal(5,2) check (local_market_percentage is null or
                                      (local_market_percentage >= 0 and local_market_percentage <= 100)),
  fixed_sampling_date                date,                 -- ADDED: date the actual sampling event is fixed for

  -- ADDED (v2, not in legacy Form 02): the finalize/reject decision itself
  -- — per the owner, this stage's whole purpose. "notify_sent" tracks
  -- whether the SMS/report he described was queued; v1 only queues it
  -- locally, it does not actually send (no SMS provider set up yet).
  decision       varchar(16) not null check (decision in ('FINALIZED','REJECTED')),
  decision_notes  text,
  notify_sent      boolean default false,

  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);

create index if not exists idx_pre_sampling_field_survey on pre_sampling_surveys(field_survey_id);

-- Sampling & Purchase Decision — Trello "Stages" step 4: "now sampling,
-- 4B registration, seals, our man is a representative there... the sample
-- report but only valid to us if sold to us; reason of selling or not
-- selling to be also given here; rate is fixed with sms confirmation."
-- Only meaningful against a FINALIZED pre_sampling_surveys row (enforced
-- in the app, same as the pre-sampling -> approved-survey gate above).
-- rate_per_kg is what Section 7.2's costing formula calls "Agreed Rate
-- per Kg" (C_farm = Net Weight x Agreed Rate per Kg) — this is where that
-- number will actually originate once the costing engine is built.
create table if not exists sampling_purchases (
  sampling_purchase_id  varchar(32) primary key,
  pre_sampling_id         varchar(32) references pre_sampling_surveys(pre_sampling_id),
  representative_name       varchar(128) not null,       -- "our man is a representative there"
  registration_number         varchar(64),                  -- "4B registration"
  seal_number                   varchar(64),
  sample_report_ref               varchar(64),

  decision           varchar(16) not null check (decision in ('BOUGHT','NOT_BOUGHT')),
  decision_reason      text not null,                     -- required either way, per the owner
  rate_per_kg             decimal(8,2) check (rate_per_kg is null or rate_per_kg >= 0),
  sms_confirmation_sent     boolean default false,         -- queued only, see notify_sent note above

  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);

create index if not exists idx_sampling_purchases_pre_sampling on sampling_purchases(pre_sampling_id);

-- Pre-Harvest Logistics — Trello "Stages" step 5: "pre harvest servey is
-- optional; logistical infusion (internal and external) where the vehicle,
-- no. of men and other standard procedures are given; and here also the
-- man responsible will define the harvest to be done in how many days and
-- that schedule should be then automatically updated in the system but it
-- should also be flexible if there are changes in date or any sudden
-- harvesting is done." Matches legacy Form 04's "Gate pass issued
-- (confirmation)" (Section 6). Only meaningful against a BOUGHT
-- sampling_purchases row — nothing to schedule for a plot that wasn't
-- bought. The owner called this stage itself optional (unlike the
-- approve/reject and finalize/reject gates before it), so the app doesn't
-- block on it existing the way it blocks on those.
create table if not exists pre_harvest_surveys (
  pre_harvest_id       varchar(32) primary key,
  sampling_purchase_id   varchar(32) references sampling_purchases(sampling_purchase_id),
  responsible_person       varchar(128) not null,        -- "the man responsible will define the harvest"

  vehicle_type               varchar(16) check (vehicle_type in ('INTERNAL','EXTERNAL')),
  number_of_men                 int check (number_of_men is null or number_of_men >= 0),
  standard_procedures              text,

  -- "how many days" is the actual input the owner described — the date is
  -- derived from it automatically, then stays editable for the "flexible
  -- if there are changes" requirement (same pattern as Section 13.1's
  -- editable-date rule elsewhere in the spec).
  harvest_days_from_now               int check (harvest_days_from_now is null or harvest_days_from_now >= 0),
  scheduled_harvest_date                 date not null,
  planned_crates int check (planned_crates is null or planned_crates >= 0), -- crates to take, 22 Dec 2026

  gate_pass_number     varchar(64),
  gate_pass_issued        boolean default false,          -- legacy Form 04's "Gate pass issued (confirmation)"
  notes                      text,

  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);

create index if not exists idx_pre_harvest_sampling_purchase on pre_harvest_surveys(sampling_purchase_id);

-- Stages 6-14 (Trello "Stages"): harvest execution through container
-- dispatch. Fields combine the owner's walkthrough with Section 8's
-- original schema for packhouse_inward/pallet_records/container_dispatches
-- where this document already specified them.

-- Stage 6: harvesting — "gatepass to the vehicle alloted and the team
-- leader; team leader instructed on what to harvest and what not
-- (do's/don'ts); timestamp of left and came back and also GPS important;
-- reached farm time also important; seal number also important. Live
-- Harvesting QC infused here."
create table if not exists harvest_logs (
  harvest_id         varchar(32) primary key,
  pre_harvest_id       varchar(32) references pre_harvest_surveys(pre_harvest_id),
  team_leader_name       varchar(128) not null,
  instructions              text,                 -- do's and don'ts
  departure_time              timestamp,
  arrival_time                   timestamp,
  gps_lat                          decimal(9,6),
  gps_lng                            decimal(9,6),
  seal_number                          varchar(64),
  crates_harvested                        int check (crates_harvested is null or crates_harvested >= 0),
  qc_notes                                   text,  -- Live Harvesting QC
  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);
create index if not exists idx_harvest_logs_pre_harvest on harvest_logs(pre_harvest_id);

-- Stage 7: unloading + weight slip — Section 5 Screen 3's exact formula
-- (Net Weight = Gross - Crate Count x Tare), plus the owner's additions:
-- gatepass-linked traceability, supervisor-assigned LOT number, holding
-- rooms A-Z (not A-D as Section 5 assumed), default GGN/MH/L-code inputs.
create table if not exists packhouse_inward (
  inward_lot_id       varchar(32) primary key,
  harvest_id            varchar(32) references harvest_logs(harvest_id),
  vehicle_number          varchar(20) not null,
  crate_count                int not null check (crate_count >= 0),
  gross_weight_kg              decimal(8,2) not null check (gross_weight_kg >= 0),
  tare_weight_kg                  decimal(8,2) not null default 1.20 check (tare_weight_kg >= 0),
  net_weight_kg                      decimal(8,2) not null check (net_weight_kg >= 0),
  pulp_temp_celsius                    decimal(3,1),
  sample_brix                             decimal(4,1),
  assigned_holding_room                      varchar(1) check (assigned_holding_room is null or assigned_holding_room ~ '^[A-Z]$'),
  lot_number                                    varchar(64),   -- assigned by supervisor
  ggn_code                                         varchar(13),
  mh_code                                             varchar(32),
  l_code                                                 varchar(64),
  synced_to_server boolean default false,
  received_timestamp timestamp default current_timestamp
);
create index if not exists idx_packhouse_inward_harvest on packhouse_inward(harvest_id);

-- Stages 8-9: sticker printing + packhouse QC — "berries rejection and
-- bunch rejection... also the conveyor belt it is being packed on."
create table if not exists packhouse_qc (
  packhouse_qc_id     varchar(32) primary key,
  inward_lot_id         varchar(32) references packhouse_inward(inward_lot_id),
  berries_rejected_kg     decimal(8,2) check (berries_rejected_kg is null or berries_rejected_kg >= 0),
  bunch_rejected_kg          decimal(8,2) check (bunch_rejected_kg is null or bunch_rejected_kg >= 0),
  conveyor_belt                 varchar(16),
  sticker_printed                  boolean default false,  -- stage 8
  notes                                text,
  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);
create index if not exists idx_packhouse_qc_inward on packhouse_qc(inward_lot_id);

-- Stages 10-11: antiroom QC + palletization — pallet number "created on
-- the basis of a formula or pattern given by the admin" (entered here,
-- not yet auto-generated — no admin-config UI exists yet) plus a
-- description of what happened in antiroom.
create table if not exists pallet_records (
  pallet_id            varchar(32) primary key,
  packhouse_qc_id        varchar(32) references packhouse_qc(packhouse_qc_id),
  grade_category            varchar(32) check (grade_category in
                               ('EU_PREMIUM','NON_EU_COMMERCIAL','DOMESTIC','DISCARD')),
  package_type                 varchar(64),
  total_boxes_packed              int check (total_boxes_packed is null or total_boxes_packed >= 0),
  antiroom_notes                     text,  -- stage 11
  synced_to_server boolean default false,
  packed_timestamp timestamp default current_timestamp
);
create index if not exists idx_pallet_records_qc on pallet_records(packhouse_qc_id);

-- Stages 12-13: pre-cooling then cold storage, each with a "grid position"
-- per the owner (not just a chamber/room ID).
create table if not exists cold_chain_logs (
  cold_chain_id    varchar(32) primary key,
  pallet_id          varchar(32) references pallet_records(pallet_id),
  stage                 varchar(16) not null check (stage in ('PRE_COOLING','COLD_STORAGE')),
  grid_position            varchar(32),
  temp_celsius                decimal(3,1),
  entry_time                     timestamp,
  exit_time                         timestamp,
  synced_to_server boolean default false,
  created_at         timestamp default current_timestamp
);
create index if not exists idx_cold_chain_pallet on cold_chain_logs(pallet_id);

-- Stage 14: container dispatch — Section 8's original schema plus Section
-- 6's legacy field mapping fields it was missing (Loading date, Loading
-- Number, Box type — preserved verbatim per Section 6's "do not
-- paraphrase" instruction).
create table if not exists container_dispatches (
  dispatch_id             varchar(32) primary key,
  loading_date              date,
  loading_number               varchar(64),
  destination_market              varchar(64) not null,
  container_number                   varchar(11) not null,
  box_type                              varchar(64),
  reefer_set_temp_celsius                  decimal(3,1) default 0.0,
  fresh_air_vent_cmh                          int default 15,
  logger_1_id                                    varchar(32),
  logger_2_id                                       varchar(32),
  rfid_seal_number                                     varchar(32),
  phytosanitary_cert_number                               varchar(64),
  invoice_number                                             varchar(64),
  supervisor_name                                               varchar(128),
  synced_to_server boolean default false,
  dispatch_timestamp timestamp default current_timestamp
);

create table if not exists dispatch_pallet_mapping (
  dispatch_id varchar(32) references container_dispatches(dispatch_id),
  pallet_id   varchar(32) references pallet_records(pallet_id),
  pallet_position_in_container int not null,
  primary key (dispatch_id, pallet_id)
);

-- Phase 1 (lot -> pallet -> container). The paper pallet card lists several
-- rows of "Grower GGN / MH code / Lot code | size | No of boxes | Layer",
-- so a pallet can hold boxes from more than one lot. pallet_records is the
-- card header (position no, date/time, sign, pulp temp); pallet_lines are
-- its rows. A container is one container_dispatches row; the pallets loaded
-- into it are dispatch_pallet_mapping rows. Safe to run on an existing DB.
alter table pallet_records alter column packhouse_qc_id drop not null;
alter table pallet_records add column if not exists pallet_number varchar(16);
alter table pallet_records add column if not exists signed_by varchar(128);
alter table pallet_records add column if not exists pulp_temp_celsius decimal(3,1);

create table if not exists pallet_lines (
  pallet_line_id varchar(32) primary key,
  pallet_id      varchar(32) not null references pallet_records(pallet_id),
  inward_lot_id  varchar(32) not null references packhouse_inward(inward_lot_id),
  size_code      varchar(16),
  boxes          int not null check (boxes > 0),
  layer_no       varchar(16),
  created_at     timestamp default current_timestamp
);
create index if not exists idx_pallet_lines_pallet on pallet_lines(pallet_id);
create index if not exists idx_pallet_lines_lot on pallet_lines(inward_lot_id);

alter table dispatch_pallet_mapping add column if not exists created_at timestamp default current_timestamp;
-- A pallet taken back out of a container keeps its row with removed_at set.
alter table dispatch_pallet_mapping add column if not exists removed_at timestamp;
-- A pallet is inside one container at a time (rows taken out don't count).
create unique index if not exists idx_dispatch_pallet_loaded on dispatch_pallet_mapping(pallet_id)
  where removed_at is null;
alter table container_dispatches drop column if exists pallet_id;
alter table container_dispatches drop column if exists pallet_position;

alter table farmers_master enable row level security;
alter table field_surveys enable row level security;
alter table pre_sampling_surveys enable row level security;
-- sampling_purchases holds rate_per_kg — real grower payout data. Section
-- 6B/10.9 specifically calls out farm purchase costs as needing role-gated
-- access once auth exists; this table needs that more urgently than the
-- others once Screen 0/13.2 is built, since it's the one with real money
-- in it.
alter table sampling_purchases enable row level security;
alter table pre_harvest_surveys enable row level security;
alter table harvest_logs enable row level security;
alter table packhouse_inward enable row level security;
alter table packhouse_qc enable row level security;
alter table pallet_records enable row level security;
alter table cold_chain_logs enable row level security;
alter table container_dispatches enable row level security;
alter table dispatch_pallet_mapping enable row level security;
alter table pallet_lines enable row level security;

-- With RLS off, table-level GRANTs are the only remaining gate — and
-- Postgres's defaults hand anon/authenticated far more than this app
-- uses (DELETE, UPDATE, TRUNCATE, ...). Strip to exactly what the client
-- actually does: read growers, insert surveys. Nothing else, until a real
-- login system (Section 13.2) replaces this with proper RLS policies.
revoke insert, update, delete, truncate, trigger, references
  on farmers_master from anon, authenticated;

revoke update, delete, truncate, trigger, references
  on field_surveys from anon, authenticated;

revoke update, delete, truncate, trigger, references
  on pre_sampling_surveys from anon, authenticated;

revoke update, delete, truncate, trigger, references
  on sampling_purchases from anon, authenticated;

revoke update, delete, truncate, trigger, references
  on pre_harvest_surveys from anon, authenticated;

revoke update, delete, truncate, trigger, references
  on harvest_logs from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on packhouse_inward from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on packhouse_qc from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on pallet_records from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on cold_chain_logs from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on container_dispatches from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on dispatch_pallet_mapping from anon, authenticated;
revoke update, delete, truncate, trigger, references
  on pallet_lines from anon, authenticated;
-- Taking a pallet out of a container (or loading it back) updates its row.
grant update (pallet_position_in_container, removed_at, created_at)
  on dispatch_pallet_mapping to anon, authenticated;

-- The approve/reject gate needs an UPDATE on field_surveys, which the
-- blanket revoke above just removed — grant it back, but scoped to only
-- the four review columns (column-level GRANT) so the anon key still
-- cannot touch survey data itself, just the review decision on top of it.
grant update (review_status, review_notes, reviewed_by, reviewed_at)
  on field_surveys to anon, authenticated;
-- The lab's residue result arrives days after the survey; the app records
-- it later and pushes it as an UPDATE of just these columns.
grant update (pcra_status, lab_name, lab_sample_id)
  on field_surveys to anon, authenticated;
-- When a lot's crates were sent up from the holding grid to the packhouse;
-- recorded after the weight slip and pushed as an UPDATE.
alter table packhouse_inward add column if not exists sent_to_packing_at timestamp;
-- 23 Dec 2026 (owner): when the truck came in at the factory gate and when it left.
alter table packhouse_inward add column if not exists truck_in_at timestamp;
alter table packhouse_inward add column if not exists truck_out_at timestamp;
grant update (sent_to_packing_at) on packhouse_inward to anon, authenticated;
-- A big lot can fill several holding grids: stored as 'A,C'.
alter table packhouse_inward drop constraint if exists packhouse_inward_assigned_holding_room_check;
alter table packhouse_inward drop constraint if exists packhouse_inward_holding_grids_check;
alter table packhouse_inward alter column assigned_holding_room type varchar(32);
alter table packhouse_inward add constraint packhouse_inward_holding_grids_check
  check (assigned_holding_room is null or assigned_holding_room ~ '^[A-Z](,[A-Z])*$');
-- Every load into / take-out of a container, in order. dispatch_pallet_mapping
-- only holds the latest state; this keeps the full history (insert-only).
create table if not exists container_pallet_events (
  event_id     varchar(32) primary key,
  dispatch_id  varchar(32) not null references container_dispatches(dispatch_id),
  pallet_id    varchar(32) not null references pallet_records(pallet_id),
  action       varchar(8) not null check (action in ('LOADED', 'REMOVED')),
  position     integer,
  event_at     timestamp not null
);
create index if not exists idx_container_pallet_events_pallet on container_pallet_events(pallet_id);
alter table container_pallet_events enable row level security;
revoke update, delete, truncate, trigger, references
  on container_pallet_events from anon, authenticated;

-- Storage buckets for survey photos and PCRA PDF reports.
insert into storage.buckets (id, name, public)
  values ('survey-photos', 'survey-photos', true)
  on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
  values ('pcra-reports', 'pcra-reports', true)
  on conflict (id) do nothing;

-- storage.objects has RLS enabled by default with no policies, same as
-- above — "public" on the bucket only controls read access via the CDN
-- URL, not who can INSERT/UPDATE objects, so uploads need explicit
-- policies too. Scoped to just these two buckets, same "no auth yet"
-- caveat as the DISABLE ROW LEVEL SECURITY calls above.
drop policy if exists "anon read survey/pcra objects" on storage.objects;
create policy "anon read survey/pcra objects"
  on storage.objects for select
  to anon
  using (bucket_id in ('survey-photos', 'pcra-reports'));

drop policy if exists "anon upload survey/pcra objects" on storage.objects;
create policy "anon upload survey/pcra objects"
  on storage.objects for insert
  to anon
  with check (bucket_id in ('survey-photos', 'pcra-reports'));

drop policy if exists "anon update survey/pcra objects" on storage.objects;
create policy "anon update survey/pcra objects"
  on storage.objects for update
  to anon
  using (bucket_id in ('survey-photos', 'pcra-reports'))
  with check (bucket_id in ('survey-photos', 'pcra-reports'));

-- Corrections to saved records (2026-12-16). The app upserts an edited row
-- (so it needs UPDATE on the editable columns below) and logs each change
-- in record_edits (insert-only history: old -> new, when, why).
create table if not exists record_edits (
  edit_id     varchar(32) primary key,
  table_name  varchar(64) not null,
  record_id   varchar(32) not null,
  column_name varchar(64) not null,
  old_value   text,
  new_value   text,
  note        text,
  edited_at   timestamp not null,
  edited_by   varchar(128)
);
alter table record_edits add column if not exists edited_by varchar(128);
create index if not exists idx_record_edits_record on record_edits(table_name, record_id);
alter table record_edits enable row level security;
revoke update, delete, truncate, trigger, references on record_edits from anon, authenticated;

-- An upsert's DO UPDATE sets every column it sends, so column-level grants
-- would fail; table-level UPDATE on just these tables until real logins and
-- RLS policies replace the anon key (Section 13.2).
grant update on harvest_logs, packhouse_inward, packhouse_qc, pallet_records,
  pallet_lines, cold_chain_logs, container_dispatches, dispatch_pallet_mapping to anon, authenticated;

-- Stage 1, the gate (2026-12-17): weight slip number, weighing in rounds,
-- "watch out for" ticks. Run by hand in the Supabase SQL Editor.
alter table packhouse_inward add column if not exists slip_number varchar(16);
alter table packhouse_inward add column if not exists watch_out varchar(256);
alter table packhouse_inward add column if not exists watch_out_note varchar(256);
-- Dec 2026 (owner): packing floor. Kg per box on each pallet line (packed kg,
-- over-packing, stock), boxes a pallet holds (170 by default), and the size
-- the supervisor packs in each order's box.
alter table pallet_lines add column if not exists box_kg decimal(6,2) check (box_kg is null or box_kg > 0);
alter table pallet_records add column if not exists box_capacity int check (box_capacity is null or box_capacity between 1 and 999);
alter table packing_orders add column if not exists size_code varchar(16);
-- Dec 2026 (owner): the MH code is given after the sample, so a farmer is added without one.
alter table farmers_master alter column mh_code drop not null;
-- Dec 2026 (owner): pallet positions per container, 21 by default (null = 21).
alter table container_dispatches add column if not exists pallet_capacity int check (pallet_capacity is null or (pallet_capacity between 1 and 99));
-- Dec 2026 (owner): % taken off the weight after crates, 7 by default, set on each slip.
alter table packhouse_inward add column if not exists deduction_pct decimal(4,2) check (deduction_pct is null or (deduction_pct >= 0 and deduction_pct < 100));
-- The empty crate weight is now typed in grams (1235 g = 1.235 kg).
alter table packhouse_inward alter column tare_weight_kg type decimal(8,3);

create table if not exists weigh_rounds (
  weigh_round_id varchar(32) primary key,
  inward_lot_id  varchar(32) not null references packhouse_inward(inward_lot_id),
  round_no       int not null,
  crates         int not null check (crates >= 0),
  gross_kg       decimal(8,2) not null check (gross_kg >= 0),
  removed_at     timestamp,
  created_at     timestamp not null
);
create index if not exists idx_weigh_rounds_lot on weigh_rounds(inward_lot_id);
alter table weigh_rounds enable row level security;
revoke delete, truncate, trigger, references on weigh_rounds from anon, authenticated;
-- Corrections upsert rounds (and mark taken-out ones), so UPDATE is needed.
grant update on weigh_rounds to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Stage 2 (the belt). Run by hand before sync is switched on.
-- A lot's belt state is its latest event; nothing is deleted.
create table if not exists belt_events (
  belt_event_id    varchar(32) primary key,
  inward_lot_id    varchar(32) not null references packhouse_inward(inward_lot_id),
  belt_no          int not null check (belt_no > 0),
  event            varchar(8) not null check (event in ('ON', 'PAUSE', 'FINISH')),
  reason           varchar(128),
  packing_order_id varchar(32),
  at               timestamp not null,
  created_at       timestamp not null
);
create index if not exists idx_belt_events_lot on belt_events(inward_lot_id);
alter table belt_events enable row level security;
revoke delete, truncate, trigger, references on belt_events from anon, authenticated;
-- The pause reason and corrections upsert events, so UPDATE is needed.
grant update on belt_events to anon, authenticated;

create table if not exists rejection_marks (
  mark_id       varchar(32) primary key,
  inward_lot_id varchar(32) not null references packhouse_inward(inward_lot_id),
  level         varchar(10) not null check (level in ('LOW', 'MODERATE', 'HIGH')),
  at            timestamp not null,
  created_at    timestamp not null
);
create index if not exists idx_rejection_marks_lot on rejection_marks(inward_lot_id);
alter table rejection_marks enable row level security;
revoke delete, truncate, trigger, references on rejection_marks from anon, authenticated;
grant update on rejection_marks to anon, authenticated;

-- Stage 3 (packing orders, day's rejects). Run by hand before sync is switched on.
-- No foreign key on dispatch_id: an order can point at a container that
-- reaches the server in the same sync, after the order.
create table if not exists packing_orders (
  packing_order_id varchar(32) primary key,
  buyer            varchar(128) not null,
  country          varchar(64) not null,
  box_kg           numeric(6,2) check (box_kg is null or box_kg > 0),
  box_label        varchar(64),
  pack_style       varchar(8) check (pack_style is null or pack_style in ('POUCH', 'PUNNET', 'OTHER')),
  target_pallets   int check (target_pallets is null or target_pallets > 0),
  target_boxes     int check (target_boxes is null or target_boxes > 0),
  due_date         date,
  dispatch_id      varchar(32),
  container_number varchar(11),
  notes            varchar(256),
  status           varchar(8) not null default 'OPEN' check (status in ('OPEN', 'LOADED')),
  created_at       timestamp not null
);
alter table packing_orders enable row level security;
revoke delete, truncate, trigger, references on packing_orders from anon, authenticated;
grant update on packing_orders to anon, authenticated;

alter table pallet_records add column if not exists packing_order_id varchar(32);

create table if not exists day_rejects (
  day_reject_id varchar(32) primary key,
  reject_date   date not null,
  slip_number   varchar(16),
  buyer_name    varchar(128),
  total_kg      numeric(10,2) not null check (total_kg >= 0),
  rate_per_kg   numeric(8,2) check (rate_per_kg is null or rate_per_kg >= 0),
  notes         varchar(256),
  created_at    timestamp not null
);
create index if not exists idx_day_rejects_date on day_rejects(reject_date);
alter table day_rejects enable row level security;
revoke delete, truncate, trigger, references on day_rejects from anon, authenticated;
grant update on day_rejects to anon, authenticated;

create table if not exists day_reject_rounds (
  round_id      varchar(32) primary key,
  day_reject_id varchar(32) not null references day_rejects(day_reject_id),
  round_no      int not null check (round_no > 0),
  kg            numeric(8,2) not null check (kg > 0),
  created_at    timestamp not null
);
create index if not exists idx_day_reject_rounds_parent on day_reject_rounds(day_reject_id);
alter table day_reject_rounds enable row level security;
revoke delete, truncate, trigger, references on day_reject_rounds from anon, authenticated;
grant update on day_reject_rounds to anon, authenticated;

-- Stage 4 (pre-cooling in two steps). Run by hand before sync is switched on.
-- One row is one pre-cooling round; Finish fills the exit columns later and
-- re-sends the row (update is already granted on this table).
alter table cold_chain_logs add column if not exists target_temp_celsius decimal(3,1);
alter table cold_chain_logs add column if not exists exit_temp_celsius decimal(3,1);
alter table cold_chain_logs add column if not exists moisture_level varchar(8)
  check (moisture_level is null or moisture_level in ('NONE','LOW','MODERATE','HIGH'));
alter table cold_chain_logs add column if not exists round_no int
  check (round_no is null or round_no >= 1);

-- Stage 5 (loading: mini pallet, container approval). Run by hand before
-- sync is switched on. Update is already granted on both tables.
alter table dispatch_pallet_mapping add column if not exists is_mini_pallet smallint
  check (is_mini_pallet is null or is_mini_pallet in (0, 1));
alter table dispatch_pallet_mapping add column if not exists device_note varchar(128);
alter table container_dispatches add column if not exists approved_by varchar(128);
alter table container_dispatches add column if not exists approved_at timestamp;

-- Stage 6 (farm side). Run by hand before sync is switched on.
-- Watch out for on the harvest trip.
alter table harvest_logs add column if not exists watch_out varchar(128);
alter table harvest_logs add column if not exists watch_out_note varchar(256);
-- Farmers are now added (and corrected) in the app. This widens what the
-- anon key may do on farmers_master until a login with real roles exists.
grant insert, update on farmers_master to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Exports (2026-12-20): claim pack shipping details. Run by hand.
-- ---------------------------------------------------------------------------
alter table container_dispatches add column if not exists bill_of_lading varchar(64);
alter table container_dispatches add column if not exists vessel_voyage varchar(64);

create table if not exists importer_qc (
  importer_qc_id varchar(32) primary key,
  dispatch_id    varchar(32) not null references container_dispatches(dispatch_id),
  lot_ids        varchar(1024) not null,
  report_ref     varchar(64),
  inspected_on   date,
  inspected_by   varchar(128),
  cartons        integer,
  score_low      numeric(3,1),
  score_high     numeric(3,1),
  storage        varchar(16),
  issues         varchar(256),
  brix_avg       numeric(4,1),
  berry_mm_avg   numeric(4,1),
  carton_kg_avg  numeric(5,2),
  pulp_c         numeric(3,1),
  firm_pct       numeric(4,1),
  berry_drop     varchar(64),
  cracking       varchar(64),
  shrivel        varchar(64),
  decay          varchar(64),
  remarks        varchar(1024),
  created_at     timestamp not null
);
create index if not exists idx_importer_qc_dispatch on importer_qc(dispatch_id);
alter table importer_qc enable row level security;

-- 21 Dec 2026: a family shares one GGN; quality check readings.
alter table farmers_master drop constraint if exists farmers_master_ggn_number_key;
alter table packhouse_qc add column if not exists brix decimal(5,2);
alter table packhouse_qc add column if not exists berry_size_mm decimal(5,2);
alter table packhouse_qc add column if not exists colour varchar(32);
alter table packhouse_qc add column if not exists pulp_temp_c decimal(5,2);
alter table packhouse_qc add column if not exists defects varchar(128);
alter table packhouse_qc add column if not exists checked_by varchar(128);

-- Dec 2026 (owner): packing material stock. Deliveries (IN), issues (OUT) and
-- counts (COUNT); a count sets the stock. Server set-up: packing-material.sql.
create table if not exists packing_materials (
  material_id varchar(32) primary key,
  name        varchar(64) not null,
  unit        varchar(16),
  low_at      numeric(12,2) check (low_at is null or low_at >= 0),
  notes       varchar(256),
  created_at  timestamp not null
);

create table if not exists material_moves (
  move_id     varchar(32) primary key,
  material_id varchar(32) not null references packing_materials(material_id),
  kind        varchar(8) not null check (kind in ('IN','OUT','COUNT')),
  qty         numeric(12,2) not null check (qty >= 0),
  moved_at    timestamp not null,
  supplier    varchar(128),
  slip_number varchar(32),
  notes       varchar(256),
  recorded_by varchar(128),
  created_at  timestamp not null
);
create index if not exists idx_material_moves_material on material_moves(material_id, moved_at);
-- 22 Dec 2026: taken off by pallet cards (which pack, and from when).
alter table packing_materials add column if not exists used_for varchar(16);
alter table packing_materials add column if not exists auto_from timestamp;

-- Dec 2026 (owner): pre-cooling room diagram. Rooms set up by the Admin; a round's
-- spot stays in grid_position ("B3"), its room in room_id. Server set-up: precool-rooms.sql.
create table if not exists precool_rooms (
  room_id    varchar(32) primary key,
  name       varchar(64) not null,
  lanes      int not null check (lanes between 1 and 26),
  spots      int not null check (spots between 1 and 20),
  active     smallint not null default 1,
  created_at timestamp not null
);
alter table cold_chain_logs add column if not exists room_id varchar(32);

-- 22 Dec 2026 (the owner's packing lists): shipping details, labelled or not, gross box weight.
alter table container_dispatches add column if not exists consignee varchar(255);
alter table container_dispatches add column if not exists pol varchar(64);
alter table container_dispatches add column if not exists pod varchar(64);
alter table container_dispatches add column if not exists shipping_line varchar(64);
alter table container_dispatches add column if not exists booking_ref varchar(64);
alter table container_dispatches add column if not exists etd date;
alter table container_dispatches add column if not exists eta date;
alter table container_dispatches add column if not exists sender_ref varchar(64);
alter table container_dispatches add column if not exists container_type varchar(32);
alter table pallet_records add column if not exists label_state varchar(12) check (label_state is null or label_state in ('LABELLED','UNLABELLED'));
alter table pallet_records add column if not exists box_gross_kg decimal(6,2) check (box_gross_kg is null or box_gross_kg > 0);

-- 22 Dec 2026 (the owner's chart): repeat farm visits after 2, 3 or 4 weeks. VISIT: it
-- happened. PLAN: only the next date was set. next_date empty: no more visits.
-- Server set-up: farm-visits.sql.
create table if not exists farm_visits (
  visit_id          varchar(32) primary key,
  survey_id         varchar(32) not null references field_surveys(survey_id),
  kind              varchar(8) not null check (kind in ('VISIT','PLAN')),
  visit_date        date not null,
  pulp_brix         decimal(4,1) check (pulp_brix is null or pulp_brix >= 0),
  berry_diameter_mm decimal(4,1) check (berry_diameter_mm is null or berry_diameter_mm >= 0),
  notes             varchar(512),
  next_date         date,
  recorded_by       varchar(128),
  created_at        timestamp not null
);
create index if not exists idx_farm_visits_survey on farm_visits(survey_id);
-- 23 Dec 2026 (owner): what was seen, tapped (MEALYBUG,SUGAR_CRACK). Server: visit-seen.sql.
alter table farm_visits add column if not exists seen varchar(128);

-- 22 Dec 2026 (owner): the laboratory section. One row per lab sample of a farm: the
-- instructions given to the lab, then what was taken. Server set-up: lab-samples.sql.
create table if not exists lab_samples (
  sample_id         varchar(32) primary key,
  survey_id         varchar(32) not null references field_surveys(survey_id),
  willing           boolean not null default true,
  planned_date      date,
  lab_name          varchar(128),
  instructions      varchar(256),
  instructions_note varchar(256),
  sample_date       date,
  reg_4b            varchar(64),
  mh_code           varchar(32),
  slip_no           varchar(32),
  seal_1            varchar(32),
  seal_2            varchar(32),
  seal_3            varchar(32),
  seal_4            varchar(32),
  gps_lat           decimal(10,8),
  gps_lng           decimal(11,8),
  spray_received    boolean,
  map_received      boolean,
  payment_received  boolean,
  payment_method    varchar(8) check (payment_method in ('CASH','CHEQUE','OTHER')),
  payment_ref       varchar(64),
  payment_amount    decimal(10,2) check (payment_amount is null or payment_amount >= 0),
  notes             varchar(512),
  recorded_by       varchar(128),
  created_at        timestamp not null
);
create index if not exists idx_lab_samples_survey on lab_samples(survey_id);
-- 23 Dec 2026 (owner): a photo of the four seals. Server: survey-lab.sql.
alter table lab_samples add column if not exists seal_photo_url varchar(255);

-- 22 Dec 2026 (owner): a gate pass for each truck sent to a bought plot. The harvest trip
-- recorded for it has the same id. Server set-up: gate-passes.sql.
create table if not exists gate_passes (
  pass_id           varchar(32) primary key,
  pre_harvest_id    varchar(32) not null references pre_harvest_surveys(pre_harvest_id),
  pass_no           varchar(16) not null,
  pass_date         date not null,
  truck_no          varchar(20),
  driver_name       varchar(128),
  driver_phone      varchar(20),
  crates            int check (crates is null or crates >= 0),
  lab_seal          varchar(160),
  instructions      varchar(256),
  instructions_note varchar(256),
  cancelled         boolean not null default false,
  recorded_by       varchar(128),
  created_at        timestamp not null
);
create index if not exists idx_gate_passes_plan on gate_passes(pre_harvest_id);

-- 22 Dec 2026 (owner): a plot closed after its last harvest; its id is the survey id.
-- Server set-up: plot-ends.sql.
create table if not exists plot_ends (
  plot_end_id varchar(32) primary key,
  survey_id   varchar(32) not null references field_surveys(survey_id),
  ended_date  date not null,
  note        varchar(256),
  reopened    boolean not null default false,
  recorded_by varchar(128),
  created_at  timestamp not null
);

-- 22 Dec 2026 (owner): the packhouse supervisor's decision for a lot; its id is the lot's.
-- Server set-up: lot-plans.sql.
create table if not exists lot_plans (
  plan_id       varchar(32) primary key,
  inward_lot_id varchar(32) not null references packhouse_inward(inward_lot_id),
  belts         varchar(32),
  packs         varchar(128),
  sticker       varchar(8) check (sticker in ('WITH', 'WITHOUT', 'BOTH')),
  note          varchar(256),
  run_order     int,
  recorded_by   varchar(128),
  created_at    timestamp not null
);

-- 23 Dec 2026 (owner): each weighing of a lot's rejects; 0 kg means nothing was rejected.
-- Server set-up: factory.sql.
create table if not exists lot_rejects (
  reject_id     varchar(32) primary key,
  inward_lot_id varchar(32) not null references packhouse_inward(inward_lot_id),
  kg            decimal(8,2) not null check (kg >= 0),
  weighed_at    timestamp not null,
  recorded_by   varchar(128),
  created_at    timestamp not null
);
create index if not exists idx_lot_rejects_lot on lot_rejects(inward_lot_id);
