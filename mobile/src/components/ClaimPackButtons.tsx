// "Claim pack" section on a container page: the shipper's evidence for a
// quality claim, as a PDF or an Excel file. See lib/claimPack.ts.

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { FieldError } from './FieldLabel';
import { ListSectionHeading } from './ListRow';
import { TextInputField } from './TextInputField';
import { SPACING, TYPE } from '../theme/tokens';
import { exportClaim } from '../lib/claimExport';
import { errorMessage } from '../lib/errors';

export function ClaimPackButtons({ dispatchId, palletCount }: { dispatchId: string; palletCount: number }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'pdf' | 'xlsx') => {
    setBusy(kind);
    setError(null);
    try {
      if (!(await exportClaim(dispatchId, note, kind))) throw new Error(t('trace.missing'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <ListSectionHeading title={t('claim.title')} />
      <View style={styles.wrap}>
        <Text style={[TYPE.small, styles.hint, { color: colors.textMuted }]}>{t('claim.hint')}</Text>
        <TextInputField label={t('claim.note')} value={note} onChangeText={setNote} multiline maxLength={2000} />
        <View style={styles.row}>
          <PrimaryButton label={t('packingList.excel')} onPress={() => run('xlsx')} loading={busy === 'xlsx'}
            disabled={palletCount === 0 || busy !== null} variant="outline" style={styles.button} />
          <PrimaryButton label={t('packingList.pdf')} onPress={() => run('pdf')} loading={busy === 'pdf'}
            disabled={palletCount === 0 || busy !== null} variant="outline" style={styles.button} />
        </View>
        {error ? <FieldError error={error} /> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
  hint: { marginBottom: SPACING.sm },
  row: { flexDirection: 'row', gap: SPACING.sm },
  button: { flex: 1 },
});
