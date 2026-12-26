-- Other phones' changes show within seconds (24 Dec 2026).
-- Until now a new record was held back for 40 seconds before any phone could
-- fetch it. Now it goes out at once. The phone's place in the line ("last")
-- still stays 40 seconds behind, so a save that is still in progress is never
-- skipped: the newest records are simply sent once or twice more.
-- Also: a fetch with nothing new now gets an almost empty answer (less internet).
-- Changes only this one function. No records are touched. Phones that are not
-- updated yet keep working. Safe to run twice.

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

notify pgrst, 'reload schema';

-- Check: true, true, true.
select position('filter (where' in pg_get_functiondef(p)) > 0 as sent_at_once,
       position('deleted_records' in pg_get_functiondef(p)) > 0 as deletes_included,
       has_function_privilege('authenticated', p, 'execute') and not has_function_privilege('anon', p, 'execute') as staff_only
from (select 'public.pull_changes(bigint,int)'::regprocedure as p) x;
