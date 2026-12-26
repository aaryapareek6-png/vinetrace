// "Back up this phone": every record on the phone in one file, so the work
// isn't lost with the phone while sync to the server is off. Web downloads
// the file; phones open the share sheet (save to Drive, send to yourself...).
// The file is plain JSON: { app, version, exported_at, tables: { name: rows[] } }.
// Restoring: lib/restore.ts (adds what the phone is missing, never overwrites).

import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { countSavedRecords, dumpAllTables, getMeta, getTableColumns, restoreRows, setMeta } from './db';
import * as DocumentPicker from 'expo-document-picker';
import { backupCounts, parseBackup, planRestore } from './restore';
import { downloadOnWeb } from './packingList';
import { put, sheet, workbook, XLSX_MIME } from './xlsx';
import { shareFile, XLSX_UTI } from './share';

const LAST_BACKUP = 'last_backup_at';
/** Remind after this long without a backup (owner: 2 days). */
export const BACKUP_REMIND_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

export interface BackupState {
  lastBackupAt: string | null;
  /** Saved records on the phone (surveys, weight slips, pallets, containers). */
  records: number;
}

export async function getBackupState(): Promise<BackupState> {
  const [lastBackupAt, records] = await Promise.all([getMeta(LAST_BACKUP), countSavedRecords()]);
  return { lastBackupAt, records };
}

export function backupOverdue(state: BackupState, now = Date.now()): boolean {
  if (state.records === 0) return false;
  if (!state.lastBackupAt) return true;
  return now - new Date(state.lastBackupAt).getTime() > BACKUP_REMIND_AFTER_MS;
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Make the file and hand it over. Returns the time recorded as the last backup. */
export async function backUpPhone(): Promise<string> {
  const now = new Date();
  const { tables } = await dumpAllTables();
  const json = JSON.stringify({ app: 'vinetrace', version: 1, exported_at: now.toISOString(), tables }, null, 1);
  const name = `vinetrace-backup_${stamp(now)}.json`;
  if (Platform.OS === 'web') {
    downloadOnWeb(json, name, 'application/json');
  } else {
    const uri = `${FileSystem.cacheDirectory}${name}`;
    await FileSystem.writeAsStringAsync(uri, json);
    await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: name, UTI: 'public.json' });
  }
  const at = now.toISOString();
  await setMeta(LAST_BACKUP, at);
  return at;
}

/**
 * Everything on the phone as an Excel file, one sheet per kind of record,
 * columns as stored. Readable anywhere without this app (no lock-in).
 * Passwords and login state are left out, as in the backup.
 */
export async function exportAllData(): Promise<void> {
  const { tables } = await dumpAllTables();
  const sheets = Object.entries(tables)
    .filter(([name]) => name !== 'form_drafts')
    .map(([name, rows]) => {
      const sh = sheet(name);
      const list = rows as Record<string, unknown>[];
      const cols = list.length ? Object.keys(list[0]) : [];
      cols.forEach((c, i) => {
        put(sh, i, 0, { v: c, s: 'header' });
        sh.widths[i] = Math.min(40, Math.max(10, c.length + 2));
      });
      list.forEach((row, r) =>
        cols.forEach((c, i) => {
          const v = row[c];
          put(sh, i, r + 1, v == null ? null : typeof v === 'number' ? v : String(v));
        })
      );
      sh.freezeRows = 1;
      return sh;
    });
  await shareFile(`VineTrace all data ${stamp(new Date())}.xlsx`, workbook(sheets), XLSX_MIME, XLSX_UTI);
}

/** A backup file the person picked, read and checked; null if they cancelled. */
export async function pickBackup() {
  const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  // A real backup is a few MB; anything far bigger is not one (security list 31).
  if (asset.size && asset.size > 50 * 1024 * 1024) return { ok: false as const, reason: 'tooBig' as const, name: asset.name };
  const text = Platform.OS === 'web' ? await (await fetch(asset.uri)).text() : await FileSystem.readAsStringAsync(asset.uri);
  const parsed = parseBackup(text);
  if (!parsed.ok) return { ok: false as const, reason: parsed.reason, name: asset.name };
  return { ok: true as const, name: asset.name, exportedAt: parsed.exportedAt, counts: backupCounts(parsed.tables), tables: parsed.tables };
}

/** Adds what this phone is missing from the backup. */
export async function restoreBackup(tables: Record<string, Record<string, unknown>[]>) {
  const plan = planRestore(tables, await getTableColumns());
  return { ...(await restoreRows(plan.tables)), leftOut: plan.leftOut };
}
