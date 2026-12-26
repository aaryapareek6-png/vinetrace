// Send a text: the share sheet (WhatsApp, SMS) where there is one; on a
// laptop it is copied, to paste into WhatsApp.

import { Platform, Share } from 'react-native';

export async function shareText(message: string): Promise<'shared' | 'copied'> {
  if (Platform.OS !== 'web') {
    await Share.share({ message });
    return 'shared';
  }
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text: message });
      return 'shared';
    } catch (e) {
      // Closed without sending. Anything else: copy instead.
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  await navigator.clipboard.writeText(message);
  return 'copied';
}
