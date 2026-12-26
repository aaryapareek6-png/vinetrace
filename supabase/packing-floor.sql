-- The owner's packing floor notes (21 Dec 2026). Run on the server BEFORE the app update.
-- Three optional columns. Changes no existing data. Safe to run twice.

-- Kg in one box on each pallet line (packed kg, over-packing, stock).
alter table pallet_lines add column if not exists box_kg decimal(6,2)
  check (box_kg is null or box_kg > 0);

-- Boxes a pallet holds, 170 by default (null = 170).
alter table pallet_records add column if not exists box_capacity int
  check (box_capacity is null or box_capacity between 1 and 999);

-- The size the supervisor packs in this order's box (XL, L...).
alter table packing_orders add column if not exists size_code varchar(16);

notify pgrst, 'reload schema';

select table_name, column_name, data_type
from information_schema.columns
where (table_name, column_name) in (
  ('pallet_lines', 'box_kg'),
  ('pallet_records', 'box_capacity'),
  ('packing_orders', 'size_code'))
order by table_name;
