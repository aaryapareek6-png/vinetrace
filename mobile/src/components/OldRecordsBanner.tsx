// A strip at the top of every screen while old paper records are being typed
// in, so nobody mistakes the chosen day for today. It changes the day or stops.
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { SPACING, TYPE } from '../theme/tokens';
import { PrimaryButton } from './PrimaryButton';
import { FormSheet } from './FormSheet';
import { DateField } from './DateField';
import { formatDisplayDate } from '../lib/format';
import { startOldRecords, stopOldRecords, useOldRecords } from '../lib/useOldRecords';

const pad = (n: number) => String(n).padStart(2, '0');
export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function OldRecordsBanner() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const day = useOldRecords();
  const [picking, setPicking] = useState<Date | null>(null);
  if (!day) return null;
  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.statusPending }]}>
      <Text style={[TYPE.bodyStrong, { color: colors.statusPendingText }]}>
        {t('oldRecords.banner', { date: formatDisplayDate(fromDay(day)) })}
      </Text>
      <View style={styles.row}>
        <PrimaryButton label={t('oldRecords.changeDay')} onPress={() => setPicking(fromDay(day))} variant="text" />
        <PrimaryButton label={t('oldRecords.stop')} onPress={stopOldRecords} variant="text" />
      </View>
      <FormSheet
        visible={!!picking}
        title={t('oldRecords.changeDay')}
        saveLabel={t('oldRecords.useDay')}
        onSave={async () => {
          if (picking) await startOldRecords(toDay(picking));
          setPicking(null);
        }}
        onCancel={() => setPicking(null)}
      >
        <DateField label={t('oldRecords.day')} value={picking ?? new Date()} onChange={setPicking} />
      </FormSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderLeftWidth: 4, borderBottomWidth: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.sm },
  row: { flexDirection: 'row', gap: SPACING.md },
});
