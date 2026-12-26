// Pre-Sampling Survey — Trello "Stages" step 3: "the main stage where the
// plot is finalized or not... very important stage." Legacy Form 02 fields
// (Section 6) plus the finalize/reject decision itself and a queued
// notification (owner described an SMS/report on approval — v1 only
// queues it locally, no SMS provider is wired up yet, see README).

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { StepProgress } from '../../components/StepProgress';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FarmerContextCard } from '../../components/FarmerContextCard';
import { SPACING } from '../../theme/tokens';
import { PLOT_GUARD_OPTIONS, EXPECTED_QUALITY_OPTIONS } from '../../data/options';
import { parseNumeric, validateBrix, validateNonNegative } from '../../lib/validation';
import { insertPreSamplingSurvey } from '../../lib/db';
import { newSurveyId } from '../../lib/id';
import { FieldSurveyWithFarmer, PreSamplingDecision } from '../../lib/types';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { emptyPreSamplingDraft, PreSamplingDraft } from './types';
import { workNow } from '../../lib/clock';
import { comesBefore } from '../../lib/order';
import { formatStoredDate } from '../../lib/format';
import { useSaveCheck } from '../../components/SaveCheck';

const TOTAL_STEPS = 2;

interface Props {
  survey: FieldSurveyWithFarmer;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
}

function toDateString(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function PreSamplingScreen({ survey, sync, onDone, draftInfo }: Props) {
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<PreSamplingDraft>(emptyPreSamplingDraft());
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  // `draft` is this form's own data; `keep` saves it on the phone while unsaved.
  const keep = useDraft(draftInfo, { step, draft }, (v) => {
    setStep(v.step);
    setDraft(v.draft);
  });

  const update = (patch: Partial<PreSamplingDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const sugarError = draft.sugarReading !== '' ? validateBrix(parseNumeric(draft.sugarReading)) : null;
  const marketError =
    draft.localMarketPercentage !== ''
      ? validateNonNegative(parseNumeric(draft.localMarketPercentage))
      : null;

  const detailsValid = draft.surveyorName.trim() !== '' && !sugarError && !marketError;

  // Dated before the field survey it follows: asked, never refused.
  const check = useSaveCheck();
  const handleSave = (decision: PreSamplingDecision) =>
    check.run(
      async () =>
        comesBefore(toDateString(draft.samplingDate), survey.inspection_date)
          ? [t('check.orderPlotVisit', { date: formatStoredDate(survey.inspection_date) })]
          : [],
      () => doSave(decision)
    );
  const doSave = async (decision: PreSamplingDecision) => {
    update({ decision });
    setSaving(true);
    try {
      await insertPreSamplingSurvey({
        pre_sampling_id: newSurveyId(),
        field_survey_id: survey.survey_id,
        surveyor_user_id: draft.surveyorName,
        sampling_date: toDateString(draft.samplingDate),
        direct_farmer_name_mr: draft.directFarmerNameMr || null,
        plot_guard_type: draft.plotGuardType || null,
        sugar_reading: parseNumeric(draft.sugarReading),
        expected_produce_quality: draft.expectedQuality || null,
        local_market_percentage: parseNumeric(draft.localMarketPercentage),
        // Saved as shown: the box shows today until it is changed.
        fixed_sampling_date: toDateString(draft.fixedSamplingDate ?? workNow()),
        decision,
        decision_notes: draft.decisionNotes || null,
        notify_sent: false,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      await keep.done();
      await sync.refreshPendingCount();
      setSavedMessage('preSampling.savedLocally');
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      throw e;
    } finally {
      setSaving(false);
    }
  };

  if (savedMessage) {
    return <SavedState message={t(savedMessage)} next={t('next.onFarmCard')} nextDuty="buying" onDone={onDone} />;
  }

  return (
    <FormScope draft={keep}>
    <View style={styles.wrap}>
      <FarmerContextCard survey={survey} />

      {step === 1 && (
        <Page surface>
          <StepProgress current={1} total={TOTAL_STEPS} title={t('preSampling.step.details')} />

          <DateField
            label={t('preSampling.samplingDate')}
            value={draft.samplingDate}
            onChange={(d) => update({ samplingDate: d })}
            required
          />
          <TextInputField
            label={t('preSampling.surveyor')}
            recent="people"
            value={draft.surveyorName}
            onChangeText={(v) => update({ surveyorName: v })}
            maxLength={32}
            required
          />
          <TextInputField
            label={t('preSampling.farmerNameMr')}
            hint={t('preSampling.farmerNameMrHint')}
            value={draft.directFarmerNameMr}
            onChangeText={(v) => update({ directFarmerNameMr: v })}
            maxLength={128}
          />
          <ChipSelector
            label={t('preSampling.plotGuardType')}
            options={PLOT_GUARD_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
            selected={draft.plotGuardType ? [draft.plotGuardType] : []}
            onChange={(keys) => update({ plotGuardType: (keys[0] as PreSamplingDraft['plotGuardType']) ?? '' })}
          />
          <TextInputField
            label={t('preSampling.sugarReading')}
            error={sugarError ? t(sugarError) : undefined}
            value={draft.sugarReading}
            onChangeText={(v) => update({ sugarReading: v })}
            keyboardType="decimal-pad"
          />
          <ChipSelector
            label={t('preSampling.expectedQuality')}
            options={EXPECTED_QUALITY_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
            selected={draft.expectedQuality ? [draft.expectedQuality] : []}
            onChange={(keys) => update({ expectedQuality: (keys[0] as PreSamplingDraft['expectedQuality']) ?? '' })}
          />
          <TextInputField
            label={t('preSampling.localMarketPct')}
            error={marketError ? t(marketError) : undefined}
            value={draft.localMarketPercentage}
            onChangeText={(v) => update({ localMarketPercentage: v })}
            keyboardType="decimal-pad"
          />
          <DateField
            label={t('preSampling.fixedSamplingDate')}
            value={draft.fixedSamplingDate ?? workNow()}
            onChange={(d) => update({ fixedSamplingDate: d })}
          />
        </Page>
      )}

      {step === 2 && (
        <Page surface>
          <StepProgress current={2} total={TOTAL_STEPS} title={t('preSampling.step.decision')} />
          <TextInputField
            label={t('preSampling.decisionNotes')}
            value={draft.decisionNotes}
            onChangeText={(v) => update({ decisionNotes: v })}
          />
          <PrimaryButton
            label={t('preSampling.decisionFinalized')}
            onPress={() => handleSave('FINALIZED')}
            loading={saving}
            style={styles.decisionBtn}
          />
          <PrimaryButton
            label={t('preSampling.decisionRejected')}
            onPress={() => handleSave('REJECTED')}
            loading={saving}
            variant="outline"
          />
        </Page>
      )}

      <ActionBar missing={step === 1 && !detailsValid}>
        <PrimaryButton
          label={t('nav.back')}
          onPress={() => (step === 1 ? keep.leaveGuard(onDone) : setStep(1))}
          variant="outline"
          style={actionBarButton}
        />
        {step === 1 && (
          <PrimaryButton
            label={t('nav.next')}
            onPress={() => detailsValid && setStep(2)}
            disabled={!detailsValid}
            style={actionBarButton}
          />
        )}
      </ActionBar>
      {check.element}
    </View>
    </FormScope>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  decisionBtn: { marginBottom: SPACING.sm },
});
