// Read-only "label ........ value" line for summaries (survey review step,
// record detail). Hairline between lines.
//
// `subdued` = the value is an absence ("Not yet"): regular weight, muted,
// with the label in full text colour so the row is still easy to scan.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TABULAR, TYPE } from '../theme/tokens';

interface Props {
  label: string;
  value: string;
  valueColor?: string;
  subdued?: boolean;
}

export function KeyValueRow({ label, value, valueColor, subdued }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Text style={[TYPE.body, styles.label, { color: subdued ? colors.text : colors.textMuted }]}>{label}</Text>
      <Text
        style={[
          subdued ? TYPE.body : TYPE.bodyStrong,
          TABULAR,
          styles.value,
          { color: subdued ? colors.textMuted : (valueColor ?? colors.text) },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
  },
  label: { flex: 1 },
  value: { flex: 1, textAlign: 'right' },
});
