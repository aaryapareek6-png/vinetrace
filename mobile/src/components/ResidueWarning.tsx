// Lab report (spray residue) note, shown wherever a farm's grapes are
// harvested or packed. Only a failed report, or one still awaited for a farm
// meant for Europe, is a warning. "Passed for other countries" and "no lab
// sample, not for Europe" are finished answers for non-EU fruit, so they are
// a quiet note: nothing more needs doing for them. It never blocks.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';

import { okForEurope, residueNeedsAction, residueNote } from '../lib/residue';
export { okForEurope, residueNeedsAction, residueNote };
export type { ResidueLevel } from '../lib/residue';

interface Props {
  status: string | null | undefined;
  samplingStatus?: string | null;
  /** Smaller, inline version (inside a list row or under a picked lot). */
  compact?: boolean;
}

export function ResidueWarning({ status, samplingStatus, compact }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const note = residueNote(status, samplingStatus);
  if (!note) return null;
  const color =
    note.level === 'danger' ? colors.statusRejected : note.level === 'warn' ? colors.statusPendingText : colors.textMuted;

  if (compact) {
    return <Text style={[TYPE.small, styles.compact, { color }]}>{t(note.key)}</Text>;
  }
  return (
    <View
      accessibilityRole={note.level === 'info' ? undefined : 'alert'}
      style={[styles.box, { borderColor: note.level === 'info' ? colors.border : color }]}
    >
      <Text style={[TYPE.bodyStrong, { color: note.level === 'info' ? colors.text : color }]}>{t('residue.title')}</Text>
      <Text style={[TYPE.body, styles.text, { color: colors.text }]}>{t(note.key)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.lg },
  text: { marginTop: SPACING.xs },
  compact: { marginTop: 2 },
});
