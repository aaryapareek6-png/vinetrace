// The truck is weighed a few crates at a time. One row per time on the
// scale (crates, kg); the totals add up underneath as you type.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { TextInputField } from '../../components/TextInputField';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { completeRounds, EMPTY_ROUND, netWeightKg, RoundText, sumRounds } from '../../lib/weighing';

export { completeRounds, EMPTY_ROUND };
export type { RoundText };
import { formatAmount } from '../../lib/checks';

interface Props {
  rounds: RoundText[];
  onChange: (rounds: RoundText[]) => void;
  /** Empty crate weight in kg, for the grapes-only line; null when not typed. */
  tareKg: number | null;
  /** % off the weight after crates; null when the box holds no valid number. */
  deductionPct: number | null;
  /** Shown under the total weight (e.g. "less than the empty crates"). */
  error?: string;
}

export function WeighRoundsField({ rounds, onChange, tareKg, deductionPct, error }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const filled = completeRounds(rounds) ?? [];
  const total = sumRounds(filled);
  const empty = tareKg !== null ? total.crates * tareKg : null;
  const afterCrates = tareKg !== null ? netWeightKg(total.grossKg, total.crates, tareKg) : null;
  const net = tareKg !== null && deductionPct !== null ? netWeightKg(total.grossKg, total.crates, tareKg, deductionPct) : null;

  const set = (i: number, patch: Partial<RoundText>) => onChange(rounds.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => onChange(rounds.length > 1 ? rounds.filter((_, j) => j !== i) : [EMPTY_ROUND]);

  return (
    <View style={{ marginBottom: SPACING.lg }}>
      {rounds.map((r, i) => (
        <View key={i}>
          <View style={styles.roundHead}>
            <Text style={[TYPE.label, { color: colors.text }]}>{t('weightSlip.round', { n: i + 1 })}</Text>
            {rounds.length > 1 && (
              <Pressable accessibilityRole="button" onPress={() => remove(i)} hitSlop={8}>
                <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('weightSlip.removeRound')}</Text>
              </Pressable>
            )}
          </View>
          <View style={styles.row}>
            <View style={styles.cell}>
              <TextInputField
                label={t('weightSlip.roundCrates')}
                value={r.crates}
                onChangeText={(v) => set(i, { crates: v })}
                keyboardType="number-pad"
                maxLength={5}
              />
            </View>
            <View style={styles.cell}>
              <TextInputField
                label={t('weightSlip.roundKg')}
                value={r.kg}
                onChangeText={(v) => set(i, { kg: v })}
                keyboardType="decimal-pad"
                maxLength={8}
              />
            </View>
          </View>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={() => onChange([...rounds, EMPTY_ROUND])}
        style={[styles.add, { borderColor: colors.borderStrong }]}
      >
        <Text style={[TYPE.label, { color: colors.text }]}>{t('weightSlip.addRound')}</Text>
      </Pressable>
      <View style={[styles.totals, { borderColor: colors.border }]}>
        <TotalLine label={t('weightSlip.totalCrates')} value={formatAmount(total.crates)} />
        <TotalLine label={t('weightSlip.totalWeight')} value={`${formatAmount(total.grossKg)} kg`} />
        {empty !== null && <TotalLine label={t('weightSlip.emptyCrates')} value={`${formatAmount(empty)} kg`} />}
        {afterCrates !== null && !!deductionPct && <TotalLine label={t('weightSlip.afterCrates')} value={`${afterCrates.toFixed(2)} kg`} />}
        {net !== null && afterCrates !== null && !!deductionPct && (
          <TotalLine label={t('weightSlip.deductionLine', { pct: formatAmount(deductionPct) })} value={`− ${(afterCrates - net).toFixed(2)} kg`} />
        )}
        {net !== null && <TotalLine label={t('weightSlip.netWeight')} value={`${net.toFixed(2)} kg`} strong />}
        {error && <Text style={[TYPE.small, { color: colors.statusRejected, marginTop: SPACING.xs }]}>{error}</Text>}
      </View>
    </View>
  );
}

function TotalLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.totalLine}>
      <Text style={[strong ? TYPE.label : TYPE.body, { color: colors.text, flex: 1 }]}>{label}</Text>
      <Text style={[strong ? TYPE.title : TYPE.body, TABULAR, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  roundHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.xs },
  row: { flexDirection: 'row', gap: SPACING.md },
  cell: { flex: 1 },
  add: { borderWidth: 1, borderStyle: 'dashed', paddingVertical: SPACING.md, alignItems: 'center', marginBottom: SPACING.md },
  totals: { borderTopWidth: 1, paddingTop: SPACING.sm },
  totalLine: { flexDirection: 'row', alignItems: 'baseline', paddingVertical: 2 },
});
