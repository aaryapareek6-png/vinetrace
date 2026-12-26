// Which plot of the farmer: tap a name used before or the next "Plot N"; only
// "Another name" needs typing. Each plot has its own rate, so it needs a name.

import React, { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ChipSelector } from './ChipSelector';
import { TextInputField } from './TextInputField';
import { plotChoices } from '../lib/farm';
import { formatStoredDate } from '../lib/format';

const OTHER = '__other';

interface Props {
  value: string;
  onChange: (name: string) => void;
  /** The farmer's named plots, with the day each was last surveyed. */
  used: Array<{ plot_name: string; last: string }>;
  /** A new survey: say so when this plot already has one. */
  sayUsed?: boolean;
  required?: boolean;
  error?: string;
}

export function PlotField({ value, onChange, used, sayUsed, required, error }: Props) {
  const { t } = useI18n();
  const names = plotChoices(used.map((u) => u.plot_name));
  const [typing, setTyping] = useState(false);
  const other = typing || (value !== '' && !names.includes(value));
  const before = sayUsed ? used.find((u) => u.plot_name === value) : undefined;
  return (
    <>
      <ChipSelector
        label={t('plot.which')}
        hint={before ? t('plot.already', { plot: value, date: formatStoredDate(before.last) }) : undefined}
        options={[...names.map((n) => ({ key: n, label: n })), { key: OTHER, label: t('plot.other') }]}
        selected={other ? [OTHER] : value ? [value] : []}
        onChange={(k) => {
          setTyping(k[0] === OTHER);
          onChange(k[0] === OTHER ? '' : k[0]);
        }}
        required={required}
        error={other ? undefined : error}
      />
      {other && <TextInputField label={t('plot.name')} value={value} onChangeText={onChange} maxLength={64} required={required} error={error} />}
    </>
  );
}
