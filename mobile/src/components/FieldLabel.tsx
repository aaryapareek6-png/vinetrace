import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPE, font } from '../theme/tokens';

interface Props {
  label: string;
  hint?: string;
  required?: boolean;
}

/** Label (and optional hint) above a field. Errors render under the field — see FieldError. */
export function FieldLabel({ label, hint, required }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[TYPE.label, { color: colors.text }]}>
        {label}
        {required ? <Text style={{ color: colors.statusRejected }}> *</Text> : null}
      </Text>
      {hint ? <Text style={[TYPE.small, styles.hint, { color: colors.textMuted }]}>{hint}</Text> : null}
    </View>
  );
}

export function FieldError({ error }: { error?: string }) {
  const { colors } = useTheme();
  if (!error) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={[TYPE.small, font('strong'), styles.error, { color: colors.statusRejected }]}>
      {error}
    </Text>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 6 },
  hint: { marginTop: 2 },
  error: { marginTop: SPACING.xs },
});
