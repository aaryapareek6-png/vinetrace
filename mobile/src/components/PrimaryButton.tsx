// The app's only button. Three looks:
//   primary  — solid lime with charcoal text (as on the company website), for the
//              one main action on a screen
//   outline  — ink border and text, for secondary actions (Back, Retake)
//   text     — no box at all, for low-weight actions (Clear dates, Change)
// Flat: no shadow, no bevel, no icon, no arrow. Pressed = darker fill.
// 'secondary' is kept as an alias of 'outline' for older call sites.

import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { MIN_TAP_TARGET, RADIUS, SPACING, TYPE } from '../theme/tokens';
import { reportError } from '../lib/reportError';

interface Props {
  label: string;
  /**
   * May return a promise (a save). While it runs, further taps are ignored,
   * so a quick double tap never saves twice; if it fails, the error is shown.
   */
  onPress: () => unknown;
  variant?: 'primary' | 'secondary' | 'outline' | 'text';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

export function PrimaryButton({ label, onPress, variant = 'primary', disabled, loading, style }: Props) {
  const { colors } = useTheme();
  const kind = variant === 'secondary' ? 'outline' : variant;
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const inactive = disabled || loading || busy;

  const press = () => {
    if (running.current) return;
    let result: unknown;
    try {
      result = onPress();
    } catch (e) {
      reportError(e);
      return;
    }
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      running.current = true;
      setBusy(true);
      (result as Promise<unknown>)
        .catch(reportError)
        .finally(() => {
          running.current = false;
          setBusy(false);
        });
    }
  };

  const textColor = kind === 'primary' ? colors.onFill : colors.primary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={press}
      disabled={inactive}
      style={({ pressed }) => [
        styles.base,
        kind === 'primary' && {
          backgroundColor: pressed ? colors.fillPressed : colors.fill,
        },
        kind === 'outline' && {
          backgroundColor: pressed ? colors.pressed : colors.surface,
          borderWidth: 1,
          borderColor: colors.primary,
        },
        kind === 'text' && {
          backgroundColor: pressed ? colors.pressed : 'transparent',
          paddingHorizontal: SPACING.sm,
          alignSelf: 'flex-start',
        },
        disabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <Text style={[TYPE.button, styles.label, { color: textColor }]} numberOfLines={2}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: MIN_TAP_TARGET,
    minWidth: MIN_TAP_TARGET,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
  },
  label: { textAlign: 'center' },
  disabled: { opacity: 0.45 },
});
