// "Next visit": after 2, 3 or 4 weeks, another date, or no more visits. Tapped
// at the end of the survey, on approval and after each visit. Never picked for
// them: the gap is the visitor's decision.

import React from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { TYPE } from '../theme/tokens';
import { ChipSelector } from './ChipSelector';
import { DateField } from './DateField';
import { nextDateFor, type NextChoice, type NextPick } from '../lib/visits';
import { localDay } from '../lib/packing';
import { formatStoredDate } from '../lib/format';

interface Props {
  value: NextPick;
  onChange: (v: NextPick) => void;
  /** 'YYYY-MM-DD' the weeks are counted from. */
  from: string;
  /** A date already set, offered as "Keep". */
  keep?: string | null;
  hint?: string;
  required?: boolean;
  error?: string;
}

export function NextVisitField({ value, onChange, from, keep, hint, required, error }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const options: Array<{ key: NextChoice; label: string }> = [
    ...(keep ? [{ key: 'KEEP' as const, label: t('visit.keep', { date: formatStoredDate(keep) }) }] : []),
    { key: 'W2', label: t('visit.weeks', { n: 2 }) },
    { key: 'W3', label: t('visit.weeks', { n: 3 }) },
    { key: 'W4', label: t('visit.weeks', { n: 4 }) },
    { key: 'DATE', label: t('visit.otherDate') },
    { key: 'NONE', label: t('visit.noMore') },
  ];
  const next = value.choice ? nextDateFor(value.choice, from, value.picked, keep ?? null) : null;
  return (
    <>
      <ChipSelector
        label={t('visit.next')}
        hint={hint}
        options={options}
        selected={value.choice ? [value.choice] : []}
        onChange={(k) => k[0] && onChange({ ...value, choice: k[0] as NextChoice })}
        required={required}
        error={error}
      />
      {value.choice === 'DATE' && (
        <DateField label={t('visit.nextDate')} value={new Date(`${value.picked}T00:00:00`)} onChange={(d) => onChange({ ...value, picked: localDay(d.toISOString()) })} required />
      )}
      {next && value.choice !== 'DATE' && <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{formatStoredDate(next)}</Text>}
    </>
  );
}
