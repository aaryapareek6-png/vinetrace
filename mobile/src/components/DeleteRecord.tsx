// "Delete this record": main Admin only (decided 21 Dec 2026). Two steps so a
// mis-tap can't delete anything: (1) a warning recommending it only for test
// data, with everything linked that goes too; (2) typing DELETE. The server
// deletes, and every phone removes the same records on its next fetch.

import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { useAuth } from '../lib/AuthContext';
import { SYNC_ENABLED } from '../lib/supabase';
import { adminDelete, type DeleteProblem } from '../lib/sync';
import { deleteSummary } from '../lib/deletes';
import { MIN_TAP_TARGET, RADIUS, SPACING, TYPE, font } from '../theme/tokens';
import { PrimaryButton } from './PrimaryButton';
import { TextInputField } from './TextInputField';

interface Props {
  table: string;
  id: string;
  /** Called once the record is gone from this phone. */
  onDeleted: () => void;
  /** Button words instead of "Delete this record" (e.g. which survey). */
  label?: string;
}

type Step =
  | { kind: 'closed' }
  | { kind: 'checking' }
  | { kind: 'warn'; lines: Array<{ table: string; count: number }> }
  | { kind: 'confirm' }
  | { kind: 'deleting' }
  | { kind: 'problem'; problem: DeleteProblem };

export const CONFIRM_WORD = 'DELETE';

export function DeleteRecord({ table, id, onDeleted, label }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person } = useAuth();
  const [step, setStep] = useState<Step>({ kind: 'closed' });
  const [typed, setTyped] = useState('');

  if (!SYNC_ENABLED || !person || !person.is_owner) return null;

  const close = () => {
    setStep({ kind: 'closed' });
    setTyped('');
  };

  const start = async () => {
    setStep({ kind: 'checking' });
    const r = await adminDelete(table, id, false);
    if ('problem' in r) setStep({ kind: 'problem', problem: r.problem });
    else setStep({ kind: 'warn', lines: deleteSummary(table, r.counts) });
  };

  const remove = async () => {
    setStep({ kind: 'deleting' });
    const r = await adminDelete(table, id, true);
    if ('problem' in r) {
      setStep({ kind: 'problem', problem: r.problem });
      return;
    }
    close();
    onDeleted();
  };

  const red = colors.statusRejected;
  const ready = typed.trim().toUpperCase() === CONFIRM_WORD;

  const DangerButton = ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[styles.danger, { backgroundColor: disabled ? colors.border : red }]}
    >
      <Text style={[TYPE.body, font('strong'), { color: disabled ? colors.textMuted : '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  );

  const body = () => {
    switch (step.kind) {
      case 'checking':
      case 'deleting':
        return (
          <View style={styles.busy}>
            <ActivityIndicator color={red} />
            <Text style={[TYPE.body, { color: colors.textMuted }]}>
              {t(step.kind === 'checking' ? 'delete.checking' : 'delete.deleting')}
            </Text>
          </View>
        );
      case 'warn':
        return (
          <>
            <View style={[styles.warning, { borderColor: red }]}>
              <Text style={[TYPE.body, font('strong'), { color: colors.text }]}>{t('delete.recommend')}</Text>
            </View>
            {step.lines.length > 0 ? (
              <View style={styles.lines}>
                <Text style={[TYPE.body, { color: colors.text }]}>{t('delete.alsoGoes')}</Text>
                {step.lines.map((l) => (
                  <Text key={l.table} style={[TYPE.body, { color: colors.text }]}>
                    {'•  '}
                    {t('delete.line', { n: l.count, what: t(`delete.table.${l.table}`) })}
                  </Text>
                ))}
              </View>
            ) : null}
            <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('delete.everyPhone')}</Text>
            <View style={styles.row}>
              <PrimaryButton label={t('belt.cancel')} onPress={close} variant="outline" style={styles.flex} />
              <View style={styles.flex}>
                <DangerButton label={t('delete.continue')} onPress={() => setStep({ kind: 'confirm' })} />
              </View>
            </View>
          </>
        );
      case 'confirm':
        return (
          <>
            <Text style={[TYPE.body, { color: colors.text }]}>{t('delete.typeWord', { word: CONFIRM_WORD })}</Text>
            <TextInputField
              label={t('delete.typeLabel')}
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={12}
            />
            <View style={styles.row}>
              <PrimaryButton label={t('belt.cancel')} onPress={close} variant="outline" style={styles.flex} />
              <View style={styles.flex}>
                <DangerButton label={t('delete.forGood')} onPress={remove} disabled={!ready} />
              </View>
            </View>
          </>
        );
      case 'problem':
        return (
          <>
            <Text style={[TYPE.body, { color: colors.text }]}>{t(`delete.problem.${step.problem}`)}</Text>
            <PrimaryButton label={t('nav.back')} onPress={close} variant="outline" />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <Pressable accessibilityRole="button" onPress={start} style={styles.open}>
        <Text style={[TYPE.body, font('strong'), { color: red }]}>{label ?? t('delete.open')}</Text>
      </Pressable>
      <Modal visible={step.kind !== 'closed'} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>
              {t(step.kind === 'confirm' ? 'delete.confirmTitle' : 'delete.title')}
            </Text>
            {body()}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  open: { minHeight: MIN_TAP_TARGET, justifyContent: 'center', alignSelf: 'flex-start', marginTop: SPACING.xs },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  dialog: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, gap: SPACING.md },
  warning: { borderWidth: 2, borderRadius: RADIUS.sm, padding: SPACING.md },
  lines: { gap: SPACING.xs },
  busy: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.sm },
  flex: { flex: 1 },
  danger: { minHeight: MIN_TAP_TARGET, borderRadius: RADIUS.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.md },
});
