import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { initDb, countPendingSurveys, upsertFarmers } from './db';
import { runSync } from './sync';
import { dueNow, RETRY_MS, TICK_MS } from './syncTiming';
import { errorMessage } from './errors';
import { openFailed, opened, waitForTurn, type OpenProblem } from './webOpen';
import { logError } from './db';
import { SYNC_ENABLED } from './supabase';
import { TEST_GROWERS } from '../data/testGrowers';
import { DEMO_GROWERS, isGuideDemoCopy } from '../data/demoGrowers';

export interface SyncEngineState {
  /** false in local-only mode: records stay on this phone, nothing syncs. */
  syncEnabled: boolean;
  dbReady: boolean;
  /** Why the saved records are not open yet, if something is in the way. */
  openProblem: OpenProblem | null;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastError: string | null;
  /** Goes up whenever another phone's change arrives: open pages read again. */
  dataVersion: number;
  syncNow: () => Promise<void>;
  refreshPendingCount: () => Promise<void>;
}

/** `personId`: who is logged in; nothing is sent or fetched before that. */
export function useSyncEngine(personId: string | null): SyncEngineState {
  const [dbReady, setDbReady] = useState(false);
  const [openProblem, setOpenProblem] = useState<OpenProblem | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const syncingRef = useRef(false);
  /** Something was saved while a round was running: go again straight after. */
  const againRef = useRef(false);
  const times = useRef({ lastPull: 0, lastPullFailed: 0, lastPushFailed: 0 });
  const problems = useRef<{ push: string | null; pull: string | null }>({ push: null, pull: null });
  /** Since when the server login has been missing. */
  const noLoginSince = useRef(0);
  const lastNotedRef = useRef<string | null>(null);

  const refreshPendingCount = useCallback(async () => {
    const n = await countPendingSurveys();
    setPendingCount(n);
    return n;
  }, []);
  const refreshPending = useCallback(async () => {
    await refreshPendingCount();
  }, [refreshPendingCount]);

  const round = useCallback(async (push: boolean, pull: boolean, shown: boolean) => {
    // Local-only mode: every screen still calls syncNow() after saving; it's
    // simply a no-op, so no screen needs to know which mode is active.
    if (!SYNC_ENABLED || !personId) return;
    if (syncingRef.current) {
      if (push) againRef.current = true;
      return;
    }
    syncingRef.current = true;
    // The regular quiet look for other phones' changes doesn't flicker "Syncing".
    if (shown) setIsSyncing(true);
    try {
      do {
        againRef.current = false;
        const result = await runSync({ push, pull });
        if (result.errors[0] === 'notLoggedIn') {
          // Straight after logging in, the server login is still on its way: look
          // again at the next tick, and only say so when it stays missing.
          noLoginSince.current ||= Date.now();
          if (Date.now() - noLoginSince.current >= RETRY_MS) setLastError('notLoggedIn');
          return;
        }
        noLoginSince.current = 0;
        // 'fetch…': from fetching; the rest from sending. Each stays shown until that half works again.
        const pullError = result.errors.find((e) => e.startsWith('fetch')) ?? null;
        const pushError = result.errors.find((e) => !e.startsWith('fetch')) ?? null;
        if (pull) {
          problems.current.pull = pullError;
          // A single record that did not fit ("fetched …") is not a failed fetch.
          if (pullError && !pullError.startsWith('fetched')) times.current.lastPullFailed = Date.now();
          else times.current.lastPull = Date.now();
        }
        if (push) {
          problems.current.push = pushError;
          times.current.lastPushFailed = pushError ? Date.now() : 0;
        }
        if (result.pulled > 0) setDataVersion((v) => v + 1);
        const first = problems.current.push ?? problems.current.pull;
        // Each new problem is noted once in the phone's crash notes (Admins see the count).
        if (first && first !== lastNotedRef.current) await logError('sync', result.errors.slice(0, 5).join('\n'));
        lastNotedRef.current = first;
        setLastError(first);
        push = true;
      } while (againRef.current);
    } catch (e) {
      times.current.lastPushFailed = times.current.lastPullFailed = Date.now();
      setLastError(errorMessage(e));
    } finally {
      if (shown) setIsSyncing(false);
      syncingRef.current = false;
      await refreshPendingCount();
    }
  }, [refreshPendingCount, personId]);

  /** After a save, or the header tapped: send and fetch at once. */
  const syncNow = useCallback(() => round(true, true, true), [round]);

  useEffect(() => {
    let mounted = true;
    let slow: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      await waitForTurn(() => mounted && setOpenProblem({ kind: 'busy' }));
      if (mounted) setOpenProblem(null);
      slow = setTimeout(() => mounted && setOpenProblem({ kind: 'slow' }), 8000);
      await initDb();
      // In cloud mode farmers_master is pulled from Supabase; in local mode
      // there's no server to pull from, so seed the [TEST] growers here
      // (idempotent upsert) so grower search has something to find.
      // The user guide's sample-data copy (127.0.0.1) gets made-up farmers instead.
      if (!SYNC_ENABLED) await upsertFarmers(isGuideDemoCopy() ? DEMO_GROWERS : TEST_GROWERS);
      clearTimeout(slow);
      opened();
      if (!mounted) return;
      setOpenProblem(null);
      setDbReady(true);
      await refreshPendingCount();
    })().catch((e) => {
      clearTimeout(slow);
      if (mounted) setOpenProblem(openFailed(errorMessage(e)));
    });
    return () => {
      clearTimeout(slow);
      mounted = false;
    };
  }, [refreshPendingCount]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    // Just logged in, signal is back, or the app just opened: send and fetch straight away.
    times.current = { lastPull: 0, lastPullFailed: 0, lastPushFailed: 0 };
    noLoginSince.current = 0;
    problems.current = { push: null, pull: null };
    if (!personId) setLastError(null);
    if (dbReady && isOnline) syncNow();
  }, [dbReady, isOnline, personId, syncNow]);

  useEffect(() => {
    if (!SYNC_ENABLED || !dbReady || !isOnline || !personId) return;
    let looking = false;
    const look = async () => {
      if (looking || syncingRef.current) return;
      looking = true;
      try {
        const pending = await refreshPendingCount();
        const due = dueNow({ now: Date.now(), front: AppState.currentState === 'active', pending, ...times.current });
        if (due.push || due.pull) await round(due.push, due.pull, due.push);
      } catch (e) {
        logError('sync', errorMessage(e)).catch(() => undefined);
      } finally {
        looking = false;
      }
    };
    const interval = setInterval(look, TICK_MS);
    // Back on screen: show the others' work at once, not at the next look.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && look());
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [dbReady, isOnline, personId, refreshPendingCount, round]);

  return { syncEnabled: SYNC_ENABLED, dbReady, openProblem, isOnline, isSyncing, pendingCount, lastError, dataVersion, syncNow, refreshPendingCount: refreshPending };
}
