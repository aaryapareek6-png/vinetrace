// A gate pass for one truck (lib/gatePass.ts). Only the pass number is needed
// to save; the lab seals and the usual instructions are filled in already.

import React, { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ChipSelector } from '../../components/ChipSelector';
import { DateField } from '../../components/DateField';
import { TextInputField } from '../../components/TextInputField';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { useSaveCheck } from '../../components/SaveCheck';
import { saveGatePass, suggestNextPassNumber } from '../../lib/db';
import { HARVEST_STEP_KEYS, harvestStepsOf, passWarnings, storeHarvestSteps } from '../../lib/gatePass';
import { farmTitle } from '../../lib/farm';
import { addDays } from '../../lib/visits';
import { localDay } from '../../lib/packing';
import { workNowIso } from '../../lib/clock';
import { formatStoredDate } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { parseNumeric, validateNonNegative } from '../../lib/validation';
import { FormScope, useDraft } from '../../lib/useDraft';
import type { FieldSurveyWithFarmer, GatePassRecord, GatePassRow } from '../../lib/types';

interface Props {
  farm: FieldSurveyWithFarmer;
  /** The pass to change, or a new one with what is already known. */
  pass: GatePassRecord;
  isNew: boolean;
  others: GatePassRow[];
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const textOrNull = (s: string) => s.trim() || null;

export function GatePassForm({ farm, pass, isNew, others, onBack, onSaved }: Props) {
  const { t } = useI18n();
  const { person } = useAuth();
  const today = localDay(workNowIso());
  const quick = [0, 1, 2].map((n) => addDays(today, n));
  const [x, setX] = useState(() => ({
    no: pass.pass_no,
    day: pass.pass_date,
    pickDate: !quick.includes(pass.pass_date),
    truck: pass.truck_no ?? '',
    driver: pass.driver_name ?? '',
    phone: pass.driver_phone ?? '',
    crates: pass.crates === null ? '' : String(pass.crates),
    seal: pass.lab_seal ?? '',
    steps: harvestStepsOf(pass.instructions) as string[],
    note: pass.instructions_note ?? '',
  }));
  const set = (patch: Partial<typeof x>) => setX((p) => ({ ...p, ...patch }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const check = useSaveCheck();
  const keep = useDraft(
    isNew ? { key: `gate:${farm.survey_id}`, titleKey: 'todo.gatePass', detail: farmTitle(farm), open: { kind: 'harvest', surveyId: farm.survey_id } } : undefined,
    x,
    (v) => set(v)
  );
  useEffect(() => {
    if (isNew) suggestNextPassNumber().then((n) => setX((p) => (p.no ? p : { ...p, no: n })));
  }, [isNew]);

  const crates = x.crates.trim() ? parseNumeric(x.crates) : null;
  const cratesError = x.crates.trim() ? validateNonNegative(crates) : null;
  const ok = x.no.trim() !== '' && !cratesError;
  const record: GatePassRecord = {
    ...pass,
    pass_no: x.no.trim(),
    pass_date: x.day,
    truck_no: textOrNull(x.truck),
    driver_name: textOrNull(x.driver),
    driver_phone: textOrNull(x.phone),
    crates: crates === null ? null : Math.round(crates),
    lab_seal: textOrNull(x.seal),
    instructions: storeHarvestSteps(x.steps),
    instructions_note: textOrNull(x.note),
    recorded_by: person?.full_name ?? pass.recorded_by,
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await saveGatePass(record);
      await keep.done();
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };
  const warnings = async () =>
    passWarnings(record, others).map((w) => t(`gate.warn.${w}`, { no: record.pass_no, truck: record.truck_no ?? '' }));

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t(isNew ? 'gate.give' : 'gate.change')} description={farmTitle(farm)} />
        <TextInputField label={t('gate.col.pass_no')} value={x.no} onChangeText={(v) => set({ no: v })} maxLength={16} required />
        <ChipSelector
          label={t('gate.col.pass_date')}
          options={[
            { key: quick[0], label: t('labs.today') },
            { key: quick[1], label: t('labs.tomorrow') },
            { key: quick[2], label: formatStoredDate(quick[2]) },
            { key: 'DATE', label: t('visit.otherDate') },
          ]}
          selected={[x.pickDate ? 'DATE' : x.day]}
          onChange={(k) => set(k[0] === 'DATE' ? { pickDate: true } : { pickDate: false, day: k[0] })}
        />
        {x.pickDate && <DateField label={t('gate.col.pass_date')} value={new Date(`${x.day}T00:00:00`)} onChange={(d) => set({ day: localDay(d.toISOString()) })} />}
        <TextInputField label={t('gate.col.truck_no')} recent="vehicle" value={x.truck} onChangeText={(v) => set({ truck: v })} maxLength={20} autoCapitalize="characters" />
        <TextInputField label={t('gate.col.driver_name')} recent="driver" value={x.driver} onChangeText={(v) => set({ driver: v })} maxLength={128} />
        <TextInputField label={t('gate.col.driver_phone')} value={x.phone} onChangeText={(v) => set({ phone: v })} keyboardType="phone-pad" maxLength={20} />
        <TextInputField label={t('gate.col.crates')} value={x.crates} onChangeText={(v) => set({ crates: v })} keyboardType="number-pad" maxLength={6} error={cratesError ? t(cratesError) : undefined} />
        <TextInputField label={t('gate.col.lab_seal')} hint={isNew && pass.lab_seal ? t('gate.labSealHint') : undefined} value={x.seal} onChangeText={(v) => set({ seal: v })} maxLength={160} />
        <ChipSelector
          label={t('gate.col.instructions')}
          hint={t('labs.tellLabHint')}
          options={HARVEST_STEP_KEYS.map((k) => ({ key: k, label: t(`gate.step.${k}`) }))}
          selected={x.steps}
          onChange={(steps) => set({ steps })}
          multi
        />
        <TextInputField label={t('gate.col.instructions_note')} value={x.note} onChangeText={(v) => set({ note: v })} maxLength={256} />
        <FieldError error={error} />
      </Page>
      <ActionBar missing={!ok}>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onBack)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('mat.save')} onPress={() => ok && !saving && check.run(warnings, save)} loading={saving || check.checking} disabled={!ok} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}
