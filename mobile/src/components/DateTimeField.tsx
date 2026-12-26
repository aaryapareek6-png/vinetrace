// Same shape as DateField, but captures date + time together — replaces
// "capture now"-only buttons on screens like Harvest and Cold Chain so a
// past date/time can be entered too (needed for backfilling old records).
//
// Phone version (native picker). The browser version is DateTimeField.web.tsx.

import React, { useState } from 'react';
import { Platform } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { PickerFieldShell } from './PickerFieldShell';
import { formatDisplayDateTime } from '../lib/format';

interface Props {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  error?: string;
  required?: boolean;
}

export function DateTimeField({ label, value, onChange, error, required }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <PickerFieldShell
      label={label}
      value={formatDisplayDateTime(value)}
      icon="clock-outline"
      onPress={() => setOpen(true)}
      error={error}
      required={required}
    >
      {open && (
        <DateTimePicker
          value={value}
          mode="datetime"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(_event, selected) => {
            setOpen(Platform.OS === 'ios');
            if (selected) onChange(selected);
          }}
        />
      )}
    </PickerFieldShell>
  );
}
