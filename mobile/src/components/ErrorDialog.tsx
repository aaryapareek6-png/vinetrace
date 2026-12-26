// The one place a failed save is shown. What was typed is still on the
// form (and kept as an unsaved draft), so the person can simply try again.

import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { onAppError } from '../lib/reportError';
import { PrimaryButton } from './PrimaryButton';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';

export function ErrorDialog() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => onAppError(setMessage), []);

  return (
    <Modal visible={message !== null} transparent animationType="fade" onRequestClose={() => setMessage(null)}>
      <View style={styles.backdrop}>
        <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.head}>
            <MaterialCommunityIcons name="alert-circle-outline" size={24} color={colors.statusRejected} />
            <Text accessibilityRole="header" style={[TYPE.heading, styles.flex, { color: colors.text }]}>
              {t('error.saveFailedTitle')}
            </Text>
          </View>
          <Text style={[TYPE.body, { color: colors.text }]}>{t('error.saveFailedBody')}</Text>
          {message ? <Text style={[TYPE.small, { color: colors.textMuted }]}>{message}</Text> : null}
          <PrimaryButton label={t('error.ok')} onPress={() => setMessage(null)} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, gap: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
});
