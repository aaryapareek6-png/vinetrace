// Documents (Admin only, the owner Dec 2026): every record the app can print, in
// one place. One lot, one farmer, one container (packing list, claim pack),
// grapes in stock, and the season reports. Each as a PDF or an Excel file.

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { SelectField } from '../../components/SelectField';
import { ChipSelector } from '../../components/ChipSelector';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { PackingListButtons } from '../../components/PackingListButtons';
import { ClaimPackButtons } from '../../components/ClaimPackButtons';
import { firstPick, VisitLogScreen } from '../visits/VisitLogScreen';
import { ReportsScreen } from '../packhouse/ReportsScreen';
import { SPACING, TYPE } from '../../theme/tokens';
import { getAllFarmers, getContainers, getRecentLots } from '../../lib/db';
import { exportFarmerDoc, exportLotDoc, exportMaterialsDoc, exportStockDoc, type DocKind } from '../../lib/documentsExport';
import { formatStoredDate, formatTimestampDate, lotCode } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import type { ContainerRow, FarmerRecord, LotRow } from '../../lib/types';

type StockSpan = '14' | '60' | 'all';
type MatSpan = '30' | '90' | 'all';

export function DocumentsScreen({ onBack }: { onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [showReports, setShowReports] = useState(false);
  const [showVisits, setShowVisits] = useState(false);
  const [visitPick, setVisitPick] = useState(firstPick);
  const [lots, setLots] = useState<LotRow[]>([]);
  const [farmers, setFarmers] = useState<FarmerRecord[]>([]);
  const [containers, setContainers] = useState<ContainerRow[]>([]);
  const [lotId, setLotId] = useState('');
  const [farmerId, setFarmerId] = useState('');
  const [dispatchId, setDispatchId] = useState('');
  const [span, setSpan] = useState<StockSpan>('14');
  const [matSpan, setMatSpan] = useState<MatSpan>('30');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getRecentLots(1000).then(setLots);
    getAllFarmers().then(setFarmers);
    getContainers(null).then(setContainers);
  }, []);

  const lotOptions = useMemo(
    () => lots.map((l) => ({ key: l.inward_lot_id, label: [lotCode(l), l.farmer_full_name, formatTimestampDate(l.received_timestamp)].filter(Boolean).join(', ') })),
    [lots]
  );
  const farmerOptions = useMemo(
    () => farmers.map((f) => ({ key: f.farmer_id, label: [f.full_name, f.village].filter(Boolean).join(', ') })),
    [farmers]
  );
  const containerOptions = useMemo(
    () => containers.map((c) => ({ key: c.dispatch_id, label: [c.container_number, formatStoredDate(c.loading_date), c.destination_market].filter(Boolean).join(', ') })),
    [containers]
  );
  const container = containers.find((c) => c.dispatch_id === dispatchId);

  const run = async (key: string, job: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      if (!(await job())) setError(t('docs.nothing'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const stock = (kind: DocKind) => {
    const days = span === 'all' ? null : Number(span);
    const since = days === null ? null : new Date(Date.now() - days * 86400000).toISOString();
    const label = days === null ? t('docs.stockAll') : t('docs.stockDays', { n: days });
    return run(`stock-${kind}`, () => exportStockDoc(since, label, kind));
  };

  const materials = (kind: DocKind) => {
    const days = matSpan === 'all' ? null : Number(matSpan);
    const since = days === null ? null : new Date(Date.now() - days * 86400000).toISOString();
    const label = days === null ? t('docs.stockAll') : t('docs.stockDays', { n: days });
    return run(`mat-${kind}`, () => exportMaterialsDoc(since, label, kind));
  };

  if (showVisits) return <VisitLogScreen pick={visitPick} onPick={setVisitPick} onBack={() => setShowVisits(false)} />;
  if (showReports) return <ReportsScreen onDone={() => setShowReports(false)} />;

  const buttons = (key: string, disabled: boolean, job: (kind: DocKind) => Promise<boolean>) => (
    <View style={styles.row}>
      {(['pdf', 'xlsx'] as const).map((kind) => (
        <PrimaryButton
          key={kind}
          label={kind === 'pdf' ? t('packingList.pdf') : t('packingList.excel')}
          onPress={() => run(`${key}-${kind}`, () => job(kind))}
          loading={busy === `${key}-${kind}`}
          disabled={disabled || busy !== null}
          variant="outline"
          style={styles.button}
        />
      ))}
    </View>
  );

  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[TYPE.heading, styles.heading, { color: colors.text }]}>
      {text}
    </Text>
  );
  const hint = (text: string) => <Text style={[TYPE.small, styles.hint, { color: colors.textMuted }]}>{text}</Text>;

  return (
    <>
      <Page>
        <PageTitle title={t('docs.title')} description={t('docs.description')} />
        <FieldError error={error ?? undefined} />

        {heading(t('docs.lot'))}
        {hint(t('docs.lotHint'))}
        <SelectField label={t('pallet.lot')} placeholder={t('pallet.chooseLot')} options={lotOptions} value={lotId} onChange={setLotId} />
        {buttons('lot', !lotId, (kind) => exportLotDoc(lotId, kind))}

        {heading(t('docs.farmer'))}
        {hint(t('docs.farmerHint'))}
        <SelectField label={t('docs.farmerPick')} placeholder={t('docs.choose')} options={farmerOptions} value={farmerId} onChange={setFarmerId} />
        {buttons('farmer', !farmerId, (kind) => exportFarmerDoc(farmerId, kind))}

        {heading(t('docs.container'))}
        <SelectField label={t('docs.containerPick')} placeholder={t('docs.choose')} options={containerOptions} value={dispatchId} onChange={setDispatchId} />
        {container && (
          <>
            <PackingListButtons dispatchId={container.dispatch_id} palletCount={container.pallet_count} />
            <ClaimPackButtons dispatchId={container.dispatch_id} palletCount={container.pallet_count} />
          </>
        )}

        {heading(t('docs.stock'))}
        {hint(t('docs.stockHint'))}
        <ChipSelector
          label={t('docs.stockSpan')}
          options={[
            { key: '14', label: t('docs.stockDays', { n: 14 }) },
            { key: '60', label: t('docs.stockDays', { n: 60 }) },
            { key: 'all', label: t('docs.stockAll') },
          ]}
          selected={[span]}
          onChange={(k) => k[0] && setSpan(k[0] as StockSpan)}
          oneRow
        />
        <View style={styles.row}>
          {(['pdf', 'xlsx'] as const).map((kind) => (
            <PrimaryButton
              key={kind}
              label={kind === 'pdf' ? t('packingList.pdf') : t('packingList.excel')}
              onPress={() => stock(kind)}
              loading={busy === `stock-${kind}`}
              disabled={busy !== null}
              variant="outline"
              style={styles.button}
            />
          ))}
        </View>

        {heading(t('docs.materials'))}
        {hint(t('docs.materialsHint'))}
        <ChipSelector
          label={t('docs.materialsSpan')}
          options={[
            { key: '30', label: t('docs.stockDays', { n: 30 }) },
            { key: '90', label: t('docs.stockDays', { n: 90 }) },
            { key: 'all', label: t('docs.stockAll') },
          ]}
          selected={[matSpan]}
          onChange={(k) => k[0] && setMatSpan(k[0] as MatSpan)}
          oneRow
        />
        <View style={styles.row}>
          {(['pdf', 'xlsx'] as const).map((kind) => (
            <PrimaryButton
              key={kind}
              label={kind === 'pdf' ? t('packingList.pdf') : t('packingList.excel')}
              onPress={() => materials(kind)}
              loading={busy === `mat-${kind}`}
              disabled={busy !== null}
              variant="outline"
              style={styles.button}
            />
          ))}
        </View>

        {heading(t('visitLog.title'))}
        {hint(t('visitLog.description'))}
        <PrimaryButton label={t('visitLog.open')} onPress={() => setShowVisits(true)} variant="outline" />

        {heading(t('docs.season'))}
        {hint(t('docs.seasonHint'))}
        <PrimaryButton label={t('docs.openReports')} onPress={() => setShowReports(true)} variant="outline" />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  button: { flex: 1 },
  hint: { marginBottom: SPACING.sm },
  heading: { marginTop: SPACING.lg, marginBottom: SPACING.xs },
});
