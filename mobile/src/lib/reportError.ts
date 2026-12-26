// When a save fails, the person must see it. Buttons (PrimaryButton) send
// any error from their action here, and one dialog (ErrorDialog in App)
// shows it. Before this, a failed save only went to the developer console
// and the screen looked as if nothing happened.

import { errorMessage } from './errors';
import { logError } from './db';

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

export function onAppError(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportError(e: unknown): void {
  // eslint-disable-next-line no-console
  console.error(e);
  const message = errorMessage(e);
  logError('error', message);
  listeners.forEach((l) => l(message));
}
