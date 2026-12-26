// Excel reports: the pallet register with the weekly shipment summary and
// lots. The owner picks the week (or whole season) and the columns; both
// are remembered on this phone as the next default.

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TYPE } from '../../theme/tokens';
import { getFarmerPurchases, getRegisterRows, getSetting, getShippedContainers, setSetting } from '../../lib/db';
import { costWorkbook, CostToday, DEFAULT_MARKETS, DEFAULT_TODAY } from '../../lib/costSheet';
import { parseNumeric } from '../../lib/validation';
import { exportQcComparison } from '../../lib/qcExport';
import { DEFAULT_REGISTER_KEYS, REGISTER_COLUMNS, registerWorkbook, weekLabel, weekOf } from '../../lib/reports';
import { safeFileName, shareFile, XLSX_UTI } from '../../lib/share';
import { XLSX_MIME } from '../../lib/xlsx';
import { formatTimestamp } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { useAuth } from '../../lib/AuthContext';
import { workNow } from '../../lib/clock';

type Period = 'week' | 'season';

export function ReportsScreen({ onDone }: { onDone: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const [period, setPeriod] = useState<Period>('week');
  const [day, setDay] = useState(() => workNow());
  const [columns, setColumns] = useState<string[]>(DEFAULT_REGISTER_KEYS);
  const [company, setCompany] = useState('VineTrace');
  const [lineCount, setLineCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [costBusy, setCostBusy] = useState(false);
  const [qcBusy, setQcBusy] = useState(false);
  const [qcNote, setQcNote] = useState<string | null>(null);
  // Today's numbers for the cost sheet, as text while typed.
  const [grapePrice, setGrapePrice] = useState(String(DEFAULT_TODAY.grapePrice));
  const [usdRate, setUsdRate] = useState(String(DEFAULT_TODAY.usdRate));
  const [eurRate, setEurRate] = useState(String(DEFAULT_TODAY.eurRate));
  const [error, setError] = useState<string | null>(null);
  const week = useMemo(() => weekOf(day), [day]);

  useEffect(() => {
    getSetting<string[]>('register.columns', DEFAULT_REGISTER_KEYS).then(setColumns);
    getSetting<string>('company', 'VineTrace').then(setCompany);
    getSetting<CostToday>('cost.today', DEFAULT_TODAY).then((v) => {
      setGrapePrice(String(v.grapePrice));
      setUsdRate(String(v.usdRate));
      setEurRate(String(v.eurRate));
    });
  }, []);

  const makeQc = async () => {
    if (qcBusy) return;
    setQcBusy(true);
    setError(null);
    setQcNote(null);
    try {
      if (!(await exportQcComparison(null, company))) setQcNote(t('reports.qcNone'));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setQcBusy(false);
    }
  };

  const makeCost = async () => {
    if (costBusy) return;
    setCostBusy(true);
    setError(null);
    try {
      const today: CostToday = {
        grapePrice: parseNumeric(grapePrice) ?? DEFAULT_TODAY.grapePrice,
        usdRate: parseNumeric(usdRate) ?? DEFAULT_TODAY.usdRate,
        eurRate: parseNumeric(eurRate) ?? DEFAULT_TODAY.eurRate,
      };
      await setSetting('cost.today', today);
      const [from, to] = period === 'week' ? [week.from, week.to] : [null, null];
      const label = period === 'week' ? weekLabel(week) : 'Whole season';
      const farmers = await getFarmerPurchases(from, to);
      const sub = `${company.trim() || 'VineTrace'}, ${label}, Made ${formatTimestamp(new Date().toISOString())}`;
      await shareFile(safeFileName(`Cost sheet ${label}.xlsx`), costWorkbook(DEFAULT_MARKETS, today, farmers, sub), XLSX_MIME, XLSX_UTI);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCostBusy(false);
    }
  };

  useEffect(() => {
    let live = true;
    const [from, to] = period === 'week' ? [week.from, week.to] : [null, null];
    getRegisterRows(from, to).then((rows) => live && setLineCount(rows.length));
    return () => {
      live = false;
    };
  }, [period, week]);

  const shiftWeek = (n: number) =>
    setDay((d) => {
      const x = new Date(d);
      x.setDate(x.getDate() + 7 * n);
      return x;
    });

  const make = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // Keep the owner's choices as the next default.
      await setSetting('register.columns', columns);
      await setSetting('company', company.trim() || 'VineTrace');
      const [from, to] = period === 'week' ? [week.from, week.to] : [null, null];
      const rows = await getRegisterRows(from, to);
      const shipped = (await getShippedContainers()).filter(
        (c) => !from || (c.loading_date !== null && c.loading_date >= from! && c.loading_date <= to!)
      );
      const label = period === 'week' ? weekLabel(week) : 'Whole season';
      const bytes = registerWorkbook(rows, shipped, {
        company: company.trim() || 'VineTrace',
        period: label,
        columns,
        made: `Made ${formatTimestamp(new Date().toISOString())}`,
      });
      await shareFile(safeFileName(`Pallet register ${label}.xlsx`), bytes, XLSX_MIME, XLSX_UTI);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Page>
        <PageTitle title={t('reports.title')} description={t('reports.description')} />
        <ChipSelector
          label={t('reports.period')}
          options={[
            { key: 'week', label: t('reports.oneWeek') },
            { key: 'season', label: t('reports.season') },
          ]}
          selected={[period]}
          onChange={(k) => k[0] && setPeriod(k[0] as Period)}
        />
        {period === 'week' && (
          <View style={styles.weekRow}>
            <PrimaryButton label="‹" onPress={() => shiftWeek(-1)} variant="outline" />
            <Text style={[TYPE.body, styles.weekText, { color: colors.text }]}>
              {weekLabel(week)}
              {'\n'}
              <Text style={{ color: colors.textMuted }}>{t('reports.weekDates', { from: week.from, to: week.to })}</Text>
            </Text>
            <PrimaryButton label="›" onPress={() => shiftWeek(1)} variant="outline" />
          </View>
        )}
        <Text style={[TYPE.small, styles.gap, { color: colors.textMuted }]}>
          {lineCount === null ? ' ' : t('reports.lines', { n: lineCount })}
        </Text>
        {can('reports') && (
          <>
        <ChipSelector
          label={t('reports.columns')}
          hint={t('reports.columnsHint')}
          options={REGISTER_COLUMNS.map((c) => ({ key: c.key, label: c.header }))}
          // Keep the sheet's column order whatever order they were ticked in.
          selected={columns}
          onChange={(keys) => setColumns(REGISTER_COLUMNS.map((c) => c.key).filter((k) => keys.includes(k)))}
          multi
        />
        <PrimaryButton label={t('reports.allColumns')} onPress={() => setColumns(DEFAULT_REGISTER_KEYS)} variant="text" style={styles.left} />
          </>
        )}
        <TextInputField label={t('reports.company')} value={company} onChangeText={setCompany} maxLength={64} />

        {can('prices') && (
          <>
        <Text style={[TYPE.heading, styles.section, { color: colors.text }]}>{t('reports.costTitle')}</Text>
        <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('reports.costHint')}</Text>
        <TextInputField label={t('reports.grapePrice')} value={grapePrice} onChangeText={setGrapePrice} keyboardType="decimal-pad" />
        <TextInputField label={t('reports.usdRate')} value={usdRate} onChangeText={setUsdRate} keyboardType="decimal-pad" />
        <TextInputField label={t('reports.eurRate')} value={eurRate} onChangeText={setEurRate} keyboardType="decimal-pad" />
        <PrimaryButton label={t('reports.makeCost')} onPress={makeCost} loading={costBusy} variant="outline" style={styles.gap} />
          </>
        )}

        {can('reports') && (
          <>
        <Text style={[TYPE.heading, styles.section, { color: colors.text }]}>{t('reports.qcTitle')}</Text>
        <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('reports.qcHint')}</Text>
        <PrimaryButton label={t('reports.makeQc')} onPress={makeQc} loading={qcBusy} variant="outline" style={styles.gap} />
        {qcNote ? <Text style={[TYPE.small, { color: colors.textMuted }]}>{qcNote}</Text> : null}
          </>
        )}
        {error ? <Text style={[TYPE.small, styles.gap, { color: colors.statusRejected }]}>{error}</Text> : null}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onDone} variant="outline" style={actionBarButton} />
        {can('reports') && <PrimaryButton label={t('reports.make')} onPress={make} loading={busy} style={actionBarButton} />}
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginTop: SPACING.sm },
  weekText: { flex: 1, textAlign: 'center' },
  gap: { marginTop: SPACING.sm },
  left: { alignSelf: 'flex-start' },
  section: { marginTop: SPACING.xl },
});
