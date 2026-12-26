// The harvest plan of a bought farm: the date, the crates to take, and who
// looks after it (owner, 22 Dec 2026: fix the date and the crates; each truck
// then gets its own gate pass, lib/gatePass.ts). One short page. The same
// form changes a saved plan; dates move, so nothing here is final.

import React, { useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { SPACING } from '../../theme/tokens';
import { parseNumeric, validateNonNegative } from '../../lib/validation';
import { applyRecordEdit, insertPreHarvestSurvey } from '../../lib/db';
import { EDIT_SCHEMAS } from '../../lib/editing';
import { newSurveyId } from '../../lib/id';
import { farmTitle } from '../../lib/farm';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { addDays } from '../../lib/visits';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import type { FieldSurveyWithFarmer, PreHarvestSurveyRecord, VehicleType } from '../../lib/types';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';

interface Props {
  survey: FieldSurveyWithFarmer;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
  /** Skip the plan and go straight to recording the harvest trip. */
  onSkip?: () => void;
  /** The saved plan, to change it. */
  plan?: PreHarvestSurveyRecord;
  /** After saving; without it a "Saved" page shows. */
  onSaved?: () => Promise<void>;
}

const whole = (s: string) => {
  const n = parseNumeric(s);
  return n === null ? null : Math.round(n);
};

export function PreHarvestScreen({ survey, sync, onDone, onSkip, draftInfo, plan, onSaved }: Props) {
  const { t } = useI18n();
  const today = localDay(workNowIso());
  const [x, setX] = useState(() => ({
    day: plan?.scheduled_harvest_date.slice(0, 10) ?? addDays(today, 1),
    pickDate: !!plan,
    crates: plan?.planned_crates == null ? '' : String(plan.planned_crates),
    responsible: plan?.responsible_person ?? '',
    vehicle: (plan?.vehicle_type ?? '') as VehicleType | '',
    men: plan?.number_of_men == null ? '' : String(plan.number_of_men),
    notes: plan?.notes ?? '',
  }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const set = (patch: Partial<typeof x>) => setX((p) => ({ ...p, ...patch }));
  const keep = useDraft(draftInfo, x, (v) => {
    // A form left unsaved before 22 Dec 2026 had other boxes.
    const old = (v as unknown as { draft?: { responsiblePerson?: string; numberOfMen?: string; notes?: string } }).draft;
    if (old) set({ responsible: old.responsiblePerson ?? '', men: old.numberOfMen ?? '', notes: old.notes ?? '' });
    else set(v);
  });

  const cratesError = x.crates.trim() ? validateNonNegative(parseNumeric(x.crates)) : null;
  const menError = x.men.trim() ? validateNonNegative(parseNumeric(x.men)) : null;
  const ok = !cratesError && !menError;
  const quick = [0, 1, 2, 3].map((n) => addDays(today, n));

  const save = async () => {
    if (saving || !ok || (!plan && !survey.sampling_purchase_id)) return;
    setSaving(true);
    setError(undefined);
    try {
      const values = {
        scheduled_harvest_date: x.day,
        planned_crates: whole(x.crates),
        responsible_person: x.responsible.trim(),
        vehicle_type: x.vehicle || null,
        number_of_men: whole(x.men),
        notes: x.notes.trim() || null,
      };
      if (plan) {
        const text = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
        const before = { ...plan, scheduled_harvest_date: plan.scheduled_harvest_date.slice(0, 10) };
        const changes = (Object.keys(values) as Array<keyof typeof values>)
          .filter((c) => text(before[c]) !== text(values[c]))
          .map((c) => ({ col: c, value: values[c], oldText: text(before[c]), newText: text(values[c]) }));
        await applyRecordEdit(EDIT_SCHEMAS.harvestPlan, plan.pre_harvest_id, changes, null);
      } else {
        await insertPreHarvestSurvey({
          ...values,
          pre_harvest_id: newSurveyId(),
          sampling_purchase_id: survey.sampling_purchase_id as string,
          standard_procedures: null,
          harvest_days_from_now: null,
          gate_pass_number: null,
          gate_pass_issued: false,
          sync_status: 'PENDING_SYNC',
          created_at: new Date().toISOString(),
        });
      }
      await keep.done();
      if (onSaved) return await onSaved();
      await sync.refreshPendingCount();
      setSaved(true);
      if (sync.isOnline) sync.syncNow();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return <SavedState message={t('preHarvest.savedLocally')} next={t('next.gatePass')} nextDuty="harvest" onDone={onDone} />;
  }

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t('preHarvest.title')} description={farmTitle(survey)} />
        <ChipSelector
          label={t('preHarvest.scheduledDate')}
          options={[
            { key: quick[0], label: t('labs.today') },
            { key: quick[1], label: t('labs.tomorrow') },
            { key: quick[2], label: formatStoredDate(quick[2]) },
            { key: quick[3], label: formatStoredDate(quick[3]) },
            { key: 'DATE', label: t('visit.otherDate') },
          ]}
          selected={[x.pickDate ? 'DATE' : x.day]}
          onChange={(k) => set(k[0] === 'DATE' ? { pickDate: true } : { pickDate: false, day: k[0] })}
        />
        {x.pickDate && <DateField label={t('preHarvest.scheduledDate')} value={new Date(`${x.day}T00:00:00`)} onChange={(d) => set({ day: localDay(d.toISOString()) })} />}
        <TextInputField
          label={t('preHarvest.plannedCrates')}
          hint={t('preHarvest.plannedCratesHint')}
          value={x.crates}
          onChangeText={(v) => set({ crates: v })}
          keyboardType="number-pad"
          maxLength={6}
          error={cratesError ? t(cratesError) : undefined}
        />
        <TextInputField label={t('preHarvest.responsiblePerson')} recent="people" autoFillMe={false} value={x.responsible} onChangeText={(v) => set({ responsible: v })} maxLength={128} />
        <ChipSelector
          label={t('preHarvest.vehicleType')}
          options={[
            { key: 'INTERNAL', label: t('vehicle.internal') },
            { key: 'EXTERNAL', label: t('vehicle.external') },
          ]}
          selected={x.vehicle ? [x.vehicle] : []}
          onChange={(k) => set({ vehicle: (k[0] as VehicleType) ?? '' })}
        />
        <TextInputField label={t('preHarvest.numberOfMen')} value={x.men} onChangeText={(v) => set({ men: v })} keyboardType="number-pad" maxLength={4} error={menError ? t(menError) : undefined} />
        <TextInputField label={t('preHarvest.notes')} value={x.notes} onChangeText={(v) => set({ notes: v })} />
        {onSkip && <PrimaryButton label={t('preHarvest.skip')} onPress={() => keep.done().then(onSkip)} variant="text" style={{ marginBottom: SPACING.md }} />}
        <FieldError error={error} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={save} loading={saving} disabled={!ok} style={actionBarButton} />
      </ActionBar>
    </FormScope>
  );
}
