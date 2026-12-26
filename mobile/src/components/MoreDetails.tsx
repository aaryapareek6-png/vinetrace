// Boxes that are usually right already (filled from a record) fold into one
// line that shows their values; "Change" opens them. Keeps rushed forms
// short without hiding what will be saved.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { FieldLabel } from './FieldLabel';
import { MIN_TAP_TARGET, RADIUS, SPACING, TYPE } from '../theme/tokens';

interface Props {
  label: string;
  /** What the folded boxes hold now, e.g. "GGN 4056789012345, MH MH-14-06-002-001". */
  summary: string;
  /** Start open (e.g. a value is missing). */
  initiallyOpen?: boolean;
  children: React.ReactNode;
}

export function MoreDetails({ label, summary, initiallyOpen, children }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(!!initiallyOpen);

  if (open) return <>{children}</>;

  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} />
      <View style={[styles.box, { borderColor: colors.border, backgroundColor: colors.background }]}>
        <Text style={[TYPE.body, styles.summary, { color: colors.text }]}>{summary}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('common.change')}: ${label}`} onPress={() => setOpen(true)} hitSlop={8}>
          <Text style={[TYPE.bodyStrong, { color: colors.primary }]}>{t('common.change')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  box: {
    minHeight: MIN_TAP_TARGET,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  summary: { flex: 1 },
});
