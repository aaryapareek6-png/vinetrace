// Section 15A #2: "No screen should show more than one focused input group
// at once ... Show progress (e.g. 'Step 4 of 9')."
//
// Plain text "Step 2 of 5" in muted small type, the step's title, and a
// thin bar split into one segment per step.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { SPACING, TYPE } from '../theme/tokens';

interface Props {
  current: number;
  total: number;
  title: string;
}

export function StepProgress({ current, total, title }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();

  return (
    <View
      style={styles.wrap}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: total, now: current }}
    >
      <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('nav.step', { current, total })}</Text>
      <Text accessibilityRole="header" style={[TYPE.title, styles.title, { color: colors.text }]}>
        {title}
      </Text>
      <View style={styles.track}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={[styles.segment, { backgroundColor: i < current ? colors.fill : colors.border }]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  title: { marginTop: 2, marginBottom: SPACING.md },
  track: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 4, borderRadius: 2 },
});
