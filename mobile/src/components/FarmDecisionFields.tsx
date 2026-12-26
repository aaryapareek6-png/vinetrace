// Approve the plot and fix its rate, in one place (owner, 25 Dec 2026). Used on
// a farm visit and on the farm's own decision page. Rules: lib/farmDecision.ts.

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ChipSelector } from './ChipSelector';
import { TextInputField } from './TextInputField';
import { decisionProblems, type FarmDecision } from '../lib/farmDecision';

interface Props {
  value: FarmDecision;
  onChange: (d: FarmDecision) => void;
  /** On a visit "Not yet" is an answer too. */
  mayWait?: boolean;
  showErrors?: boolean;
}

export function FarmDecisionFields({ value, onChange, mayWait, showErrors }: Props) {
  const { t } = useI18n();
  const problems = decisionProblems(value);
  // A wrong number is said at once; an empty box only after Save was tapped.
  const show = (key: string | undefined) => (key && (showErrors || key !== 'edit.required') ? t(key) : undefined);
  return (
    <>
      <ChipSelector
        label={t('purchase.ask')}
        options={[
          { key: 'BOUGHT', label: t('purchase.approve') },
          { key: 'NOT_BOUGHT', label: t('purchase.refuse') },
          ...(mayWait ? [{ key: 'WAIT', label: t('purchase.wait') }] : []),
        ]}
        selected={value.decision ? [value.decision] : mayWait ? ['WAIT'] : []}
        onChange={(keys) => keys[0] && onChange({ ...value, decision: keys[0] === 'WAIT' ? '' : (keys[0] as FarmDecision['decision']) })}
        required={!mayWait}
      />
      {value.decision === 'BOUGHT' && (
        <TextInputField
          label={t('purchase.ratePerKg')}
          value={value.rate}
          onChangeText={(rate) => onChange({ ...value, rate })}
          keyboardType="decimal-pad"
          maxLength={8}
          error={show(problems.rate)}
          required
        />
      )}
      {value.decision === 'NOT_BOUGHT' && (
        <TextInputField
          label={t('purchase.reason')}
          value={value.reason}
          onChangeText={(reason) => onChange({ ...value, reason })}
          error={show(problems.reason)}
          required
        />
      )}
    </>
  );
}
