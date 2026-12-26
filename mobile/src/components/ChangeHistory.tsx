// A short list of corrections for records that have no lot page of their
// own (packing orders, day's rejects): "Rate per kg: — to 12", when, why.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { columnLabelKey, RecordEditRow } from '../lib/editing';
import { formatHistoryValue, formatTimestamp } from '../lib/format';
import { SPACING, TYPE } from '../theme/tokens';

export function ChangeHistory({
  edits,
  fieldName,
}: {
  edits: RecordEditRow[];
  /** A better name for a change than its column's label (e.g. "Round 2, kg"), or null. */
  fieldName?: (e: RecordEditRow) => string | null;
}) {
  const { colors } = useTheme();
  const { t } = useI18n();
  if (edits.length === 0) return null;
  const label = (table: string, col: string) => {
    const key = columnLabelKey(table, col);
    return key ? t(key) : col;
  };
  return (
    <View style={styles.wrap}>
      <Text style={[TYPE.label, { color: colors.text }]}>{t('edit.history')}</Text>
      {edits.map((e) => (
        <Text key={e.edit_id} style={[TYPE.small, { color: colors.textMuted }]}>
          {[
            t('edit.change', { field: fieldName?.(e) ?? label(e.table_name, e.column_name), old: formatHistoryValue(e.old_value), new: formatHistoryValue(e.new_value) }),
            formatTimestamp(e.edited_at),
            e.edited_by ? t('edit.by', { name: e.edited_by }) : null,
            e.note ? t('edit.because', { note: e.note }) : null,
          ]
            .filter(Boolean)
            .join(', ')}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: SPACING.sm, gap: 2 },
});
