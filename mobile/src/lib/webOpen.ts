// Opening the web version. Only one tab at a time can use the saved records
// (the browser locks the file), so a second tab waits its turn and can ask
// the first one to step aside. On Android none of this applies.

import { Platform } from 'react-native';

export type OpenProblem =
  | { kind: 'busy' } // open in another tab
  | { kind: 'slow' } // still trying
  | { kind: 'failed'; detail: string };

const LOCK = 'vinetrace-records';
const MOVED = 'vinetrace-moved';
const TRIES = 'vinetrace-tries';
const web = Platform.OS === 'web' && typeof window !== 'undefined';
const channel = web && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('vinetrace-open') : null;

// Private windows can refuse even this small store.
const note = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {
      // Only costs an automatic retry.
    }
  },
};

const lockedElsewhere = (e: string) => /access handle/i.test(e);

/** Waits until this tab may open the records. Calls onBusy if another tab has them. */
export async function waitForTurn(onBusy: () => void): Promise<void> {
  if (!web || !navigator.locks) return;
  // This tab was asked to step aside: stay out until "Open here" is pressed.
  if (note.get(MOVED)) {
    onBusy();
    await new Promise<void>((go) => (openHere = go));
  }
  const timer = setTimeout(onBusy, 1500);
  await new Promise<void>((go) => {
    navigator.locks
      .request(LOCK, () => {
        go();
        // Held until this tab is closed or reloaded.
        return new Promise<void>(() => {});
      })
      .catch(() => go());
  });
  clearTimeout(timer);
  if (channel)
    channel.onmessage = (m) => {
      if (m.data !== 'step aside') return;
      note.set(MOVED, '1');
      window.location.reload();
    };
}

let openHere: (() => void) | null = null;

/** "Open here": the other tab closes its records and this one opens them. */
export function takeOver() {
  note.set(MOVED, null);
  channel?.postMessage('step aside');
  openHere?.();
  openHere = null;
}

export function tryAgain() {
  note.set(MOVED, null);
  note.set(TRIES, null);
  if (web) window.location.reload();
}

export function opened() {
  note.set(TRIES, null);
}

/** What to show for a failed start. Null: it is already trying again by itself. */
export function openFailed(message: string): OpenProblem | null {
  if (web && lockedElsewhere(message)) {
    // A tab that has just closed can hold the file a moment longer.
    const n = Number(note.get(TRIES) ?? 0);
    if (n < 3) {
      note.set(TRIES, String(n + 1));
      setTimeout(() => window.location.reload(), 1200);
      return null;
    }
    return { kind: 'busy' };
  }
  return { kind: 'failed', detail: message };
}
