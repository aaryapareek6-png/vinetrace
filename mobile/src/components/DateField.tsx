// Section 13.1: "every data-entry screen needs an explicit, editable
// date/time field ... instead of silently defaulting to 'now'." Defaults to
// today but is always changeable, since backfilling last year's data means
// this field will routinely be set to a past date.
//
// Phone version (native picker). The browser version is DateField.web.tsx.

import React, { useState } from 'react';
import { Platform } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { PickerFieldShell } from './PickerFieldShell';
import { formatDisplayDate } from '../lib/format';

interface Props {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  error?: string;
  required?: boolean;
}

export function DateField({ label, value, onChange, error, required }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <PickerFieldShell
      label={label}
      value={formatDisplayDate(value)}
      icon="calendar-blank-outline"
      onPress={() => setOpen(true)}
      error={error}
      required={required}
    >
      {open && (
        <DateTimePicker
          value={value}
          mode="date"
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
