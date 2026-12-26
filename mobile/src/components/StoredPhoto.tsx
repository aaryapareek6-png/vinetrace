// A saved photo. The one on this phone shows at once; the server's copy is
// fetched only when asked for, to spare village internet.

import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { FieldError } from './FieldLabel';
import { RADIUS, SPACING } from '../theme/tokens';
import { photoUri, type PhotoPlace } from '../lib/photo';

export function StoredPhoto({ photo, showLabel }: { photo: PhotoPlace; showLabel: string }) {
  const { t } = useI18n();
  const [uri, setUri] = useState(photo.local);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUri(photo.local);
    setFailed(false);
  }, [photo.local, photo.url]);
  if (!photo.local && !photo.url) return null;
  const show = async () => {
    setBusy(true);
    setFailed(false);
    try {
      setUri(await photoUri({ local: null, url: photo.url }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  // The phone may have cleared its copy: then the server's, if it is there.
  const lost = () => {
    setUri(null);
    setFailed(true);
  };
  return (
    <View style={styles.wrap}>
      {uri ? (
        <Image source={{ uri }} onError={lost} style={styles.photo} resizeMode="cover" accessibilityLabel={showLabel} />
      ) : (
        <>
          {!!photo.url && <PrimaryButton label={showLabel} onPress={show} loading={busy} variant="outline" />}
          <FieldError error={failed ? t('photo.failed') : undefined} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginVertical: SPACING.sm },
  photo: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.md, backgroundColor: '#000' },
});
