// The server side of logging in (docs/Sync-Design.md). Only used when sync
// is on (supabase.ts SYNC_ENABLED). The phone keeps its own password check
// for offline log-in (auth.ts); this keeps a server pass next to it so
// sending and fetching work, even after the app restarts.

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { supabase, SYNC_ENABLED } from './supabase';
import { emailFor, planStaff, type PulledPerson } from './syncPull';

const PASS_KEY = 'vinetrace.server.refresh';

// The server pass (a refresh token) lives in the phone's secure store.
async function savePass(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (token) globalThis.localStorage?.setItem(PASS_KEY, token);
    else globalThis.localStorage?.removeItem(PASS_KEY);
    return;
  }
  if (token) await SecureStore.setItemAsync(PASS_KEY, token);
  else await SecureStore.deleteItemAsync(PASS_KEY);
}
async function readPass(): Promise<string | null> {
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(PASS_KEY) ?? null;
  return SecureStore.getItemAsync(PASS_KEY);
}

// The server swaps the pass for a new one as it goes: keep the newest.
if (SYNC_ENABLED) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (session?.refresh_token) void savePass(session.refresh_token);
    else if (event === 'SIGNED_OUT') void savePass(null);
  });
}

export type ServerLogIn = { person: PulledPerson } | { error: 'wrong' | 'noSignal' | 'notStaff' };

const looksOffline = (msg: string) => /network|fetch|timed? ?out|offline|failed to/i.test(msg);

/** Log in on the server; returns who that is in the staff list. */
export async function serverLogIn(username: string, password: string): Promise<ServerLogIn> {
  try {
    await left();
    const { data, error } = await supabase.auth.signInWithPassword({ email: emailFor(username), password });
    if (error || !data.user) return { error: error && looksOffline(error.message) ? 'noSignal' : 'wrong' };
    const { data: row, error: e2 } = await supabase.from('staff').select('*').eq('auth_user_id', data.user.id).maybeSingle();
    if (e2 || !row) {
      await serverLogOut();
      return { error: 'notStaff' };
    }
    return { person: planStaff([row])[0] };
  } catch (e) {
    return { error: looksOffline(String(e)) ? 'noSignal' : 'wrong' };
  }
}

/** Is there a working server login (picking up the saved pass after a restart)? */
export async function haveServerLogIn(): Promise<boolean> {
  await left();
  const { data } = await supabase.auth.getSession();
  if (data.session) return true;
  const pass = await readPass();
  if (!pass) return false;
  const { data: fresh, error } = await supabase.auth.refreshSession({ refresh_token: pass });
  if (error) {
    // Only a refused pass is forgotten; no signal keeps it for later.
    if (!looksOffline(error.message)) await savePass(null);
    return false;
  }
  return !!fresh.session;
}

/** Who the server login belongs to (to check it matches the person logged in on the phone). */
export async function serverUserId(): Promise<string | null> {
  await left();
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function serverLogOut(): Promise<void> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } finally {
    await savePass(null);
  }
}

/** The server log-out still under way, if any. */
let leaving: Promise<void> | null = null;

/**
 * Leave the server without making the person wait: on a weak signal the
 * server can take minutes to answer. The saved pass goes at once; the next
 * log-in and the next sync wait for this, so nobody sends as the last person.
 */
export async function leaveServer(): Promise<void> {
  await savePass(null).catch(() => undefined);
  const p: Promise<void> = serverLogOut()
    .catch(() => undefined)
    .finally(() => {
      if (leaving === p) leaving = null;
    });
  leaving = p;
}
const left = () => leaving ?? Promise.resolve();

export type StaffAction =
  | { action: 'bootstrap'; person_id: string; username: string; full_name: string; password: string }
  | { action: 'create'; person_id: string; username: string; full_name: string; password: string; duties: string; is_admin: boolean }
  | { action: 'update'; person_id: string; full_name?: string; duties?: string; active?: boolean; is_admin?: boolean }
  | { action: 'setPassword'; person_id: string; password: string };

/** Problems the staff function can answer with (translations: people.server.*). */
export type StaffProblem = 'noSignal' | 'companyExists' | 'usernameTaken' | 'shortPassword' | 'notAllowed' | 'notLoggedIn' | 'notFound' | 'server';

/** Asks the server's staff-admin function. null = done. */
export async function staffAdmin(req: StaffAction): Promise<StaffProblem | null> {
  try {
    const { error } = await supabase.functions.invoke('staff-admin', { body: req });
    if (!error) return null;
    // The function's own answer is in the response body ({ error: code }).
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const body = await ctx.json().catch(() => null);
      const code = body?.error as StaffProblem | undefined;
      if (code) return code;
    }
    return looksOffline(error.message) ? 'noSignal' : 'server';
  } catch (e) {
    return looksOffline(String(e)) ? 'noSignal' : 'server';
  }
}
