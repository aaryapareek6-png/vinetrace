// Crash notes kept on the phone (security list 30 and 38): when something
// breaks, a short note is saved so an Admin can see it happened, and it goes
// out with "All data in Excel". Passwords, keys, codes and phone numbers are
// blanked out first, so a note never leaks a secret.

const MAX_LEN = 2000;

export function redact(text: string): string {
  return text
    // password=..., token: ..., key ..., secret ...
    .replace(/\b(password|passwd|pwd|token|secret|api[_-]?key|apikey|key|authorization|bearer)\b\s*[:=]?\s*\S+/gi, '$1 [hidden]')
    // JWTs and other long key-like strings
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[hidden]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[hidden]')
    // recovery codes (ABCD-EFGH-JKLM-NPQR)
    .replace(/\b[A-Z0-9]{4}(-[A-Z0-9]{4}){3}\b/g, '[hidden]')
    // phone numbers (10+ digits)
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[hidden]')
    .slice(0, MAX_LEN);
}
