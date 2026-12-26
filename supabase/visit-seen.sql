-- What was seen on a farm visit, as taps (the owner's second list, 23 Dec 2026).
-- Run on the server BEFORE the app update. Adds one empty column. Changes no
-- existing data. Safe to run twice.

alter table public.farm_visits add column if not exists seen varchar(128);

notify pgrst, 'reload schema';

-- Check: 1.
select count(*) as new_column from information_schema.columns
 where table_schema = 'public' and table_name = 'farm_visits' and column_name = 'seen';
