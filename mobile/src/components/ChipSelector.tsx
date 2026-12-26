// Option picker (single or multi). Rectangular options: outlined when not
// picked, solid brand green when picked. For multi-select, a picked option
// also gets a check icon so the state doesn't rely on colour alone.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { FieldError, FieldLabel } from './FieldLabel';
import { MIN_TAP_TARGET, RADIUS, SPACING, font } from '../theme/tokens';

export interface ChipOption {
  key: string;
  label: string;
}

interface Props {
  label: string;
  options: ChipOption[];
  selected: string[];
  onChange: (keys: string[]) => void;
  multi?: boolean;
  error?: string;
  hint?: string;
  required?: boolean;
  /**
   * Short options (grid letters, numbers) share one row in equal widths
   * instead of wrapping, with a smaller check mark.
   */
  oneRow?: boolean;
}

export function ChipSelector({ label, options, selected, onChange, multi = false, error, hint, required, oneRow }: Props) {
  const { colors } = useTheme();

  const toggle = (key: string) => {
    if (!multi) {
      onChange([key]);
      return;
    }
    onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  };

  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} hint={hint} required={required} />
      <View style={[styles.row, oneRow && styles.oneRow]} accessibilityRole={multi ? undefined : 'radiogroup'}>
        {options.map((opt) => {
          const isSelected = selected.includes(opt.key);
          return (
            <Pressable
              key={opt.key}
              accessibilityRole={multi ? 'checkbox' : 'radio'}
              accessibilityState={multi ? { checked: isSelected } : { selected: isSelected }}
              onPress={() => toggle(opt.key)}
              style={({ pressed }) => [
                styles.option,
                oneRow && styles.optionOneRow,
                {
                  backgroundColor: isSelected
                    ? pressed
                      ? colors.fillPressed
                      : colors.fill
                    : pressed
                      ? colors.pressed
                      : colors.surface,
                  borderColor: isSelected ? colors.fillPressed : error ? colors.statusRejected : colors.borderStrong,
                },
              ]}
            >
              {multi && isSelected ? (
                <MaterialCommunityIcons
                  name="check"
                  size={oneRow ? 14 : 18}
                  color={colors.onFill}
                  style={oneRow ? styles.checkSmall : styles.check}
                />
              ) : null}
              <Text
                style={[
                  styles.text,
                  font(isSelected ? 'strong' : 'medium'),
                  { color: isSelected ? colors.onFill : colors.text },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FieldError error={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  option: {
    minHeight: MIN_TAP_TARGET,
    // A long option goes onto a second line instead of off the screen.
    maxWidth: '100%',
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { marginRight: 6 },
  oneRow: { flexWrap: 'nowrap' },
  optionOneRow: { flex: 1, minWidth: 0, paddingHorizontal: 2 },
  checkSmall: { marginRight: 2 },
  text: { fontSize: 15, flexShrink: 1 },
});
