// Is the spray schedule followed for Europe (asked first: the owner, 23 Dec 2026), then where the grapes go.
// Used by the survey, a later visit and "Plot name and market". Doubts about
// Europe are only a warning (the owner's rule: EU if spray schedule and quality are good).

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { SPACING, TYPE } from '../theme/tokens';
import { ChipSelector } from './ChipSelector';
import { SAMPLING_STATUS_OPTIONS, SPRAY_OPTIONS } from '../data/options';
import { euDoubts, type SpraySchedule } from '../lib/farm';
import type { SamplingStatus } from '../lib/types';

export interface Market {
  samplingStatus: SamplingStatus | '';
  spray: SpraySchedule | '';
}

interface Props {
  value: Market;
  onChange: (v: Market) => void;
  /** The problems seen on the grapes, 'SUNBURN,…'. */
  defects: string;
  hint?: string;
}

export function MarketField({ value, onChange, defects, hint }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const doubts = euDoubts(value.samplingStatus, value.spray, defects);
  return (
    <>
      <ChipSelector
        label={t('market.spray')}
        options={SPRAY_OPTIONS.filter((o) => o.key !== 'NOT_SEEN').map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={value.spray ? [value.spray] : []}
        onChange={(k) => onChange({ ...value, spray: (k[0] as SpraySchedule) ?? '' })}
        oneRow
      />
      <ChipSelector
        label={t('grower.samplingStatus')}
        hint={hint}
        options={SAMPLING_STATUS_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={value.samplingStatus ? [value.samplingStatus] : []}
        onChange={(k) => onChange({ ...value, samplingStatus: (k[0] as SamplingStatus) ?? '' })}
      />
      {doubts.length > 0 && (
        <View accessibilityRole="alert" style={styles.warn}>
          {doubts.map((d) => (
            <Text key={d} style={[TYPE.body, { color: colors.statusPendingText }]}>
              {t(`market.doubt.${d}`)}
            </Text>
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  warn: { gap: SPACING.xs, marginTop: -SPACING.sm, marginBottom: SPACING.lg },
});
