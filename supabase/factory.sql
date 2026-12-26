-- Factory step (owner, 23 Dec 2026). Run on the server BEFORE the app update.
-- Adds one new table (rejects weighed for each lot), two empty columns (truck
-- in and out times) and two job rules. Changes no existing data. Safe to run twice.
-- Who may write rejects: Admins, Packhouse belt and QC, and Packing. Everyone reads.

alter table public.packhouse_inward add column if not exists truck_in_at timestamp;
alter table public.packhouse_inward add column if not exists truck_out_at timestamp;

create table if not exists public.lot_rejects (
  reject_id     varchar(32) primary key,
  inward_lot_id varchar(32) not null references public.packhouse_inward(inward_lot_id),
  kg            decimal(8,2) not null check (kg >= 0),
  weighed_at    timestamp not null,
  recorded_by   varchar(128),
  created_at    timestamp not null
);
create index if not exists idx_lot_rejects_lot on public.lot_rejects(inward_lot_id);

insert into public.table_duties (table_name, duty) values ('lot_rejects','belt'), ('lot_rejects','packing') on conflict do nothing;

-- Change numbers and access rules, the same as every other table (sync.sql part 3).
do $$
declare t text := 'lot_rejects';
begin
  execute format('alter table public.%I add column if not exists sync_seq bigint', t);
  execute format('alter table public.%I add column if not exists sync_at timestamptz', t);
  execute format('create index if not exists %I on public.%I (sync_seq)', 'idx_' || t || '_sync_seq', t);
  execute format('drop trigger if exists app_mark_change on public.%I', t);
  execute format('create trigger app_mark_change before insert or update on public.%I
                  for each row execute function public.app_mark_change()', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('alter table public.%I force row level security', t);
  execute format('revoke all on public.%I from anon', t);
  execute format('revoke delete, truncate on public.%I from authenticated', t);
  execute format('drop policy if exists app_read on public.%I', t);
  execute format('drop policy if exists app_add on public.%I', t);
  execute format('drop policy if exists app_change on public.%I', t);
  execute format('create policy app_read on public.%I for select to authenticated using (public.app_is_staff())', t);
  execute format('grant select, insert, update on public.%I to authenticated', t);
  execute format('create policy app_add on public.%I for insert to authenticated with check (public.app_may_write(%L))', t, t);
  execute format('create policy app_change on public.%I for update to authenticated using (public.app_may_write(%L)) with check (public.app_may_write(%L))', t, t, t);
end $$;

-- Goes only together with its lot, and never comes back from an offline phone.
drop trigger if exists app_skip_deleted on public.lot_rejects;
create trigger app_skip_deleted before insert on public.lot_rejects
  for each row execute function public.app_skip_deleted();

-- Phones fetch lot rejects with everything else.
create or replace function public.pull_changes(since bigint, max_rows int default 300)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  t text;
  r jsonb;
  n int;
  last bigint;
  out_rows jsonb := '{}'::jsonb;
  got jsonb := '{}'::jsonb;
begin
  if not public.app_is_staff() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  max_rows := least(greatest(coalesce(max_rows, 300), 1), 1000);
  foreach t in array array[
    'staff','farmers_master','field_surveys','pre_sampling_surveys','sampling_purchases',
    'pre_harvest_surveys','harvest_logs','packhouse_inward','weigh_rounds',
    'belt_events','rejection_marks','packing_orders','day_rejects','day_reject_rounds',
    'packhouse_qc','pallet_records','pallet_lines','container_dispatches',
    'dispatch_pallet_mapping','cold_chain_logs','importer_qc',
    'container_pallet_events','packing_materials','material_moves','precool_rooms','farm_visits','lab_samples','gate_passes','plot_ends','lot_plans','lot_rejects','record_edits','deleted_records'] loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(x) - ''auth_user_id'' order by x.sync_seq), ''[]''::jsonb), count(*), max(x.sync_seq)
         from (select * from public.%I
                where sync_seq > $1 and sync_at < clock_timestamp() - interval ''40 seconds''
                order by sync_seq limit $2) x', t)
      into r, n, last using coalesce(since, 0), max_rows;
    if n > 0 then
      out_rows := out_rows || jsonb_build_object(t, r);
    end if;
    got := got || jsonb_build_object(t, jsonb_build_object('count', n, 'last', last));
  end loop;
  return jsonb_build_object('rows', out_rows, 'got', got);
end $$;
revoke all on function public.pull_changes(bigint, int) from public, anon;
grant execute on function public.pull_changes(bigint, int) to authenticated;

notify pgrst, 'reload schema';

-- Check: true, 1, 3, 2, 1, true, 2.
select (select relrowsecurity from pg_class where oid = 'public.lot_rejects'::regclass) as rejects_locked,
       (select count(*) from pg_trigger where tgrelid = 'public.lot_rejects'::regclass and tgname = 'app_mark_change') as change_numbers,
       (select count(*) from pg_policy where polrelid = 'public.lot_rejects'::regclass) as rules,
       (select count(*) from public.table_duties where table_name = 'lot_rejects') as jobs,
       (select count(*) from pg_trigger where tgrelid = 'public.lot_rejects'::regclass and tgname = 'app_skip_deleted') as delete_guard,
       position('lot_rejects' in pg_get_functiondef('public.pull_changes(bigint,int)'::regprocedure)) > 0 as fetched,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'packhouse_inward'
          and column_name in ('truck_in_at','truck_out_at')) as truck_times;
