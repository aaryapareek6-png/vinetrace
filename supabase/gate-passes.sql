-- Gate passes and crates to take (owner, 22 Dec 2026). Run on the server BEFORE the app update.
-- Adds one new table, one new empty column and one job rule. Changes no existing data. Safe to run twice.
-- Who may add passes: Admins and people with the Harvest job. Everyone reads.

alter table public.pre_harvest_surveys add column if not exists planned_crates int check (planned_crates is null or planned_crates >= 0);

create table if not exists public.gate_passes (
  pass_id           varchar(32) primary key,
  pre_harvest_id    varchar(32) not null references public.pre_harvest_surveys(pre_harvest_id),
  pass_no           varchar(16) not null,
  pass_date         date not null,
  truck_no          varchar(20),
  driver_name       varchar(128),
  driver_phone      varchar(20),
  crates            int check (crates is null or crates >= 0),
  lab_seal          varchar(160),
  instructions      varchar(256),
  instructions_note varchar(256),
  cancelled         boolean not null default false,
  recorded_by       varchar(128),
  created_at        timestamp not null
);
create index if not exists idx_gate_passes_plan on public.gate_passes(pre_harvest_id);

insert into public.table_duties (table_name, duty) values ('gate_passes','harvest') on conflict do nothing;

-- Change numbers and access rules, the same as every other table (sync.sql part 3).
do $$
declare t text := 'gate_passes';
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

-- A pass goes only together with its harvest plan (admin_delete follows the link
-- by itself), and never comes back from an offline phone.
drop trigger if exists app_skip_deleted on public.gate_passes;
create trigger app_skip_deleted before insert on public.gate_passes
  for each row execute function public.app_skip_deleted();

-- Phones fetch gate passes with everything else.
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
    'container_pallet_events','packing_materials','material_moves','precool_rooms','farm_visits','lab_samples','gate_passes','record_edits','deleted_records'] loop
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

-- Check: true, 1, 3, 1, 1, 1, true.
select (select relrowsecurity from pg_class where oid = 'public.gate_passes'::regclass) as passes_locked,
       (select count(*) from pg_trigger where tgrelid = 'public.gate_passes'::regclass and tgname = 'app_mark_change') as change_numbers,
       (select count(*) from pg_policy where polrelid = 'public.gate_passes'::regclass) as rules,
       (select count(*) from public.table_duties where table_name = 'gate_passes') as jobs,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'pre_harvest_surveys' and column_name = 'planned_crates') as crates_column,
       (select count(*) from pg_trigger where tgrelid = 'public.gate_passes'::regclass and tgname = 'app_skip_deleted') as delete_guard,
       position('gate_passes' in pg_get_functiondef('public.pull_changes(bigint,int)'::regprocedure)) > 0 as fetched;
