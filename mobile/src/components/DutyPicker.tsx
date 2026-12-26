// People and access: every duty with what it does and what it does not see
// (owner, 24 Dec 2026: "the names are there but nothing defines what it does").
// The words are duty.<key>, .does and .note; when a job's work changes
// (lib/jobs.ts), change them too.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import type { Duty } from '../lib/access';
import { allJobs } from '../lib/jobs';
import { FieldLabel } from './FieldLabel';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';

/** Duties with an extra line only the Admin needs (duty.<key>.note). */
const NOTES: Duty[] = ['approve', 'farmers', 'lab', 'buying', 'weighing', 'reports', 'prices'];

export function DutyPicker({ selected, onChange }: { selected: string[]; onChange: (duties: string[]) => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const toggle = (d: Duty) => onChange(selected.includes(d) ? selected.filter((x) => x !== d) : [...selected, d]);
  return (
    <View style={styles.wrap}>
      <FieldLabel label={t('people.duties')} hint={t('people.dutiesHint')} />
      {(['farm', 'factory', 'admin'] as const).map((group) => (
        <View key={group}>
          <Text accessibilityRole="header" style={[TYPE.label, styles.heading, { color: colors.textMuted }]}>{t(`duty.group.${group}`)}</Text>
          <View style={[styles.list, { borderColor: colors.border }]}>
            {allJobs().filter((j) => j.group === group).map(({ job }, i) => {
              const on = selected.includes(job);
              const does = NOTES.includes(job) ? `${t(`duty.${job}.does`)} ${t(`duty.${job}.note`)}` : t(`duty.${job}.does`);
              return (
                <Pressable
                  key={job}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${t(`duty.${job}`)}. ${does}`}
                  onPress={() => toggle(job)}
                  style={({ pressed }) => [
                    styles.row,
                    { backgroundColor: pressed ? colors.pressed : colors.surface, borderTopColor: colors.border },
                    i === 0 && styles.first,
                  ]}
                >
                  <MaterialCommunityIcons name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={on ? colors.primary : colors.textMuted} />
                  <View style={styles.text}>
                    <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{t(`duty.${job}`)}</Text>
                    <Text style={[TYPE.small, { color: colors.textMuted }]}>{does}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.lg },
  heading: { marginTop: SPACING.md, marginBottom: SPACING.xs },
  list: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: SPACING.md, padding: SPACING.md, borderTopWidth: 1 },
  first: { borderTopWidth: 0 },
  text: { flex: 1, gap: 2 },
});
