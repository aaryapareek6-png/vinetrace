// Supabase's PostgrestError/StorageError objects carry a `.message` but are
// not `instanceof Error`, so `String(e)` on them collapses to "[object
// Object]" instead of anything useful. This pulls the real message out.
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'object' && e !== null) {
    const withMessage = e as { message?: unknown; error_description?: unknown };
    if (typeof withMessage.message === 'string') return withMessage.message;
    if (typeof withMessage.error_description === 'string') return withMessage.error_description;
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  }
  return String(e);
}
