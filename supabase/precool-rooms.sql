-- Pre-cooling room diagram (owner, Dec 2026). Run on the server BEFORE the app update.
-- Adds the rooms table and a room column on pre-cooling rounds. Changes no
-- existing data. Safe to run twice. Only Admins set up rooms; everyone reads.

create table if not exists public.precool_rooms (
  room_id    varchar(32) primary key,
  name       varchar(64) not null,
  lanes      int not null check (lanes between 1 and 26),
  spots      int not null check (spots between 1 and 20),
  active     smallint not null default 1,
  created_at timestamp not null
);
alter table public.cold_chain_logs add column if not exists room_id varchar(32);

-- Change numbers and access rules, the same as every other table (sync.sql part 3).
-- No job is listed for this table, so only Admins may add or change rooms.
do $$
declare t text := 'precool_rooms';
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

-- Phones fetch rooms with everything else.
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
    'container_pallet_events','packing_materials','material_moves','precool_rooms','record_edits','deleted_records'] loop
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

-- Check: rooms table locked down with change numbers and in the fetch; room column on rounds.
select (select relrowsecurity from pg_class where oid = 'public.precool_rooms'::regclass) as rooms_locked,
       (select count(*) from pg_trigger where tgrelid = 'public.precool_rooms'::regclass and tgname = 'app_mark_change') as change_numbers,
       (select count(*) from pg_policy where polrelid = 'public.precool_rooms'::regclass) as rules,
       position('precool_rooms' in pg_get_functiondef('public.pull_changes(bigint,int)'::regprocedure)) > 0 as fetched,
       exists (select 1 from information_schema.columns where table_name = 'cold_chain_logs' and column_name = 'room_id') as room_column;
