// My work: what everyone who is not an Admin opens to (owner, 23 Dec 2026).
// Several jobs: one big box for each. One job, or a box tapped: that job's
// work and nothing else, one button for each thing that is waiting.
// Which jobs and which tools: lib/jobs.ts.

import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ShowMoreButton, useShowMore } from '../../components/ShowMore';
import { RADIUS, SPACING, TYPE } from '../../theme/tokens';
import type { Duty } from '../../lib/access';
import { byTitle, jobFor, jobsOf, onePerFarm, type Job, type Tool } from '../../lib/jobs';
import { endWarnings, type Plot } from '../../lib/plotEnd';
import { elapsedParts } from '../../lib/precool';
import { farmTitle } from '../../lib/farm';
import { localDay } from '../../lib/packing';
import { count, paperDay } from '../../lib/weightSlipPaper';
import { formatTimeOrTimestamp, formatTimestampDate } from '../../lib/format';
import { loadPlots } from '../plotEnd/PlotsScreen';
import { itemDuties, type TodoItem, type TodoOpen } from './todo';
import { useWorkData } from './useWorkData';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const JOB_ICON: Record<Duty, IconName> = {
  survey: 'clipboard-plus-outline', approve: 'clipboard-check-outline', farmers: 'account-outline', lab: 'flask-outline',
  buying: 'cash', harvest: 'fruit-grapes-outline', weighing: 'scale', belt: 'tray-full', packing: 'package-variant-closed',
  cold: 'snowflake', containers: 'truck-cargo-container', reports: 'file-document-outline', prices: 'currency-inr',
};

const TOOL_LABEL: Record<Tool, string> = {
  newSurvey: 'home.newSurvey', addFarmer: 'farmer.addTitle', visits: 'visit.title', lab: 'work.all', harvest: 'work.all',
  slips: 'slips.title', plots: 'end.title', belts: 'packhouse.title', orders: 'packhouse.orders', newPallet: 'pallet.new',
  pallets: 'pallet.listTitle', materials: 'mat.open', newContainer: 'todo.newContainer', containers: 'container.listTitle',
  reports: 'reports.open', trace: 'trace.title',
};
/** Starting something new: a button of its own above the list. */
const STARTS: Tool[] = ['newSurvey', 'addFarmer', 'newPallet', 'newContainer', 'belts'];

/** Headings and buttons in a worker's own words; the rest keep the to-do's name and "Start". */
const HEADING: Record<string, string> = { 'todo.weightSlip': 'work.trucks', 'todo.labResult': 'work.reportCame' };
const BUTTON: Record<string, string> = {
  'todo.weightSlip': 'work.truckHere', 'todo.labResult': 'work.fillResult', 'todo.approve': 'work.look', 'todo.decide': 'work.decide',
  'todo.waitingBelt': 'packhouse.putOn', 'todo.finishOnBelt': 'work.open', 'todo.backOnBelt': 'work.open', 'todo.visitPlan': 'work.chooseDay',
  'todo.lotRejects': 'work.weigh', 'todo.truckOut': 'work.truckLeft',
};

interface Props {
  /** The job that is open; null: the boxes. */
  job: Duty | null;
  onJob: (job: Duty) => void;
  onTodo: (open: TodoOpen) => void;
  onTool: (tool: Tool) => void;
  onPlot: (surveyId: string) => void;
}

export function MyWorkScreen({ job, onJob, onTodo, onTool, onPlot }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person, can } = useAuth();
  const data = useWorkData();
  const [refreshing, setRefreshing] = useState(false);
  const jobs = jobsOf(person);
  const open = jobs.find((j) => j.job === job) ?? (jobs.length === 1 ? jobs[0] : null);

  const { load } = data;

  // One line per farm: a worker taps the farm, not a list of names.
  const work = onePerFarm(data.todo ?? [], (item, surveyId): TodoOpen =>
    item.titleKey === 'todo.labResult' ? { kind: 'lab', surveyId, step: can('lab') ? 'result' : undefined } : { kind: 'visits', surveyId }
  );
  const mine = (j: Job) => work.filter((i) => jobFor(itemDuties(i), jobs) === j.job);
  // Late trucks and lots are already in the list; a lab result shows there too.
  const late = (j: Job) => data.attention.filter((a) => jobFor(a.duty, jobs) === j.job && j.job !== 'lab');
  // Only the laboratory fills a result; a buyer just sees who is still waited for.
  const heading = (key: string) => t(key === 'todo.labResult' && !can('lab') ? key : HEADING[key] ?? key);

  const refresh = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }}
      tintColor={colors.primary}
    />
  );

  if (jobs.length === 0) {
    return (
      <Page>
        <PageTitle title={t('work.title')} />
        <Text style={[TYPE.body, { color: colors.text }]}>{t('work.noJobs')}</Text>
      </Page>
    );
  }
  if (!data.todo) return null;

  if (!open) {
    const paint = {
      farm: { bg: colors.fill, pressed: colors.fillPressed, text: colors.onFill, icon: colors.onFill, border: colors.fill },
      factory: { bg: colors.fill, pressed: colors.fillPressed, text: colors.onFill, icon: colors.onFill, border: colors.fill },
      admin: { bg: colors.surface, pressed: colors.pressed, text: colors.text, icon: colors.primary, border: colors.border },
    };
    return (
      <Page refreshControl={refresh}>
        <PageTitle title={t('work.title')} />
        <View style={styles.boxes}>
          {jobs.map((j) => {
            const c = paint[j.group];
            const lines = byTitle(mine(j)).map((g) => `${heading(g.titleKey)}: ${g.items.length}`);
            if (j.job === 'cold' && data.inPreCool.length > 0) lines.push(t('home.inPreCooling', { n: data.inPreCool.length }));
            if (lines.length === 0) lines.push(t('work.nothing'));
            return (
              <Pressable
                key={j.job}
                accessibilityRole="button"
                accessibilityLabel={[t(`duty.${j.job}`), ...lines].join(', ')}
                onPress={() => onJob(j.job)}
                style={({ pressed }) => [styles.box, { backgroundColor: pressed ? c.pressed : c.bg, borderColor: c.border }]}
              >
                <MaterialCommunityIcons name={JOB_ICON[j.job]} size={32} color={c.icon} />
                <View style={styles.boxText}>
                  <Text style={[TYPE.heading, { color: c.text }]}>{t(`duty.${j.job}`)}</Text>
                  {lines.slice(0, 3).map((l) => (
                    <Text key={l} style={[TYPE.body, { color: c.text }]}>{l}</Text>
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Page>
    );
  }

  const items = mine(open);
  const starts = open.tools.filter((x) => STARTS.includes(x));
  const others = open.tools.filter((x) => !STARTS.includes(x));
  return (
    <Page refreshControl={refresh}>
      <PageTitle title={t(`duty.${open.job}`)} description={[t(`duty.${open.job}.does`), items.length > 0 ? t('home.tile.waiting', { n: items.length }) : t('todo.none')].join('\n')} />
      {late(open).map((a) => (
        <Text key={a.key} style={[TYPE.bodyStrong, styles.late, { color: a.danger ? colors.statusRejected : colors.statusPendingText }]}>
          {a.count === undefined ? a.text : `${a.text}: ${a.count}`}
        </Text>
      ))}
      {starts.map((x) => (
        <PrimaryButton key={x} label={t(TOOL_LABEL[x])} onPress={() => onTool(x)} variant={items.length > 0 && open.job !== 'survey' ? 'outline' : 'primary'} style={styles.start} />
      ))}
      {byTitle(items).map((g) => (
        <WorkGroup key={g.titleKey} title={heading(g.titleKey)} items={g.items} onOpen={onTodo} />
      ))}
      {open.job === 'cold' && data.inPreCool.length > 0 && (
        <View style={styles.wide}>
          <ListSectionHeading title={t('home.inPreCooling', { n: data.inPreCool.length })} />
          <ListGroup>
            {data.inPreCool.map((pl, i) => {
              const name = t('pallet.name', { number: pl.pallet_number ?? '—', date: formatTimestampDate(pl.packed_timestamp) });
              const since = pl.pc_entry ? elapsedParts(pl.pc_entry, new Date().toISOString()) : null;
              return (
                <ListRow
                  key={pl.pallet_id}
                  first={i === 0}
                  title={name}
                  subtitle={[pl.pc_grid ? t('trace.grid', { grid: pl.pc_grid }) : null, since ? t('coldChain.elapsed', { h: since.h, m: since.m }) : null].filter(Boolean).join('\n')}
                  footer={
                    <PrimaryButton
                      label={t('todo.finishPreCool')}
                      onPress={() => onTodo({ kind: 'cold', palletId: pl.pallet_id, label: name, stage: 'PRE_COOLING', finishId: pl.pc_id ?? undefined })}
                      style={styles.act}
                    />
                  }
                />
              );
            })}
          </ListGroup>
        </View>
      )}
      {open.job === 'weighing' && <PlotsToEnd onPlot={onPlot} />}
      {others.length > 0 && (
        <View style={styles.others}>
          {others.map((x) => (
            <PrimaryButton key={x} label={t(TOOL_LABEL[x])} onPress={() => onTool(x)} variant="text" style={styles.other} />
          ))}
        </View>
      )}
    </Page>
  );
}

function WorkGroup({ title, items, onOpen }: { title: string; items: TodoItem[]; onOpen: (open: TodoOpen) => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { can } = useAuth();
  const button = (key: string) => (key === 'todo.labResult' && !can('lab') ? 'work.open' : BUTTON[key] ?? 'work.start');
  const list = useShowMore(items, title);
  return (
    <View style={styles.wide}>
      <ListSectionHeading title={`${title} (${items.length})`} />
      <ListGroup>
        {list.shown.map((item, i) => {
          const [first, ...rest] = item.lines ?? item.detail.split('\n');
          return (
            <ListRow
              key={item.key}
              first={i === 0}
              title={first}
              subtitle={rest.join('\n') || undefined}
              footer={
                <PrimaryButton label={t(item.draftAt ? 'work.continue' : button(item.titleKey))} onPress={() => onOpen(item.open)} style={styles.act} />
              }
            >
              {item.draftAt ? <Text style={[TYPE.small, { color: colors.statusPendingText }]}>{t('draft.notSaved', { time: formatTimeOrTimestamp(item.draftAt) })}</Text> : null}
            </ListRow>
          );
        })}
      </ListGroup>
      <ShowMoreButton more={list.more} onPress={list.showMore} />
    </View>
  );
}

/** Every truck of these plots is weighed: end them, if that was the last harvest. */
function PlotsToEnd({ onPlot }: { onPlot: (surveyId: string) => void }) {
  const { t } = useI18n();
  const [plots, setPlots] = useState<Plot[]>([]);
  const read = useCallback(async () => {
    const { plots: all } = await loadPlots(false);
    const today = localDay(new Date().toISOString());
    setPlots(all.filter((p) => !p.end && !endWarnings(p, today).some((w) => w.key === 'trucksOut' || w.key === 'toWeigh')));
  }, []);
  // Also when another phone's change arrives (version moves).
  const { version } = useEditing();
  useEffect(() => {
    read().catch(() => undefined);
  }, [read, version]);
  const list = useShowMore(plots, 'end');
  if (plots.length === 0) return null;
  return (
    <View style={styles.wide}>
      <ListSectionHeading title={`${t('work.toEnd')} (${plots.length})`} />
      <ListGroup>
        {list.shown.map((p, i) => (
          <ListRow
            key={p.farm.survey_id}
            first={i === 0}
            title={farmTitle(p.farm)}
            subtitle={[t('slips.kg', { n: count(p.kg) }), t('end.lastOn', { date: paperDay(p.slips[p.slips.length - 1].received_timestamp) })].join('\n')}
            footer={<PrimaryButton label={t('work.endPlot')} onPress={() => onPlot(p.farm.survey_id)} variant="outline" style={styles.act} />}
          />
        ))}
      </ListGroup>
      <ShowMoreButton more={list.more} onPress={list.showMore} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Lists carry their own side margin: line them up with the title.
  wide: { marginHorizontal: -SPACING.md },
  boxes: { gap: SPACING.md },
  box: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 104, borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md },
  boxText: { flex: 1, gap: 2 },
  late: { marginBottom: SPACING.sm },
  start: { marginBottom: SPACING.sm },
  act: { marginTop: SPACING.sm },
  others: { marginTop: SPACING.lg },
  other: { alignSelf: 'flex-start', paddingHorizontal: 0 },
});
