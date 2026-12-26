-- Buyer's packing list (22 Dec 2026). Run on the server BEFORE the app update.
-- Eleven optional columns. Changes no existing data. Safe to run twice.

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

notify pgrst, 'reload schema';

-- Check: should say 11.
select count(*) as new_columns from information_schema.columns
where table_schema = 'public' and (
  (table_name = 'container_dispatches' and column_name in ('consignee', 'pol', 'pod', 'shipping_line', 'booking_ref', 'etd', 'eta', 'sender_ref', 'container_type'))
  or (table_name = 'pallet_records' and column_name in ('label_state', 'box_gross_kg')));
