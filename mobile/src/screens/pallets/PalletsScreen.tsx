// Packhouse: pallet cards. List of pallets (newest first) with where each
// one is now and a button for its next step (pre-cooling, cold store, put in
// a container); "New pallet card" opens the digital card; tapping a pallet
// shows its full trace with the same next-step button.

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow } from '../../components/ListRow';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { deleteDraft, getPallets, getPreCoolRounds } from '../../lib/db';
import { SavedState } from '../../components/SavedState';
import { palletRowStep as coldStepOf } from '../../lib/precool';
import { formatTimestamp, formatTimestampDate } from '../../lib/format';
import { ColdChainLogRecord, ColdChainStage, PalletRow, TraceTarget } from '../../lib/types';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { PalletCardScreen } from './PalletCardScreen';
import { ColdChainScreen } from '../coldChain/ColdChainScreen';
import { PreCoolFinishScreen } from '../coldChain/PreCoolFinishScreen';
import { PreCoolRoomScreen } from '../coldChain/PreCoolRoomScreen';
import { TraceView } from '../trace/TraceView';
import { useAuth } from '../../lib/AuthContext';
import { currentSeason, SeasonField } from '../../components/SeasonField';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';

interface Props {
  sync: SyncEngineState;
  onBack: () => void;
  /** Open the Trace tab on a record (lot, farmer, container) from here. */
  onTrace: (target: TraceTarget) => void;
  /** Opened from Home's to-do list: go straight to this pallet's cold form, back to Home after. */
  startAt?: { palletId: string; label: string; stage: ColdChainStage; finishId?: string } | 'new' | null;
  /** Open the Containers screen (a cold-stored pallet's next step). */
  onLoad: () => void;
}

type View_ =
  | { name: 'list' }
  | { name: 'new' }
  | { name: 'detail'; palletId: string }
  | { name: 'room' }
  | { name: 'cold'; palletId: string; label: string; stage: ColdChainStage; fromList?: boolean; fromRoom?: boolean; preset?: { roomId: string; spot: string } }
  | { name: 'finish'; palletId: string; label: string; finishId: string; fromList?: boolean; fromRoom?: boolean };


export function PalletsScreen({ sync, onBack, onTrace, startAt, onLoad }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can, owner } = useAuth();
  const [view, setView] = useState<View_>(
    startAt === 'new'
      ? { name: 'new' }
      : startAt?.finishId
        ? { name: 'finish', palletId: startAt.palletId, label: startAt.label, finishId: startAt.finishId }
        : startAt
          ? { name: 'cold', palletId: startAt.palletId, label: startAt.label, stage: startAt.stage }
          : { name: 'list' },
  );
  const [pallets, setPallets] = useState<PalletRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [season, setSeason] = useState<number | null>(currentSeason());
  const load = useCallback(async () => setPallets(await getPallets(season)), [season]);
  const list = useShowMore(pallets, season);
  const { version } = useEditing();
  useEffect(() => {
    if (view.name === 'list' || view.name === 'detail' || view.name === 'room') load();
  }, [view, load, version]);

  const label = (p: { pallet_number: string | null; packed_timestamp: string }) =>
    t('pallet.name', { number: p.pallet_number ?? '—', date: formatTimestampDate(p.packed_timestamp) });

  const statusOf = (p: PalletRow): { text: string; color: string } => {
    if (p.container_number) return { text: t('pallet.status.loaded', { container: p.container_number }), color: colors.statusPassed };
    if (p.has_cold_storage) return { text: t('pallet.status.coldStorage'), color: colors.text };
    const step = coldStepOf(p);
    if (step === 'finish') return { text: t('pallet.status.preCoolRound', { n: p.pc_round ?? 1 }), color: colors.text };
    if (step === 'again' && p.pc_moisture) {
      return {
        text: t('pallet.status.preCooled', { level: t(`coldChain.moisture.${p.pc_moisture}`).toLowerCase() }),
        color: colors.statusPendingText,
      };
    }
    // Finished (or saved before rounds existed, with no finish in the app): waiting for the cold store.
    if (step === 'coldStore') return { text: t('pallet.status.preCooledDone'), color: colors.text };
    return { text: t('pallet.status.packed'), color: colors.statusPendingText };
  };

  const openCold = (p: PalletRow, stage: ColdChainStage) =>
    setView({ name: 'cold', palletId: p.pallet_id, label: label(p), stage, fromList: view.name === 'list' });

  /** The one next step for a pallet not yet in a container. */
  const nextStep = (p: PalletRow): { label: string; go: () => void } | null => {
    const step = coldStepOf(p);
    // Loading is the containers duty; the cooling steps are the cold chain duty.
    if (step === 'load' ? !can('containers') : step !== null && !can('cold')) return null;
    switch (step) {
      case null:
        return null;
      case 'load':
        return { label: t('todo.load'), go: onLoad };
      case 'start':
        return { label: t('todo.preCool'), go: () => openCold(p, 'PRE_COOLING') };
      case 'finish':
        return {
          label: t('todo.finishPreCool'),
          go: () =>
            setView({ name: 'finish', palletId: p.pallet_id, label: label(p), finishId: p.pc_id!, fromList: view.name === 'list' }),
        };
      case 'again':
        return { label: t('todo.preCoolAgain'), go: () => openCold(p, 'PRE_COOLING') };
      case 'coldStore':
        return { label: t('todo.coldStore'), go: () => openCold(p, 'COLD_STORAGE') };
    }
  };

  // Where Finish leads back to.
  const backFrom = (v: { palletId: string; fromList?: boolean; fromRoom?: boolean }) =>
    v.fromRoom
      ? setView({ name: 'room' })
      : startAt
        ? onBack()
        : setView(v.fromList ? { name: 'list' } : { name: 'detail', palletId: v.palletId });

  // The round being finished (loaded when the Finish view opens).
  // undefined while loading; null when the round is not on this phone (a
  // draft left over from a restored backup, or the lookup failed).
  const [finishRound, setFinishRound] = useState<ColdChainLogRecord | null | undefined>(undefined);
  const finishId = view.name === 'finish' ? view.finishId : null;
  const finishPallet = view.name === 'finish' ? view.palletId : null;
  useEffect(() => {
    setFinishRound(undefined);
    if (finishId && finishPallet) {
      getPreCoolRounds(finishPallet)
        .then((rs) => setFinishRound(rs.find((r) => r.cold_chain_id === finishId) ?? null))
        .catch(() => setFinishRound(null));
    }
  }, [finishId, finishPallet]);

  if (view.name === 'new') {
    return <PalletCardScreen sync={sync} onDone={() => (startAt ? onBack() : setView({ name: 'list' }))} />;
  }

  if (view.name === 'cold') {
    return (
      <ColdChainScreen
        palletId={view.palletId}
        palletLabel={view.label}
        stage={view.stage}
        sync={sync}
        preset={view.preset}
        draftInfo={{
          key: `${view.stage === 'PRE_COOLING' ? 'precool' : 'cold'}:${view.palletId}`,
          titleKey: view.stage === 'PRE_COOLING' ? 'todo.preCool' : 'todo.coldStore',
          detail: view.label,
          open: { kind: 'cold', palletId: view.palletId, label: view.label, stage: view.stage },
        }}
        onDone={() => backFrom(view)}
      />
    );
  }

  if (view.name === 'room') {
    const fromRoom = (p: PalletRow, stage: ColdChainStage, preset?: { roomId: string; spot: string }) =>
      setView({ name: 'cold', palletId: p.pallet_id, label: label(p), stage, fromRoom: true, preset });
    return (
      <PreCoolRoomScreen
        pallets={pallets}
        label={label}
        act={can('cold')}
        admin={owner}
        sync={sync}
        onStart={(p, roomId, spot) => fromRoom(p, 'PRE_COOLING', { roomId, spot })}
        onAgain={(p) => fromRoom(p, 'PRE_COOLING')}
        onColdStore={(p) => fromRoom(p, 'COLD_STORAGE')}
        onFinish={(p) => setView({ name: 'finish', palletId: p.pallet_id, label: label(p), finishId: p.pc_id!, fromRoom: true })}
        onOpen={(p) => setView({ name: 'detail', palletId: p.pallet_id })}
        onBack={() => setView({ name: 'list' })}
      />
    );
  }

  if (view.name === 'finish') {
    if (finishRound === undefined) return null;
    if (finishRound === null) {
      return (
        <SavedState
          message={t('coldChain.roundMissing')}
          onDone={async () => {
            await deleteDraft(`precoolOut:${view.finishId}`);
            backFrom(view);
          }}
        />
      );
    }
    return (
      <PreCoolFinishScreen
        palletLabel={view.label}
        round={finishRound}
        sync={sync}
        draftInfo={{
          key: `precoolOut:${view.finishId}`,
          titleKey: 'todo.finishPreCool',
          detail: view.label,
          open: { kind: 'cold', palletId: view.palletId, label: view.label, stage: 'PRE_COOLING', finishId: view.finishId },
        }}
        onDone={() => backFrom(view)}
      />
    );
  }

  if (view.name === 'detail') {
    const p = pallets.find((x) => x.pallet_id === view.palletId);
    return (
      <>
        <Page flush>
          <TraceView
            target={{ kind: 'pallet', id: view.palletId }}
            onOpen={(target) =>
              target.kind === 'pallet' ? setView({ name: 'detail', palletId: target.id }) : onTrace(target)
            }
          />
        </Page>
        <ActionBar>
          <PrimaryButton label={t('nav.back')} onPress={() => setView({ name: 'list' })} variant="outline" style={actionBarButton} />
          {p && nextStep(p) && (
            <PrimaryButton label={nextStep(p)!.label} onPress={nextStep(p)!.go} style={actionBarButton} />
          )}
        </ActionBar>
      </>
    );
  }

  return (
    <>
      <Page
        flush
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.top}>
          <PageTitle title={t('pallet.listTitle')} description={t('pallet.listDescription')} />
          {can('packing') && <PrimaryButton label={t('pallet.new')} onPress={() => setView({ name: 'new' })} />}
          <PrimaryButton label={t('room.open')} onPress={() => setView({ name: 'room' })} variant="outline" style={styles.rowBtn} />
        </View>
        <SeasonField value={season} onChange={setSeason} />
        {pallets.length === 0 && (
          <Text style={[TYPE.body, styles.empty, { color: colors.textMuted }]}>{t('pallet.none')}</Text>
        )}
        {pallets.length > 0 && (<ListGroup>{list.shown.map((p, i) => {
          const status = statusOf(p);
          const next = nextStep(p);
          return (
            <ListRow
              key={p.pallet_id}
              first={i === 0}
              title={label(p)}
              subtitle={`${p.lot_codes ?? '—'}\n${formatTimestamp(p.packed_timestamp)}`}
              right={
                <View style={styles.right}>
                  <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>
                    {t('trace.boxes', { count: p.line_boxes })}
                  </Text>
                  <Text style={[TYPE.small, { color: status.color }]}>{status.text}</Text>
                </View>
              }
              onPress={() => setView({ name: 'detail', palletId: p.pallet_id })}
              footer={
                next && (
                  <>
                    <PrimaryButton label={next.label} onPress={next.go} style={styles.rowBtn} />
                    {coldStepOf(p) === 'again' && (
                      // Moisture asks for another round, but the representative may decide otherwise:
                      // the cold store form warns about the moisture.
                      <PrimaryButton
                        label={t('todo.coldStore')}
                        onPress={() => openCold(p, 'COLD_STORAGE')}
                        variant="outline"
                        style={styles.rowBtn}
                      />
                    )}
                  </>
                )
              }
            />
          );
        })}</ListGroup>)}
        <ShowMoreButton more={list.more} onPress={list.showMore} />
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.lg },
  empty: { paddingHorizontal: SPACING.md },
  right: { alignItems: 'flex-end', gap: 2 },
  rowBtn: { marginTop: SPACING.sm },
});
