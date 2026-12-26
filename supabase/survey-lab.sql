-- The plants on the plot, the photo of the lab seals, and the surveyor picking
-- the lab (the owner's second list, 23 Dec 2026).
-- Run on the server BEFORE the app update. Adds four empty columns and lets
-- the Farm survey job save lab samples. Changes no existing data. Safe to run twice.

alter table public.field_surveys add column if not exists plants_per_vine decimal(6,2);
alter table public.field_surveys add column if not exists plant_spacing varchar(16);
alter table public.field_surveys add column if not exists plant_count integer;
alter table public.lab_samples add column if not exists seal_photo_url varchar(255);

insert into public.table_duties (table_name, duty) values ('lab_samples','survey') on conflict do nothing;

notify pgrst, 'reload schema';

-- Check: 4 and 3.
select (select count(*) from information_schema.columns where table_schema = 'public'
          and ((table_name = 'field_surveys' and column_name in ('plants_per_vine','plant_spacing','plant_count'))
            or (table_name = 'lab_samples' and column_name = 'seal_photo_url'))) as new_columns,
       (select count(*) from public.table_duties where table_name = 'lab_samples') as jobs;
