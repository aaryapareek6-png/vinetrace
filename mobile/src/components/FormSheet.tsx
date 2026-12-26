// A small form in a dialog card (same look as the belt sheet; its Cancel word too): a title, a
// few fields, Cancel and the main action. Used for the container's mini
// pallet mark and its approval.

import React from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';
import { PrimaryButton } from './PrimaryButton';

interface Props {
  visible: boolean;
  title: string;
  description?: string;
  children: React.ReactNode;
  saveLabel: string;
  onSave: () => void;
  onCancel: () => void;
  saving?: boolean;
  /** A third, quieter action under the buttons (e.g. "Remove the mark"). */
  extra?: { label: string; onPress: () => void };
}

export function FormSheet({ visible, title, description, children, saveLabel, onSave, onCancel, saving, extra }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
            {title}
          </Text>
          {description ? <Text style={[TYPE.small, { color: colors.textMuted }]}>{description}</Text> : null}
          {children}
          <View style={styles.row}>
            <PrimaryButton label={t('belt.cancel')} onPress={onCancel} variant="outline" style={styles.flex} />
            <PrimaryButton label={saveLabel} onPress={onSave} loading={saving} style={styles.flex} />
          </View>
          {extra && <PrimaryButton label={extra.label} onPress={extra.onPress} variant="text" />}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, gap: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.sm },
  flex: { flex: 1 },
});
