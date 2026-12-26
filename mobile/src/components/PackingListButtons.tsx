// "Packing list" section on a container page: download it as a spreadsheet
// (Excel .xlsx) or a PDF. See lib/packingList.ts.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { FieldError } from './FieldLabel';
import { ListSectionHeading } from './ListRow';
import { SPACING, TYPE } from '../theme/tokens';
import { buildPackingList, exportPackingListPdf, exportPackingListXlsx, PackingList } from '../lib/packingList';
import { columnLabelKey } from '../lib/editing';
import { useEditing } from '../lib/EditContext';
import { useAuth } from '../lib/AuthContext';
import { errorMessage } from '../lib/errors';

interface Props {
  dispatchId: string;
  palletCount: number;
}

export function PackingListButtons({ dispatchId, palletCount }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<PackingList | null>(null);
  const { openEdit, version } = useEditing();
  const { can } = useAuth();

  useEffect(() => {
    let alive = true;
    buildPackingList(dispatchId).then((pl) => alive && setList(pl)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [dispatchId, palletCount, version]);

  // What the buyer would see blank. Told, never blocked.
  const ship = list?.missing.shipping ?? [];
  const gaps = [
    ...(ship.length > 4 ? [t('packingList.noShipping', { n: ship.length })] : ship.map((c) => t(columnLabelKey('container_dispatches', c) ?? c))),
    ...(list?.missing.rows ?? []).map((g) => t(`packingList.gap.${g}`)),
  ];

  const run = async (kind: 'csv' | 'pdf') => {
    setBusy(kind);
    setError(null);
    try {
      const pl = await buildPackingList(dispatchId);
      if (!pl) throw new Error(t('trace.missing'));
      await (kind === 'csv' ? exportPackingListXlsx(pl) : exportPackingListPdf(pl));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <ListSectionHeading title={t('packingList.title')} />
      <View style={styles.wrap}>
        <Text style={[TYPE.small, styles.hint, { color: colors.textMuted }]}>
          {palletCount === 0 ? t('packingList.empty') : t('packingList.hint')}
        </Text>
        {list && palletCount > 0 && (
          <Text style={[TYPE.small, styles.hint, { color: colors.text }]}>
            {gaps.length ? t('packingList.missing', { what: gaps.join(', ') }) : t('packingList.complete')}
          </Text>
        )}
        {list && list.uneven.length > 0 && (
          <Text style={[TYPE.small, styles.hint, { color: colors.statusRejected }]}>
            {t('packingList.uneven', { what: list.uneven.join(', ') })}
          </Text>
        )}
        {list && can('containers') && (
          <PrimaryButton
            label={t('shipping.button')}
            onPress={() => openEdit({ kind: 'shipping', id: dispatchId, label: list.container.container_number })}
            variant="outline"
            style={styles.fill}
          />
        )}
        <View style={styles.row}>
          <PrimaryButton
            label={t('packingList.excel')}
            onPress={() => run('csv')}
            loading={busy === 'csv'}
            disabled={palletCount === 0 || busy !== null}
            variant="outline"
            style={styles.button}
          />
          <PrimaryButton
            label={t('packingList.pdf')}
            onPress={() => run('pdf')}
            loading={busy === 'pdf'}
            disabled={palletCount === 0 || busy !== null}
            variant="outline"
            style={styles.button}
          />
        </View>
        {error ? <FieldError error={error} /> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
  hint: { marginBottom: SPACING.sm },
  fill: { marginBottom: SPACING.sm },
  row: { flexDirection: 'row', gap: SPACING.sm },
  button: { flex: 1 },
});
