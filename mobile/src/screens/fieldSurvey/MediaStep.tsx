// Survey step: a photo of the plot, with the place and time written on it.

import React from 'react';
import { Image, StyleSheet, Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { StepProgress } from '../../components/StepProgress';
import { PrimaryButton } from '../../components/PrimaryButton';
import { PhotoCapture } from '../../components/PhotoCapture';
import { formatTimestamp } from '../../lib/format';
import { RADIUS, SPACING, TYPE } from '../../theme/tokens';
import { SurveyDraft } from './types';

interface Props {
  draft: SurveyDraft;
  update: (patch: Partial<SurveyDraft>) => void;
  stepIndex: number;
  totalSteps: number;
  /** Go on without a photo. */
  onSkip: () => void;
}

function formatWatermark(lat: number | null, lng: number | null): string {
  const coords = lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'GPS: not captured';
  const stamp = formatTimestamp(new Date().toISOString());
  return `${coords}\n${stamp}`;
}

export function MediaStep({ draft, update, stepIndex, totalSteps, onSkip }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Page surface>
      <StepProgress current={stepIndex} total={totalSteps} title={t('step.media.title')} />
      {draft.photoUri ? (
        <>
          <Image source={{ uri: draft.photoUri }} style={styles.preview} resizeMode="cover" />
          <Text style={[TYPE.bodyStrong, { color: colors.statusPassed, marginBottom: SPACING.md }]}>{t('media.captured')}</Text>
          <PrimaryButton label={t('media.retake')} onPress={() => update({ photoUri: null })} variant="outline" />
        </>
      ) : (
        <PhotoCapture
          stamp={formatWatermark(draft.gpsLat, draft.gpsLng)}
          onPhoto={(photoUri) => update({ photoUri })}
          hint={t('media.gridHint')}
          skipLabel={t('media.skip')}
          onSkip={onSkip}
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.md, marginBottom: SPACING.md, backgroundColor: '#000' },
});
