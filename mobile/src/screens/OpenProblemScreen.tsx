import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { PrimaryButton } from '../components/PrimaryButton';
import { useI18n } from '../i18n/I18nContext';
import { takeOver, tryAgain, type OpenProblem } from '../lib/webOpen';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPE } from '../theme/tokens';

/** Shown instead of an empty page when the saved records do not open. */
export function OpenProblemScreen({ problem }: { problem: OpenProblem }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const web = Platform.OS === 'web';
  return (
    <View style={styles.box}>
      <Text style={[TYPE.title, { color: colors.text }]}>{t(`open.${problem.kind}`)}</Text>
      <Text style={[TYPE.body, { color: colors.text }]}>{t(problem.kind === 'failed' && !web ? 'open.failedPhone' : `open.${problem.kind}Help`)}</Text>
      {problem.kind === 'failed' && <Text selectable style={[TYPE.body, { color: colors.textMuted }]}>{problem.detail}</Text>}
      {problem.kind === 'busy' && <PrimaryButton label={t('open.here')} onPress={takeOver} />}
      {web && <PrimaryButton label={t('open.again')} variant={problem.kind === 'busy' ? 'outline' : 'primary'} onPress={tryAgain} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, justifyContent: 'center', padding: SPACING.lg, gap: SPACING.md, width: '100%', maxWidth: 520, alignSelf: 'center' },
});
