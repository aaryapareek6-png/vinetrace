-- The owner's first notes (21 Dec 2026). Run on the server BEFORE the app update.
-- Adds two optional columns and lets a farmer be added without an MH code.
-- Changes no existing data. Safe to run twice.

-- The MH code is given after the sample, so a farmer is added without one.
alter table farmers_master alter column mh_code drop not null;

-- Pallet positions per container, 21 by default (null = 21).
alter table container_dispatches add column if not exists pallet_capacity int
  check (pallet_capacity is null or (pallet_capacity between 1 and 99));

-- % taken off the weight after crates, 7 by default, set on each slip.
-- Older slips stay empty (no deduction) and keep their saved net weight.
alter table packhouse_inward add column if not exists deduction_pct decimal(4,2)
  check (deduction_pct is null or (deduction_pct >= 0 and deduction_pct < 100));

notify pgrst, 'reload schema';

select column_name, is_nullable, data_type
from information_schema.columns
where (table_name, column_name) in (
  ('farmers_master', 'mh_code'),
  ('container_dispatches', 'pallet_capacity'),
  ('packhouse_inward', 'deduction_pct'))
order by table_name;
