// Approve the plot and fix its rate, in one form (owner, 25 Dec 2026; before, a
// "sample visit" form came first). The 4B, slip and
// seals come from the laboratory (owner, 22 Dec 2026); only a farm with no lab
// sample is asked for its 4B and MH code here. SMS confirmation is queued
// locally only: no SMS provider is wired up yet (see README).

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { PageTitle } from '../../components/PageTitle';
import { KeyValueRow } from '../../components/KeyValueRow';
import { TextInputField } from '../../components/TextInputField';
import { FarmDecisionFields } from '../../components/FarmDecisionFields';
import { decisionProblems, type FarmDecision } from '../../lib/farmDecision';
import { useAuth } from '../../lib/AuthContext';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FarmerContextCard } from '../../components/FarmerContextCard';
import { SPACING, TYPE } from '../../theme/tokens';
import { formatStoredDate } from '../../lib/format';
import { parseNumeric } from '../../lib/validation';
import { applyRecordEdit, farmerCodeInUse, getLabSamples, saveFarmDecision } from '../../lib/db';
import { currentSample, labState, sealsOf } from '../../lib/labSample';
import { PCRA_STATUS_OPTIONS } from '../../data/options';
import { EDIT_SCHEMAS } from '../../lib/editing';
import { mhCodeOrNull } from '../../lib/farmer';
import { FieldSurveyWithFarmer, LabSampleRecord } from '../../lib/types';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { emptySamplingPurchaseDraft, SamplingPurchaseDraft } from './types';

interface Props {
  survey: FieldSurveyWithFarmer;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
}

export function SamplingPurchaseScreen({ survey, sync, onDone, draftInfo }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person } = useAuth();
  const [draft, setDraft] = useState<SamplingPurchaseDraft>(() => ({ ...emptySamplingPurchaseDraft(), representativeName: person?.full_name ?? '' }));
  const [sample, setSample] = useState<LabSampleRecord | null>(null);
  useEffect(() => {
    getLabSamples(survey.survey_id).then((all) => setSample(currentSample(all, survey.survey_id)));
  }, [survey.survey_id]);
  const taken = !!sample?.sample_date;
  const lab = labState(survey, sample);
  const result = PCRA_STATUS_OPTIONS.find((o) => o.key === survey.pcra_status);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  // Can still be left empty and added later in Correct.
  const needsMh = !survey.farmer_mh_code && !taken;
  const [mh, setMh] = useState('');
  const [mhError, setMhError] = useState<string | undefined>();

  // `draft` is this form's own data; `keep` saves it on the phone while unsaved.
  const keep = useDraft(draftInfo, { draft, mh }, (v) => {
    setDraft({ ...emptySamplingPurchaseDraft(), ...v.draft });
    setMh(v.mh ?? '');
  });

  const update = (patch: Partial<SamplingPurchaseDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const deal: FarmDecision = { decision: draft.decision, rate: draft.ratePerKg, reason: draft.decisionReason };
  const decisionValid = draft.representativeName.trim() !== '' && deal.decision !== '' && Object.keys(decisionProblems(deal)).length === 0;

  const handleSave = async () => {
    if (!deal.decision || !decisionValid) return;
    const code = needsMh ? mhCodeOrNull(mh) : null;
    if (code && (code.length > 32 || (await farmerCodeInUse(code, survey.farmer_id)))) {
      setMhError(code.length > 32 ? t('farmer.mhTooLong') : t('farmer.used', { value: code }));
      return;
    }
    setSaving(true);
    try {
      if (code) {
        await applyRecordEdit(
          EDIT_SCHEMAS.farmer,
          survey.farmer_id,
          [{ col: 'mh_code', value: code, oldText: null, newText: code }],
          t('farmer.mhGivenNote')
        );
      }
      const saved = await saveFarmDecision({
        survey_id: survey.survey_id,
        by: draft.representativeName.trim(),
        day: localDay(workNowIso()),
        registration_number: (taken ? sample?.reg_4b : draft.registrationNumber.trim()) || null,
        sample_report_ref: survey.lab_sample_id,
        decision: deal.decision,
        reason: deal.reason.trim(),
        rate: parseNumeric(deal.rate),
      });
      await keep.done();
      await sync.refreshPendingCount();
      setSavedMessage(saved ? 'purchase.savedLocally' : 'purchase.already');
      if (sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  if (savedMessage) {
    return <SavedState message={t(savedMessage)} next={draft.decision === 'BOUGHT' ? t('next.onFarmCard') : undefined} nextDuty="harvest" onDone={onDone} />;
  }

  return (
    <FormScope draft={keep}>
    <View style={styles.wrap}>
      <FarmerContextCard survey={survey} />

      <Page surface>
          <PageTitle title={t('purchase.step.decision')} />
          {taken ? (
            <View style={styles.lab}>
              <KeyValueRow label={t('labs.col.sample_date')} value={formatStoredDate(sample?.sample_date ?? null)} />
              <KeyValueRow label={t('labs.col.reg_4b')} value={sample?.reg_4b || '—'} />
              <KeyValueRow label={t('labs.seals')} value={(sample && sealsOf(sample).join(', ')) || '—'} />
              <KeyValueRow label={t('lab.status')} value={result ? t(result.labelKey) : '—'} />
            </View>
          ) : (
            (lab === 'INSTRUCT' || lab === 'SAMPLE' || lab === 'REFUSED') && (
              <Text style={[TYPE.body, styles.lab, { color: colors.statusPendingText }]}>{t('purchase.noSample')}</Text>
            )
          )}
          <TextInputField
            label={t('purchase.representative')}
            recent="people"
            value={draft.representativeName}
            onChangeText={(v) => update({ representativeName: v })}
            maxLength={128}
            required
          />
          <FarmDecisionFields value={deal} onChange={(d) => update({ decision: d.decision, ratePerKg: d.rate, decisionReason: d.reason })} />
          {!taken && (
            <TextInputField
              label={t('labs.col.reg_4b')}
              value={draft.registrationNumber}
              onChangeText={(v) => update({ registrationNumber: v })}
              autoCapitalize="characters"
              maxLength={64}
            />
          )}
          {needsMh && (
            <TextInputField
              label={t('farmer.mhCode')}
              hint={t('purchase.mhHint')}
              value={mh}
              onChangeText={(v) => {
                setMh(v);
                setMhError(undefined);
              }}
              autoCapitalize="characters"
              maxLength={32}
              error={mhError}
            />
          )}
      </Page>

      <ActionBar missing={!decisionValid}>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('purchase.save')} onPress={handleSave} loading={saving} disabled={!decisionValid} style={actionBarButton} />
      </ActionBar>
    </View>
    </FormScope>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  lab: { marginBottom: SPACING.lg },
});
