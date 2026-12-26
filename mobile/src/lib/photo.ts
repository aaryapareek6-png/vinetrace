// Photos: kept on this phone until they are sent, then opened from the server
// through a short-lived link. Sending one to WhatsApp uses the share sheet;
// a laptop without one downloads it.

import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { newSurveyId } from './id';
import { signedLink } from './reportFile';
import { safeFileName } from './share';

export interface PhotoPlace {
  /** On this phone; wins over the server's copy. */
  local: string | null;
  /** 'bucket/path' on the server. */
  url: string | null;
}

/** Out of the cache, which the phone may empty before the photo is sent. */
export async function keepPhoto(uri: string): Promise<string> {
  if (Platform.OS === 'web') return uri;
  const kept = `${FileSystem.documentDirectory}photo-${newSurveyId()}.jpg`;
  await FileSystem.copyAsync({ from: uri, to: kept });
  return kept;
}

/** Something an Image can show. The server's copy needs a connection. */
export async function photoUri(p: PhotoPlace): Promise<string> {
  return p.local ?? (await signedLink(p.url as string));
}

export async function sharePhoto(p: PhotoPlace, title: string): Promise<void> {
  const name = `${safeFileName(title)}.jpg`;
  const uri = await photoUri(p);
  if (Platform.OS !== 'web') {
    const named = `${FileSystem.cacheDirectory}${encodeURIComponent(name)}`;
    if (uri.startsWith('http')) {
      const got = await FileSystem.downloadAsync(uri, named);
      if (got.status !== 200) throw new Error('The photo could not be fetched.');
    } else await FileSystem.copyAsync({ from: uri, to: named });
    await Sharing.shareAsync(named, { mimeType: 'image/jpeg', dialogTitle: title, UTI: 'public.jpeg' });
    return;
  }
  const blob = await (await fetch(uri)).blob();
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      // Closed without sending. Anything else: download instead.
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
