// Read-only detail view opened from Search — the farmer's own Field Survey
// fields plus a list of which of the 10 downstream pipeline stages are
// done. Deliberately does not drill into every downstream table's full
// data (Screen 8 is speced as "intentionally basic" for v1).

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FarmerContextCard } from '../../components/FarmerContextCard';
import { Page } from '../../components/Page';
import { SurveyFacts } from '../../components/SurveyFacts';
import { StoredPhoto } from '../../components/StoredPhoto';
import { KeyValueRow } from '../../components/KeyValueRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { PCRA_STATUS_OPTIONS } from '../../data/options';
import { SPACING, TYPE } from '../../theme/tokens';
import { formatStoredDate } from '../../lib/format';
import { FieldSurveyWithFarmer } from '../../lib/types';

interface Props {
  survey: FieldSurveyWithFarmer;
  onBack: () => void;
}

function labelFor(options: Array<{ key: string; labelKey: string }>, key: string, t: (k: string) => string): string {
  const found = options.find((o) => o.key === key);
  return found ? t(found.labelKey) : key;
}

const STAGE_FLAGS: Array<{ flag: keyof FieldSurveyWithFarmer; labelKey: string }> = [
  { flag: 'has_pre_sampling', labelKey: 'preSampling.title' },
  { flag: 'has_sampling_purchase', labelKey: 'purchase.title' },
  { flag: 'has_pre_harvest', labelKey: 'preHarvest.title' },
  { flag: 'has_harvest', labelKey: 'harvest.title' },
  { flag: 'has_inward', labelKey: 'weightSlip.title' },
  { flag: 'has_packhouse_qc', labelKey: 'packhouseQc.title' },
  { flag: 'has_pallet', labelKey: 'palletization.title' },
  { flag: 'has_precooling', labelKey: 'coldChain.preCoolingTitle' },
  { flag: 'has_cold_storage', labelKey: 'coldChain.coldStorageTitle' },
  { flag: 'has_dispatch', labelKey: 'dispatch.title' },
];

export function RecordDetailScreen({ survey, onBack }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();

  const reviewColor =
    survey.review_status === 'APPROVED'
      ? colors.statusPassed
      : survey.review_status === 'REJECTED'
        ? colors.statusRejected
        : colors.statusPendingText;

  return (
    <>
      <FarmerContextCard survey={survey} />
      <Page surface>
        <Text accessibilityRole="header" style={[TYPE.heading, styles.sectionTitle, { color: colors.text }]}>
          {t('review.title')}
        </Text>
        {survey.plot_name ? <KeyValueRow label={t('plot.name')} value={survey.plot_name} /> : null}
        <SurveyFacts survey={survey} part="all" />
        <StoredPhoto photo={{ local: survey.photo_local_uri, url: survey.photo_compressed_url }} showLabel={t('photo.plot')} />
        <KeyValueRow label={t('lab.labName')} value={survey.lab_name ?? '—'} />
        <KeyValueRow label={t('lab.status')} value={labelFor(PCRA_STATUS_OPTIONS, survey.pcra_status, t)} />
        <KeyValueRow
          label={t('search.reviewStatus')}
          value={t(`review.status.${survey.review_status}`)}
          valueColor={reviewColor}
        />

        <View style={styles.gap} />

        <Text accessibilityRole="header" style={[TYPE.heading, styles.sectionTitle, { color: colors.text }]}>
          {t('search.stages')}
        </Text>
        {STAGE_FLAGS.map(({ flag, labelKey }) => {
          const done = Boolean(survey[flag]);
          return (
            <KeyValueRow
              key={labelKey}
              label={t(labelKey)}
              value={done ? t('search.done') : t('search.notYet')}
              valueColor={colors.statusPassed}
              subdued={!done}
            />
          );
        })}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { marginBottom: SPACING.xs },
  gap: { height: SPACING.xl },
});
