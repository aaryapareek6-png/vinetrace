// Browser-only date / date+time input, shared by DateField.web.tsx and
// DateTimeField.web.tsx. @react-native-community/datetimepicker has no web
// implementation (it renders nothing), so on localhost the fields use the
// browser's own <input type="date"> / <input type="datetime-local">, styled
// to match the other input fields.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { isDarkTheme, useTheme } from '../theme/ThemeContext';
import { FieldError, FieldLabel } from './FieldLabel';
import { MIN_TAP_TARGET, RADIUS, SPACING, font } from '../theme/tokens';

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateValue(d: Date): string {
  // Four-digit year always: while a year is being typed the browser passes
  // part-years (2, 20, 201); "2-03-01" is not a valid value and resets the box.
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDateTimeValue(d: Date): string {
  return `${toDateValue(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Props {
  kind: 'date' | 'datetime-local';
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  error?: string;
  required?: boolean;
}

export function WebDateInput({ kind, label, value, onChange, error, required }: Props) {
  const { colors, themeName } = useTheme();
  const fmt = kind === 'date' ? toDateValue : toDateTimeValue;

  const handleChange = (e: { target: { value: string } }) => {
    const raw = e.target.value;
    if (!raw) return; // cleared — keep the previous value, the field is never empty
    const [datePart, timePart] = raw.split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    const next = new Date(value);
    next.setFullYear(y, m - 1, d);
    if (timePart) {
      const [hh, mm] = timePart.split(':').map(Number);
      next.setHours(hh, mm, 0, 0);
    }
    if (!Number.isNaN(next.getTime())) onChange(next);
  };

  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} required={required} />
      {React.createElement('input', {
        type: kind,
        value: fmt(value),
        onChange: handleChange,
        'aria-label': label,
        style: {
          minHeight: MIN_TAP_TARGET,
          boxSizing: 'border-box',
          width: '100%',
          borderStyle: 'solid',
          borderWidth: error ? 2 : 1,
          borderColor: error ? colors.statusRejected : colors.borderStrong,
          borderRadius: RADIUS.md,
          paddingLeft: SPACING.md,
          paddingRight: SPACING.md,
          fontSize: 16,
          fontFamily: font('regular').fontFamily ?? 'inherit',
          color: colors.text,
          backgroundColor: colors.surface,
          // Native calendar/clock icon follows the theme's light/dark mode.
          colorScheme: isDarkTheme(themeName) ? 'dark' : 'light',
          outlineColor: colors.primary,
        },
      })}
      <FieldError error={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
});
