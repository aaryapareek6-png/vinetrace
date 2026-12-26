-- VineTrace: deleting records (main Admin only). Run once in the Supabase
-- SQL editor, after schema.sql, security.sql and sync.sql. Safe to run again.
--
-- The owner's rule (21 Dec 2026): the main Admin may delete any record, after
-- a warning ("recommended only for test data") and a second confirmation,
-- and the delete must reach every phone.
--
--   * admin_delete(t, id, really): finds the record and everything that hangs
--     off it (by the tables' links), plus their change history. With
--     really = false it only counts them, for the confirmation screen; with
--     really = true it deletes them and leaves a deletion notice for each.
--   * deleted_records: the notices. pull_changes hands them to every phone,
--     which removes the same records from its own copy.
--   * A guard on every table refuses to bring a deleted record back if a
--     phone that was offline sends it again (record IDs are random codes,
--     never reused, so a real new record is never caught by this).

-- ---------------------------------------------------------------------------
-- 1. Deletion notices
-- ---------------------------------------------------------------------------
create table if not exists public.deleted_records (
  delete_id   bigserial primary key,
  table_name  text not null,
  record_key  jsonb not null,
  deleted_by  text,
  deleted_at  timestamptz not null default now(),
  sync_seq    bigint,
  sync_at     timestamptz
);
create index if not exists idx_deleted_records_table on public.deleted_records (table_name);
create index if not exists idx_deleted_records_sync_seq on public.deleted_records (sync_seq);
drop trigger if exists app_mark_change on public.deleted_records;
create trigger app_mark_change before insert or update on public.deleted_records
  for each row execute function public.app_mark_change();

alter table public.deleted_records enable row level security;
alter table public.deleted_records force row level security;
revoke all on public.deleted_records from anon;
revoke insert, update, delete, truncate on public.deleted_records from authenticated;
grant select on public.deleted_records to authenticated;
drop policy if exists app_read on public.deleted_records;
create policy app_read on public.deleted_records for select to authenticated using (public.app_is_staff());

-- ---------------------------------------------------------------------------
-- 2. Who may delete: the active main Admin only
-- ---------------------------------------------------------------------------
create or replace function public.app_is_main_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff s where s.auth_user_id = auth.uid() and s.is_owner and s.active);
$$;
revoke all on function public.app_is_main_admin() from public, anon;
grant execute on function public.app_is_main_admin() to authenticated;

-- The change history stays add-only for everyone, except inside admin_delete
-- (which sets app.deleting for its own transaction only).
create or replace function public.record_edits_append_only() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and current_setting('app.deleting', true) = 'on' then
    return old;
  end if;
  raise exception 'Change history can only be added to, never changed or removed.';
end $$;

-- ---------------------------------------------------------------------------
-- 3. The delete itself
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 4. A deleted record never comes back from an offline phone
-- ---------------------------------------------------------------------------
create or replace function public.app_skip_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.deleted_records d
              where d.table_name = tg_table_name and to_jsonb(new) @> d.record_key) then
    return null;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'farmers_master','field_surveys','pre_sampling_surveys','sampling_purchases',
    'pre_harvest_surveys','harvest_logs','packhouse_inward','weigh_rounds',
    'belt_events','rejection_marks','packing_orders','day_rejects','day_reject_rounds',
    'packhouse_qc','pallet_records','pallet_lines','container_dispatches',
    'dispatch_pallet_mapping','cold_chain_logs','importer_qc',
    'container_pallet_events','farm_visits','record_edits'] loop
    execute format('drop trigger if exists app_skip_deleted on public.%I', t);
    execute format('create trigger app_skip_deleted before insert on public.%I
                    for each row execute function public.app_skip_deleted()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Phones fetch the notices with everything else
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

-- Check: notices table ready, delete function present, guard on 22 tables.
select (select count(*) from pg_proc where proname = 'admin_delete') as delete_function,
       (select relrowsecurity from pg_class where oid = 'public.deleted_records'::regclass) as notices_locked,
       (select count(*) from pg_trigger where tgname = 'app_skip_deleted') as tables_guarded;
