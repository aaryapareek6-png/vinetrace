// Check farmers and slips (22 Dec 2026): every weight slip, or every farmer,
// with GGN, MH code, weights and rate side by side, and an Excel file of the
// same. Tap a row to open it and correct what is wrong (Admins).

import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { FieldError } from '../../components/FieldLabel';
import { KeyValueRow } from '../../components/KeyValueRow';
import { ListGroup, ListRow } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { currentSeason, SeasonField } from '../../components/SeasonField';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { SPACING, TYPE } from '../../theme/tokens';
import { getAllFarmers, getSetting, getSlipCheckRows } from '../../lib/db';
import { byFarmer, checkSlips, farmerStatement, matches, slipCheckWorkbook, type FarmerRow, type Problem, type SlipDbRow } from '../../lib/slipCheck';
import { seasonLabel, seasonOf, seasonRange } from '../../lib/season';
import { localDay } from '../../lib/packing';
import { formatTimestamp } from '../../lib/format';
import { exportSlipPair } from '../../lib/documentsExport';
import { safeFileName, shareFile, XLSX_UTI } from '../../lib/share';
import { XLSX_MIME } from '../../lib/xlsx';
import { errorMessage } from '../../lib/errors';
import type { FarmerRecord } from '../../lib/types';

type Mode = 'slips' | 'farmers';
const n = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const n3 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function SlipCheckScreen({ onBack }: { onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const { openEdit, canEdit, version } = useEditing();
  const rates = can('prices') || can('buying');
  const [mode, setMode] = useState<Mode>('slips');
  const [picked, setSeason] = useState<number | null | undefined>(undefined);
  const [only, setOnly] = useState<'all' | 'check'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [data, setData] = useState<{ rows: SlipDbRow[]; farmers: FarmerRecord[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([getSlipCheckRows(), getAllFarmers()])
      .then(([rows, farmers]) => alive && setData({ rows, farmers }))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [version]);

  // Until one is picked: this season, or the newest one that has slips.
  const newest = data?.rows[0] ? seasonOf(localDay(data.rows[0].received_timestamp)) : currentSeason();
  const season = picked === undefined ? Math.min(newest, currentSeason()) : picked;

  const { slips, farmers } = useMemo(() => {
    if (!data) return { slips: [], farmers: [] };
    const range = season === null ? null : seasonRange(season);
    const all = checkSlips(data.rows, data.farmers, rates).filter((r) => {
      const day = localDay(r.received_timestamp);
      return !range || (day >= range.from && day < range.to);
    });
    return { slips: all, farmers: byFarmer(all, data.farmers) };
  }, [data, season, rates]);

  const shownSlips = slips.filter(
    (r) =>
      (only === 'all' || r.problems.length > 0) &&
      matches(q, r.farmer?.full_name, r.farmer?.village, r.slip_number, r.lot, r.vehicle_number, r.slip_ggn, r.farmer?.ggn_number, r.slip_mh, r.farmer?.mh_code)
  );
  const shownFarmers = farmers.filter(
    (r) =>
      (only === 'all' || r.problems.length > 0 || r.slipProblems > 0) &&
      matches(q, r.farmer.full_name, r.farmer.village, r.farmer.phone_number, r.farmer.ggn_number, r.farmer.mh_code)
  );
  const resetKey = `${mode}|${season}|${only}|${q}`;
  const slipPage = useShowMore(shownSlips, resetKey);
  const farmerPage = useShowMore(shownFarmers, resetKey);

  /** Everyone in the season, or one farmer's own file. */
  const excel = async (one?: FarmerRow) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const label = season === null ? 'All seasons' : `Season ${seasonLabel(season)}`;
      const sub = `${await getSetting<string>('company', 'VineTrace')}, ${label}, Made ${formatTimestamp(new Date().toISOString())}`;
      const mine = one ? slips.filter((s) => s.farmer_id === one.farmer.farmer_id) : slips;
      const who = one ? `Weight slips ${one.farmer.full_name}` : 'Farmers and weight slips';
      await shareFile(safeFileName(`${who} ${label}.xlsx`), one ? farmerStatement(mine, one, sub, rates) : slipCheckWorkbook(mine, farmers, sub, rates), XLSX_MIME, XLSX_UTI);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const paper = (id: string, withRate: boolean) => exportSlipPair(id, withRate, t).catch((e) => setError(errorMessage(e)));
  const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));
  const toCheck = (p: Problem[]) =>
    p.length ? <Text style={[TYPE.small, { color: colors.statusRejected }]}>{p.map((x) => t(`slips.${x}`)).join('. ')}</Text> : null;
  const link = (label: string, onPress: () => void) => <PrimaryButton label={label} onPress={onPress} variant="text" style={styles.link} />;
  const right = (kg: number) => <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{t('slips.kg', { n: n(kg) })}</Text>;

  const bad = slips.filter((r) => r.problems.length > 0).length;
  const kg = slips.reduce((s, r) => s + r.net_weight_kg, 0);
  const amount = slips.reduce((s, r) => s + (r.amount ?? 0), 0);
  const count = mode === 'slips' ? shownSlips.length : shownFarmers.length;

  return (
    <>
      <Page flush>
        <View style={styles.pad}>
          <PageTitle title={t('slips.title')} description={t('slips.description')} />
          <ChipSelector
            label={t('slips.show')}
            options={[
              { key: 'slips', label: t('slips.slips') },
              { key: 'farmers', label: t('slips.farmers') },
            ]}
            selected={[mode]}
            onChange={(k) => k[0] && setMode(k[0] as Mode)}
            oneRow
          />
          {data && (
            <Text style={[TYPE.body, styles.gap, { color: colors.text }]}>
              {t('slips.total', { slips: slips.length, kg: n(kg), bad })}
              {rates && amount > 0 ? ` ${t('slips.totalAmount', { amount: n(amount) })}` : ''}
            </Text>
          )}
          <SeasonField value={season} onChange={setSeason} />
          <TextInputField label={t('slips.search')} hint={t('slips.searchHint')} value={q} onChangeText={setQ} autoCorrect={false} />
          <ChipSelector
            label={t('slips.filter')}
            options={[
              { key: 'all', label: t('slips.all') },
              { key: 'check', label: t('slips.onlyProblems') },
            ]}
            selected={[only]}
            onChange={(k) => k[0] && setOnly(k[0] as 'all' | 'check')}
            oneRow
          />
          <FieldError error={error ?? undefined} />
          {data && count === 0 && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('slips.none')}</Text>}
        </View>
        {count > 0 && (
          <ListGroup>
            {mode === 'slips'
              ? slipPage.shown.map((r) => {
                  const f = r.farmer;
                  const isOpen = open === r.inward_lot_id;
                  return (
                    <ListRow
                      key={r.inward_lot_id}
                      title={f?.full_name ?? t('slips.noFarmer')}
                      subtitle={[r.slip_number ? t('slips.slipNo', { n: r.slip_number }) : null, r.lot ? t('trace.lotTitle', { code: r.lot }) : null, formatTimestamp(r.received_timestamp)].filter(Boolean).join(', ')}
                      right={right(r.net_weight_kg)}
                      onPress={() => setOpen(isOpen ? null : r.inward_lot_id)}
                      footer={
                        isOpen ? (
                          <View style={styles.links}>
                            {link(t('paper.slipPdf'), () => paper(r.inward_lot_id, false))}
                            {rates && r.amount !== null && link(t('paper.slipPdfRate'), () => paper(r.inward_lot_id, true))}
                            {canEdit && link(t('slips.fixSlip'), () => openEdit({ kind: 'weightSlip', id: r.inward_lot_id, label: t('trace.lotTitle', { code: r.lot ?? '' }) }))}
                            {canEdit && f && link(t('slips.fixFarmer'), () => openEdit({ kind: 'farmer', id: f.farmer_id, label: f.full_name }))}
                            {canEdit && r.sampling_purchase_id && link(t('slips.fixRate'), () => openEdit({ kind: 'purchase', id: r.sampling_purchase_id!, label: f?.full_name }))}
                          </View>
                        ) : undefined
                      }
                    >
                      {toCheck(r.problems)}
                      {isOpen && (
                        <View style={styles.details}>
                          <KeyValueRow label={t('slips.ggnSlip')} value={dash(r.slip_ggn)} />
                          <KeyValueRow label={t('slips.ggnFarmer')} value={dash(f?.ggn_number)} />
                          <KeyValueRow label={t('slips.mhSlip')} value={dash(r.slip_mh)} />
                          <KeyValueRow label={t('slips.mhFarmer')} value={dash(f?.mh_code)} />
                          <KeyValueRow label={t('weightSlip.vehicleNumber')} value={dash(r.vehicle_number)} />
                          <KeyValueRow label={t('slips.crates')} value={`${dash(r.crates_harvested)} / ${r.crate_count}`} />
                          {r.rounds.map((x, k) => (
                            <KeyValueRow key={k} label={`${t('weightSlip.round', { n: k + 1 })}, ${t('slips.crateCount', { n: x.crates })}`} value={t('slips.kg', { n: n(x.kg) })} />
                          ))}
                          <KeyValueRow label={t('slips.gross')} value={t('slips.kg', { n: n(r.addedKg) })} />
                          <KeyValueRow label={t('slips.tareSum', { crates: r.addedCrates, one: n3(r.tare_weight_kg) })} value={`− ${t('slips.kg', { n: n(r.addedCrates * r.tare_weight_kg) })}`} />
                          <KeyValueRow label={t('slips.after')} value={t('slips.kg', { n: n(r.addedKg - r.addedCrates * r.tare_weight_kg) })} />
                          <KeyValueRow label={t('slips.katla', { pct: n(r.deduction_pct ?? 0) })} value={`− ${t('slips.kg', { n: n(r.addedKg - r.addedCrates * r.tare_weight_kg - r.worked) })}`} />
                          <KeyValueRow label={t('slips.worked')} value={t('slips.kg', { n: n(r.worked) })} />
                          <KeyValueRow label={t('slips.net')} value={t('slips.kg', { n: n(r.net_weight_kg) })} />
                          {rates && <KeyValueRow label={t('purchase.ratePerKg')} value={r.rate_per_kg ? n(r.rate_per_kg) : '—'} />}
                          {rates && <KeyValueRow label={t('slips.amount')} value={r.amount === null ? '—' : n(r.amount)} />}
                        </View>
                      )}
                    </ListRow>
                  );
                })
              : farmerPage.shown.map((r) => {
                  const f = r.farmer;
                  const isOpen = open === f.farmer_id;
                  return (
                    <ListRow
                      key={f.farmer_id}
                      title={f.full_name}
                      subtitle={[f.village, t('slips.slipCount', { n: r.slips })].filter(Boolean).join(', ')}
                      right={right(r.netKg)}
                      onPress={() => setOpen(isOpen ? null : f.farmer_id)}
                      footer={
                        isOpen ? (
                          <View style={styles.links}>
                            {r.slips > 0 &&
                              link(t('slips.seeSlips'), () => {
                                setQ(f.full_name);
                                setOnly('all');
                                setMode('slips');
                              })}
                            {r.slips > 0 && link(t('slips.excelOne'), () => excel(r))}
                            {canEdit && link(t('slips.fixFarmer'), () => openEdit({ kind: 'farmer', id: f.farmer_id, label: f.full_name }))}
                          </View>
                        ) : undefined
                      }
                    >
                      {toCheck(r.problems)}
                      {r.slipProblems > 0 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{t('slips.slipProblems', { n: r.slipProblems })}</Text>}
                      {isOpen && (
                        <View style={styles.details}>
                          <KeyValueRow label={t('grower.mobile')} value={dash(f.phone_number)} />
                          <KeyValueRow label={t('trace.ggn')} value={dash(f.ggn_number)} />
                          <KeyValueRow label={t('trace.mhCode')} value={dash(f.mh_code)} />
                          <KeyValueRow label={t('weightSlip.crateCount')} value={n(r.crates)} />
                          <KeyValueRow label={t('slips.net')} value={t('slips.kg', { n: n(r.netKg) })} />
                          {rates && <KeyValueRow label={t('purchase.ratePerKg')} value={r.rates.length ? r.rates.map(n).join(', ') : '—'} />}
                          {rates && <KeyValueRow label={t('slips.amount')} value={r.amount ? n(r.amount) : '—'} />}
                          {rates && r.noRateKg > 0 && <KeyValueRow label={t('slips.noRateKg')} value={t('slips.kg', { n: n(r.noRateKg) })} />}
                        </View>
                      )}
                    </ListRow>
                  );
                })}
          </ListGroup>
        )}
        <View style={styles.pad}>
          <ShowMoreButton more={mode === 'slips' ? slipPage.more : farmerPage.more} onPress={mode === 'slips' ? slipPage.showMore : farmerPage.showMore} />
        </View>
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('slips.excel')} onPress={() => excel()} loading={busy} disabled={!data} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
  gap: { marginBottom: SPACING.md },
  details: { marginTop: SPACING.sm },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  link: { alignSelf: 'flex-start' },
});
