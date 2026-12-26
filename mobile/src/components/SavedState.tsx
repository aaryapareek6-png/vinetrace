// Shown after a form is saved: a check icon, what happened, what happens
// next, and a button that goes there. Nobody should have to guess where to
// go after saving.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { Page } from './Page';
import { PrimaryButton } from './PrimaryButton';
import { SPACING, TYPE } from '../theme/tokens';
import { useAuth } from '../lib/AuthContext';
import type { Duty } from '../lib/access';
import { useWork } from '../lib/WorkContext';

interface Props {
  message: string;
  /** What happens next, in one or two plain sentences. */
  next?: string;
  /**
   * The job that does the next step. When the person saving doesn't have it,
   * `next` (which points to their own To do) is replaced by who does it.
   */
  nextDuty?: Duty;
  onDone: () => void;
  /** Defaults to "Back to list". */
  doneLabel?: string;
  /** A second, outlined button under the main one. */
  secondary?: { label: string; onPress: () => void };
}

export function SavedState({ message, next, nextDuty, onDone, doneLabel, secondary }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const { simple, job, openJob } = useWork();
  // The next step is another of this person's own jobs: offered here, straight away.
  const goOn = simple && nextDuty && can(nextDuty) && nextDuty !== job ? nextDuty : null;
  if (next && nextDuty && !can(nextDuty)) next = t('next.someoneElse', { job: t(`duty.${nextDuty}`) });
  return (
    <Page surface>
      <View style={styles.wrap}>
        <MaterialCommunityIcons name="check-circle-outline" size={40} color={colors.statusPassed} />
        <Text accessibilityLiveRegion="polite" style={[TYPE.heading, styles.message, { color: colors.text }]}>
          {message}
        </Text>
        {next ? <Text style={[TYPE.body, styles.next, { color: colors.text }]}>{next}</Text> : null}
        {goOn ? (
          <PrimaryButton
            label={t('work.goOn', { job: t(`duty.${goOn}`) })}
            onPress={() => {
              onDone();
              openJob(goOn);
            }}
            style={styles.goOn}
          />
        ) : null}
        <PrimaryButton label={simple ? t('work.done') : doneLabel ?? t('nav.backToList')} onPress={onDone} variant={goOn ? 'outline' : 'primary'} style={styles.button} />
        {secondary ? (
          <PrimaryButton label={secondary.label} onPress={secondary.onPress} variant="outline" style={styles.secondButton} />
        ) : null}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: SPACING.xl, paddingBottom: SPACING.md, alignItems: 'flex-start' },
  message: { marginTop: SPACING.md, marginBottom: SPACING.sm },
  next: { marginBottom: SPACING.lg },
  button: { alignSelf: 'stretch' },
  goOn: { alignSelf: 'stretch', marginBottom: SPACING.sm },
  secondButton: { alignSelf: 'stretch', marginTop: SPACING.sm },
});
