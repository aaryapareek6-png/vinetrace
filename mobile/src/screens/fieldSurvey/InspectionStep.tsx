// Screen 2B — Crop Agronomy Inspection.

import React from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { StepProgress } from '../../components/StepProgress';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { COLOR_RATING_OPTIONS, DEFECT_OPTIONS } from '../../data/options';
import { toggleSeen } from '../../lib/seen';
import { parseNumeric, validateBrix, validateBerryDiameter } from '../../lib/validation';
import { SurveyDraft } from './types';

interface Props {
  draft: SurveyDraft;
  update: (patch: Partial<SurveyDraft>) => void;
  stepIndex: number;
  totalSteps: number;
}

export function InspectionStep({ draft, update, stepIndex, totalSteps }: Props) {
  const { t } = useI18n();

  const brixError = validateBrix(parseNumeric(draft.brix));
  const diameterError = validateBerryDiameter(parseNumeric(draft.berryDiameter));

  const toggleDefect = (keys: string[]) => update({ defects: toggleSeen(draft.defects, keys) });

  return (
    <Page surface>
      <StepProgress current={stepIndex} total={totalSteps} title={t('step.inspection.title')} />

      <TextInputField
        label={t('inspection.brix')}
        hint={t('inspection.brixHint')}
        error={draft.brix !== '' ? (brixError ? t(brixError) : undefined) : undefined}
        value={draft.brix}
        onChangeText={(v) => update({ brix: v })}
        keyboardType="decimal-pad"
        required
      />

      <TextInputField
        label={t('inspection.berryDiameter')}
        hint={t('inspection.berryDiameterHint')}
        error={draft.berryDiameter !== '' ? (diameterError ? t(diameterError) : undefined) : undefined}
        value={draft.berryDiameter}
        onChangeText={(v) => update({ berryDiameter: v })}
        keyboardType="decimal-pad"
        required
      />

      <ChipSelector
        label={t('inspection.colorRating')}
        options={COLOR_RATING_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={draft.colorRating ? [draft.colorRating] : []}
        onChange={(keys) => update({ colorRating: keys[0] ?? '' })}
        required
      />

      <ChipSelector
        label={t('inspection.defects')}
        options={DEFECT_OPTIONS.map((o) => ({ key: o.key, label: t(o.labelKey) }))}
        selected={draft.defects}
        onChange={toggleDefect}
        multi
      />
    </Page>
  );
}
