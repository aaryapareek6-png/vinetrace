// The one way back for workers, who have no tabs: a bar under the header with
// the name of the page it returns to ("My work", or the job).

import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { MIN_TAP_TARGET, SPACING, TYPE } from '../theme/tokens';

export function WorkBar({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('nav.back')}, ${label}`}
      onPress={onPress}
      style={({ pressed }) => [styles.bar, { backgroundColor: pressed ? colors.pressed : colors.surface, borderBottomColor: colors.border }]}
    >
      <MaterialCommunityIcons name="chevron-left" size={26} color={colors.primary} />
      <Text style={[TYPE.bodyStrong, { color: colors.primary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TAP_TARGET, paddingHorizontal: SPACING.sm, borderBottomWidth: 1 },
});
