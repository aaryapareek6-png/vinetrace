// Home. The user found the old one (ten equal buttons) stressful and boring,
// so since 22 Dec 2026, top to bottom:
//  1. A dark band: greeting and today's numbers.
//  2. One green button, New field survey.
//  3. What is late, only when something is.
//  4. "To do now": the first few jobs (see todo.ts).
//  5. The tools as big tiles, only this person's; Admins also see whose job
//     each one is (lib/homeTiles.ts).
//  6. Pre-cooling now, and where the fruit is, farm to container.

import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PrimaryButton } from '../../components/PrimaryButton';
import { MIN_TAP_TARGET, RADIUS, SPACING, TABULAR, TYPE, font } from '../../theme/tokens';
import { formatTimeOrTimestamp, formatTimestampDate } from '../../lib/format';
import { useWorkData, type Screen, type Target } from './useWorkData';
import { homeTiles, jobOf, tileCounts, type TileGroup, type TileKey } from '../../lib/homeTiles';
import type { TodoOpen } from './todo';
import { useAuth } from '../../lib/AuthContext';
import type { Duty } from '../../lib/access';
import { backUpPhone, backupOverdue, exportAllData, pickBackup, restoreBackup } from '../../lib/backup';
import { FormSheet } from '../../components/FormSheet';
import { formatTimestamp } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import type { PipelineStats, ReviewFilter, TodaySummary } from '../../lib/types';
import { elapsedParts } from '../../lib/precool';
import { startOldRecords, useOldRecords } from '../../lib/useOldRecords';
import { toDay } from '../../components/OldRecordsBanner';
import { DateField } from '../../components/DateField';
import { countErrors } from '../../lib/db';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface Props {
  onNewSurvey: () => void;
  onViewFilter: (filter: ReviewFilter) => void;
  /** Pallets and containers aren't per farm, so those rows open their own screens. */
  onOpen: (screen: Screen) => void;
  /** Open the form for one to-do line. */
  onTodo: (open: TodoOpen) => void;
  /** With sync on and nothing waiting, the server already has a copy: no backup reminder. */
  syncedToServer: boolean;
}

/** Lines shown before "Show all". */
const TODO_SHOWN = 3;

const TILES: Record<TileKey, { icon: IconName; title: string } & Target> = {
  visits: { icon: 'map-marker-outline', title: 'visit.title', todo: { kind: 'visits' } },
  lab: { icon: 'flask-outline', title: 'labs.title', todo: { kind: 'lab' } },
  harvest: { icon: 'truck-outline', title: 'gate.title', todo: { kind: 'harvest' } },
  plots: { icon: 'receipt-text-outline', title: 'end.title', screen: 'plots' },
  pallets: { icon: 'shipping-pallet', title: 'pallet.listTitle', screen: 'pallets' },
  containers: { icon: 'truck-cargo-container', title: 'container.listTitle', screen: 'containers' },
  materials: { icon: 'package-variant-closed', title: 'mat.open', screen: 'materials' },
  documents: { icon: 'file-document-outline', title: 'docs.open', screen: 'documents' },
  people: { icon: 'account-group-outline', title: 'people.open', screen: 'people' },
  slips: { icon: 'clipboard-check-outline', title: 'slips.title', screen: 'slips' },
};

const kg = (n: number) => Math.round(n).toLocaleString('en-IN');

// The fruit's path through the season, in the owner's words.
type FlowStep = Target & { key: string; icon: IconName; count: (s: PipelineStats, d: TodaySummary) => number };
const FLOW: FlowStep[] = [
  { key: 'harvestPlanned', icon: 'fruit-grapes-outline', filter: 'AWAITING_HARVEST', count: (s) => s.awaitingHarvest },
  { key: 'onRoad', icon: 'truck-outline', filter: 'AWAITING_UNLOADING', count: (_s, d) => d.trucksOnTheWay },
  { key: 'inGrids', icon: 'view-grid-outline', filter: 'IN_GRIDS', count: (_s, d) => d.lotsInHolding },
  { key: 'atPacking', icon: 'clipboard-check-outline', filter: 'AT_PACKING', count: (_s, d) => d.lotsAtPacking },
  { key: 'waitingPallet', icon: 'package-variant-closed', screen: 'pallets', count: (s) => s.awaitingPalletization },
  { key: 'onPallets', icon: 'shipping-pallet', screen: 'pallets', count: (s) => s.awaitingColdChain },
  { key: 'coldStore', icon: 'snowflake', screen: 'containers', count: (s) => s.awaitingDispatch },
  { key: 'inContainers', icon: 'truck-cargo-container', screen: 'containers', count: (_s, d) => d.palletsInContainers },
];

export function HomeScreen({ onNewSurvey, onViewFilter, onOpen, onTodo, syncedToServer }: Props) {
  const { colors } = useTheme();
  const { t, lang } = useI18n();
  const { person, can, owner } = useAuth();
  const { stats, today, lowMaterials, todo, hasFarms, backup, setBackup, inPreCool, load, attention: myAttention } = useWorkData();
  const [refreshing, setRefreshing] = useState(false);
  const [showAllTodo, setShowAllTodo] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  // The times in pre-cooling move on while Home is open.
  const [clock, setClock] = useState(() => new Date().toISOString());
  useEffect(() => {
    const id = setInterval(() => setClock(new Date().toISOString()), 60000);
    return () => clearInterval(id);
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const go = (target: Target) => () =>
    target.screen ? onOpen(target.screen) : target.filter ? onViewFilter(target.filter) : target.todo ? onTodo(target.todo) : undefined;
  // Whether this person may open what a row points at.
  const FARM_DUTIES: Duty[] = ['survey', 'approve', 'lab', 'buying', 'harvest', 'weighing', 'belt', 'packing', 'farmers'];
  const mayOpen = (target: Target) =>
    target.todo
      ? can('belt') || can('packing')
      : target.screen === 'pallets'
      ? can('packing') || can('cold')
      : target.screen === 'materials'
      ? can('packing')
      : target.screen === 'containers'
        ? can('containers')
        : target.filter
          ? FARM_DUTIES.some(can)
          : false;

  const now = new Date();
  const hour = now.getHours();
  const firstName = person?.full_name.trim().split(/\s+/)[0] ?? '';
  const greeting =
    t(hour < 12 ? 'home.hello.morning' : hour < 17 ? 'home.hello.afternoon' : 'home.hello.evening') + (firstName ? `, ${firstName}` : '');
  let dateText: string;
  try {
    dateText = now.toLocaleDateString(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  } catch {
    dateText = now.toDateString();
  }

  const oldDay = useOldRecords();
  const [oldPick, setOldPick] = useState<Date | null>(null);
  const [exportingAll, setExportingAll] = useState(false);
  // Restore: pick a file, show what is in it, add only what this phone is missing.
  type Picked = Extract<Awaited<ReturnType<typeof pickBackup>>, { ok: true }>;
  const [restoreFile, setRestoreFile] = useState<Picked | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);
  const [problems, setProblems] = useState(0);
  useEffect(() => {
    if (owner) countErrors().then(setProblems).catch(() => undefined);
  }, [owner, backup]);
  const startRestore = async () => {
    setBackupError(null);
    setRestoreNote(null);
    try {
      const f = await pickBackup();
      if (!f) return;
      if (!f.ok) return setBackupError(t(`restore.bad.${f.reason}`));
      setRestoreFile(f);
    } catch (e) {
      setBackupError(errorMessage(e));
    }
  };
  const runRestore = async () => {
    if (!restoreFile || restoring) return;
    setRestoring(true);
    try {
      const r = await restoreBackup(restoreFile.tables);
      setRestoreFile(null);
      setRestoreNote(t('restore.done', { added: r.added, skipped: r.skipped }));
      await load();
    } catch (e) {
      setBackupError(errorMessage(e));
    } finally {
      setRestoring(false);
    }
  };
  const runExportAll = async () => {
    setExportingAll(true);
    setBackupError(null);
    try {
      await exportAllData();
    } catch (e) {
      setBackupError(errorMessage(e));
    } finally {
      setExportingAll(false);
    }
  };

  const runBackup = async () => {
    setBackingUp(true);
    setBackupError(null);
    try {
      const at = await backUpPhone();
      setBackup((b) => (b ? { ...b, lastBackupAt: at } : b));
    } catch (e) {
      setBackupError(errorMessage(e));
    } finally {
      setBackingUp(false);
    }
  };

  // Behind on backups (and the server has no copy): shown near the top, in amber.
  // The backup is the owner's job.
  const backupLate = owner && !!backup && !syncedToServer && backupOverdue(backup);

  // Late: only the warning and its button. The rest of backup stays at the bottom.
  const backupWarning = () =>
    backup ? (
      <View style={styles.pad}>
        <View style={[styles.backupCard, { backgroundColor: colors.surface, borderColor: colors.statusPending }]}>
          <Text accessibilityRole="header" style={[TYPE.bodyStrong, { color: colors.statusPendingText }]}>
            {backup.lastBackupAt ? t('backup.lateTitle') : t('backup.neverTitle')}
          </Text>
          <Text style={[TYPE.small, { color: colors.text }]}>{t('backup.lateBody', { n: backup.records })}</Text>
          <PrimaryButton label={t('backup.button')} onPress={runBackup} loading={backingUp} variant="outline" />
          {backupError ? <Text style={[TYPE.small, { color: colors.statusRejected }]}>{backupError}</Text> : null}
        </View>
      </View>
    ) : null;

  const backupCard = () =>
    // Admins always see it: on a new phone it is where a backup is restored.
    owner && backup ? (
      <View style={styles.pad}>
        {sectionTitle(t('backup.title'))}
        <View style={[styles.backupCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[TYPE.body, { color: colors.text }]}>
            {backup.records === 0
              ? t('restore.emptyPhone')
              : backup.lastBackupAt
                ? t('backup.last', { time: formatTimeOrTimestamp(backup.lastBackupAt) })
                : t('backup.never')}
          </Text>
          {backup.records > 0 && !backupLate && (
            <PrimaryButton label={t('backup.button')} onPress={runBackup} loading={backingUp} variant="outline" />
          )}
          {backup.records > 0 && <PrimaryButton label={t('backup.excel')} onPress={runExportAll} loading={exportingAll} variant="text" />}
          <PrimaryButton label={t('restore.button')} onPress={startRestore} variant="text" />
          {problems > 0 ? <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('errors.noted', { n: problems })}</Text> : null}
          {restoreNote ? <Text style={[TYPE.small, { color: colors.text }]}>{restoreNote}</Text> : null}
          <FormSheet
            visible={!!restoreFile}
            title={t('restore.title')}
            description={t('restore.ask', {
              when: restoreFile?.exportedAt ? formatTimestamp(restoreFile.exportedAt) : '—',
              surveys: restoreFile?.counts.surveys ?? 0,
              lots: restoreFile?.counts.lots ?? 0,
              pallets: restoreFile?.counts.pallets ?? 0,
              containers: restoreFile?.counts.containers ?? 0,
            })}
            saveLabel={t('restore.go')}
            onSave={runRestore}
            onCancel={() => setRestoreFile(null)}
            saving={restoring}
          >
            <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('restore.safe')}</Text>
          </FormSheet>
          {backupError ? <Text style={[TYPE.small, { color: colors.statusRejected }]}>{backupError}</Text> : null}
        </View>
      </View>
    ) : null;

  const sectionTitle = (text: string) => (
    <Text accessibilityRole="header" style={[TYPE.label, styles.sectionTitle, { color: colors.textMuted }]}>
      {text}
    </Text>
  );

  const number = (value: string, label: string) => (
    <View style={styles.number} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.numberValue, font('display'), TABULAR, { color: colors.headerAccent }]}>{value}</Text>
      <Text style={[TYPE.small, { color: colors.headerTextMuted }]}>{label}</Text>
    </View>
  );

  const waiting = tileCounts(todo ?? []);
  const noteOf = (key: TileKey) =>
    key === 'materials'
      ? lowMaterials.length > 0 ? t('home.tile.low', { n: lowMaterials.length }) : null
      : waiting[key] ? t('home.tile.waiting', { n: waiting[key] as number }) : null;
  const TILE_COLOURS: Record<TileGroup['key'], { bg: string; pressed: string; text: string; sub: string; icon: string; border: string }> = {
    farm: { bg: colors.fill, pressed: colors.fillPressed, text: colors.onFill, sub: colors.onFill, icon: colors.onFill, border: colors.fill },
    factory: { bg: colors.fill, pressed: colors.fillPressed, text: colors.onFill, sub: colors.onFill, icon: colors.onFill, border: colors.fill },
    admin: { bg: colors.surface, pressed: colors.pressed, text: colors.text, sub: colors.textMuted, icon: colors.primary, border: colors.border },
  };
  const toolTile = (group: TileGroup['key'], key: TileKey) => {
    const c = TILE_COLOURS[group];
    const { icon, title, ...target } = TILES[key];
    const note = noteOf(key);
    // Admins see every box, so each says whose work it is, in the words of People and access.
    const job = !owner ? null : jobOf(key).length ? t('home.tile.job', { job: jobOf(key).map((d) => t(`duty.${d}`)).join(', ') }) : t('home.tile.admins');
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityLabel={[t(title), job, note].filter(Boolean).join(', ')}
        onPress={go(target)}
        style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? c.pressed : c.bg, borderColor: c.border }]}
      >
        <View style={styles.tileTop}>
          <MaterialCommunityIcons name={icon} size={26} color={c.icon} />
          {note ? <Text style={[TYPE.label, styles.tileNote, { color: c.text }]}>{note}</Text> : null}
        </View>
        <View>
          <Text style={[TYPE.bodyStrong, { color: c.text }]}>{t(title)}</Text>
          {job ? <Text style={[TYPE.small, { color: c.sub }]}>{job}</Text> : null}
        </View>
      </Pressable>
    );
  };
  // The very first day: the "Start here" card has the button instead.
  const starting = !!todo && !hasFarms && todo.length === 0 && can('survey');

  return (
    <Page flush style={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      <View style={[styles.band, { backgroundColor: colors.headerBackground, borderBottomColor: colors.headerBorder }]}>
        <Text style={[TYPE.small, { color: colors.headerTextMuted }]}>{dateText}</Text>
        <Text accessibilityRole="header" style={[TYPE.title, styles.greeting, { color: colors.headerText }]}>
          {greeting}
        </Text>
        {today && (
          <View style={styles.numbers}>
            {number(`${kg(today.kgReceivedToday)} kg`, t('home.num.received'))}
            {number(kg(today.boxesPackedToday), t('home.num.boxes'))}
            {number(kg(today.palletsPackedToday), t('home.num.pallets'))}
          </View>
        )}
      </View>
      {can('survey') && !starting && (
        <View style={styles.pad}>
          <PrimaryButton label={t('home.newSurvey')} onPress={onNewSurvey} />
        </View>
      )}

      {/* Is anything late? */}
      {today && myAttention.length > 0 && (
        <View style={styles.pad}>
          <View style={[styles.attnCard, { backgroundColor: colors.surface, borderColor: colors.statusPending }]}>
            <View style={styles.attnHead}>
              <MaterialCommunityIcons name="alert-outline" size={20} color={colors.statusPendingText} />
              <Text style={[TYPE.bodyStrong, { color: colors.statusPendingText }]}>
                {myAttention.length === 1 ? t('home.attn.titleOne') : t('home.attn.titleMany', { n: myAttention.length })}
              </Text>
            </View>
            {myAttention.map((a) => (
              <Pressable
                key={a.key}
                accessibilityRole="button"
                disabled={!mayOpen(a)}
                onPress={go(a)}
                style={({ pressed }) => [styles.attnRow, { borderTopColor: colors.border }, pressed && { backgroundColor: colors.pressed }]}
              >
                <View style={[styles.dot, { backgroundColor: a.danger ? colors.statusRejected : colors.statusPending }]} />
                <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{a.text}</Text>
                {a.count !== undefined ? (
                  <Text style={[TYPE.heading, TABULAR, { color: colors.text }]}>{a.count}</Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {backupLate && backupWarning()}

      {/* What do I do now? */}
      {starting && (
        <View style={styles.pad}>
          <View style={[styles.startCard, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
            <Text accessibilityRole="header" style={[TYPE.heading, { color: colors.text }]}>{t('home.start.title')}</Text>
            {['home.start.step1', 'home.start.step2', 'home.start.step3'].map((k, i) => (
              <View key={k} style={styles.startStep}>
                <View style={[styles.startNum, { backgroundColor: colors.fill }]}>
                  <Text style={[TYPE.label, { color: '#1A1A1A' }]}>{i + 1}</Text>
                </View>
                <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{t(k)}</Text>
              </View>
            ))}
            <PrimaryButton label={t('home.newSurvey')} onPress={onNewSurvey} style={styles.startBtn} />
          </View>
        </View>
      )}
      {todo && (hasFarms || todo.length > 0) && (
        <View style={styles.pad}>
          {sectionTitle(todo.length > 0 ? t('todo.titleCount', { n: todo.length }) : t('todo.title'))}
          {todo.length === 0 ? (
            <View style={[styles.allClear, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <MaterialCommunityIcons name="check-circle-outline" size={22} color={colors.statusPassed} />
              <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{t('todo.none')}</Text>
            </View>
          ) : (
            <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {(showAllTodo ? todo : todo.slice(0, TODO_SHOWN)).map((item, i) => {
                const title = t(item.titleKey);
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityLabel={[title, item.detail.replace(/\n/g, ', '), item.draftAt ? t('draft.notSaved', { time: formatTimeOrTimestamp(item.draftAt) }) : ''].filter(Boolean).join(', ')}
                    onPress={() => onTodo(item.open)}
                    style={({ pressed }) => [
                      styles.todoRow,
                      i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                      pressed && { backgroundColor: colors.pressed },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={item.draftAt ? 'pencil-outline' : item.icon}
                      size={22}
                      color={item.draftAt ? colors.statusPendingText : colors.primary}
                    />
                    <View style={styles.todoText}>
                      <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{title}</Text>
                      {item.detail ? (
                        <Text style={[TYPE.small, { color: colors.textMuted }]} numberOfLines={1}>
                          {item.detail.replace(/\n/g, ', ')}
                        </Text>
                      ) : null}
                      {item.draftAt && (
                        <Text style={[TYPE.small, { color: colors.statusPendingText }]}>
                          {t('draft.notSaved', { time: formatTimeOrTimestamp(item.draftAt) })}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
              {todo.length > TODO_SHOWN && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowAllTodo((v) => !v)}
                  style={({ pressed }) => [
                    styles.todoMore,
                    { borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.pressed },
                  ]}
                >
                  <Text style={[TYPE.bodyStrong, { color: colors.primary }]}>
                    {showAllTodo ? t('todo.showLess') : t('todo.showAll', { n: todo.length })}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
      )}

      {todo && (
        <View style={[styles.pad, styles.tileGroups]}>
          {homeTiles({ owner, can }, hasFarms).map((g) => (
            <View key={g.key} style={styles.tiles}>{g.tiles.map((key) => toolTile(g.key, key))}</View>
          ))}
        </View>
      )}

      {inPreCool.length > 0 && can('cold') && (
        <View style={styles.pad}>
          {sectionTitle(t('home.inPreCooling', { n: inPreCool.length }))}
          <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {inPreCool.map((pl, i) => {
              const name = t('pallet.name', { number: pl.pallet_number ?? '—', date: formatTimestampDate(pl.packed_timestamp) });
              const detail = [
                pl.pc_grid ? t('trace.grid', { grid: pl.pc_grid }) : null,
                t('coldChain.round', { n: pl.pc_round ?? 1 }),
              ]
                .filter(Boolean)
                .join(', ');
              const since = pl.pc_entry ? elapsedParts(pl.pc_entry, clock) : null;
              const sinceText = since ? t('coldChain.elapsed', { h: since.h, m: since.m }) : '';
              return (
                <Pressable
                  key={pl.pallet_id}
                  accessibilityRole="button"
                  accessibilityLabel={[t('todo.finishPreCool'), name, detail, sinceText].filter(Boolean).join(', ')}
                  onPress={() =>
                    onTodo({ kind: 'cold', palletId: pl.pallet_id, label: name, stage: 'PRE_COOLING', finishId: pl.pc_id ?? undefined })
                  }
                  style={({ pressed }) => [
                    styles.todoRow,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.pressed },
                  ]}
                >
                  <MaterialCommunityIcons name="fan" size={22} color={colors.primary} />
                  <View style={styles.todoText}>
                    <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{name}</Text>
                    <Text style={[TYPE.small, { color: colors.textMuted }]} numberOfLines={1}>
                      {detail}
                    </Text>
                  </View>
                  <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>{sinceText}</Text>
                  <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Where is the fruit? */}
      {today && stats && (
        <View style={styles.pad}>
          {sectionTitle(t('home.flow.title'))}
          <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {FLOW.map((step, i) => {
              const n = step.count(stats, today);
              const label = t(`home.flow.${step.key}`);
              return (
                <Pressable
                  key={step.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}: ${n}`}
                  accessibilityState={{ disabled: n === 0 }}
                  // Nothing there: tapping would only open an empty list.
                  disabled={n === 0 || !mayOpen(step)}
                  onPress={go(step)}
                  style={({ pressed }) => [
                    styles.flowRow,
                    i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.pressed },
                  ]}
                >
                  <MaterialCommunityIcons name={step.icon} size={22} color={n > 0 ? colors.primary : colors.textMuted} />
                  <Text style={[TYPE.body, styles.flowLabel, { color: n > 0 ? colors.text : colors.textMuted }]}>{label}</Text>
                  <Text style={[n > 0 ? TYPE.bodyStrong : TYPE.body, TABULAR, { color: n > 0 ? colors.text : colors.textMuted }]}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {backupCard()}

      {owner && !oldDay && (
        <View style={styles.pad}>
          {sectionTitle(t('oldRecords.title'))}
          <Text style={[TYPE.body, { color: colors.text }]}>{t('oldRecords.explain')}</Text>
          <PrimaryButton label={t('oldRecords.start')} onPress={() => setOldPick(new Date())} variant="outline" style={styles.peopleBtn} />
          <FormSheet
            visible={!!oldPick}
            title={t('oldRecords.title')}
            description={t('oldRecords.ask')}
            saveLabel={t('oldRecords.useDay')}
            onSave={async () => {
              if (oldPick) await startOldRecords(toDay(oldPick));
              setOldPick(null);
              load();
            }}
            onCancel={() => setOldPick(null)}
          >
            <DateField label={t('oldRecords.day')} value={oldPick ?? new Date()} onChange={setOldPick} />
          </FormSheet>
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  peopleBtn: { marginTop: SPACING.sm },
  pad: { paddingHorizontal: SPACING.md, paddingTop: SPACING.md },
  page: { paddingTop: 0 },
  band: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.md, borderBottomWidth: StyleSheet.hairlineWidth },
  greeting: { marginTop: 2 },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACING.lg, rowGap: SPACING.sm, marginTop: SPACING.md },
  number: { gap: 1 },
  numberValue: { fontSize: 22, lineHeight: 28 },
  sectionTitle: { marginBottom: SPACING.sm },
  allClear: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: MIN_TAP_TARGET,
  },
  attnCard: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  attnHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm + 2 },
  attnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: MIN_TAP_TARGET,
    paddingVertical: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  tileGroups: { gap: SPACING.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 92,
    justifyContent: 'space-between',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.sm + 4,
  },
  tileTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  tileNote: { flexShrink: 1, textAlign: 'right' },
  list: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  flowRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, minHeight: MIN_TAP_TARGET },
  todoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: MIN_TAP_TARGET + 8,
  },
  todoText: { flex: 1, gap: 2 },
  todoMore: { alignItems: 'center', justifyContent: 'center', minHeight: MIN_TAP_TARGET, borderTopWidth: StyleSheet.hairlineWidth },
  startCard: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.sm },
  startStep: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  startNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  startBtn: { marginTop: SPACING.sm },
  backupCard: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.sm },
  flowLabel: { flex: 1, marginLeft: SPACING.md, marginRight: SPACING.md, paddingVertical: SPACING.sm },
});
