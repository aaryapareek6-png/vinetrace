// The look shared by every "tap to choose" field (date, date+time, select):
// same box as a text input, value on the left, a small icon on the right
// saying what kind of picker opens.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FieldError, FieldLabel } from './FieldLabel';
import { MIN_TAP_TARGET, RADIUS, SPACING, font } from '../theme/tokens';

interface Props {
  label: string;
  value: string;
  placeholder?: boolean;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  onPress: () => void;
  error?: string;
  required?: boolean;
  hint?: string;
  children?: React.ReactNode;
}

export function PickerFieldShell({ label, value, placeholder, icon, onPress, error, required, hint, children }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} hint={hint} required={required} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        onPress={onPress}
        style={({ pressed }) => [
          styles.box,
          {
            borderColor: error ? colors.statusRejected : colors.borderStrong,
            borderWidth: error ? 2 : 1,
            backgroundColor: pressed ? colors.pressed : colors.surface,
          },
        ]}
      >
        <Text style={[styles.value, font('regular'), { color: placeholder ? colors.textMuted : colors.text }]} numberOfLines={1}>
          {value}
        </Text>
        <MaterialCommunityIcons name={icon} size={20} color={colors.textMuted} />
      </Pressable>
      <FieldError error={error} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  box: {
    minHeight: MIN_TAP_TARGET,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  value: { flex: 1, fontSize: 16 },
});
