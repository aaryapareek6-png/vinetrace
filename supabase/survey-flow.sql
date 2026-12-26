-- The shorter first survey (the owner's new flow, 22 Dec 2026). Run on the server BEFORE the app update.
-- Adds two empty columns to the surveys, and lets people who approve farms set the
-- next visit date. Changes no existing data. Safe to run twice.

alter table public.field_surveys add column if not exists plot_name varchar(64);
alter table public.field_surveys add column if not exists spray_schedule varchar(8);

insert into public.table_duties (table_name, duty) values ('farm_visits','approve') on conflict do nothing;

notify pgrst, 'reload schema';

-- Check: 2, 2.
select (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'field_surveys'
           and column_name in ('plot_name','spray_schedule')) as new_columns,
       (select count(*) from public.table_duties where table_name = 'farm_visits') as jobs_for_visits;
