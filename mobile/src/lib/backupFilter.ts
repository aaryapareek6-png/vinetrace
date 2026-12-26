// What a backup file must never carry: password hashes and salts, the
// owner's recovery code, who is logged in, wrong-try counts. A backup is
// often forwarded or kept on Drive; with these left out, a copy of it can't
// be used to break into the app. People's names and duties are kept.

const SECRET_COLUMNS: Record<string, string[]> = {
  people: ['password_hash', 'salt'],
};

const SECRET_SETTING = /^(session\.|owner\.|login\.)/;

export function forBackup(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  if (table === 'app_settings') return rows.filter((r) => !SECRET_SETTING.test(String(r.key ?? '')));
  const drop = SECRET_COLUMNS[table];
  if (!drop) return rows;
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.includes(k))));
}
