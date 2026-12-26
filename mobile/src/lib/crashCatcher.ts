// Crashes nobody would otherwise notice (security list 38): any error the
// app does not catch is noted on the phone (lib/db.ts logError, secrets
// blanked) before the usual handling carries on.
import { logError } from './db';
import { errorMessage } from './errors';

let installed = false;

export function installCrashCatcher(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void };
    addEventListener?: (type: string, f: (ev: { message?: string; reason?: unknown }) => void) => void;
  };
  if (g.ErrorUtils) {
    const before = g.ErrorUtils.getGlobalHandler();
    g.ErrorUtils.setGlobalHandler((e, fatal) => {
      logError(fatal ? 'crash' : 'error', errorMessage(e));
      before(e, fatal);
    });
  }
  if (typeof g.addEventListener === 'function') {
    g.addEventListener('error', (ev) => logError('crash', ev.message ?? 'Unknown error'));
    g.addEventListener('unhandledrejection', (ev) => logError('crash', errorMessage(ev.reason)));
  }
}
