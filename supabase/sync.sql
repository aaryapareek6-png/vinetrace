-- Phone-to-phone sync for VineTrace (docs/Sync-Design.md).
--
-- Run ONCE in the Supabase dashboard, AFTER security.sql:
-- SQL Editor -> New query -> paste -> Run. Safe to run more than once.
--
-- What it adds:
--   * A change number on every record (one counter for all tables), so a
--     phone can ask "what changed after N?" in one small request.
--   * staff: who can log in, their jobs, Admin / co-admin, blocked or not.
--     Changed only through the staff-admin function (it checks the rules).
--   * Access rules: every active person reads everything; only people with
--     the matching job (or an Admin) add or change records. Nobody deletes.
--   * pull_changes(): the one request phones use to fetch changes.
--   * Private photo / lab-report storage readable and writable by staff only.

-- ---------------------------------------------------------------------------
-- 0. Odd readings warn on the phone, never block: the server must not refuse
--    them either, or such a record would wait forever.
-- ---------------------------------------------------------------------------
alter table public.field_surveys drop constraint if exists field_surveys_pulp_brix_check;
alter table public.field_surveys drop constraint if exists field_surveys_berry_diameter_mm_check;
alter table public.pre_sampling_surveys drop constraint if exists pre_sampling_surveys_sugar_reading_check;
alter table public.field_surveys add constraint field_surveys_pulp_brix_check check (pulp_brix >= 0);
alter table public.field_surveys add constraint field_surveys_berry_diameter_mm_check check (berry_diameter_mm >= 0);
alter table public.pre_sampling_surveys add constraint pre_sampling_surveys_sugar_reading_check check (sugar_reading is null or sugar_reading >= 0);

-- ---------------------------------------------------------------------------
-- 1. Staff (logins live in Supabase Auth; this is who they are in the app)
-- ---------------------------------------------------------------------------
create table if not exists public.staff (
  person_id     text primary key,
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  username      text not null unique check (username = lower(username)),
  full_name     text not null,
  duties        text not null default '',
  is_owner      boolean not null default false,
  is_admin      boolean not null default false,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
-- Only one main Admin.
create unique index if not exists uq_staff_one_owner on public.staff (is_owner) where is_owner;

-- Which job may add or change which table. Admins may change everything.
-- To change a rule later: edit these rows in the Table Editor; no app update needed.
create table if not exists public.table_duties (
  table_name text not null,
  duty       text not null,
  primary key (table_name, duty)
);
insert into public.table_duties (table_name, duty) values
  ('farmers_master','farmers'), ('farmers_master','survey'), ('farmers_master','buying'),
  ('field_surveys','survey'), ('field_surveys','approve'), ('field_surveys','lab'),
  ('pre_sampling_surveys','buying'),
  ('sampling_purchases','buying'), ('sampling_purchases','prices'),
  ('pre_harvest_surveys','harvest'),
  ('harvest_logs','harvest'),
  ('packhouse_inward','weighing'), ('packhouse_inward','belt'), ('packhouse_inward','packing'),
  ('weigh_rounds','weighing'),
  ('belt_events','belt'), ('belt_events','packing'),
  ('rejection_marks','belt'), ('rejection_marks','packing'),
  ('packing_orders','packing'), ('packing_orders','belt'), ('packing_orders','reports'),
  ('day_rejects','belt'), ('day_rejects','packing'),
  ('day_reject_rounds','belt'), ('day_reject_rounds','packing'),
  ('packing_materials','packing'), ('material_moves','packing'), ('farm_visits','survey'), ('farm_visits','approve'), ('lab_samples','lab'), ('lab_samples','buying'), ('lab_samples','survey'), ('gate_passes','harvest'), ('plot_ends','weighing'), ('lot_plans','belt'), ('lot_rejects','belt'), ('lot_rejects','packing'), ('farmers_master','lab'),
  ('packhouse_qc','belt'), ('packhouse_qc','packing'), ('packhouse_qc','weighing'),
  ('pallet_records','packing'),
  ('pallet_lines','packing'),
  ('cold_chain_logs','cold'), ('cold_chain_logs','packing'),
  ('container_dispatches','containers'), ('container_dispatches','approve'),
  ('dispatch_pallet_mapping','containers'),
  ('container_pallet_events','containers'),
  ('importer_qc','containers'), ('importer_qc','reports')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Who is asking (used by every rule below)
-- ---------------------------------------------------------------------------
create or replace function public.app_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where auth_user_id = auth.uid() and active);
$$;

create or replace function public.app_may_write(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff s
    where s.auth_user_id = auth.uid() and s.active
      and (s.is_owner or s.is_admin
           or exists (select 1 from table_duties d
                      where d.table_name = t and d.duty = any (string_to_array(s.duties, ','))))
  );
$$;

revoke all on function public.app_is_staff() from public, anon;
revoke all on function public.app_may_write(text) from public, anon;
grant execute on function public.app_is_staff() to authenticated;
grant execute on function public.app_may_write(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Change numbers on every table, and the access rules
-- ---------------------------------------------------------------------------
create sequence if not exists public.app_sync_seq;

create or replace function public.app_mark_change() returns trigger
language plpgsql as $$
begin
  new.sync_seq := nextval('public.app_sync_seq');
  new.sync_at := clock_timestamp();
  return new;
end $$;

do $$
declare
  t text;
  tables text[] := array[
    'farmers_master','field_surveys','pre_sampling_surveys','sampling_purchases',
    'pre_harvest_surveys','harvest_logs','packhouse_inward','weigh_rounds',
    'belt_events','rejection_marks','packing_orders','day_rejects','day_reject_rounds',
    'packhouse_qc','pallet_records','pallet_lines','container_dispatches',
    'dispatch_pallet_mapping','cold_chain_logs','importer_qc',
    'container_pallet_events','packing_materials','material_moves','precool_rooms','farm_visits','lab_samples','gate_passes','plot_ends','lot_plans','lot_rejects','record_edits','staff'];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      raise exception 'Table % is missing: run schema.sql first.', t;
    end if;
    execute format('alter table public.%I add column if not exists sync_seq bigint', t);
    execute format('alter table public.%I add column if not exists sync_at timestamptz', t);
    -- Number the records already there (change history is append-only, so
    -- its guard is paused for this one fill-in).
    if t = 'record_edits' then
      execute 'alter table public.record_edits disable trigger user';
    end if;
    execute format('update public.%I set sync_seq = nextval(''public.app_sync_seq''), sync_at = now() where sync_seq is null', t);
    if t = 'record_edits' then
      execute 'alter table public.record_edits enable trigger user';
    end if;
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

    if t = 'staff' then
      -- Read only: people are added and changed by the staff-admin function.
      execute 'grant select on public.staff to authenticated';
      execute 'revoke insert, update on public.staff from authenticated';
    elsif t = 'record_edits' then
      -- Anyone working may add a history line; nobody changes one.
      execute 'grant select, insert on public.record_edits to authenticated';
      execute 'revoke update on public.record_edits from authenticated';
      execute 'create policy app_add on public.record_edits for insert to authenticated with check (public.app_is_staff())';
    else
      execute format('grant select, insert, update on public.%I to authenticated', t);
      execute format('create policy app_add on public.%I for insert to authenticated with check (public.app_may_write(%L))', t, t);
      execute format('create policy app_change on public.%I for update to authenticated using (public.app_may_write(%L)) with check (public.app_may_write(%L))', t, t, t);
    end if;
  end loop;
end $$;

alter table public.table_duties enable row level security;
revoke all on public.table_duties from anon;
grant select on public.table_duties to authenticated;
drop policy if exists app_read on public.table_duties;
create policy app_read on public.table_duties for select to authenticated using (public.app_is_staff());
grant usage on sequence public.app_sync_seq to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The fetch request: everything changed after `since`, up to max_rows per
--    table. The phone's place in the line stays 40 seconds behind, so a save
--    still in progress is never jumped over; the newest records are sent
--    at once and simply come again (same as fast-sync.sql).
-- ---------------------------------------------------------------------------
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
    'container_pallet_events','packing_materials','material_moves','precool_rooms','farm_visits','lab_samples','gate_passes','plot_ends','lot_plans','lot_rejects','record_edits'] loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(x) - ''auth_user_id'' order by x.sync_seq), ''[]''::jsonb), count(*),
              max(x.sync_seq) filter (where x.sync_at < clock_timestamp() - interval ''40 seconds'')
         from (select * from public.%I where sync_seq > $1 order by sync_seq limit $2) x', t)
      into r, n, last using coalesce(since, 0), max_rows;
    if n > 0 then
      out_rows := out_rows || jsonb_build_object(t, r);
      got := got || jsonb_build_object(t, jsonb_build_object('count', n, 'last', last));
    end if;
  end loop;
  return jsonb_build_object('rows', out_rows, 'got', got);
end $$;

revoke all on function public.pull_changes(bigint, int) from public, anon;
grant execute on function public.pull_changes(bigint, int) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Photo and lab-report storage: private, staff only, never deleted
-- ---------------------------------------------------------------------------
update storage.buckets set public = false where id in ('survey-photos', 'pcra-reports');
drop policy if exists "staff read files" on storage.objects;
drop policy if exists "staff add files" on storage.objects;
drop policy if exists "staff replace files" on storage.objects;
create policy "staff read files" on storage.objects for select to authenticated
  using (bucket_id in ('survey-photos', 'pcra-reports') and public.app_is_staff());
create policy "staff add files" on storage.objects for insert to authenticated
  with check (bucket_id in ('survey-photos', 'pcra-reports') and public.app_may_write('field_surveys'));
create policy "staff replace files" on storage.objects for update to authenticated
  using (bucket_id in ('survey-photos', 'pcra-reports') and public.app_may_write('field_surveys'));

-- ---------------------------------------------------------------------------
-- Check: every row should say true / true.
-- ---------------------------------------------------------------------------
select c.relname as table_name,
       c.relrowsecurity as row_security_on,
       exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'app_mark_change') as change_numbers_on
from pg_class c join pg_namespace s on s.oid = c.relnamespace
where s.nspname = 'public' and c.relkind = 'r' and c.relname not in ('table_duties')
order by 1;
