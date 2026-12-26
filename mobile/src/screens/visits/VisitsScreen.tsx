// Repeat farm visits (the owner's chart, Dec 2026). The list: farms due a visit,
// coming up, with no date set, and finished. A farm's page: when the next
// visit is, every visit so far, and two buttons: "Record a visit" and
// "Change the next visit". See lib/visits.ts for how the next date is worked out.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { ChipSelector } from '../../components/ChipSelector';
import { MarketField, type Market } from '../../components/MarketField';
import { notSent, sendMissing, SendToLabField } from '../../components/SendToLabField';
import { SurveyFacts } from '../../components/SurveyFacts';
import { NextVisitField } from '../../components/NextVisitField';
import { PlotField } from '../../components/PlotField';
import { KeyValueRow } from '../../components/KeyValueRow';
import { DEFECT_OPTIONS, SAMPLING_STATUS_OPTIONS, SPRAY_OPTIONS } from '../../data/options';
import { seenText, toggleSeen } from '../../lib/seen';
import { DeleteRecord } from '../../components/DeleteRecord';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { applyFarmDetails, applyReview, getAllSurveysWithFarmer, getFarmVisits, getLabSamples, getPlotsOf, insertFarmVisit, saveFarmDecision, saveLabSample } from '../../lib/db';
import { nextDateFor, planOf, visitRows, visitsRunning, type NextPick, type VisitRow, type VisitState } from '../../lib/visits';
import { canSendToLab, currentSample, emptySample } from '../../lib/labSample';
import { farmTitle, mayApprove as approvalAllowed } from '../../lib/farm';
import { localDay } from '../../lib/packing';
import { newSurveyId } from '../../lib/id';
import { workNow, workNowIso } from '../../lib/clock';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { awaitsDecision, decisionProblems, NOT_DECIDED, type FarmDecision } from '../../lib/farmDecision';
import { FarmDecisionFields } from '../../components/FarmDecisionFields';
import { parseNumeric } from '../../lib/validation';
import { firstPick, VisitLogScreen } from './VisitLogScreen';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import type { FarmVisitRecord, FieldSurveyWithFarmer, LabSampleRecord } from '../../lib/types';

type View_ = { kind: 'list' } | { kind: 'log' } | { kind: 'farm'; id: string } | { kind: 'visit'; id: string } | { kind: 'plan'; id: string } | { kind: 'details'; id: string };

const today = () => localDay(workNowIso());

interface Props {
  sync: SyncEngineState;
  /** Open this farm straight away; Back then leaves the screen. */
  startAt?: string | null;
  onBack: () => void;
}

export function VisitsScreen({ sync, startAt, onBack }: Props) {
  const { version } = useEditing();
  const [view, setView] = useState<View_>(startAt ? { kind: 'farm', id: startAt } : { kind: 'list' });
  // Opened from "Visits by person": Back returns there.
  const [fromLog, setFromLog] = useState(false);
  const [logPick, setLogPick] = useState(firstPick);
  const [farms, setFarms] = useState<FieldSurveyWithFarmer[] | null>(null);
  const [visits, setVisits] = useState<FarmVisitRecord[]>([]);
  const [samples, setSamples] = useState<LabSampleRecord[]>([]);
  const load = useCallback(async () => {
    const [f, v, s] = await Promise.all([getAllSurveysWithFarmer(), getFarmVisits(), getLabSamples()]);
    setVisits(v);
    setSamples(s);
    setFarms(f);
  }, []);
  useEffect(() => {
    load();
  }, [load, version]);

  const saved = async (id: string) => {
    await load();
    setView({ kind: 'farm', id });
    await sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
  };

  if (!farms) return null;
  if (view.kind === 'log')
    return (
      <VisitLogScreen
        pick={logPick}
        onPick={setLogPick}
        onOpenFarm={(id) => {
          setFromLog(true);
          setView({ kind: 'farm', id });
        }}
        onBack={() => setView({ kind: 'list' })}
      />
    );
  const farm = view.kind === 'list' ? null : farms.find((f) => f.survey_id === view.id);
  if (view.kind !== 'list' && farm) {
    const own = visits.filter((v) => v.survey_id === farm.survey_id);
    if (view.kind === 'farm')
      return (
        <FarmVisits
          farm={farm}
          visits={own}
          sample={currentSample(samples, farm.survey_id)}
          onVisit={() => setView({ kind: 'visit', id: farm.survey_id })}
          onPlan={() => setView({ kind: 'plan', id: farm.survey_id })}
          onDetails={() => setView({ kind: 'details', id: farm.survey_id })}
          onBack={() => (startAt ? onBack() : setView({ kind: fromLog ? 'log' : 'list' }))}
        />
      );
    if (view.kind === 'details') return <DetailsForm farm={farm} onBack={() => setView({ kind: 'farm', id: farm.survey_id })} onSaved={() => saved(farm.survey_id)} />;
    return (
      <VisitForm
        key={view.kind}
        farm={farm}
        visits={own}
        sample={currentSample(samples, farm.survey_id)}
        kind={view.kind === 'visit' ? 'VISIT' : 'PLAN'}
        onBack={() => setView({ kind: 'farm', id: farm.survey_id })}
        onSaved={() => saved(farm.survey_id)}
      />
    );
  }
  return <VisitList rows={visitRows(farms, visits, today())} onOpen={(id) => { setFromLog(false); setView({ kind: 'farm', id }); }} onLog={() => setView({ kind: 'log' })} onBack={onBack} />;
}

const SECTIONS: VisitState[] = ['DUE', 'COMING', 'UNPLANNED', 'ENDED'];

function VisitList({ rows, onOpen, onLog, onBack }: { onLog: () => void; rows: VisitRow<FieldSurveyWithFarmer>[]; onOpen: (id: string) => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <>
      <Page>
        <PageTitle title={t('visit.title')} description={t('visit.description')} />
        <PrimaryButton label={t('visitLog.title')} onPress={onLog} variant="outline" style={styles.buttons} />
        {rows.length === 0 && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('visit.noFarms')}</Text>}
        {SECTIONS.map((state) => {
          const part = rows.filter((r) => r.state === state);
          if (part.length === 0) return null;
          return (
            <View key={state}>
              <ListSectionHeading title={`${t(`visit.state.${state}`)} (${part.length})`} />
              <ListGroup>
                {part.map((r, i) => (
                  <ListRow
                    key={r.farm.survey_id}
                    first={i === 0}
                    title={farmTitle(r.farm)}
                    subtitle={t('visit.last', { date: formatStoredDate(r.lastVisit ?? r.farm.inspection_date) })}
                    right={
                      r.next ? (
                        <Text style={[TYPE.bodyStrong, { color: state === 'DUE' ? colors.statusPendingText : colors.text }]}>{formatStoredDate(r.next)}</Text>
                      ) : undefined
                    }
                    onPress={() => onOpen(r.farm.survey_id)}
                  />
                ))}
              </ListGroup>
            </View>
          );
        })}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

/** "Brix 17.5, berry 18 mm", only what was measured. */
export function visitReadings(v: Pick<FarmVisitRecord, 'pulp_brix' | 'berry_diameter_mm'>, t: (k: string, p?: Record<string, string | number>) => string): string {
  return [
    v.pulp_brix != null ? t('visit.brixLine', { n: v.pulp_brix }) : null,
    v.berry_diameter_mm != null ? t('visit.berryLine', { n: v.berry_diameter_mm }) : null,
  ]
    .filter(Boolean)
    .join(', ');
}

function FarmVisits({ farm, visits, sample, onVisit, onPlan, onDetails, onBack }: { farm: FieldSurveyWithFarmer; visits: FarmVisitRecord[]; sample: LabSampleRecord | null; onVisit: () => void; onPlan: () => void; onDetails: () => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const { openEdit, canEdit, changed } = useEditing();
  const plan = planOf(visits, farm.survey_id);
  const running = visitsRunning(farm);
  const due = running && !!plan.next && plan.next <= today();
  const done = visits.filter((v) => v.kind === 'VISIT');
  return (
    <>
      <Page>
        <PageTitle title={farmTitle(farm)} description={[farm.farmer_mh_code, farm.farmer_village].filter(Boolean).join(', ')} />
        <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('visit.next')}</Text>
        <Text style={[TYPE.heading, { color: due ? colors.statusPendingText : colors.text }]}>
          {plan.next ? formatStoredDate(plan.next) : plan.planned ? t('visit.noMore') : t('visit.notSet')}
        </Text>
        {due && <Text style={[TYPE.small, { color: colors.statusPendingText }]}>{t('visit.dueNow')}</Text>}
        {!running && <Text style={[TYPE.small, { color: colors.textMuted }]}>{farm.plot_ended_date ? t('end.endedOn', { date: formatStoredDate(farm.plot_ended_date) }) : t(farm.has_harvest ? 'visit.harvested' : 'visit.notRunning')}</Text>}
        {farm.review_status === 'PENDING' && <Text style={[TYPE.small, { color: colors.statusPendingText }]}>{t('visit.waitingApproval')}</Text>}
        <View style={styles.buttons}>
          <KeyValueRow label={t('plot.name')} value={farm.plot_name || t('labs.notYet')} />
          <KeyValueRow label={t('grower.samplingStatus')} value={optionLabel(SAMPLING_STATUS_OPTIONS, farm.sampling_status, t) || t('labs.notYet')} />
          <KeyValueRow label={t('market.spray')} value={optionLabel(SPRAY_OPTIONS, farm.spray_schedule, t) || t('labs.notYet')} />
          {sample?.lab_name ? <KeyValueRow label={t('send.sentTo')} value={sample.lab_name} /> : null}
          <SurveyFacts survey={farm} part="plants" />
        </View>
        {can('survey') && (
          <View style={styles.buttons}>
            {!farm.plot_ended_date && <PrimaryButton label={t('visit.record')} onPress={onVisit} />}
            {running && <PrimaryButton label={t(plan.planned ? 'visit.changeNext' : 'visit.setNext')} onPress={onPlan} variant="outline" />}
            <PrimaryButton label={t('details.change')} onPress={onDetails} variant="outline" />
          </View>
        )}
        <ListSectionHeading title={t('visit.history')} />
        <ListGroup>
          {done.map((v, i) => (
            <ListRow
              key={v.visit_id}
              first={i === 0}
              title={formatStoredDate(v.visit_date)}
              subtitle={[visitReadings(v, t), seenText(v, t), v.recorded_by ? t('visit.byLine', { name: v.recorded_by }) : null].filter(Boolean).join('\n')}
              onPress={canEdit ? () => openEdit({ kind: 'farmVisit', id: v.visit_id, label: farmTitle(farm) }) : undefined}
              footer={<DeleteRecord table="farm_visits" id={v.visit_id} label={t('visit.delete')} onDeleted={changed} />}
            />
          ))}
          <ListRow
            first={done.length === 0}
            title={formatStoredDate(farm.inspection_date)}
            subtitle={[t('visit.firstSurvey'), visitReadings(farm, t)].filter(Boolean).join('\n')}
          />
        </ListGroup>
        {canEdit && done.length > 0 && <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('visit.tapToCorrect')}</Text>}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

function optionLabel(options: Array<{ key: string; labelKey: string }>, key: string | null, t: (k: string) => string): string {
  const o = options.find((x) => x.key === key);
  return o ? t(o.labelKey) : '';
}

const marketOf = (farm: FieldSurveyWithFarmer): Market => ({ samplingStatus: farm.sampling_status ?? '', spray: farm.spray_schedule ?? '' });
const marketFields = (m: Market) => ({
  sampling_status: m.samplingStatus || null,
  spray_schedule: m.spray || null,
});

/** Plot name and market, for surveys from before plots had names or when the market changes. */
function DetailsForm({ farm, onBack, onSaved }: { farm: FieldSurveyWithFarmer; onBack: () => void; onSaved: () => Promise<void> }) {
  const { t } = useI18n();
  const [plot, setPlot] = useState(farm.plot_name ?? '');
  const [market, setMarket] = useState(marketOf(farm));
  const [used, setUsed] = useState<Array<{ plot_name: string; last: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getPlotsOf(farm.farmer_id).then(setUsed);
  }, [farm.farmer_id]);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await applyFarmDetails(farm.survey_id, { plot_name: plot.trim() || null, ...marketFields(market) });
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };
  return (
    <>
      <Page>
        <PageTitle title={t('details.change')} description={farmTitle(farm)} />
        <PlotField value={plot} onChange={setPlot} used={used} />
        <MarketField value={market} onChange={setMarket} defects={farm.visual_defects} />
        <FieldError error={error ?? undefined} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const number = (text: string): number | null => (text.trim() === '' ? null : Number(text));
const tooBig = (n: number | null) => n !== null && (!Number.isFinite(n) || n > 999.9);

function VisitForm({ farm, visits, sample, kind, onBack, onSaved }: { farm: FieldSurveyWithFarmer; visits: FarmVisitRecord[]; sample: LabSampleRecord | null; kind: 'VISIT' | 'PLAN'; onBack: () => void; onSaved: () => Promise<void> }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person, can, owner } = useAuth();
  const isVisit = kind === 'VISIT';
  const { next: current, planned } = planOf(visits, farm.survey_id);
  const [date, setDate] = useState(workNow);
  const [by, setBy] = useState(person?.full_name ?? '');
  const [brix, setBrix] = useState('');
  const [berry, setBerry] = useState('');
  const [seen, setSeen] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [nextPick, setNextPick] = useState<NextPick>(() => ({ choice: null, picked: current ?? today() }));
  const [market, setMarket] = useState(marketOf(farm));
  // The owner: the farm is approved at a later visit, if not at the first.
  const [approval, setApproval] = useState<'NOW' | 'LATER' | ''>('');
  const [toLab, setToLab] = useState(notSent);
  // The owner (25 Dec 2026): the plot is approved and its rate fixed in the same entry.
  const [deal, setDeal] = useState<FarmDecision>(NOT_DECIDED);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = useSaveCheck();

  const day = localDay(date.toISOString());
  // The date already set still stands if it is after this visit.
  const mayKeep = isVisit && !!current && current > day;
  const pick = nextPick.choice === 'KEEP' && !mayKeep ? null : nextPick.choice;
  const next = pick ? nextDateFor(pick, day, nextPick.picked, current) : null;
  const maySend = isVisit && canSendToLab(farm, market.samplingStatus, sample);
  const sent = maySend && toLab.send === 'YES';
  const askApproval = isVisit && !sent && farm.review_status === 'PENDING' && approvalAllowed(farm.surveyor_user_id, { name: person?.full_name, owner, duty: can('approve') });
  const selecting = sent || (askApproval && approval === 'NOW');
  const askDeal = isVisit && can('buying') && awaitsDecision(selecting ? { ...farm, review_status: 'APPROVED' } : farm);
  const refused = askDeal && deal.decision === 'NOT_BOUGHT';
  const errors = {
    deal: askDeal ? Object.values(decisionProblems(deal))[0] : undefined,
    by: isVisit && !by.trim() ? t('visit.byError') : undefined,
    brix: tooBig(number(brix)) ? t('edit.tooBig', { max: 999.9 }) : undefined,
    berry: tooBig(number(berry)) ? t('edit.tooBig', { max: 999.9 }) : undefined,
    next: !pick && !refused ? t('visit.nextError') : undefined,
    toLab: maySend && sendMissing(toLab) ? t('edit.required') : undefined,
    approval: askApproval && !approval ? t('edit.required') : undefined,
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await insertFarmVisit({
        visit_id: newSurveyId(),
        survey_id: farm.survey_id,
        kind,
        visit_date: day,
        pulp_brix: isVisit ? number(brix) : null,
        berry_diameter_mm: isVisit ? number(berry) : null,
        seen: isVisit ? seen.join(',') || null : null,
        notes: isVisit ? notes.trim() || null : null,
        // A plot we do not take needs no next visit.
        next_date: refused ? null : next,
        recorded_by: (isVisit ? by.trim() : person?.full_name) || null,
        sync_status: 'PENDING_SYNC',
        // The real time, even while old records are typed in: the last one saved sets the next date.
        created_at: new Date().toISOString(),
      });
      if (isVisit) await applyFarmDetails(farm.survey_id, { plot_name: farm.plot_name, ...marketFields(market) });
      if (sent) await saveLabSample({ ...(sample ?? emptySample(farm.survey_id)), willing: 1, lab_name: toLab.lab.trim(), recorded_by: by.trim() || null });
      // Sent for sampling: selected, nobody has to look again (owner, 23 Dec 2026).
      if ((sent && farm.review_status === 'PENDING') || (askApproval && approval === 'NOW')) await applyReview(farm.survey_id, 'APPROVED', null, person?.full_name ?? by.trim());
      if (askDeal && deal.decision) {
        await saveFarmDecision({
          survey_id: farm.survey_id,
          by: by.trim(),
          day,
          decision: deal.decision,
          reason: deal.reason.trim(),
          rate: parseNumeric(deal.rate),
          registration_number: (sample?.sample_date && sample.reg_4b) || null,
          sample_report_ref: farm.lab_sample_id,
        });
      }
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  const trySave = () => {
    if (Object.values(errors).some(Boolean)) {
      setShowErrors(true);
      return;
    }
    check.run(async () => {
      const odd: string[] = [];
      if (isVisit && day > today()) odd.push(t('visit.oddFuture', { date: formatStoredDate(day) }));
      if (isVisit && visits.some((v) => v.kind === 'VISIT' && v.visit_date === day)) odd.push(t('visit.oddTwice', { date: formatStoredDate(day) }));
      if (isVisit && !refused && next && next <= day) odd.push(t('visit.oddNext', { date: formatStoredDate(next) }));
      // A plan for today is fine: they are going now.
      if (!isVisit && next && next < day) odd.push(t('visit.oddPast', { date: formatStoredDate(next) }));
      return odd;
    }, save);
  };

  return (
    <>
      <Page>
        <PageTitle title={t(isVisit ? 'visit.record' : planned ? 'visit.changeNext' : 'visit.setNext')} description={farmTitle(farm)} />
        {isVisit && (
          <>
            <DateField label={t('visit.date')} value={date} onChange={setDate} required />
            <TextInputField label={t('visit.by')} value={by} onChangeText={setBy} recent="people" maxLength={128} required error={showErrors ? errors.by : undefined} />
            <TextInputField label={t('review.brix')} value={brix} onChangeText={setBrix} keyboardType="decimal-pad" maxLength={6} error={showErrors ? errors.brix : undefined} />
            <TextInputField label={t('review.diameter')} value={berry} onChangeText={setBerry} keyboardType="decimal-pad" maxLength={6} error={showErrors ? errors.berry : undefined} />
            <ChipSelector
              label={t('visit.seen')}
              options={DEFECT_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
              selected={seen}
              onChange={(keys) => setSeen(toggleSeen(seen, keys))}
              multi
            />
            <TextInputField label={t('visit.notes')} hint={t('visit.notesHint')} value={notes} onChangeText={setNotes} maxLength={512} multiline />
            <MarketField value={market} onChange={setMarket} defects={farm.visual_defects} hint={t('market.canChange')} />
            {maySend && <SendToLabField value={toLab} onChange={setToLab} showErrors={showErrors} />}
            {askApproval && (
              <ChipSelector
                label={t('finish.approve')}
                options={[
                  { key: 'NOW', label: t('finish.approveNow') },
                  { key: 'LATER', label: t('finish.approveLater') },
                ]}
                selected={approval ? [approval] : []}
                onChange={(k) => setApproval(k[0] as 'NOW' | 'LATER')}
                required
                error={showErrors ? errors.approval : undefined}
              />
            )}
            {askDeal && <FarmDecisionFields value={deal} onChange={setDeal} mayWait showErrors={showErrors} />}
          </>
        )}
        {!refused && <NextVisitField
          value={{ ...nextPick, choice: pick }}
          onChange={setNextPick}
          from={day}
          keep={mayKeep ? current : null}
          hint={t(isVisit ? 'visit.nextHintVisit' : 'visit.nextHintPlan')}
          required
          error={showErrors ? errors.next : undefined}
        />}
        <FieldError error={error ?? undefined} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={trySave} loading={saving} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: SPACING.sm, marginTop: SPACING.md },
});
