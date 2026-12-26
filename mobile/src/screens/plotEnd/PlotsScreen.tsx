// Plots and final slips (owner, 22 Dec 2026). Every plot with a weight slip:
// its slips and total, "End plot" for the weighing job after the last
// harvest, and the final slip as a PDF. Rules: lib/plotEnd.ts.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { TextInputField } from '../../components/TextInputField';
import { KeyValueRow } from '../../components/KeyValueRow';
import { ChangeHistory } from '../../components/ChangeHistory';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { getAllFarmers, getAllSurveysWithFarmer, getEditsFor, getGatePasses, getHarvestPlans, getHarvestTrips, getPlotEnds, getSlipCheckRows, savePlotEnd } from '../../lib/db';
import { checkSlips } from '../../lib/slipCheck';
import { endWarnings, plotsOf, toFix, type Plot } from '../../lib/plotEnd';
import { count, kg2, paperDay } from '../../lib/weightSlipPaper';
import { exportFinalSlip, exportSlipPair } from '../../lib/documentsExport';
import { farmTitle } from '../../lib/farm';
import { addDays } from '../../lib/visits';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import type { RecordEditRow } from '../../lib/editing';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import type { PlotEndRecord } from '../../lib/types';

type Ends = Record<string, PlotEndRecord>;
interface Data {
  plots: Plot[];
  /** Every closing kept, opened again or not. */
  ends: Ends;
  /** Crates to take, by harvest plan. */
  planned: Record<string, number | null>;
}

export async function loadPlots(rates: boolean): Promise<Data> {
  const [farms, farmers, rows, passes, trips, ends, plans] = await Promise.all([
    getAllSurveysWithFarmer(), getAllFarmers(), getSlipCheckRows(), getGatePasses(), getHarvestTrips(), getPlotEnds(), getHarvestPlans(),
  ]);
  return {
    plots: plotsOf(farms, checkSlips(rows, farmers, rates), passes, trips, ends),
    ends: Object.fromEntries(ends.map((e) => [e.survey_id, e])),
    planned: Object.fromEntries(plans.map((p) => [p.pre_harvest_id, p.planned_crates ?? null])),
  };
}

export function PlotsScreen({ sync, startAt, onBack }: { sync: SyncEngineState; startAt?: string | null; onBack: () => void }) {
  const { version } = useEditing();
  const { can } = useAuth();
  const rates = can('prices') || can('buying');
  const [data, setData] = useState<Data | null>(null);
  const [openId, setOpenId] = useState<string | null>(startAt ?? null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await loadPlots(rates));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [rates]);
  useEffect(() => {
    load();
  }, [load, version]);
  const saved = async () => {
    await load();
    await sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
  };

  const plot = data?.plots.find((p) => p.farm.survey_id === openId);
  if (data && plot) {
    return (
      <PlotPage
        key={plot.farm.survey_id}
        plot={plot}
        before={data.ends[plot.farm.survey_id]}
        planned={data.planned[plot.farm.pre_harvest_id ?? ''] ?? null}
        rates={rates}
        onSaved={saved}
        onBack={() => (startAt ? onBack() : setOpenId(null))}
      />
    );
  }
  return <PlotList plots={data?.plots ?? null} error={error} onOpen={setOpenId} onBack={onBack} />;
}

function PlotList({ plots, error, onOpen, onBack }: { plots: Plot[] | null; error: string | null; onOpen: (id: string) => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const open = useShowMore((plots ?? []).filter((p) => !p.end), 'open');
  const ended = useShowMore((plots ?? []).filter((p) => p.end), 'ended');
  const part = (title: string, total: number, list: typeof open) =>
    total > 0 && (
      <View>
        <ListSectionHeading title={`${title} (${total})`} />
        <ListGroup>
          {list.shown.map((p, i) => (
            <ListRow
              key={p.farm.survey_id}
              first={i === 0}
              title={farmTitle(p.farm)}
              subtitle={[
                p.farm.farmer_village,
                t('slips.slipCount', { n: p.slips.length }),
                p.end ? t('end.endedOn', { date: formatStoredDate(p.end.ended_date) }) : t('end.lastOn', { date: paperDay(p.slips[p.slips.length - 1].received_timestamp) }),
              ].filter(Boolean).join(', ')}
              right={<Text style={[TYPE.bodyStrong, { color: colors.text }]}>{t('slips.kg', { n: count(p.kg) })}</Text>}
              onPress={() => onOpen(p.farm.survey_id)}
            />
          ))}
        </ListGroup>
        <ShowMoreButton more={list.more} onPress={list.showMore} />
      </View>
    );
  return (
    <>
      <Page>
        <PageTitle title={t('end.title')} description={t('end.description')} />
        {plots?.length === 0 && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('end.none')}</Text>}
        {part(t('end.open'), (plots ?? []).filter((p) => !p.end).length, open)}
        {part(t('end.ended'), (plots ?? []).filter((p) => p.end).length, ended)}
        <FieldError error={error ?? undefined} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

interface PlotProps {
  plot: Plot;
  /** The closing kept for this plot, also when it was opened again. */
  before?: PlotEndRecord;
  planned: number | null;
  rates: boolean;
  onSaved: () => Promise<void>;
  onBack: () => void;
}

function PlotPage({ plot: p, before, planned, rates, onSaved, onBack }: PlotProps) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can, person } = useAuth();
  const [closing, setClosing] = useState(false);
  const [withRate, setWithRate] = useState(false);
  const [edits, setEdits] = useState<RecordEditRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = useSaveCheck();
  const last = localDay(p.slips[p.slips.length - 1].received_timestamp);
  const today = localDay(workNowIso());
  const quick = [...new Set([today, addDays(today, -1), last])];
  const [day, setDay] = useState(today);
  const [pickDate, setPickDate] = useState(false);
  const [note, setNote] = useState(before?.note ?? '');

  useEffect(() => {
    if (before) getEditsFor([{ table: 'plot_ends', id: before.plot_end_id }]).then(setEdits);
  }, [before]);

  const run = async (job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const store = (patch: Partial<PlotEndRecord>) =>
    run(async () => {
      await savePlotEnd({
        plot_end_id: p.farm.survey_id, survey_id: p.farm.survey_id, ended_date: day, note: note.trim() || null, reopened: 0,
        sync_status: 'PENDING_SYNC', created_at: new Date().toISOString(),
        ...before, ...patch, recorded_by: person?.full_name ?? before?.recorded_by ?? null,
      });
      setClosing(false);
      await onSaved();
    });
  const close = () =>
    check.run(
      async () => endWarnings(p, day).map((w) => t(`end.warn.${w.key}`, { n: w.n })),
      () => store({ ended_date: day, note: note.trim() || null, reopened: 0 })
    );

  if (closing) {
    return (
      <>
        <Page surface>
          <PageTitle title={t('end.end')} description={farmTitle(p.farm)} />
          <Text style={[TYPE.body, styles.gap, { color: colors.text }]}>{t('end.explain')}</Text>
          <ChipSelector
            label={t('end.col.ended_date')}
            options={[...quick.map((d) => ({ key: d, label: d === today ? t('labs.today') : formatStoredDate(d) })), { key: 'DATE', label: t('visit.otherDate') }]}
            selected={[pickDate ? 'DATE' : day]}
            onChange={(k) => {
              setPickDate(k[0] === 'DATE');
              if (k[0] && k[0] !== 'DATE') setDay(k[0]);
            }}
          />
          {pickDate && <DateField label={t('end.col.ended_date')} value={new Date(`${day}T00:00:00`)} onChange={(d) => setDay(localDay(d.toISOString()))} />}
          <TextInputField label={t('end.col.note')} value={note} onChangeText={setNote} maxLength={256} />
          <FieldError error={error ?? undefined} />
        </Page>
        <ActionBar>
          <PrimaryButton label={t('nav.back')} onPress={() => setClosing(false)} variant="outline" style={actionBarButton} />
          <PrimaryButton label={t('end.end')} onPress={close} loading={busy || check.checking} style={actionBarButton} />
        </ActionBar>
        {check.element}
      </>
    );
  }

  const waiting = [
    p.trucksOut ? t('end.warn.trucksOut', { n: p.trucksOut }) : null,
    p.toWeigh ? t('end.warn.toWeigh', { n: p.toWeigh }) : null,
    p.late ? t('end.late', { n: p.late }) : null,
  ].filter(Boolean);
  const mayEnd = can('weighing');
  return (
    <>
      <Page>
        <PageTitle title={farmTitle(p.farm)} description={p.farm.farmer_village} />
        <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{p.end ? t('end.endedOn', { date: formatStoredDate(p.end.ended_date) }) : t('end.stillOpen')}</Text>
        {waiting.length > 0 && <Text style={[TYPE.body, { color: colors.statusPendingText }]}>{waiting.join('\n')}</Text>}
        <View style={styles.block}>
          {planned !== null && <KeyValueRow label={t('preHarvest.plannedCrates')} value={count(planned)} />}
          <KeyValueRow label={t('end.weighed')} value={count(p.crates)} />
          <KeyValueRow label={t('end.netTotal')} value={t('slips.kg', { n: kg2(p.kg) })} />
          {rates && <KeyValueRow label={t('slips.amount')} value={p.amount === null ? t('end.noRate') : kg2(p.amount)} />}
          {!!p.end?.note && <KeyValueRow label={t('end.col.note')} value={p.end.note} />}
        </View>
        {rates && (
          <ChipSelector
            label={t('end.onPaper')}
            options={[
              { key: 'no', label: t('end.weightOnly') },
              { key: 'yes', label: t('end.withRate') },
            ]}
            selected={[withRate ? 'yes' : 'no']}
            onChange={(k) => k[0] && setWithRate(k[0] === 'yes')}
          />
        )}
        <View style={styles.buttons}>
          {!p.end && mayEnd && <PrimaryButton label={t('end.end')} onPress={() => setClosing(true)} disabled={busy} />}
          <PrimaryButton label={t('end.finalPdf')} onPress={() => run(() => exportFinalSlip(p, rates && withRate, t))} variant={p.end ? 'primary' : 'outline'} disabled={busy} />
          {p.end && mayEnd && <PrimaryButton label={t('end.reopen')} onPress={() => store({ reopened: 1 })} variant="text" disabled={busy} />}
        </View>
        <FieldError error={error ?? undefined} />
        <Text accessibilityRole="header" style={[TYPE.heading, styles.heading, { color: colors.text }]}>
          {t('slips.slips')}
        </Text>
        {p.slips.map((s) => (
          <View key={s.inward_lot_id} style={[styles.slip, { borderTopColor: colors.border }]}>
            <View style={styles.grow}>
              <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{[s.slip_number ? t('slips.slipNo', { n: s.slip_number }) : s.lot, paperDay(s.received_timestamp)].filter(Boolean).join(', ')}</Text>
              <Text style={[TYPE.body, { color: colors.textMuted }]}>{[s.vehicle_number, t('slips.crateCount', { n: count(s.addedCrates) }), t('slips.kg', { n: kg2(s.net_weight_kg) })].filter(Boolean).join(', ')}</Text>
              {toFix(s).length > 0 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>{toFix(s).map((x) => t(`slips.${x}`)).join('. ')}</Text>}
            </View>
            <PrimaryButton label={t('paper.pdf')} onPress={() => run(() => exportSlipPair(s.inward_lot_id, rates && withRate, t))} variant="text" disabled={busy} />
          </View>
        ))}
        <ChangeHistory edits={edits} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: SPACING.lg },
  block: { marginTop: SPACING.md, marginBottom: SPACING.md },
  buttons: { gap: SPACING.sm, marginTop: SPACING.sm, marginBottom: SPACING.sm },
  heading: { marginTop: SPACING.lg, marginBottom: SPACING.xs },
  slip: { borderTopWidth: 1, paddingVertical: SPACING.sm, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  grow: { flex: 1 },
});
