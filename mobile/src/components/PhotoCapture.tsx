// The camera with a grid, then the photo with a line or two written on it
// (place, time, farm), saved small: 1280x720, 75% JPEG. Used for the plot
// photo and the photo of the lab seals.

import React, { useRef, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { captureRef } from 'react-native-view-shot';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { RADIUS, SPACING } from '../theme/tokens';

interface Props {
  /** Written on the photo, line by line. */
  stamp: string;
  onPhoto: (uri: string) => void;
  /** Under the camera. */
  hint: string;
  skipLabel: string;
  onSkip: () => void;
}

const TARGET_WIDTH = 1280;
const TARGET_HEIGHT = 720;
const JPEG_QUALITY = 0.75;

/**
 * Web: draw the photo and the GPS/time stamp on a canvas ourselves.
 * (react-native-view-shot needs the html2canvas-pro package on web, which
 * this app does not ship.) Same size and quality as the phone version.
 */
function stampOnWeb(photoUri: string, watermark: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new (window as unknown as { Image: typeof HTMLImageElement }).Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = TARGET_WIDTH;
      canvas.height = TARGET_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('no canvas'));
      // Fill the frame like resizeMode="cover".
      const scale = Math.max(TARGET_WIDTH / img.width, TARGET_HEIGHT / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);
      ctx.drawImage(img, (TARGET_WIDTH - w) / 2, (TARGET_HEIGHT - h) / 2, w, h);
      const lines = watermark.split('\n');
      const size = 28;
      const pad = 16;
      const barHeight = lines.length * size * 1.3 + pad * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, TARGET_HEIGHT - barHeight, TARGET_WIDTH, barHeight);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `600 ${size}px sans-serif`;
      ctx.textBaseline = 'top';
      lines.forEach((line, i) => ctx.fillText(line, pad, TARGET_HEIGHT - barHeight + pad + i * size * 1.3));
      resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
    };
    img.onerror = () => reject(new Error('photo did not load'));
    img.src = photoUri;
  });
}

export function PhotoCapture({ stamp, onPhoto, hint, skipLabel, onSkip }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [permission, requestPermission] = useCameraPermissions();
  const [rawPhotoUri, setRawPhotoUri] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  // RN 0.88 types View as a function component; the ref is its element.
  const compositeRef = useRef<React.ComponentRef<typeof View>>(null);

  const takePicture = async () => {
    if (!cameraRef.current) return;
    const photo = await cameraRef.current.takePictureAsync({ quality: 0.9 });
    if (photo) setRawPhotoUri(photo.uri);
  };

  const confirmPhoto = async () => {
    if (!rawPhotoUri) return;
    setProcessing(true);
    let uri: string;
    try {
      uri =
        Platform.OS === 'web'
          ? await stampOnWeb(rawPhotoUri, stamp)
          : await captureRef(compositeRef, { format: 'jpg', quality: JPEG_QUALITY, width: TARGET_WIDTH, height: TARGET_HEIGHT, result: 'tmpfile' });
    } catch (e) {
      // Never leave the person stuck here: keep the photo without the writing on it.
      console.warn('Photo stamp failed, keeping the plain photo', e);
      uri = rawPhotoUri;
    }
    setRawPhotoUri(null);
    setProcessing(false);
    onPhoto(uri);
  };

  if (!permission) return null;

  if (!permission.granted) {
    return (
      <>
        <Text style={{ color: colors.text, marginBottom: SPACING.md }}>{t('media.permission')}</Text>
        <PrimaryButton label={t('media.grant')} onPress={requestPermission} />
        <PrimaryButton label={skipLabel} onPress={onSkip} variant="outline" style={styles.skipBtn} />
      </>
    );
  }

  if (rawPhotoUri) {
    // Compositing preview: raw photo + burned-in GPS/timestamp watermark,
    // rasterized via view-shot at the 1280x720 target above.
    return (
      <>
        <View ref={compositeRef} collapsable={false} style={styles.compositeWrap}>
          <Image source={{ uri: rawPhotoUri }} style={styles.compositeImage} resizeMode="cover" />
          <View style={styles.watermarkBox}>
            <Text style={styles.watermarkText}>{stamp}</Text>
          </View>
        </View>
        <View style={styles.row}>
          <PrimaryButton label={t('media.retake')} onPress={() => setRawPhotoUri(null)} variant="outline" style={styles.flexBtn} />
          <PrimaryButton
            label={processing ? t('media.processing') : t('media.use')}
            onPress={confirmPhoto}
            loading={processing}
            style={styles.flexBtn}
          />
        </View>
      </>
    );
  }

  return (
    <>
      <View style={styles.cameraWrap}>
        <CameraView ref={cameraRef} style={styles.camera} ratio={Platform.OS === 'android' ? '16:9' : undefined}>
          <View style={styles.gridOverlay} pointerEvents="none">
            <View style={[styles.gridLineV, { left: '33.33%' }]} />
            <View style={[styles.gridLineV, { left: '66.66%' }]} />
            <View style={[styles.gridLineH, { top: '33.33%' }]} />
            <View style={[styles.gridLineH, { top: '66.66%' }]} />
          </View>
        </CameraView>
      </View>
      <Text style={{ color: colors.textMuted, marginVertical: SPACING.sm }}>{hint}</Text>
      <PrimaryButton label={t('media.capture')} onPress={takePicture} />
      <PrimaryButton label={skipLabel} onPress={onSkip} variant="outline" style={styles.skipBtn} />
    </>
  );
}

const styles = StyleSheet.create({
  cameraWrap: {
    width: '100%',
    aspectRatio: TARGET_WIDTH / TARGET_HEIGHT,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  camera: { flex: 1 },
  gridOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  gridLineV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.6)' },
  gridLineH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.6)' },
  compositeWrap: {
    width: '100%',
    aspectRatio: TARGET_WIDTH / TARGET_HEIGHT,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    backgroundColor: '#000',
    marginBottom: SPACING.md,
  },
  compositeImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  watermarkBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  watermarkText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', gap: SPACING.sm },
  flexBtn: { flex: 1 },
  skipBtn: { marginTop: SPACING.sm },
});
