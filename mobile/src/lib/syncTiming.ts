// When to send and when to fetch (owner, 24 Dec 2026: changes took 2-3 minutes
// to show on the other phones). Pure: `node --test` runs it.

/** How often the app looks at whether there is something to do. */
export const TICK_MS = 5_000;
/** Other phones' changes, while the app is on screen. With nothing new the answer is almost empty. */
export const PULL_FRONT_MS = 9_000; // a little under two looks, so it is every 10 seconds, not 15
/** The same while the app is open but not looked at. */
export const PULL_BACK_MS = 2 * 60_000;
/** After sending or fetching failed (weak signal, a refused record), wait this long. */
export const RETRY_MS = 30_000;

export interface SyncClock {
  now: number;
  /** The app is on screen. */
  front: boolean;
  /** Records waiting to be sent. */
  pending: number;
  /** Times (ms) of the last good fetch and the last failures; 0: never. */
  lastPull: number;
  lastPullFailed: number;
  lastPushFailed: number;
}

export function dueNow(c: SyncClock): { push: boolean; pull: boolean } {
  return {
    push: c.pending > 0 && c.now - c.lastPushFailed >= RETRY_MS,
    // One refused record must not slow down fetching, so the two fail separately.
    pull: c.now - c.lastPull >= (c.front ? PULL_FRONT_MS : PULL_BACK_MS) && c.now - c.lastPullFailed >= RETRY_MS,
  };
}
