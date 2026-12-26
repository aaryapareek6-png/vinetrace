// Before saving: if anything looks wrong, list it in one box with "Go back
// and check" (first, the safe choice) and "Save anyway". If nothing looks
// wrong, Save saves straight away, as before.
//
//   const check = useSaveCheck();
//   onPress={() => check.run(collectWarnings, save)}
//   ...{check.element}
//
// A third argument lists what can't be saved at all: then there is no "Save
// anyway" (owner, 24 Dec 2026: nothing can be packed more than arrived).

import React, { useRef, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';

export function useSaveCheck() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [refused, setRefused] = useState(false);
  const [checking, setChecking] = useState(false);
  const saveRef = useRef<(() => void | Promise<unknown>) | null>(null);

  const run = async (collect: () => Promise<string[]>, save: () => void | Promise<unknown>, refusals?: () => Promise<string[]>) => {
    if (checking) return;
    setChecking(true);
    let found: string[] = [];
    try {
      const no = refusals ? await refusals() : [];
      setRefused(no.length > 0);
      if (no.length > 0) {
        setWarnings(no);
        return;
      }
      found = await collect();
    } catch {
      // A check that fails must never stop the save.
      found = [];
    } finally {
      setChecking(false);
    }
    if (found.length === 0) {
      // Awaited, so a failed save reaches the button that started it.
      await save();
      return;
    }
    saveRef.current = save;
    setWarnings(found);
  };

  const close = () => setWarnings([]);

  const element = (
    <Modal visible={warnings.length > 0} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.head}>
            <MaterialCommunityIcons name="alert-outline" size={24} color={colors.statusPendingText} />
            <Text accessibilityRole="header" style={[TYPE.heading, styles.flex, { color: colors.text }]}>
              {t(refused ? 'check.refused' : 'check.title')}
            </Text>
          </View>
          {warnings.map((w) => (
            <View key={w} style={styles.item}>
              <View style={[styles.dot, { backgroundColor: colors.statusPending }]} />
              <Text style={[TYPE.body, styles.flex, { color: colors.text }]}>{w}</Text>
            </View>
          ))}
          <PrimaryButton label={t('check.goBack')} onPress={close} />
          {!refused && (
            <PrimaryButton
              label={t('check.saveAnyway')}
              onPress={() => {
                close();
                return saveRef.current?.();
              }}
              variant="outline"
            />
          )}
        </View>
      </View>
    </Modal>
  );

  return { run, checking, element };
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, gap: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 8 },
  flex: { flex: 1 },
});
