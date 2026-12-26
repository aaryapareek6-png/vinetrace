// The lab's report PDF: picked on this phone, sent to the server with the
// result (sync.ts), and opened from any phone through a short-lived link.

import { Linking, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { supabase } from './supabase';
import { newSurveyId } from './id';
import type { FieldSurveyRecord } from './types';

export const MAX_REPORT_MB = 10;

export type PickedReport = { uri: string; name: string };

/** Null: nothing picked. 'tooBig': over MAX_REPORT_MB. */
export async function pickReport(): Promise<PickedReport | 'tooBig' | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  if (r.canceled) return null;
  const a = r.assets[0];
  if ((a.size ?? 0) > MAX_REPORT_MB * 1024 * 1024) return 'tooBig';
  if (Platform.OS === 'web') {
    // On the web the picker already hands over a data: address, which survives a reload.
    if (!a.base64) throw new Error('The file could not be read.');
    return { uri: a.base64, name: a.name };
  }
  // Out of the cache, which the phone may empty before the report is sent.
  const uri = `${FileSystem.documentDirectory}lab-report-${newSurveyId()}.pdf`;
  await FileSystem.copyAsync({ from: a.uri, to: uri });
  return { uri, name: a.name };
}

export const hasReport = (s: Pick<FieldSurveyRecord, 'pcra_pdf_local_uri' | 'pcra_pdf_url'>) => !!(s.pcra_pdf_local_uri || s.pcra_pdf_url);

/** Opens the copy on this phone, or the one on the server (needs a connection). */
export async function openReport(s: Pick<FieldSurveyRecord, 'pcra_pdf_local_uri' | 'pcra_pdf_url'>): Promise<void> {
  const local = s.pcra_pdf_local_uri;
  if (Platform.OS === 'web') {
    // Opened first: a browser refuses a new tab once it has had to wait.
    const tab = window.open('', '_blank');
    try {
      const url = local ? URL.createObjectURL(dataToBlob(local)) : await signedLink(s.pcra_pdf_url as string);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      throw e;
    }
    return;
  }
  if (local) await Sharing.shareAsync(local, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  else await Linking.openURL(await signedLink(s.pcra_pdf_url as string));
}

function dataToBlob(address: string): Blob {
  const bin = atob(address.slice(address.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'application/pdf' });
}

/** `stored` is 'bucket/path', as sync.ts keeps it. Works for five minutes. */
export async function signedLink(stored: string): Promise<string> {
  const cut = stored.indexOf('/');
  const { data, error } = await supabase.storage.from(stored.slice(0, cut)).createSignedUrl(stored.slice(cut + 1), 300);
  if (error) throw error;
  return data.signedUrl;
}
