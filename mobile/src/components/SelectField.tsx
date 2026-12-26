// Dropdown-style picker for long option lists (the survey list's stage
// filter). Shows the current choice in an input-shaped box; tapping opens a
// plain list in a sheet from the bottom.

import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { PickerFieldShell } from './PickerFieldShell';
import { useI18n } from '../i18n/I18nContext';
import { filterOptions, SEARCH_FROM } from '../lib/optionSearch';
import { CONTENT_MAX_WIDTH, MIN_TAP_TARGET, RADIUS, SPACING, TYPE } from '../theme/tokens';

export interface SelectOption {
  key: string;
  label: string;
}

interface Props {
  label: string;
  options: SelectOption[];
  value: string;
  onChange: (key: string) => void;
  /** Shown in grey when nothing is chosen yet. */
  placeholder?: string;
  hint?: string;
  required?: boolean;
  error?: string;
}

export function SelectField({ label, options, value, onChange, placeholder, hint, required, error }: Props) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value);

  return (
    <PickerFieldShell
      label={label}
      value={current?.label ?? placeholder ?? ''}
      placeholder={!current && !!placeholder}
      hint={hint}
      required={required}
      error={error}
      icon="chevron-down"
      onPress={() => setOpen(true)}
    >
      <OptionSheet
        visible={open}
        title={label}
        options={options}
        value={value}
        onClose={() => setOpen(false)}
        onChange={(k) => {
          onChange(k);
          setOpen(false);
        }}
      />
    </PickerFieldShell>
  );
}

interface SheetProps {
  visible: boolean;
  title: string;
  options: SelectOption[];
  value: string;
  onChange: (key: string) => void;
  onClose: () => void;
}

/** Bottom sheet with a list of options. Also used by the header's theme menu. */
export function OptionSheet({ visible, title, options, value, onChange, onClose }: SheetProps) {
  const { colors } = useTheme();
  const { t } = useI18n();
  // The sheet reaches the bottom of the screen: keep its last option (often
  // the only one, "Log out") above the phone's own back / home buttons.
  const insets = useSafeAreaInsets();
  // Long lists (lots, farmers, containers) get a search box.
  const [query, setQuery] = useState('');
  const searchable = options.length >= SEARCH_FROM;
  const shown = searchable ? filterOptions(options, query) : options;
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: SPACING.md + insets.bottom }]} onPress={() => undefined}>
          <Text accessibilityRole="header" style={[TYPE.heading, styles.sheetTitle, { color: colors.text }]}>
            {title}
          </Text>
          {searchable && (
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('common.search')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('common.search')}
              autoCorrect={false}
              autoCapitalize="none"
              style={[TYPE.body, styles.search, { color: colors.text, borderColor: colors.borderStrong }]}
            />
          )}
          <ScrollView keyboardShouldPersistTaps="handled">
            {searchable && shown.length === 0 && (
              <Text style={[TYPE.body, styles.noMatch, { color: colors.textMuted }]}>{t('common.noMatch')}</Text>
            )}
            {shown.map((o) => {
              const selected = o.key === value;
              return (
                <Pressable
                  key={o.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setQuery('');
                    onChange(o.key);
                  }}
                  style={({ pressed }) => [
                    styles.option,
                    { borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.pressed },
                  ]}
                >
                  <Text
                    style={[
                      selected ? TYPE.bodyStrong : TYPE.body,
                      styles.optionText,
                      { color: selected ? colors.primary : colors.text },
                    ]}
                  >
                    {o.label}
                  </Text>
                  {selected ? <MaterialCommunityIcons name="check" size={20} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    maxHeight: '75%',
    borderTopLeftRadius: RADIUS.md,
    borderTopRightRadius: RADIUS.md,
    paddingBottom: SPACING.md,
  },
  sheetTitle: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md },
  option: {
    minHeight: MIN_TAP_TARGET,
    paddingHorizontal: SPACING.md,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  optionText: { flex: 1 },
  search: {
    minHeight: MIN_TAP_TARGET,
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    fontSize: 16,
  },
  noMatch: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md },
});
