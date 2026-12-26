// "Who is this stage for" band at the top of every downstream stage screen
// (Pre-Sampling, Sampling & Purchase, Pre-Harvest) and the record detail
// page — carries forward Farmer Name/Mobile/Village/Acreage/Variety from the
// original Field Survey so the field team doesn't have to look it up again.
//
// A flat band with a bottom rule, not a card: name and MH code, then a
// two-column grid of label/value pairs.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { CONTENT_MAX_WIDTH, SPACING, TABULAR, TYPE } from '../theme/tokens';
import { farmTitle } from '../lib/farm';
import { FieldSurveyWithFarmer } from '../lib/types';

interface Props {
  survey: FieldSurveyWithFarmer;
}

export function FarmerContextCard({ survey }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();

  const facts: Array<[string, string]> = [
    [t('grower.mobile'), survey.farmer_phone_number],
    [t('grower.village'), survey.farmer_village],
    [t('grower.acreage'), String(survey.farmer_total_acreage)],
    [t('grower.variety'), survey.farmer_grape_variety],
  ];

  return (
    <View style={[styles.band, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
      <View style={styles.inner}>
        <Text style={[TYPE.heading, { color: colors.text }]}>{farmTitle(survey)}</Text>
        {survey.farmer_mh_code ? <Text style={[TYPE.small, TABULAR, { color: colors.textMuted }]}>{survey.farmer_mh_code}</Text> : null}
        <View style={styles.grid}>
          {facts.map(([label, value]) => (
            <View key={label} style={styles.cell}>
              <Text style={[TYPE.small, { color: colors.textMuted }]}>{label}</Text>
              <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]} numberOfLines={1}>
                {value}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { borderBottomWidth: 1, alignItems: 'center' },
  inner: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, paddingHorizontal: SPACING.md, paddingVertical: SPACING.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: SPACING.sm, rowGap: SPACING.sm },
  cell: { width: '50%', paddingRight: SPACING.sm },
});
