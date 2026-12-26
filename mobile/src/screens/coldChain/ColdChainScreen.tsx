// Stages 12-13: pre-cooling then cold storage — same table, different
// `stage`, both with a "grid position" per the owner (not just a room ID).

import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { SavedState } from '../../components/SavedState';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { DateTimeField } from '../../components/DateTimeField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { SPACING, TYPE } from '../../theme/tokens';
import { getPreCoolRounds, getRooms, getUnloadedPallets, insertColdChainLog } from '../../lib/db';
import { roomOccupancy } from '../../lib/precoolRoom';
import { RoomLegend, RoomMap } from './RoomMap';
import { roomPallets } from './PreCoolRoomScreen';
import { formatTimestampDate } from '../../lib/format';
import { coldStoreWarnings, nextRoundNo, startWarnings, storableTemp } from '../../lib/precool';
import { formatAmount, unusualTemp } from '../../lib/checks';
import { useSaveCheck } from '../../components/SaveCheck';
import { newSurveyId } from '../../lib/id';
import { ColdChainLogRecord, ColdChainStage, PalletRow, PrecoolRoomRecord } from '../../lib/types';
import { parseNumeric } from '../../lib/validation';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { DraftInfo, FormScope, useDraft } from '../../lib/useDraft';
import { workNow } from '../../lib/clock';

// Pre-cooling: the spot is tapped on the room map (owner, Dec 2026; it used
// to be grids 1 to 6). Cold storage keeps free text until its layout is set.

// Opened from a pallet (Phase 1): cold rooms hold pallets, not farmers.
interface Props {
  palletId: string;
  /** "Pallet 02, 21 Jan 2026" — shown under the title. */
  palletLabel: string;
  stage: ColdChainStage;
  sync: SyncEngineState;
  onDone: () => void;
  /** Keeps what is typed if the form is left unsaved. */
  draftInfo?: DraftInfo;
  /** Opened from a spot on the room map. */
  preset?: { roomId: string; spot: string };
}

export function ColdChainScreen({ palletId, palletLabel, stage, sync, onDone, draftInfo, preset }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [gridPosition, setGridPosition] = useState(preset?.spot ?? '');
  const [roomId, setRoomId] = useState<string | null>(preset?.roomId ?? null);
  // Rooms and what is in them now, to draw the map and warn about a full spot.
  const [rooms, setRooms] = useState<PrecoolRoomRecord[]>([]);
  const [others, setOthers] = useState<PalletRow[]>([]);
  const [temp, setTemp] = useState('');
  const [targetTemp, setTargetTemp] = useState('');
  // This pallet's pre-cooling rounds so far: the round number, and the
  // warnings (same grid as last time; last round not finished; moisture).
  const [rounds, setRounds] = useState<ColdChainLogRecord[]>([]);
  useEffect(() => {
    getPreCoolRounds(palletId).then(setRounds);
  }, [palletId]);
  const preCool = stage === 'PRE_COOLING';
  useEffect(() => {
    if (!preCool) return;
    getRooms().then((rs) => {
      setRooms(rs);
      setRoomId((id) => id ?? rs[0]?.room_id ?? null);
    });
    getUnloadedPallets().then((ps) => setOthers(ps.filter((p) => p.pallet_id !== palletId)));
  }, [preCool, palletId]);
  const room = rooms.find((r) => r.room_id === roomId) ?? null;
  const shortLabel = (p: PalletRow) => t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) });
  const occ = room ? roomOccupancy(room, roomPallets(others, shortLabel), rooms[0]?.room_id === room.room_id) : null;
  const roundNo = nextRoundNo(rounds);
  // Entry starts at the moment the form opens and is saved as shown (it
  // used to show "now" but save nothing unless changed).
  const [entryTime, setEntryTime] = useState<Date>(() => workNow());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const draft = useDraft(draftInfo, { gridPosition, roomId, temp, targetTemp, entryTime }, (v) => {
    setGridPosition(v.gridPosition);
    // Drafts from before rooms have none: the first room.
    if (v.roomId) setRoomId(v.roomId);
    setTemp(v.temp);
    // Drafts from before stage 4 have no target.
    setTargetTemp(v.targetTemp ?? '');
    setEntryTime(v.entryTime);
  });

  const title = stage === 'PRE_COOLING' ? t('coldChain.preCoolingTitle') : t('coldChain.coldStorageTitle');

  const check = useSaveCheck();

  const warnings = async (): Promise<string[]> => {
    const w: string[] = [];
    const latest = rounds[rounds.length - 1] ?? null;
    if (preCool) {
      for (const k of startWarnings(rounds, gridPosition)) {
        w.push(k === 'sameGrid' ? t('check.sameGrid', { grid: gridPosition }) : t('check.openRound'));
      }
      const taken = gridPosition && occ ? occ.spots[gridPosition] : undefined;
      if (taken?.length) w.push(t('check.spotTaken', { spot: gridPosition, pallet: taken.map((x) => x.label).join(', ') }));
      if (!gridPosition) w.push(t('check.noSpot'));
    } else {
      for (const k of coldStoreWarnings(latest)) {
        w.push(
          k === 'notFinished'
            ? t('check.preCoolNotFinished')
            : t('check.moistureHigh', { level: t(`coldChain.moisture.${latest!.moisture_level}`).toLowerCase() })
        );
      }
      // Pre-cooling no longer asks a temperature at the start (it is taken at Finish).
      const n = parseNumeric(temp);
      const usual = await unusualTemp('coldTemp', n);
      if (usual !== null && n !== null) {
        w.push(t('check.unusualTemp', { what: t('coldChain.temp'), value: formatAmount(n), usual: formatAmount(usual) }));
      }
    }
    return w;
  };

  const tempError = (v: string) => (storableTemp(parseNumeric(v)) ? undefined : t('coldChain.tempRange'));

  const trySave = () => {
    if (saving) return;
    if (tempError(targetTemp) || (!preCool && tempError(temp))) return;
    return check.run(warnings, save);
  };

  const save = async () => {
    setSaving(true);
    try {
      await insertColdChainLog({
        cold_chain_id: newSurveyId(),
        pallet_id: palletId,
        stage,
        grid_position: gridPosition || null,
        temp_celsius: preCool ? null : parseNumeric(temp),
        entry_time: entryTime.toISOString(),
        // Pre-cooling: filled by Finish pre-cooling. Cold store: the
        // container's loading is when it left.
        exit_time: null,
        target_temp_celsius: parseNumeric(targetTemp),
        exit_temp_celsius: null,
        moisture_level: null,
        round_no: preCool ? roundNo : null,
        room_id: preCool ? roomId : null,
        sync_status: 'PENDING_SYNC',
        created_at: new Date().toISOString(),
      });
      await draft.done();
      await sync.refreshPendingCount();
      setSaved(true);
      if (sync.isOnline) sync.syncNow();
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return <SavedState message={t('preHarvest.savedLocally')} next={t(preCool ? 'next.afterPreCoolStart' : 'next.afterColdStore')} nextDuty={preCool ? undefined : 'containers'} onDone={onDone} />;
  }

  return (
    <FormScope draft={draft}>
    <Page surface>
      <PageTitle
        title={title}
        description={preCool ? `${palletLabel}, ${t('coldChain.round', { n: roundNo })}` : palletLabel}
      />
      {preCool ? (
        <View style={{ marginBottom: SPACING.md }}>
          {rooms.length > 1 && (
            <ChipSelector
              label={t('room.which')}
              options={rooms.map((r) => ({ key: r.room_id, label: r.name }))}
              selected={roomId ? [roomId] : []}
              onChange={(keys) => {
                if (keys[0] && keys[0] !== roomId) {
                  setRoomId(keys[0]);
                  setGridPosition('');
                }
              }}
              oneRow
            />
          )}
          <Text style={[TYPE.label, { color: colors.text }]}>
            {gridPosition ? t('coldChain.spotPicked', { spot: gridPosition, room: room?.name ?? '' }) : t('coldChain.pickSpot')}
          </Text>
          <Text style={[TYPE.small, { color: colors.textMuted, marginBottom: SPACING.sm }]}>{t('coldChain.pickSpotHint')}</Text>
          {room && occ && (
            <RoomMap room={room} occ={occ} selected={gridPosition} onSpot={(c) => setGridPosition(c === gridPosition ? '' : c)} />
          )}
          <RoomLegend />
        </View>
      ) : (
        <TextInputField label={t('coldChain.gridPosition')} value={gridPosition} onChangeText={setGridPosition} maxLength={32} />
      )}
      <TextInputField
        label={t('coldChain.targetTemp')}
        value={targetTemp}
        onChangeText={setTargetTemp}
        signed
        error={tempError(targetTemp)}
      />
      {!preCool && (
        <TextInputField label={t('coldChain.temp')} value={temp} onChangeText={setTemp} signed error={tempError(temp)} />
      )}
      <DateTimeField label={t('coldChain.entryTime')} value={entryTime} onChange={setEntryTime} />
    </Page>
    <ActionBar>
      <PrimaryButton label={t('nav.back')} onPress={() => draft.leaveGuard(onDone)} variant="outline" style={actionBarButton} />
      <PrimaryButton label={t('coldChain.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
    </ActionBar>
      {check.element}
    </FormScope>
  );
}
