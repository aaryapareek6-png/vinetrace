// The laboratory (owner, 22 Dec 2026). The list: farms waiting for instructions,
// a sample or a result. A farm's page has those three steps, each with one
// button. Everything may be filled in over several days; what is still missing
// is listed, never demanded. Rules: lib/labSample.ts.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { KeyValueRow } from '../../components/KeyValueRow';
import { SurveyFacts } from '../../components/SurveyFacts';
import { LabSampleFacts } from '../../components/LabSampleFacts';
import { ChangeHistory } from '../../components/ChangeHistory';
import { ResidueWarning } from '../../components/ResidueWarning';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { PCRA_STATUS_OPTIONS, SAMPLING_STATUS_OPTIONS } from '../../data/options';
import { applyLabResult, getAllSurveysWithFarmer, getEditsFor, getLabSamples, saveLabSample } from '../../lib/db';
import { exportSamplingSheet } from '../../lib/documentsExport';
import { currentSample, emptySample, labMissing, labStarted, labState, sealsOf, type LabState } from '../../lib/labSample';
import { hasReport, openReport } from '../../lib/reportFile';
import { newSurveyId } from '../../lib/id';
import { farmTitle } from '../../lib/farm';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import type { RecordEditRow } from '../../lib/editing';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import type { FieldSurveyWithFarmer, LabSampleRecord } from '../../lib/types';
import { InstructionsForm, ResultForm, SampleForm } from './LabForms';

type Step = 'page' | 'instructions' | 'sample' | 'result';

/** Only the Laboratory job: sees the farmer and what was passed on, nothing about buying. */
function useLabOnly(): boolean {
  const { can } = useAuth();
  return !can('buying');
}

interface Props {
  sync: SyncEngineState;
  /** Open this farm straight away; Back then leaves the screen. */
  startAt?: string | null;
  /** Straight to the result form of that farm. */
  startStep?: 'result';
  onBack: () => void;
}

export function LabScreen({ sync, startAt, startStep, onBack }: Props) {
  const labOnly = useLabOnly();
  const { version } = useEditing();
  const [farmId, setFarmId] = useState<string | null>(startAt ?? null);
  const [step, setStep] = useState<Step>(startStep ?? 'page');
  const [farms, setFarms] = useState<FieldSurveyWithFarmer[] | null>(null);
  const [samples, setSamples] = useState<LabSampleRecord[]>([]);
  const load = useCallback(async () => {
    const [f, s] = await Promise.all([getAllSurveysWithFarmer(), getLabSamples()]);
    setSamples(s);
    // The laboratory finds the MH code itself (owner): the one on file is not shown to it.
    setFarms(labOnly ? f.map((x) => ({ ...x, farmer_mh_code: null, farmer_ggn_number: null })) : f);
  }, [labOnly]);
  useEffect(() => {
    load();
  }, [load, version]);

  const saved = async () => {
    await load();
    setStep('page');
    await sync.refreshPendingCount();
    if (sync.isOnline) sync.syncNow();
  };

  if (!farms) return null;
  const farm = farms.find((f) => f.survey_id === farmId);
  if (!farm) return <LabList farms={farms} samples={samples} onOpen={setFarmId} onBack={onBack} />;
  const sample = currentSample(samples, farm.survey_id);
  const form = { farm, sample: sample ?? emptySample(farm.survey_id), onBack: () => setStep('page'), onSaved: saved };
  if (step === 'instructions' && !labOnly) return <InstructionsForm {...form} />;
  if (step === 'sample') return <SampleForm {...form} otherSeals={samples.filter((s) => s.sample_id !== form.sample.sample_id).flatMap(sealsOf)} />;
  if (step === 'result') return <ResultForm {...form} />;
  return (
    <LabFarmPage
      farm={farm}
      sample={sample}
      older={samples.filter((s) => s.survey_id === farm.survey_id && s.sample_id !== sample?.sample_id)}
      onStep={setStep}
      onChanged={saved}
      onBack={() => (startAt ? onBack() : setFarmId(null))}
    />
  );
}

const SECTIONS: LabState[] = ['INSTRUCT', 'SAMPLE', 'RESULT', 'NO_MARKET', 'REFUSED', 'DONE'];
/** Farms reach the laboratory once someone has given it instructions. */
const LAB_SECTIONS: LabState[] = ['SAMPLE', 'RESULT', 'DONE'];

function LabList({ farms, samples, onOpen, onBack }: { farms: FieldSurveyWithFarmer[]; samples: LabSampleRecord[]; onOpen: (id: string) => void; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const rows = farms.map((farm) => {
    const sample = currentSample(samples, farm.survey_id);
    return { farm, sample, state: labState(farm, sample) };
  });
  const done = useShowMore(rows.filter((r) => r.state === 'DONE'), 'lab');
  const sections = useLabOnly() ? LAB_SECTIONS : SECTIONS;
  const any = rows.some((r) => sections.includes(r.state));
  return (
    <>
      <Page>
        <PageTitle title={t('labs.title')} />
        {!any && <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('labs.none')}</Text>}
        {sections.map((state) => {
          const all = rows.filter((r) => r.state === state);
          if (all.length === 0) return null;
          const part = state === 'DONE' ? done.shown : all;
          return (
            <View key={state}>
              <ListSectionHeading title={`${t(`labs.state.${state}`)} (${all.length})`} />
              <ListGroup>
                {part.map((r, i) => {
                  const missing = r.sample?.sample_date ? labMissing(r.sample, r.farm.farmer_mh_code).length : 0;
                  return (
                    <ListRow
                      key={r.farm.survey_id}
                      first={i === 0}
                      title={farmTitle(r.farm)}
                      subtitle={[
                        r.farm.farmer_village,
                        state === 'DONE' ? t(PCRA_STATUS_OPTIONS.find((o) => o.key === r.farm.pcra_status)?.labelKey ?? '') : null,
                        missing > 0 ? t('labs.missingCount', { n: missing }) : null,
                      ]
                        .filter(Boolean)
                        .join('\n')}
                      right={
                        r.sample?.sample_date || r.sample?.planned_date ? (
                          <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{formatStoredDate(r.sample.sample_date ?? r.sample.planned_date)}</Text>
                        ) : undefined
                      }
                      onPress={() => onOpen(r.farm.survey_id)}
                    />
                  );
                })}
              </ListGroup>
              {state === 'DONE' && <ShowMoreButton more={done.more} onPress={done.showMore} />}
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

function LabFarmPage({ farm, sample, older, onStep, onChanged, onBack }: { farm: FieldSurveyWithFarmer; sample: LabSampleRecord | null; older: LabSampleRecord[]; onStep: (s: Step) => void; onChanged: () => Promise<void>; onBack: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const labOnly = useLabOnly();
  const [edits, setEdits] = useState<RecordEditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useSaveCheck();
  useEffect(() => {
    if (sample) getEditsFor([{ table: 'lab_samples', id: sample.sample_id }]).then(setEdits);
  }, [sample]);

  const state = labState(farm, sample);
  const market = SAMPLING_STATUS_OPTIONS.find((o) => o.key === farm.sampling_status);
  const result = PCRA_STATUS_OPTIONS.find((o) => o.key === farm.pcra_status);
  const missing = sample && labStarted(sample) ? labMissing(sample, farm.farmer_mh_code) : [];
  const answered = farm.pcra_status !== 'PENDING';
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
  // Asked first: the farm goes back to waiting for a result.
  const again = () =>
    check.run(
      async () => [t('labs.againWarn')],
      () =>
        run(async () => {
          await saveLabSample({ ...emptySample(farm.survey_id, newSurveyId()), lab_name: sample?.lab_name ?? farm.lab_name });
          await applyLabResult(farm.survey_id, 'PENDING', farm.lab_name, null, null);
          await onChanged();
        })
    );

  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[TYPE.heading, styles.heading, { color: colors.text }]}>
      {text}
    </Text>
  );

  return (
    <>
      <Page>
        <PageTitle title={farmTitle(farm)} description={farm.farmer_village} />
        <KeyValueRow label={t('grower.mobile')} value={farm.farmer_phone_number || '—'} />
        <KeyValueRow label={t('grower.variety')} value={farm.farmer_grape_variety || '—'} />
        <SurveyFacts survey={farm} part="plants" />
        <KeyValueRow label={t('grower.samplingStatus')} value={market ? t(market.labelKey) : t('labs.notYet')} />
        {(state === 'NO_MARKET' || state === 'NOT_NEEDED' || state === 'NOT_APPROVED' || state === 'STOPPED' || state === 'REFUSED' || state === 'ENDED') && (
          <Text style={[TYPE.body, styles.note, { color: colors.statusPendingText }]}>{t(`labs.note.${state}`)}</Text>
        )}

        {heading(t('labs.instructions'))}
        {!!sample?.lab_name && <KeyValueRow label={t('lab.labName')} value={sample.lab_name} />}
        {(!!sample?.planned_date || !sample?.lab_name) && (
          <KeyValueRow label={t('sheet.date')} value={sample?.planned_date ? formatStoredDate(sample.planned_date) : t('labs.notYet')} subdued={!sample?.planned_date} />
        )}
        <View style={styles.buttons}>
          {!labOnly && state !== 'ENDED' && <PrimaryButton
            label={t(sample?.planned_date || sample?.willing === 0 ? 'labs.changeInstructions' : 'labs.giveInstructions')}
            onPress={() => onStep('instructions')}
            variant={state === 'INSTRUCT' ? 'primary' : 'outline'}
          />}
          {(!!sample?.planned_date || !!sample?.lab_name) && !!sample.willing && (
            <PrimaryButton
              label={t('labs.sendPdf')}
              onPress={() => run(() => exportSamplingSheet(farm, sample))}
              variant="outline"
              disabled={busy}
            />
          )}
        </View>

        {heading(t('labs.sample'))}
        {sample && labStarted(sample) ? (
          <>
            <LabSampleFacts farm={farm} sample={sample} />
            <KeyValueRow label={t('labs.short.payment')} value={paymentText(sample, t)} />
            {!!sample.notes && <KeyValueRow label={t('labs.col.notes')} value={sample.notes} />}
            {!!sample.recorded_by && <KeyValueRow label={t('labs.col.recorded_by')} value={sample.recorded_by} />}
            {missing.length > 0 && (
              <Text style={[TYPE.body, styles.note, { color: colors.statusPendingText }]}>
                {t('labs.missing', { list: missing.map((m) => t(`labs.missing.${m}`)).join(', ') })}
              </Text>
            )}
          </>
        ) : (
          <KeyValueRow label={t('labs.col.sample_date')} value={t('labs.notYet')} subdued />
        )}
        <View style={styles.buttons}>
          <PrimaryButton
            label={t(sample && labStarted(sample) ? 'labs.changeSample' : 'labs.addSample')}
            onPress={() => onStep('sample')}
            variant={(state === 'RESULT' || state === 'DONE') && missing.length === 0 ? 'outline' : state === 'INSTRUCT' ? 'outline' : 'primary'}
          />
        </View>

        {heading(t('labs.result'))}
        <KeyValueRow label={t('labs.answer')} value={result ? t(result.labelKey) : '—'} subdued={!answered} />
        {!!farm.lab_sample_id && <KeyValueRow label={t('lab.sampleId')} value={farm.lab_sample_id} />}
        <KeyValueRow label={t('labs.report')} value={hasReport(farm) ? farm.pcra_pdf_name ?? t('labs.reportThere') : t('labs.notYet')} subdued={!hasReport(farm)} />
        {answered && <ResidueWarning status={farm.pcra_status} samplingStatus={farm.sampling_status} compact />}
        <View style={styles.buttons}>
          {hasReport(farm) && <PrimaryButton label={t('labs.openReport')} onPress={() => run(() => openReport(farm))} variant="outline" disabled={busy} />}
          {can('lab') ? (
            <PrimaryButton label={t(answered ? 'residue.changeResult' : 'residue.recordResult')} onPress={() => onStep('result')} variant={state === 'RESULT' ? 'primary' : 'outline'} />
          ) : (
            <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('labs.resultByLab')}</Text>
          )}
          {can('lab') && farm.pcra_status !== 'PENDING' && farm.pcra_status !== 'PASSED_EU' && <PrimaryButton label={t('labs.again')} onPress={again} variant="text" disabled={busy} />}
        </View>
        <FieldError error={error ?? undefined} />

        {older.length > 0 && (
          <>
            {heading(t('labs.older'))}
            {older.map((o) => (
              <KeyValueRow key={o.sample_id} label={formatStoredDate(o.sample_date ?? o.planned_date)} value={[o.slip_no, sealsOf(o).join(', ')].filter(Boolean).join(', ') || '—'} />
            ))}
          </>
        )}
        <ChangeHistory edits={edits} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
      {check.element}
    </>
  );
}

function paymentText(s: LabSampleRecord, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (s.payment_received === null) return '—';
  if (!s.payment_received) return t('labs.no');
  return [
    t('labs.yes'),
    s.payment_method ? t(`labs.pay.${s.payment_method}`) : null,
    s.payment_amount !== null ? `₹${s.payment_amount.toLocaleString('en-IN')}` : null,
    s.payment_ref,
  ]
    .filter(Boolean)
    .join(', ');
}

const styles = StyleSheet.create({
  buttons: { gap: SPACING.sm, marginTop: SPACING.md, marginBottom: SPACING.md },
  heading: { marginTop: SPACING.lg },
  note: { marginTop: SPACING.md },
});
