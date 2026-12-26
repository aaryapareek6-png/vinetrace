// "Watch out for": everything noticed about a lot before it reaches the belt
// — the field survey's defects, the gate's ticks and note, the harvest
// trip's notes — with the farmer, lot, slip and grids. Shown on each belt
// and at the top of the quality check.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { RADIUS, SPACING, TYPE } from '../theme/tokens';
import { getPackhouseLot } from '../lib/db';
import { lotCode } from '../lib/format';
import { PackhouseLotRow } from '../lib/types';
import { WATCH_OUT_OPTIONS, watchOutKeys } from '../lib/weighing';

interface Props {
  /** Give the row when the screen has it already; otherwise it is loaded. */
  lot?: PackhouseLotRow;
  lotId?: string;
}

export function WatchOutCard({ lot: given, lotId }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [loaded, setLoaded] = useState<PackhouseLotRow | null>(null);
  useEffect(() => {
    if (!given && lotId) getPackhouseLot(lotId).then(setLoaded);
  }, [given, lotId]);
  const lot = given ?? loaded;
  if (!lot) return null;

  // Survey defects, then the harvest trip's ticks, then the gate's (stage 6).
  const otherNotes = [lot.harvest_watch_out_note, lot.watch_out_note]
    .map((n) => n?.trim())
    .filter((n, i, all): n is string => !!n && all.indexOf(n) === i);
  const items = watchOutKeys(lot.survey_visual_defects, lot.harvest_watch_out ?? null, lot.watch_out ?? null).map((k) => {
    const o = WATCH_OUT_OPTIONS.find((x) => x.key === k);
    const label = o ? t(o.labelKey) : k;
    return k === 'OTHER' && otherNotes.length ? `${label}: ${otherNotes.join('; ')}` : label;
  });
  if (lot.harvest_qc_notes?.trim()) items.push(t('watchOutCard.harvestNote', { note: lot.harvest_qc_notes.trim() }));

  const facts = [
    lot.farmer_full_name,
    lot.farmer_village,
    lotCode(lot),
    lot.slip_number ? t('watchOutCard.slip', { num: lot.slip_number }) : null,
  ].filter(Boolean);

  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}>
      <Text style={[TYPE.small, { color: colors.textMuted }]}>{facts.join(', ')}</Text>
      <Text style={[TYPE.label, { color: colors.text }]}>{t('weightSlip.watchOut')}</Text>
      {items.length === 0 ? (
        <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('watchOutCard.nothing')}</Text>
      ) : (
        items.map((it) => (
          <Text key={it} style={[TYPE.bodyStrong, { color: colors.statusPendingText }]}>
            {it}
          </Text>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.xs, marginBottom: SPACING.md },
});
