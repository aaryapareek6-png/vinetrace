-- The owner's notes (25 Dec 2026). Run on the server BEFORE the app update.
-- 1. People with the Gate weighing job may also send the quality check: it is
--    now on the same page as the weight.
-- 2. One empty column: which lot goes on the belt first, second, third.
-- Changes no existing data. Safe to run twice.

insert into public.table_duties (table_name, duty) values ('packhouse_qc','weighing') on conflict do nothing;

alter table public.lot_plans add column if not exists run_order int;

notify pgrst, 'reload schema';

-- Check: 3, 1.
select (select count(*) from public.table_duties where table_name = 'packhouse_qc') as jobs_for_quality,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'lot_plans' and column_name = 'run_order') as new_column;
