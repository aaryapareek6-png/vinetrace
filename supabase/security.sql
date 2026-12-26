-- Security lockdown for the VineTrace server (security list 1, 5, 26, 29, 33, 45, 12).
--
-- Run this ONCE in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run more than once.
--
-- What it does:
--   * Turns row security ON for every app table, with no rules for the public
--     ("anon") key. Until the sync build adds per-person rules, nobody holding
--     the app's public key can read or change any record.
--   * Makes the photo and lab-report storage private and removes the old
--     "anyone can read/upload" storage rules.
--   * Makes the change history (record_edits) append-only on the server too.
--   * Stops runaway queries (30 s limit) so one bad request can't overload it.
--
-- The app runs phone-only today (EXPO_PUBLIC_SYNC_MODE=local), so this changes
-- nothing for the people using it. The sync build adds the per-person rules.

do $$
declare t text;
begin
  foreach t in array array[
    'farmers_master','field_surveys','pre_sampling_surveys','sampling_purchases',
    'pre_harvest_surveys','harvest_logs','packhouse_inward','packhouse_qc',
    'pallet_records','pallet_lines','cold_chain_logs','container_dispatches',
    'dispatch_pallet_mapping','container_pallet_events','record_edits',
    'weigh_rounds','belt_events','rejection_marks','packing_orders',
    'day_rejects','day_reject_rounds','importer_qc'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('alter table public.%I force row level security', t);
      execute format('revoke all on public.%I from anon', t);
    end if;
  end loop;
end $$;

-- Storage: private buckets, no public rules.
update storage.buckets set public = false where id in ('survey-photos', 'pcra-reports');
drop policy if exists "anon read survey/pcra objects" on storage.objects;
drop policy if exists "anon upload survey/pcra objects" on storage.objects;
drop policy if exists "anon update survey/pcra objects" on storage.objects;

-- Change history: lines can be added, never changed or removed.
create or replace function public.record_edits_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'Change history can only be added to, never changed or removed.';
end $$;
drop trigger if exists record_edits_no_change on public.record_edits;
create trigger record_edits_no_change
  before update or delete on public.record_edits
  for each row execute function public.record_edits_append_only();

-- No single request may run longer than 30 seconds.
alter role anon set statement_timeout = '30s';
alter role authenticated set statement_timeout = '30s';

-- Check: every app table should show rowsecurity = true.
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
