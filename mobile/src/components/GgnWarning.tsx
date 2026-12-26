// "This farmer has no GGN" for a bought farm meant for Europe, on its Farms
// card. Only a warning: nothing is blocked.

import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { TYPE } from '../theme/tokens';

interface Props {
  /** The farmer's GGN on record. */
  ggn: string | null | undefined;
  /** 'SAMPLING_EU' when the grapes are meant for Europe. */
  samplingStatus: string | null | undefined;
}

export function needsGgnWarning(ggn: string | null | undefined, samplingStatus: string | null | undefined): boolean {
  return samplingStatus === 'SAMPLING_EU' && !(ggn ?? '').trim();
}

export function GgnWarning({ ggn, samplingStatus }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  if (!needsGgnWarning(ggn, samplingStatus)) return null;
  return <Text style={[TYPE.small, styles.compact, { color: colors.statusPendingText }]}>{t('ggn.missingShort')}</Text>;
}

const styles = StyleSheet.create({
  compact: { marginTop: 2 },
});
