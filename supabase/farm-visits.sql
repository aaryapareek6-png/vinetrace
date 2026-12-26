-- Repeat farm visits (the owner's chart, 22 Dec 2026). Run on the server BEFORE the app update.
-- Adds one new table. Changes no existing data. Safe to run twice.
-- Who may add: Admins and people with the Field survey job. Everyone reads.

create table if not exists public.farm_visits (
  visit_id          varchar(32) primary key,
  survey_id         varchar(32) not null references public.field_surveys(survey_id),
  kind              varchar(8) not null check (kind in ('VISIT','PLAN')),
  visit_date        date not null,
  pulp_brix         decimal(4,1) check (pulp_brix is null or pulp_brix >= 0),
  berry_diameter_mm decimal(4,1) check (berry_diameter_mm is null or berry_diameter_mm >= 0),
  notes             varchar(512),
  next_date         date,
  recorded_by       varchar(128),
  created_at        timestamp not null
);
create index if not exists idx_farm_visits_survey on public.farm_visits(survey_id);

insert into public.table_duties (table_name, duty) values ('farm_visits','survey') on conflict do nothing;

-- Change numbers and access rules, the same as every other table (sync.sql part 3).
do $$
declare t text := 'farm_visits';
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

-- A visit deleted by the main Admin never comes back from an offline phone.
drop trigger if exists app_skip_deleted on public.farm_visits;
create trigger app_skip_deleted before insert on public.farm_visits
  for each row execute function public.app_skip_deleted();

-- The main Admin may delete a visit (same function as delete.sql, one more table).
create or replace function public.admin_delete(t text, id text, really boolean default false)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  deletable text[] := array[
    'farmers_master','field_surveys','pre_sampling_surveys','sampling_purchases',
    'pre_harvest_surveys','harvest_logs','packhouse_inward','weigh_rounds',
    'belt_events','rejection_marks','packing_orders','day_rejects','day_reject_rounds',
    'packhouse_qc','pallet_records','pallet_lines','container_dispatches',
    'cold_chain_logs','importer_qc','container_pallet_events','farm_visits'];
  pk text;
  depth int := 0;
  fresh int;
  n int;
  fk record;
  child_key text;
  grp record;
  counts jsonb;
  gone jsonb;
begin
  if not public.app_is_main_admin() then
    raise exception 'Only the main Admin may delete records.' using errcode = '42501';
  end if;
  if not (t = any (deletable)) then
    raise exception 'This kind of record cannot be deleted.' using errcode = '22023';
  end if;

  select a.attname into pk
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
   where i.indrelid = ('public.' || t)::regclass and i.indisprimary;

  create temp table if not exists _del (tbl text, k jsonb, lvl int, primary key (tbl, k)) on commit drop;
  truncate _del;

  execute format('insert into _del select %L, jsonb_build_object(%L, x.%I), 0 from public.%I x where x.%I = $1',
                 t, pk, pk, t, pk) using id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Record not found.' using errcode = 'P0002';
  end if;

  -- Walk down the links: every record pointing at one already found.
  loop
    depth := depth + 1;
    fresh := 0;
    for fk in
      select c.conrelid::regclass::text as child_tbl, ca.attname as child_col,
             c.confrelid::regclass::text as parent_tbl, pa.attname as parent_col
        from pg_constraint c
        join pg_attribute ca on ca.attrelid = c.conrelid and ca.attnum = c.conkey[1]
        join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
       where c.contype = 'f' and c.connamespace = 'public'::regnamespace
         and c.confrelid::regclass::text not like '%.%'
         and array_length(c.conkey, 1) = 1
    loop
      select string_agg(format('%L, ch.%I', a.attname, a.attname), ', ' order by a.attnum) into child_key
        from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = ('public.' || fk.child_tbl)::regclass and i.indisprimary;
      execute format(
        'insert into _del select %L, jsonb_build_object(%s), $1 from public.%I ch
          where ch.%I::text in (select d.k ->> %L from _del d where d.tbl = %L and d.lvl = $1 - 1)
         on conflict (tbl, k) do update set lvl = greatest(_del.lvl, excluded.lvl)',
        fk.child_tbl, child_key, fk.child_tbl, fk.child_col, fk.parent_col, fk.parent_tbl) using depth;
    end loop;
    select count(*) into fresh from _del where _del.lvl = depth;
    exit when fresh = 0 or depth > 30;
  end loop;

  -- Their change history.
  insert into _del
  select 'record_edits', jsonb_build_object('edit_id', e.edit_id), 1000
    from public.record_edits e
    join _del d on d.tbl = e.table_name
    join lateral jsonb_each_text(d.k) kv on true
   where (select count(*) from jsonb_object_keys(d.k)) = 1 and e.record_id = kv.value
  on conflict do nothing;

  select coalesce(jsonb_object_agg(x.tbl, x.c), '{}'::jsonb) into counts
    from (select _del.tbl, count(*) as c from _del group by _del.tbl) x;
  if not really then
    return jsonb_build_object('counts', counts);
  end if;

  perform set_config('app.deleting', 'on', true);
  for grp in select _del.tbl, _del.lvl from _del group by _del.tbl, _del.lvl order by _del.lvl desc loop
    execute format(
      'delete from public.%I ch where to_jsonb(ch) @> any (array(select d.k from _del d where d.tbl = %L and d.lvl = %s))',
      grp.tbl, grp.tbl, grp.lvl);
  end loop;
  perform set_config('app.deleting', 'off', true);

  insert into public.deleted_records (table_name, record_key, deleted_by)
  select _del.tbl, _del.k, auth.uid()::text from _del order by _del.lvl desc, _del.tbl;

  select jsonb_agg(jsonb_build_object('table', _del.tbl, 'key', _del.k) order by _del.lvl desc, _del.tbl) into gone from _del;
  return jsonb_build_object('counts', counts, 'deleted', gone);
end $$;
revoke all on function public.admin_delete(text, text, boolean) from public, anon;
grant execute on function public.admin_delete(text, text, boolean) to authenticated;

-- Phones fetch visits with everything else.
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
    'container_pallet_events','packing_materials','material_moves','precool_rooms','farm_visits','record_edits','deleted_records'] loop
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

-- Check: true, 1, 3, 1, 1, true, true.
select (select relrowsecurity from pg_class where oid = 'public.farm_visits'::regclass) as visits_locked,
       (select count(*) from pg_trigger where tgrelid = 'public.farm_visits'::regclass and tgname = 'app_mark_change') as change_numbers,
       (select count(*) from pg_policy where polrelid = 'public.farm_visits'::regclass) as rules,
       (select count(*) from public.table_duties where table_name = 'farm_visits') as job,
       (select count(*) from pg_trigger where tgrelid = 'public.farm_visits'::regclass and tgname = 'app_skip_deleted') as delete_guard,
       position('farm_visits' in pg_get_functiondef('public.admin_delete(text,text,boolean)'::regprocedure)) > 0 as deletable,
       position('farm_visits' in pg_get_functiondef('public.pull_changes(bigint,int)'::regprocedure)) > 0 as fetched;
