import 'react-native-url-polyfill/auto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

// Sync mode switch (mobile/.env):
//   EXPO_PUBLIC_SYNC_MODE=local  → phone-only. Nothing is sent to Supabase;
//                                  every record lives in on-device SQLite and
//                                  the [TEST] growers are seeded locally.
//   EXPO_PUBLIC_SYNC_MODE=cloud  → original behaviour: pull farmers_master,
//                                  push every PENDING_SYNC row to Supabase.
// Anything other than "cloud" (including unset) means local, so the app can
// never accidentally reach for a backend that isn't there. Rows saved in
// local mode keep sync_status = 'PENDING_SYNC', so switching to cloud later
// pushes them up with no migration step.
export const SYNC_ENABLED =
  process.env.EXPO_PUBLIC_SYNC_MODE === 'cloud' && Boolean(supabaseUrl && supabaseAnonKey);

if (process.env.EXPO_PUBLIC_SYNC_MODE === 'cloud' && !SYNC_ENABLED) {
  // eslint-disable-next-line no-console
  console.warn(
    'EXPO_PUBLIC_SYNC_MODE=cloud but Supabase env vars are missing. Set ' +
      'EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env. ' +
      'Running local-only.'
  );
}

// createClient throws on an empty URL, so in local mode no client is built.
// Every caller is in sync.ts, and runSync() returns before touching it when
// SYNC_ENABLED is false.
export const supabase: SupabaseClient = SYNC_ENABLED
  ? createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } })
  : (null as unknown as SupabaseClient);
