import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, ActionBarSpacer, actionBarButton } from '../../components/ActionBar';
import { SavedState } from '../../components/SavedState';
import { SPACING, TYPE } from '../../theme/tokens';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { applyReview, insertFarmVisit, insertFieldSurvey, saveLabSample } from '../../lib/db';
import { newSurveyId } from '../../lib/id';
import { keepPhoto } from '../../lib/photo';
import { parseNumeric, validateBrix, validateBerryDiameter } from '../../lib/validation';
import { GrowerStep } from './GrowerStep';
import { InspectionStep } from './InspectionStep';
import { MediaStep } from './MediaStep';
import { PlantsStep } from './PlantsStep';
import { FarmerForm } from './FarmerForm';
import { FinishStep } from './FinishStep';
import { farmTitle, mayApprove as approvalAllowed } from '../../lib/farm';
import { nextDateFor } from '../../lib/visits';
import { localDay } from '../../lib/packing';
import { draftForAddedFarmer, emptyDraft, plantNumbers, SurveyDraft } from './types';
import { sendMissing } from '../../components/SendToLabField';
import { emptySample, needsSample } from '../../lib/labSample';
import { totalBunches } from '../../lib/plants';
import { FormScope, useDraft } from '../../lib/useDraft';
import { useAuth } from '../../lib/AuthContext';

const TOTAL_STEPS = 5;

interface Props {
  sync: SyncEngineState;
  /** After saving: go to Farms, where the survey is approved. */
  onOpenFarms: () => void;
  /** Open with the Add a farmer form showing (Farms tab button, stage 6). */
  startAddingFarmer?: boolean;
  onAddingFarmerShown?: () => void;
}

export function FieldSurveyScreen({ sync, onOpenFarms, startAddingFarmer, onAddingFarmerShown }: Props) {
  const { can, person, owner } = useAuth();
  // Who is logged in did the survey, unless changed.
  const fresh = (): SurveyDraft => ({ ...emptyDraft(), surveyorName: person?.full_name ?? '' });
  const { colors } = useTheme();
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<SurveyDraft>(fresh);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [growerError, setGrowerError] = useState<string | undefined>(undefined);
  // Set when Next was tapped on this step; from then on the missing boxes are listed.
  const [triedNext, setTriedNext] = useState(false);
  const [savedFor, setSavedFor] = useState('');
  const [savedNext, setSavedNext] = useState('survey.savedNext');
  const [addingFarmer, setAddingFarmer] = useState(false);
  useEffect(() => {
    if (!startAddingFarmer) return;
    setAddingFarmer(true);
    onAddingFarmerShown?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAddingFarmer]);

  // `draft` is the survey being filled; `keep` saves it on the phone while
  // unsaved, so switching tab or closing the app loses nothing.
  const keep = useDraft(
    { key: 'survey', titleKey: 'todo.survey', detail: draft.farmer?.full_name ?? '', open: { kind: 'survey' } },
    { step, draft },
    (v) => {
      // A survey started before an app update may have other steps and fewer answers.
      setStep(Math.min(v.step, TOTAL_STEPS));
      setDraft({ ...fresh(), ...v.draft });
    },
  );

  const update = (patch: Partial<SurveyDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const mayApprove = approvalAllowed(draft.surveyorName, { name: person?.full_name, owner, duty: can('approve') });

  // Sent for sampling: the lab takes over and nobody has to select the farm (owner, 23 Dec 2026).
  const toSample = needsSample(draft.samplingStatus);
  const sent = toSample && draft.toLab.send === 'YES';

  // What still has to be filled on this step, by its label. Empty = can go on.
  const missing = (): string[] => {
    const m: string[] = [];
    if (step === 1) {
      if (!draft.farmer) m.push(t('trace.kind.farmer'));
      if (draft.farmer && draft.plotName.trim() === '') m.push(t('plot.name'));
      if (draft.surveyorName.trim() === '') m.push(t('grower.surveyor'));
    }
    if (step === 2) {
      if (validateBrix(parseNumeric(draft.brix))) m.push(t('inspection.brix'));
      if (validateBerryDiameter(parseNumeric(draft.berryDiameter))) m.push(t('inspection.berryDiameter'));
      if (draft.colorRating === '') m.push(t('inspection.colorRating'));
    }
    if (step === 3) {
      const n = plantNumbers(draft);
      if (Number.isNaN(n.plantCount)) m.push(t('plants.count'));
      if (Number.isNaN(n.plantsPerVine)) m.push(t('plants.perVine'));
      if (Number.isNaN(n.bunches)) m.push(t('review.bunchesPerVine'));
      if (Number.isNaN(n.tons)) m.push(t('review.yield'));
    }
    if (step === 4 && draft.photoUri === null) m.push(t('media.needPhoto'));
    if (step === 5) {
      const ask = toSample ? sendMissing(draft.toLab) : null;
      if (ask) m.push(t(ask).replace('?', ''));
      if (mayApprove && !sent && !draft.approval) m.push(t('finish.approve').replace('?', ''));
      if (!draft.next.choice) m.push(t('visit.next'));
    }
    return m;
  };

  const goNext = () => {
    if (step === 1) setGrowerError(draft.farmer ? undefined : t('error.selectGrower'));
    if (missing().length > 0) {
      setTriedNext(true);
      return;
    }
    setTriedNext(false);
    setStep((s) => Math.min(s + 1, TOTAL_STEPS));
  };

  const goBack = () => {
    setTriedNext(false);
    setStep((s) => Math.max(s - 1, 1));
  };

  const resetForm = () => {
    keep.restart();
    setDraft(fresh());
    setStep(1);
    setSavedMessage(null);
    setTriedNext(false);
  };

  const missingNow = triedNext ? missing() : [];

  const handleSave = async () => {
    if (!draft.farmer || !draft.next.choice || missing().length > 0) {
      setTriedNext(true);
      return;
    }
    setSaving(true);
    const day = localDay(draft.inspectionDate.toISOString());
    try {
      const surveyId = newSurveyId();
      const n = plantNumbers(draft);
      await insertFieldSurvey({
        survey_id: surveyId,
        farmer_id: draft.farmer.farmer_id,
        surveyor_user_id: draft.surveyorName,
        inspection_date: day,
        pulp_brix: parseNumeric(draft.brix) ?? 0,
        berry_diameter_mm: parseNumeric(draft.berryDiameter) ?? 0,
        color_rating: draft.colorRating,
        visual_defects: draft.defects.join(','),
        estimated_yield_tons: n.tons,
        expected_harvest_date: draft.harvestDate || null,
        // A copy that cannot be made never stops the survey from being saved.
        photo_local_uri: draft.photoUri && (await keepPhoto(draft.photoUri).catch(() => draft.photoUri)),
        photo_compressed_url: null,
        gps_lat: draft.gpsLat,
        gps_lng: draft.gpsLng,
        // The laboratory fills these in later.
        lab_sample_id: null,
        lab_name: null,
        pcra_pdf_local_uri: null,
        pcra_pdf_name: null,
        pcra_pdf_url: null,
        pcra_status: 'PENDING',
        bunches_per_vine: n.bunches,
        approx_total_bunches: totalBunches(n.plantCount, n.bunches),
        plants_per_vine: n.plantsPerVine,
        plant_spacing: draft.spacing.trim() || null,
        plant_count: n.plantCount,
        sampling_status: draft.samplingStatus || null,
        plot_name: draft.plotName.trim(),
        spray_schedule: draft.spray || null,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      const approved = sent || (mayApprove && draft.approval === 'NOW');
      if (approved) await applyReview(surveyId, 'APPROVED', null, person?.full_name ?? draft.surveyorName.trim());
      if (sent) await saveLabSample({ ...emptySample(surveyId), lab_name: draft.toLab.lab.trim(), recorded_by: draft.surveyorName.trim() || null });
      await insertFarmVisit({
        visit_id: newSurveyId(),
        survey_id: surveyId,
        kind: 'PLAN',
        visit_date: day,
        pulp_brix: null,
        berry_diameter_mm: null,
        notes: null,
        next_date: nextDateFor(draft.next.choice, day, draft.next.picked, null),
        recorded_by: draft.surveyorName.trim() || null,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      await keep.done();
      await sync.refreshPendingCount();
      setSavedFor(farmTitle({ farmer_full_name: draft.farmer.full_name, plot_name: draft.plotName }));
      setSavedNext(sent ? 'survey.savedSent' : approved ? 'survey.savedApproved' : 'survey.savedNext');
      // Keep the key, not the text, so a language switch afterwards still translates it.
      setSavedMessage('survey.savedFor');
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      setSavedMessage(null);
      throw e;
    } finally {
      setSaving(false);
    }
  };

  if (addingFarmer) {
    return (
      <FarmerForm
        onCancel={() => setAddingFarmer(false)}
        onSaved={async (farmer) => {
          setAddingFarmer(false);
          // The survey starts with the new farmer chosen.
          setDraft((prev) => draftForAddedFarmer(prev, farmer));
          setStep(1);
          await sync.refreshPendingCount();
          if (sync.isOnline) sync.syncNow();
        }}
      />
    );
  }

  return (
    <FormScope draft={keep}>
    <View style={[styles.screen, { backgroundColor: colors.surface }]}>
      {step === 1 && (
        <GrowerStep
          draft={draft}
          update={update}
          stepIndex={1}
          totalSteps={TOTAL_STEPS}
          error={growerError}
          onAddFarmer={() => setAddingFarmer(true)}
        />
      )}
      {step === 2 && (
        <InspectionStep draft={draft} update={update} stepIndex={2} totalSteps={TOTAL_STEPS} />
      )}
      {step === 3 && <PlantsStep draft={draft} update={update} stepIndex={3} totalSteps={TOTAL_STEPS} />}
      {step === 4 && (
        <MediaStep
          draft={draft}
          update={update}
          stepIndex={4}
          totalSteps={TOTAL_STEPS}
          onSkip={() => {
            setTriedNext(false);
            setStep(5);
          }}
        />
      )}
      {step === 5 && savedMessage && (
        <SavedState
          key={savedFor}
          message={t(savedMessage, { name: savedFor })}
          next={t(savedNext)}
          nextDuty={savedNext === 'survey.savedNext' ? 'approve' : undefined}
          onDone={() => {
            resetForm();
            onOpenFarms();
          }}
          doneLabel={t('survey.openFarms')}
          secondary={{ label: t('nav.newSurvey'), onPress: resetForm }}
        />
      )}
      {step === 5 && !savedMessage && <FinishStep draft={draft} update={update} stepIndex={5} totalSteps={TOTAL_STEPS} mayApprove={mayApprove} />}

      {missingNow.length > 0 && (
        <View style={[styles.missing, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
          <Text accessibilityLiveRegion="polite" style={[TYPE.bodyStrong, { color: colors.statusRejected }]}>
            {t('nav.fillFirst', { fields: missingNow.join(', ') })}
          </Text>
        </View>
      )}
      {!(step === 5 && savedMessage) && (
        <ActionBar>
          {step > 1 ? (
            <PrimaryButton label={t('nav.back')} onPress={goBack} variant="outline" style={actionBarButton} />
          ) : (
            <ActionBarSpacer />
          )}
          {step < TOTAL_STEPS ? (
            <PrimaryButton label={t('nav.next')} onPress={goNext} style={actionBarButton} />
          ) : (
            <PrimaryButton label={t('nav.save')} onPress={handleSave} loading={saving} style={actionBarButton} />
          )}
        </ActionBar>
      )}
    </View>
    </FormScope>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  missing: { borderTopWidth: 1, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
});
