// Pre-cooling room map (owner, Dec 2026). Shows each room as it stands, with
// the pallet in every spot. An empty spot lists the pallets waiting to go
// in; a full one shows its pallet and next step. The Admin sets up rooms
// (how many lanes and spots) here too; the first one starts as A1 to B5.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow } from '../../components/ListRow';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { ChipSelector } from '../../components/ChipSelector';
import { TextInputField } from '../../components/TextInputField';
import { useSaveCheck } from '../../components/SaveCheck';
import { SPACING, TYPE } from '../../theme/tokens';
import { getRooms, saveRoom } from '../../lib/db';
import { palletRowStep } from '../../lib/precool';
import { roomOccupancy, roomProblems, type RoomPallet } from '../../lib/precoolRoom';
import { formatTimestamp } from '../../lib/format';
import { newSurveyId } from '../../lib/id';
import type { PalletRow, PrecoolRoomRecord } from '../../lib/types';
import type { SyncEngineState } from '../../lib/useSyncEngine';
import { RoomLegend, RoomMap } from './RoomMap';

/** The pallet list's rows as the map sees them. */
export function roomPallets(pallets: PalletRow[], label: (p: PalletRow) => string): RoomPallet[] {
  return pallets.map((p) => ({
    pallet_id: p.pallet_id,
    label: label(p),
    short: p.pallet_number ?? '—',
    step: palletRowStep(p),
    grid: p.pc_grid,
    room_id: p.pc_room,
  }));
}

interface Props {
  pallets: PalletRow[];
  label: (p: PalletRow) => string;
  /** Cold chain duty: may start and finish rounds. */
  act: boolean;
  /** Admin: may set up rooms. */
  admin: boolean;
  sync: SyncEngineState;
  onStart: (p: PalletRow, roomId: string, spot: string) => void;
  onFinish: (p: PalletRow) => void;
  onAgain: (p: PalletRow) => void;
  onColdStore: (p: PalletRow) => void;
  onOpen: (p: PalletRow) => void;
  onBack: () => void;
}

export function PreCoolRoomScreen(props: Props) {
  const { pallets, label, act, admin, onBack } = props;
  const { colors } = useTheme();
  const { t } = useI18n();
  const [rooms, setRooms] = useState<PrecoolRoomRecord[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [spot, setSpot] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);

  const loadRooms = useCallback(async () => {
    const rs = await getRooms();
    setRooms(rs);
    setRoomId((id) => (id && rs.some((r) => r.room_id === id) ? id : rs[0]?.room_id ?? null));
  }, []);
  const { version } = useEditing();
  useEffect(() => {
    loadRooms();
  }, [loadRooms, version]);

  const room = rooms.find((r) => r.room_id === roomId) ?? null;
  const occ = useMemo(
    () => (room ? roomOccupancy(room, roomPallets(pallets, label), rooms[0]?.room_id === room.room_id) : null),
    [room, rooms, pallets, label]
  );
  const byId = (id: string) => pallets.find((p) => p.pallet_id === id)!;

  if (setup) {
    return (
      <RoomSetup
        rooms={rooms}
        pallets={pallets}
        sync={props.sync}
        onDone={async () => {
          setSetup(false);
          setSpot(null);
          await loadRooms();
        }}
      />
    );
  }
  if (!room || !occ) return null;

  const inSpot = spot ? occ.spots[spot] ?? [] : [];
  // Waiting pallets, and pallets whose last round asks for another one.
  const canGoIn = pallets.filter((p) => {
    const s = palletRowStep(p);
    return s === 'start' || s === 'again';
  });

  const actions = (p: PalletRow) => {
    if (!act) return null;
    const s = palletRowStep(p);
    if (s === 'finish') return <PrimaryButton label={t('todo.finishPreCool')} onPress={() => props.onFinish(p)} style={styles.rowBtn} />;
    if (s === 'coldStore') return <PrimaryButton label={t('todo.coldStore')} onPress={() => props.onColdStore(p)} style={styles.rowBtn} />;
    if (s === 'again')
      return (
        <>
          <PrimaryButton label={t('todo.preCoolAgain')} onPress={() => props.onAgain(p)} style={styles.rowBtn} />
          <PrimaryButton label={t('todo.coldStore')} onPress={() => props.onColdStore(p)} variant="outline" style={styles.rowBtn} />
        </>
      );
    return null;
  };

  const palletRows = (list: Array<RoomPallet & { state: string }>, withSpot: boolean) => (
    <ListGroup>
      {list.map((x, i) => {
        const p = byId(x.pallet_id);
        return (
          <ListRow
            key={x.pallet_id}
            first={i === 0}
            title={x.label}
            subtitle={[
              withSpot ? t('room.inSpot', { spot: x.grid ?? '—' }) : null,
              t(`room.state.${x.state}`),
              p.pc_entry ? t('room.since', { time: formatTimestamp(p.pc_entry) }) : null,
            ]
              .filter(Boolean)
              .join(', ')}
            onPress={() => props.onOpen(p)}
            footer={actions(p)}
          />
        );
      })}
    </ListGroup>
  );

  return (
    <>
      <Page flush>
        <View style={styles.top}>
          <PageTitle title={room.name} description={t('room.hint')} />
          {rooms.length > 1 && (
            <ChipSelector
              label={t('room.which')}
              options={rooms.map((r) => ({ key: r.room_id, label: r.name }))}
              selected={[room.room_id]}
              onChange={(keys) => {
                if (keys[0]) {
                  setRoomId(keys[0]);
                  setSpot(null);
                }
              }}
              oneRow
            />
          )}
          <RoomMap room={room} occ={occ} selected={spot} onSpot={(c) => setSpot(c === spot ? null : c)} />
          <RoomLegend />
        </View>

        {spot && inSpot.length > 0 && (
          <>
            <Text style={[TYPE.label, styles.head, { color: colors.text }]}>{t('room.inSpot', { spot })}</Text>
            {inSpot.length > 1 && (
              <Text style={[TYPE.small, styles.head, { color: colors.statusRejected }]}>{t('room.twoInSpot', { spot })}</Text>
            )}
            {palletRows(inSpot, false)}
          </>
        )}

        {spot && inSpot.length === 0 && (
          <>
            <Text style={[TYPE.label, styles.head, { color: colors.text }]}>{t('room.putIn', { spot })}</Text>
            {!act ? (
              <Text style={[TYPE.small, styles.head, { color: colors.textMuted }]}>{t('room.notYourJob')}</Text>
            ) : canGoIn.length === 0 ? (
              <Text style={[TYPE.small, styles.head, { color: colors.textMuted }]}>{t('room.noneWaiting')}</Text>
            ) : (
              <ListGroup>
                {canGoIn.map((p, i) => (
                  <ListRow
                    key={p.pallet_id}
                    first={i === 0}
                    title={label(p)}
                    subtitle={`${p.lot_codes ?? '—'}${palletRowStep(p) === 'again' ? `, ${t('room.state.again')}` : ''}`}
                    onPress={() => props.onStart(p, room.room_id, spot)}
                    right={<Text style={[TYPE.bodyStrong, { color: colors.primary }]}>{t('room.putHere')}</Text>}
                  />
                ))}
              </ListGroup>
            )}
          </>
        )}

        {occ.elsewhere.length > 0 && (
          <>
            <Text style={[TYPE.label, styles.head, { color: colors.text }]}>{t('room.elsewhere')}</Text>
            {palletRows(occ.elsewhere, true)}
          </>
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
        {admin && <PrimaryButton label={t('room.setup')} onPress={() => setSetup(true)} variant="outline" style={actionBarButton} />}
      </ActionBar>
    </>
  );
}

interface Draft {
  room_id: string;
  name: string;
  lanes: string;
  spots: string;
  active: number;
  created_at: string;
}

/** Admin: name each room and set its lanes and spots. */
function RoomSetup({ rooms, pallets, sync, onDone }: { rooms: PrecoolRoomRecord[]; pallets: PalletRow[]; sync: SyncEngineState; onDone: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    rooms.map((r) => ({ room_id: r.room_id, name: r.name, lanes: String(r.lanes), spots: String(r.spots), active: 1, created_at: r.created_at }))
  );
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const check = useSaveCheck();
  const shown = drafts.filter((d) => d.active);
  const set = (id: string, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.room_id === id ? { ...d, ...patch } : d)));
  const asNumbers = (d: Draft) => ({ name: d.name, lanes: Number(d.lanes.trim() || NaN), spots: Number(d.spots.trim() || NaN) });
  const problems = (d: Draft) => roomProblems(asNumbers(d));

  // Pallets cooling in a room now (their latest round names it; old rounds count for the first room).
  const busy = (roomId: string) =>
    pallets.filter((p) => {
      const s = palletRowStep(p);
      if (s !== 'finish' && s !== 'again' && s !== 'coldStore') return false;
      return p.pc_room === roomId || (p.pc_room === null && rooms[0]?.room_id === roomId);
    });

  const warnings = async () => {
    const w: string[] = [];
    for (const d of drafts) {
      const before = rooms.find((r) => r.room_id === d.room_id);
      const n = busy(d.room_id).length;
      if (!before || n === 0) continue;
      if (!d.active) w.push(t('room.removeBusy', { room: before.name, n }));
      else if (Number(d.lanes) < before.lanes || Number(d.spots) < before.spots) w.push(t('room.shrinkBusy', { room: before.name, n }));
    }
    return w;
  };

  const save = async () => {
    setSaving(true);
    try {
      for (const d of drafts) {
        // A new room taken off again before saving is never stored.
        if (!d.active && !rooms.some((r) => r.room_id === d.room_id)) continue;
        const n = asNumbers(d);
        await saveRoom({ room_id: d.room_id, name: n.name.trim(), lanes: n.lanes, spots: n.spots, active: d.active, created_at: d.created_at });
      }
      await sync.refreshPendingCount();
      if (sync.isOnline) sync.syncNow();
      onDone();
    } finally {
      setSaving(false);
    }
  };

  const trySave = () => {
    setTried(true);
    if (saving || shown.some((d) => problems(d).length > 0)) return;
    return check.run(warnings, save);
  };

  return (
    <>
      <Page surface>
        <PageTitle title={t('room.setup')} description={t('room.setupHint')} />
        {shown.map((d, i) => {
          const pr = tried ? problems(d) : [];
          return (
            <View key={d.room_id} style={[styles.setupRoom, i > 0 && { borderTopColor: colors.border, borderTopWidth: 1 }]}>
              <TextInputField
                label={t('room.name')}
                value={d.name}
                onChangeText={(v) => set(d.room_id, { name: v })}
                maxLength={64}
                error={pr.includes('name') ? t('room.nameError') : undefined}
              />
              <TextInputField
                label={t('room.lanes')}
                value={d.lanes}
                onChangeText={(v) => set(d.room_id, { lanes: v.replace(/[^0-9]/g, '') })}
                keyboardType="number-pad"
                maxLength={2}
                error={pr.includes('lanes') ? t('room.lanesError') : undefined}
              />
              <TextInputField
                label={t('room.spots')}
                value={d.spots}
                onChangeText={(v) => set(d.room_id, { spots: v.replace(/[^0-9]/g, '') })}
                keyboardType="number-pad"
                maxLength={2}
                error={pr.includes('spots') ? t('room.spotsError') : undefined}
              />
              {problems(d).length === 0 && (
                <Text style={[TYPE.small, { color: colors.textMuted, marginBottom: SPACING.sm }]}>
                  {t('room.size', {
                    from: 'A1',
                    to: `${String.fromCharCode(64 + Number(d.lanes))}${Number(d.spots)}`,
                    n: Number(d.lanes) * Number(d.spots),
                  })}
                </Text>
              )}
              {shown.length > 1 && (
                <PrimaryButton label={t('room.remove')} onPress={() => set(d.room_id, { active: 0 })} variant="text" />
              )}
            </View>
          );
        })}
        <PrimaryButton
          label={t('room.add')}
          variant="outline"
          onPress={() =>
            setDrafts((ds) => [
              ...ds,
              {
                room_id: newSurveyId(),
                name: t('room.newName', { n: shown.length + 1 }),
                lanes: '2',
                spots: '5',
                active: 1,
                created_at: new Date().toISOString(),
              },
            ])
          }
        />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onDone} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('room.save')} onPress={trySave} loading={saving || check.checking} style={actionBarButton} />
      </ActionBar>
      {check.element}
    </>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.lg },
  head: { paddingHorizontal: SPACING.md, marginBottom: SPACING.xs },
  rowBtn: { marginTop: SPACING.sm },
  setupRoom: { paddingTop: SPACING.md, marginBottom: SPACING.sm },
});
