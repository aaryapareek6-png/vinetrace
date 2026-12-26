// Pre-cooling room drawn like the owner's sketch: lanes A, B... as rows, spots
// 1, 2... from the door end (left) to the fans (right wall); the door is
// on the bottom wall at the left. Each spot shows the pallet in it and its
// state; tapping a spot hands its code ("B3") back.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { RADIUS, SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { spotGrid, type Occupancy, type RoomLayout, type SpotState } from '../../lib/precoolRoom';

interface Props {
  room: RoomLayout;
  occ: Occupancy;
  /** Spot drawn as picked (thicker border). */
  selected?: string | null;
  onSpot: (code: string) => void;
}

export function useSpotColors() {
  const { colors } = useTheme();
  return (s: SpotState) =>
    s === 'cooling'
      ? { border: colors.fill, text: colors.onFill, bg: colors.fill }
      : s === 'done'
        ? { border: colors.statusPassed, text: colors.statusPassed, bg: undefined }
        : { border: colors.statusPending, text: colors.statusPendingText, bg: undefined };
}

export function RoomMap({ room, occ, selected, onSpot }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const tone = useSpotColors();
  const grid = spotGrid(room);
  const wall = colors.textMuted;

  return (
    <View>
      <View style={styles.room}>
        <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={[styles.floor, { borderRightColor: wall, borderBottomColor: wall }]}>
            <View style={styles.row}>
              <View style={styles.laneLabel} />
              {grid[0]?.map((_, i) => (
                <Text key={i} style={[TYPE.small, TABULAR, styles.cellWide, { color: colors.textMuted, textAlign: 'center' }]}>
                  {i + 1}
                </Text>
              ))}
            </View>
            {grid.map((lane, li) => (
              <View key={li} style={styles.row}>
                <Text style={[TYPE.bodyStrong, styles.laneLabel, { color: colors.textMuted }]}>{lane[0].slice(0, 1)}</Text>
                {lane.map((code) => {
                  const here = occ.spots[code];
                  const first = here?.[0];
                  const c = first ? tone(first.state) : null;
                  const picked = selected === code;
                  return (
                    <Pressable
                      key={code}
                      accessibilityRole="button"
                      accessibilityLabel={
                        first ? t('room.spotFull', { spot: code, pallet: here.map((p) => p.label).join(', ') }) : t('room.spotEmpty', { spot: code })
                      }
                      onPress={() => onSpot(code)}
                      style={({ pressed }) => [
                        styles.cell,
                        styles.cellWide,
                        c
                          ? { borderColor: picked ? colors.primary : c.border, borderWidth: picked ? 3 : 2, backgroundColor: pressed ? colors.pressed : c.bg ?? colors.surface }
                          : {
                              borderColor: picked ? colors.primary : colors.borderStrong,
                              borderWidth: picked ? 3 : 1,
                              borderStyle: picked ? 'solid' : 'dashed',
                              backgroundColor: pressed ? colors.pressed : 'transparent',
                            },
                      ]}
                    >
                      {first ? (
                        <>
                          <Text numberOfLines={1} style={[TYPE.bodyStrong, TABULAR, { color: c!.text }]}>
                            {first.short}
                          </Text>
                          {here.length > 1 && <Text style={[TYPE.small, { color: colors.statusRejected }]}>+{here.length - 1}</Text>}
                        </>
                      ) : (
                        <Text style={[TYPE.small, TABULAR, { color: colors.textMuted }]}>{code}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
        <View style={styles.fans}>
          {grid.map((_, i) => (
            <MaterialCommunityIcons key={i} name="fan" size={22} color={wall} accessibilityLabel={t('room.fan')} />
          ))}
        </View>
      </View>
      <View style={styles.under}>
        <View style={styles.door}>
          <MaterialCommunityIcons name="door" size={16} color={wall} />
          <Text style={[TYPE.small, { color: wall }]}>{t('room.door')}</Text>
        </View>
        <Text style={[TYPE.small, { color: wall }]}>{t('room.fans')}</Text>
      </View>
    </View>
  );
}

/** One line of coloured squares explaining the states. */
export function RoomLegend() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const tone = useSpotColors();
  const item = (border: string, label: string, dashed = false, bg?: string) => (
    <View key={label} style={styles.legendItem}>
      <View style={[styles.swatch, { borderColor: border, borderStyle: dashed ? 'dashed' : 'solid', borderWidth: dashed ? 1 : 2, backgroundColor: bg }]} />
      <Text style={[TYPE.small, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
  return (
    <View style={styles.legend}>
      {item(colors.borderStrong, t('room.empty'), true)}
      {item(tone('cooling').border, t('room.state.cooling'), false, tone('cooling').bg)}
      {item(tone('done').border, t('room.state.done'))}
      {item(tone('again').border, t('room.state.again'))}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { flexDirection: 'row' },
  floor: { flex: 1, borderRightWidth: 3, borderBottomWidth: 3, paddingRight: SPACING.sm, paddingBottom: SPACING.sm, gap: 6 },
  row: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  laneLabel: { width: 18 },
  cellWide: { flex: 1, minWidth: 50 },
  cell: { height: 56, borderRadius: RADIUS.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  fans: { justifyContent: 'space-around', paddingLeft: 6, paddingTop: 22, paddingBottom: SPACING.sm },
  under: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingLeft: 18 },
  door: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 12, height: 12, borderRadius: 2 },
});
