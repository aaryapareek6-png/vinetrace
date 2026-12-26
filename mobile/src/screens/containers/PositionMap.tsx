// Positions in the container (owner, Dec 2026): one square per position with the
// pallet number in it. A full square opens that pallet's trace (lots, farms,
// cooling behind it); an empty one loads a pallet into exactly that spot.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { RADIUS, SPACING, TABULAR, TYPE } from '../../theme/tokens';
import type { PositionCell } from '../../lib/loading';
import type { PalletRow } from '../../lib/types';

interface Props {
  cells: PositionCell<PalletRow>[];
  approved: boolean;
  /** Left out: a filled spot only shows its pallet. */
  onPallet?: (p: PalletRow) => void;
  onEmpty: (position: number) => void;
}

export function PositionMap({ cells, approved, onPallet, onEmpty }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <View style={[styles.wrap, { borderBottomColor: colors.border }]}>
      <Text style={[TYPE.label, { color: colors.text }]}>{t('container.positions')}</Text>
      <Text style={[TYPE.small, { color: colors.textMuted, marginBottom: SPACING.sm }]}>
        {approved ? t('container.positionsHintClosed') : t('container.positionsHint')}
      </Text>
      <View style={styles.grid}>
        {cells.map(({ position, pallet }) => {
          const disabled = pallet ? !onPallet : approved;
          return (
            <Pressable
              key={position}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={
                pallet
                  ? t('container.spotFull', { n: position, pallet: pallet.pallet_number ?? '—' })
                  : t('container.spotEmpty', { n: position })
              }
              onPress={() => (pallet ? onPallet?.(pallet) : onEmpty(position))}
              style={({ pressed }) => [
                styles.cell,
                pallet
                  ? { borderColor: colors.borderStrong, backgroundColor: pressed ? colors.pressed : colors.surface }
                  : { borderColor: colors.border, borderStyle: 'dashed', backgroundColor: pressed ? colors.pressed : 'transparent' },
              ]}
            >
              <Text style={[TYPE.small, TABULAR, { color: colors.textMuted }]}>{position}</Text>
              <Text numberOfLines={1} style={[TYPE.bodyStrong, TABULAR, { color: pallet ? colors.text : colors.textMuted }]}>
                {pallet ? (pallet.pallet_number ?? '—') : '+'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, borderBottomWidth: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  cell: {
    width: 64,
    height: 56,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
