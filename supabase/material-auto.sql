-- Packing material taken off by pallet cards (22 Dec 2026). Run on the server BEFORE the app update.
-- Two optional columns. Changes no existing data. Safe to run twice.

alter table packing_materials add column if not exists used_for varchar(16);
alter table packing_materials add column if not exists auto_from timestamp;

notify pgrst, 'reload schema';

-- Check: should say 2.
select count(*) as new_columns from information_schema.columns
where table_schema = 'public' and table_name = 'packing_materials' and column_name in ('used_for', 'auto_from');
