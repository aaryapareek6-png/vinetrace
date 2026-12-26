// Harvest and gate passes (owner, 22 Dec 2026). The list: trucks out now, then
// bought farms by where their harvest stands. A farm's page has its harvest
// date and crates, and a gate pass for each truck: send it, record its trip,
// and see its weight once weighed. Rules: lib/gatePass.ts.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { LabSampleFacts } from '../../components/LabSampleFacts';
import { KeyValueRow } from '../../components/KeyValueRow';
import { ChangeHistory } from '../../components/ChangeHistory';
import { ResidueWarning } from '../../components/ResidueWarning';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { getAllSurveysWithFarmer, getEditsFor, getGatePasses, getHarvestPlans, getHarvestTrips, getLabSamples, saveGatePass } from '../../lib/db';
import { exportGatePass } from '../../lib/documentsExport';
import { shareText } from '../../lib/shareText';
import { cratesLeft, gatePassMessage, harvestState, passState, type HarvestState } from '../../lib/gatePass';
import { currentSample, labStarted, sealsOf } from '../../lib/labSample';
import { newSurveyId } from '../../lib/id';
import { farmTitle } from '../../lib/farm';
import { formatStoredDate, formatTimestampDate, lotCode } from '../../lib/format';
import { formatAmount } from '../../lib/checks';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { errorMessage } from '../../lib/errors';
import type { RecordEditRow } from '../../lib/editing';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import type { FieldSurveyWithFarmer, GatePassRecord, GatePassRow, HarvestTripRow, LabSampleRecord, PreHarvestSurveyRecord } from '../../lib/types';
import { PreHarvestScreen } from '../preHarvest/PreHarvestScreen';
import { GatePassForm } from './GatePassForm';
import { HarvestScreen } from './HarvestScreen';

type Step = { at: 'page' | 'plan' | 'newPass' } | { at: 'pass' | 'trip'; pass: GatePassRow } | { at: 'tripNoPass' };

interface Data {
  farms: FieldSurveyWithFarmer[];
  plans: PreHarvestSurveyRecord[];
  passes: GatePassRow[];
  trips: HarvestTripRow[];
  samples: LabSampleRecord[];
}

interface Props {
  sync: SyncEngineState;
  /** Open this farm straight away; Back then leaves the screen. */
  startAt?: string | null;
  onBack: () => void;
}

const today = () => localDay(workNowIso());

export function HarvestWorkScreen({ sync, startAt, onBack }: Props) {
  const { version } = useEditing();
  const [farmId, setFarmId] = useState<string | null>(startAt ?? null);
  const [step, setStep] = useState<Step>({ at: 'page' });
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const [farms, plans, passes, trips, samples] = await Promise.all([getAllSurveysWithFarmer(), getHarvestPlans(), getGatePasses(), getHarvestTrips(), getLabSamples()]);
    setData({ farms, plans, passes, trips, samples });
  }, []);
  useEffect(() => {
    load();
  }, [load, version]);

  const saved = async () => {
    await load();
    setStep({ at: 'page' });
    await sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
  };
  const toPage = () => setStep({ at: 'page' });

  if (!data) return null;
  const farm = data.farms.find((f) => f.survey_id === farmId);
  if (!farm) return <HarvestList data={data} onOpen={setFarmId} onBack={onBack} />;
  const plan = data.plans.find((p) => p.pre_harvest_id === farm.pre_harvest_id);
  const open = { kind: 'harvest' as const, surveyId: farm.survey_id };

  if (step.at === 'plan') {
    return (
      <PreHarvestScreen
        survey={farm}
        sync={sync}
        plan={plan}
        onDone={toPage}
        onSaved={saved}
        draftInfo={plan ? undefined : { key: `preHarvest:${farm.survey_id}`, titleKey: 'todo.preHarvest', detail: farmTitle(farm), open }}
      />
    );
  }
  if ((step.at === 'newPass' || step.at === 'pass') && plan) {
    const sample = currentSample(data.samples, farm.survey_id);
    const planned = plan.scheduled_harvest_date.slice(0, 10);
    const fresh: GatePassRecord = {
      pass_id: '', pre_harvest_id: plan.pre_harvest_id, pass_no: '', pass_date: planned > today() ? planned : today(),
      truck_no: null, driver_name: null, driver_phone: null, crates: cratesLeft(plan.planned_crates, data.passes.filter((p) => p.pre_harvest_id === plan.pre_harvest_id)),
      lab_seal: sample ? sealsOf(sample).join(', ') || null : null,
      instructions: null, instructions_note: null, cancelled: 0, recorded_by: null, sync_status: 'PENDING_SYNC', created_at: new Date().toISOString(),
    };
    return <NewIdPass farm={farm} pass={step.at === 'pass' ? step.pass : fresh} isNew={step.at === 'newPass'} others={data.passes} onBack={toPage} onSaved={saved} />;
  }
  if (step.at === 'trip' || step.at === 'tripNoPass') {
    const pass = step.at === 'trip' ? step.pass : undefined;
    return (
      <HarvestScreen
        survey={farm}
        sync={sync}
        pass={pass}
        leader={plan?.responsible_person}
        onDone={saved}
        draftInfo={{ key: pass ? `trip:${pass.pass_id}` : `harvest:${farm.survey_id}`, titleKey: 'todo.harvest', detail: [pass?.truck_no, farmTitle(farm)].filter(Boolean).join(', '), open }}
      />
    );
  }
  return (
    <HarvestFarmPage
      farm={farm}
      plan={plan}
      sample={currentSample(data.samples, farm.survey_id)}
      passes={data.passes.filter((p) => p.pre_harvest_id === farm.pre_harvest_id)}
      trips={data.trips.filter((tr) => tr.pre_harvest_id === farm.pre_harvest_id && !data.passes.some((p) => p.pass_id === tr.harvest_id))}
      onStep={setStep}
      onChanged={saved}
      onBack={() => (startAt ? onBack() : setFarmId(null))}
    />
  );
}

/** Gives a new pass its id once, so saving twice cannot make two. */
function NewIdPass(props: React.ComponentProps<typeof GatePassForm>) {
  const [pass] = useState(() => (props.isNew ? { ...props.pass, pass_id: newSurveyId() } : props.pass));
  return <GatePassForm {...props} pass={pass} />;
}

/** Where the truck is, how much and when: "Weighed 22 Dec 2026: L-0412, 200 crates, 1,240 kg". */
function whereText(p: GatePassRow, t: (k: string, v?: Record<string, string | number>) => string): string {
  const state = passState(p);
  if (state === 'WEIGHED') {
    return t('gate.where.WEIGHED', {
      date: formatTimestampDate(p.received_timestamp ?? p.pass_date),
      lot: lotCode({ l_code: p.l_code, lot_number: p.lot_number }),
      crates: formatAmount(p.crate_count ?? 0),
      kg: formatAmount(p.net_weight_kg ?? 0),
    });
  }
  if (state === 'TO_WEIGH') return t('gate.where.TO_WEIGH', { date: formatTimestampDate(p.departure_time ?? p.pass_date) });
  if (state === 'OUT' && p.pass_date > today()) return t('gate.where.LATER', { date: formatStoredDate(p.pass_date) });
  return t(`gate.where.${state}`);
}

const FARM_SECTIONS: HarvestState[] = ['DUE', 'NO_DATE', 'COMING', 'STARTED'];

function HarvestList({ data, onOpen, onBack }: { data: Data; onOpen: (id: string) => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const rows = data.farms.map((farm) => ({ farm, state: harvestState(farm, data.passes, today()), ended: !!farm.plot_ended_date }));
  const farmOf = (p: GatePassRow) => data.farms.find((f) => f.pre_harvest_id === p.pre_harvest_id);
  // A pass still open when its plot was ended was not used; a truck that did leave the farm still has to be weighed.
  const trucks = data.passes.filter((p) => passState(p) === 'TO_WEIGH' || (passState(p) === 'OUT' && !farmOf(p)?.plot_ended_date));
  const started = useShowMore(rows.filter((r) => r.state === 'STARTED' && !r.ended), 'harvest');
  const closed = useShowMore(rows.filter((r) => r.state && r.ended), 'ended');
  return (
    <>
      <Page>
        <PageTitle title={t('gate.title')} />
        {!rows.some((r) => r.state) && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('gate.none')}</Text>}
        {trucks.length > 0 && (
          <View>
            <ListSectionHeading title={`${t('gate.trucks')} (${trucks.length})`} />
            <ListGroup>
              {trucks.map((p, i) => {
                const farm = farmOf(p);
                return (
                  <ListRow
                    key={p.pass_id}
                    first={i === 0}
                    title={p.truck_no ?? t('gate.pass', { no: p.pass_no })}
                    subtitle={[farm ? farmTitle(farm) : null, whereText(p, t)].filter(Boolean).join('\n')}
                    right={<Text style={[TYPE.bodyStrong, { color: colors.text }]}>{formatStoredDate(p.pass_date)}</Text>}
                    onPress={farm ? () => onOpen(farm.survey_id) : undefined}
                  />
                );
              })}
            </ListGroup>
          </View>
        )}
        {FARM_SECTIONS.map((state) => {
          const all = rows.filter((r) => r.state === state && !r.ended);
          if (all.length === 0) return null;
          const part = state === 'STARTED' ? started.shown : all;
          return (
            <View key={state}>
              <ListSectionHeading title={`${t(`gate.state.${state}`)} (${all.length})`} />
              <ListGroup>
                {part.map((r, i) => (
                  <ListRow
                    key={r.farm.survey_id}
                    first={i === 0}
                    title={farmTitle(r.farm)}
                    subtitle={r.farm.farmer_village}
                    right={state === 'NO_DATE' ? undefined : <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{formatStoredDate(r.farm.scheduled_harvest_date)}</Text>}
                    onPress={() => onOpen(r.farm.survey_id)}
                  />
                ))}
              </ListGroup>
              {state === 'STARTED' && <ShowMoreButton more={started.more} onPress={started.showMore} />}
            </View>
          );
        })}
        {closed.shown.length > 0 && (
          <View>
            <ListSectionHeading title={`${t('end.ended')} (${rows.filter((r) => r.state && r.ended).length})`} />
            <ListGroup>
              {closed.shown.map((r, i) => (
                <ListRow key={r.farm.survey_id} first={i === 0} title={farmTitle(r.farm)} subtitle={r.farm.farmer_village} onPress={() => onOpen(r.farm.survey_id)} />
              ))}
            </ListGroup>
            <ShowMoreButton more={closed.more} onPress={closed.showMore} />
          </View>
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

interface FarmPageProps {
  farm: FieldSurveyWithFarmer;
  plan?: PreHarvestSurveyRecord;
  sample: LabSampleRecord | null;
  passes: GatePassRow[];
  /** Trips recorded without a pass. */
  trips: HarvestTripRow[];
  onStep: (s: Step) => void;
  onChanged: () => Promise<void>;
  onBack: () => void;
}

function HarvestFarmPage({ farm, plan, sample, passes, trips, onStep, onChanged, onBack }: FarmPageProps) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [edits, setEdits] = useState<RecordEditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useSaveCheck();
  useEffect(() => {
    if (plan) getEditsFor([{ table: 'pre_harvest_surveys', id: plan.pre_harvest_id }, ...passes.map((p) => ({ table: 'gate_passes', id: p.pass_id }))]).then(setEdits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, passes.length]);

  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await job();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const send = (p: GatePassRow) =>
    run(async () => {
      setCopied((await shareText(gatePassMessage(farm, p, t))) === 'copied' ? p.pass_id : null);
    });
  const cancel = (p: GatePassRow) =>
    check.run(
      async () => [t('gate.cancelWarn', { no: p.pass_no })],
      () => run(async () => {
        await saveGatePass({ ...p, cancelled: 1 });
        await onChanged();
      })
    );

  // Ended by the weighing job: nothing more goes out for this plot.
  const ended = farm.plot_ended_date;
  const live = passes.filter((p) => passState(p) !== 'CANCELLED');
  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[TYPE.heading, styles.heading, { color: colors.text }]}>
      {text}
    </Text>
  );
  return (
    <>
      <Page>
        <PageTitle title={farmTitle(farm)} description={farm.farmer_village} />
        <ResidueWarning status={farm.pcra_status} samplingStatus={farm.sampling_status} compact />

        {!!ended && (
          <View style={styles.ended}>
            <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{t('end.endedOn', { date: formatStoredDate(ended) })}</Text>
            <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('end.noMore')}</Text>
          </View>
        )}
        {heading(t('preHarvest.title'))}
        <KeyValueRow label={t('preHarvest.scheduledDate')} value={plan ? formatStoredDate(plan.scheduled_harvest_date) : t('labs.notYet')} subdued={!plan} />
        {plan && <KeyValueRow label={t('preHarvest.plannedCrates')} value={plan.planned_crates == null ? '—' : formatAmount(plan.planned_crates)} />}
        {!!plan?.responsible_person && <KeyValueRow label={t('preHarvest.responsiblePerson')} value={plan.responsible_person} />}
        {plan?.number_of_men != null && <KeyValueRow label={t('preHarvest.numberOfMen')} value={String(plan.number_of_men)} />}
        {!!plan?.notes && <KeyValueRow label={t('preHarvest.notes')} value={plan.notes} />}
        {!ended && <View style={styles.buttons}>
          <PrimaryButton label={t(plan ? 'gate.changePlan' : 'gate.fixPlan')} onPress={() => onStep({ at: 'plan' })} variant={plan ? 'outline' : 'primary'} />
        </View>}

        {sample && labStarted(sample) && (
          <>
            {heading(t('labs.sample'))}
            <LabSampleFacts farm={farm} sample={sample} />
          </>
        )}

        {plan && (
          <>
            {heading(t('gate.passes'))}
            {passes.length === 0 && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('gate.noPasses')}</Text>}
            {passes.map((p) => {
              const state = passState(p);
              return (
                <View key={p.pass_id} style={[styles.pass, { borderTopColor: colors.border }]}>
                  <Text style={[TYPE.bodyStrong, { color: state === 'CANCELLED' ? colors.textMuted : colors.text }]}>
                    {[t('gate.pass', { no: p.pass_no }), p.truck_no, formatStoredDate(p.pass_date)].filter(Boolean).join(', ')}
                  </Text>
                  <Text style={[TYPE.body, { color: state === 'OUT' ? colors.statusPendingText : colors.textMuted }]}>{state === 'OUT' && ended ? t('gate.where.NOT_USED') : whereText(p, t)}</Text>
                  {p.crates !== null && state !== 'CANCELLED' && (
                    <Text style={[TYPE.small, { color: colors.textMuted }]}>{`${t('gate.col.crates')}: ${formatAmount(p.crates)}`}</Text>
                  )}
                  {state !== 'CANCELLED' && !(state === 'OUT' && ended) && (
                    <View style={styles.buttons}>
                      {state === 'OUT' && !ended && <PrimaryButton label={t('gate.recordTrip')} onPress={() => onStep({ at: 'trip', pass: p })} />}
                      <View style={styles.row}>
                        <PrimaryButton label={t('gate.pdf')} onPress={() => run(() => exportGatePass(farm, p))} variant="outline" disabled={busy} style={styles.half} />
                        <PrimaryButton label={t('gate.message')} onPress={() => send(p)} variant="outline" disabled={busy} style={styles.half} />
                      </View>
                      {copied === p.pass_id && <Text accessibilityLiveRegion="polite" style={[TYPE.small, { color: colors.text }]}>{t('gate.copied')}</Text>}
                      {state === 'OUT' && (
                        <View style={styles.row}>
                          <PrimaryButton label={t('gate.change')} onPress={() => onStep({ at: 'pass', pass: p })} variant="text" style={styles.half} />
                          <PrimaryButton label={t('gate.cancel')} onPress={() => cancel(p)} variant="text" disabled={busy} style={styles.half} />
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
            {!ended && <View style={styles.buttons}>
              <PrimaryButton label={t(live.length ? 'gate.giveAnother' : 'gate.give')} onPress={() => onStep({ at: 'newPass' })} variant={live.length ? 'outline' : 'primary'} />
              <PrimaryButton label={t('gate.tripNoPass')} onPress={() => onStep({ at: 'tripNoPass' })} variant="text" />
            </View>}
            {trips.length > 0 && (
              <>
                {heading(t('gate.tripsNoPass'))}
                {trips.map((tr) => (
                  <KeyValueRow
                    key={tr.harvest_id}
                    label={formatTimestampDate(tr.departure_time ?? tr.created_at)}
                    value={tr.inward_lot_id ? `${lotCode(tr)}, ${formatAmount(tr.net_weight_kg ?? 0)} kg` : t('review.tripAwaitingSlip')}
                  />
                ))}
              </>
            )}
          </>
        )}
        <FieldError error={error ?? undefined} />
        <ChangeHistory edits={edits} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
      {check.element}
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: SPACING.sm, marginTop: SPACING.md, marginBottom: SPACING.md },
  heading: { marginTop: SPACING.lg, marginBottom: SPACING.xs },
  pass: { borderTopWidth: 1, paddingTop: SPACING.md, marginTop: SPACING.sm, gap: 2 },
  ended: { marginTop: SPACING.sm, gap: 2 },
  row: { flexDirection: 'row', gap: SPACING.sm },
  half: { flex: 1 },
});
