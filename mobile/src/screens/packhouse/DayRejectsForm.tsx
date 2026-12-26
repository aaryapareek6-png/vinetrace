// Day's rejects: what was cut out and sold, weighed in rounds like the
// weight slip. One entry per buyer or slip; several a day is normal. The
// rate is often not known yet: it can be added later through Correct, and
// the amount only shows once it is there.

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { DateField } from '../../components/DateField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SavedState } from '../../components/SavedState';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { getRejectSlipNumbers, insertDayReject } from '../../lib/db';
import { completeKgRounds, rejectAmount } from '../../lib/packing';
import { nextSlipNumber, sameSlipNumber } from '../../lib/weighing';
import { formatAmount, unusualAmount } from '../../lib/checks';
import { newSurveyId } from '../../lib/id';
import { parseNumeric } from '../../lib/validation';
import { FormScope, useDraft } from '../../lib/useDraft';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { useAuth } from '../../lib/AuthContext';
import { workNow } from '../../lib/clock';

interface Props {
  sync: SyncEngineState;
  /** 'YYYY-MM-DD': the day the rejects are for (Home's reminder passes yesterday). */
  date?: string;
  onDone: () => void;
}

function toDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fromDateString(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function DayRejectsForm({ sync, date, onDone }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const [day, setDay] = useState(date ? fromDateString(date) : workNow());
  const [slip, setSlip] = useState('');
  const [buyer, setBuyer] = useState('');
  const [rounds, setRounds] = useState<string[]>(['']);
  const [rate, setRate] = useState('');
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedKg, setSavedKg] = useState<number | null>(null);

  useEffect(() => {
    getRejectSlipNumbers().then((s) => setSlip((cur) => cur || nextSlipNumber(s)));
  }, []);

  const keep = useDraft(
    { key: 'dayRejects', titleKey: 'todo.dayRejectsDraft', detail: buyer.trim(), open: { kind: 'dayRejects', date: toDateString(day) } },
    { day, slip, buyer, rounds, rate, notes },
    (v) => {
      setDay(v.day);
      setSlip(v.slip);
      setBuyer(v.buyer);
      setRounds(v.rounds.length ? v.rounds : ['']);
      setRate(v.rate);
      setNotes(v.notes);
    },
  );

  const filled = completeKgRounds(rounds);
  const total = Math.round((filled ?? []).reduce((a, b) => a + b, 0) * 100) / 100;
  const rateValue = parseNumeric(rate);
  const amount = rejectAmount(total, rateValue);
  const roundsError = filled === null ? t('rejects.errorNumber') : filled.length === 0 ? t('rejects.errorRounds') : undefined;
  const rateError = rate.trim() && !(rateValue !== null && rateValue >= 0) ? t('rejects.errorNumber') : undefined;
  const valid = !roundsError && !rateError;

  const check = useSaveCheck();
  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    const s = slip.trim();
    if (s && (await getRejectSlipNumbers()).some((x) => sameSlipNumber(x, s))) w.push(t('check.rejectSlipUsed', { number: s }));
    const usual = await unusualAmount('rejectKg', total);
    if (usual !== null) w.push(t('check.unusual', { what: t('rejects.totalKg'), value: formatAmount(total), usual: formatAmount(usual) }));
    return w;
  };

  const trySave = () => {
    if (!valid) {
      setShowErrors(true);
      return;
    }
    if (saving) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    if (!filled) return;
    setSaving(true);
    try {
      await insertDayReject(
        {
          day_reject_id: newSurveyId(),
          reject_date: toDateString(day),
          slip_number: slip.trim() || null,
          buyer_name: buyer.trim() || null,
          total_kg: total,
          rate_per_kg: rateValue,
          notes: notes.trim() || null,
          sync_status: 'PENDING_SYNC',
          created_at: new Date().toISOString(),
        },
        filled
      );
      await keep.done();
      await sync.refreshPendingCount();
      if (sync.isOnline) sync.syncNow();
      setSavedKg(total);
    } finally {
      setSaving(false);
    }
  };

  if (savedKg !== null) {
    return <SavedState message={t('rejects.saved', { kg: formatAmount(savedKg) })} onDone={onDone} />;
  }

  const setRound = (i: number, v: string) => setRounds((cur) => cur.map((r, j) => (j === i ? v : r)));

  return (
    <FormScope draft={keep}>
      <Page surface>
        <PageTitle title={t('rejects.newTitle')} description={t('rejects.newDescription')} />
        <DateField label={t('rejects.date')} value={day} onChange={setDay} required />
        <TextInputField label={t('rejects.slip')} value={slip} onChangeText={setSlip} maxLength={16} />
        <TextInputField label={t('rejects.buyer')} recent="rejectBuyer" value={buyer} onChangeText={setBuyer} maxLength={128} />

        <Text style={[TYPE.label, styles.heading, { color: colors.text }]}>{t('rejects.rounds')}</Text>
        {rounds.map((r, i) => (
          <View key={i}>
            {rounds.length > 1 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setRounds((cur) => cur.filter((_, j) => j !== i))}
                hitSlop={8}
                style={styles.remove}
              >
                <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('rejects.removeRound')}</Text>
              </Pressable>
            )}
            <TextInputField
              label={t('rejects.roundKg', { n: i + 1 })}
              value={r}
              onChangeText={(v) => setRound(i, v)}
              keyboardType="decimal-pad"
              maxLength={8}
            />
          </View>
        ))}
        <PrimaryButton label={t('rejects.addRound')} onPress={() => setRounds((cur) => [...cur, ''])} variant="outline" />
        <View style={[styles.totals, { borderColor: colors.border }]}>
          <Text style={[TYPE.title, TABULAR, { color: colors.text }]}>{t('rejects.total', { kg: formatAmount(total) })}</Text>
          {showErrors && roundsError ? <FieldError error={roundsError} /> : null}
        </View>

        {/* The sale rate is a price: only with the Prices duty. */}
        {can('prices') && (
          <>
        <TextInputField
          label={t('rejects.rate')}
          hint={t('rejects.rateHint')}
          value={rate}
          onChangeText={setRate}
          keyboardType="decimal-pad"
          maxLength={8}
          error={showErrors ? rateError : undefined}
        />
        {amount !== null && (
          <Text style={[TYPE.bodyStrong, TABULAR, styles.amount, { color: colors.text }]}>
            {t('rejects.amount', { amount: formatAmount(amount) })}
          </Text>
        )}
          </>
        )}
        <TextInputField label={t('rejects.notes')} value={notes} onChangeText={setNotes} maxLength={256} multiline />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={() => keep.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('rejects.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </FormScope>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: SPACING.sm, marginBottom: SPACING.sm },
  // Sits on the label's line, at the right.
  remove: { position: 'absolute', right: 0, top: 0, zIndex: 1 },
  totals: { borderTopWidth: 1, paddingTop: SPACING.sm, marginTop: SPACING.md, marginBottom: SPACING.lg },
  amount: { marginTop: -SPACING.sm, marginBottom: SPACING.md },
});
