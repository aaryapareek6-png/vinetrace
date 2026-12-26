import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { usePage } from './Page';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { FieldError, FieldLabel } from './FieldLabel';
import { InputNode, useFocusChain } from './FocusChain';
import { MIN_TAP_TARGET, RADIUS, SPACING, font } from '../theme/tokens';
import { getRecentValues, RecentSource } from '../lib/db';
import { pickChips } from '../lib/recentChips';
import { cleanNumber } from '../lib/validation';
import { useAuth } from '../lib/AuthContext';

interface Props extends TextInputProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /**
   * Show the last few values typed in this kind of box on this phone as
   * one-tap buttons under it. Names are offered this way, never filled in
   * by themselves, so whoever is holding the phone picks their own name.
   */
  recent?: RecentSource;
  /** For a 'people' box usually about someone else (supervisor, responsible person): don't start with my name. */
  autoFillMe?: boolean;
  /**
   * Temperatures and other numbers that can be below zero: allows a leading
   * minus and uses a keypad that has one (the iPhone decimal pad has none).
   */
  signed?: boolean;
}

/** Flat input: 1px border, brand-green border while typing, red with a message underneath on error. */
export function TextInputField({ label, hint, error, required, recent, autoFillMe, signed, style, onFocus, onBlur, ...rest }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const [recentValues, setRecentValues] = useState<string[]>([]);
  const ref = useRef<InputNode>(null);
  const chain = useFocusChain();
  const page = usePage();
  const inChain = !!chain && !rest.multiline && rest.editable !== false;

  useEffect(() => (inChain ? chain!.register(ref) : undefined), [chain, inChain]);

  // "Who did it" boxes start with the logged-in person's name (still editable).
  const { person } = useAuth();
  useEffect(() => {
    if (recent === 'people' && autoFillMe !== false && person && !rest.value && rest.editable !== false) rest.onChangeText?.(person.full_name);
    // Only when the box first shows: clearing it later is the person's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!recent) return;
    let alive = true;
    getRecentValues(recent)
      .then((v) => alive && setRecentValues(v))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [recent]);

  const numberKind: 'whole' | 'decimal' | 'signed' | null = signed
    ? 'signed'
    : rest.keyboardType === 'number-pad'
      ? 'whole'
      : rest.keyboardType === 'decimal-pad'
        ? 'decimal'
        : null;
  const onChangeText = rest.onChangeText;
  const cleanedChange = numberKind && onChangeText ? (text: string) => onChangeText(cleanNumber(text, numberKind)) : onChangeText;
  const keyboardType = signed ? (Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric') : rest.keyboardType;

  const borderColor = error ? colors.statusRejected : focused ? colors.primary : colors.borderStrong;
  const current = String(rest.value ?? '').trim().toLowerCase();
  const chips = pickChips(recentValues, String(rest.value ?? ''));

  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} hint={hint} required={required} />
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textMuted}
        onFocus={(e) => {
          setFocused(true);
          // Moving to the next box while the keyboard is up: keep that one in view too.
          page?.reveal(ref.current as never);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...(inChain
          ? {
              returnKeyType: 'next' as const,
              submitBehavior: 'submit' as const,
              onSubmitEditing: () => chain!.next(ref),
            }
          : null)}
        style={[
          styles.input,
          {
            borderColor,
            // 2px when active, 1px at rest; padding compensates so text doesn't shift.
            borderWidth: focused || error ? 2 : 1,
            paddingHorizontal: focused || error ? SPACING.md - 1 : SPACING.md,
            color: colors.text,
            backgroundColor: colors.surface,
          },
          font('regular'),
          // Browsers draw their own focus ring on top of ours; the green border is the focus state.
          Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
          style,
        ]}
        {...rest}
        keyboardType={keyboardType}
        onChangeText={cleanedChange}
      />
      {chips.length > 0 && rest.editable !== false && (
        <View style={styles.recentRow}>
          {chips.map((v) => {
            const on = v.trim().toLowerCase() === current;
            return (
              <Pressable
                key={v}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t('common.fillWith', { value: v })}
                onPress={() => rest.onChangeText?.(v)}
                style={({ pressed }) => [
                  styles.recentChip,
                  {
                    borderColor: on ? colors.fillPressed : colors.borderStrong,
                    backgroundColor: on ? colors.fill : pressed ? colors.pressed : colors.surface,
                  },
                ]}
              >
                <Text numberOfLines={1} style={[styles.recentText, font(on ? 'strong' : 'medium'), { color: on ? colors.onFill : colors.text }]}>
                  {v}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <FieldError error={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  input: {
    minHeight: MIN_TAP_TARGET,
    borderRadius: RADIUS.md,
    fontSize: 16,
  },
  recentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  recentChip: {
    minHeight: 40,
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentText: { fontSize: 15 },
});
