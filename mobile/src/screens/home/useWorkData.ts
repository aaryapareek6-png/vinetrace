// Everything Home needs to know, once: what is waiting, what is late, what is
// in pre-cooling. Used by Home (Admins) and My work (everyone else), and
// already limited to this person's own jobs.

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import type { Duty } from '../../lib/access';
import { getBackupState, type BackupState } from '../../lib/backup';
import { getAllSurveysWithFarmer, getDrafts, getFarmVisits, getGatePasses, getHarvestTrips, getLabSamples, getLotPlans, getLowMaterials, getPipelineStats, getTodaySummary, getUnbalancedLots, getUnloadedPallets } from '../../lib/db';
import { formatStoredDate, formatTimeOrTimestamp, formatTimestampDate, lotCode } from '../../lib/format';
import { plotFinished } from '../../lib/farm';
import { residueNeedsAction } from '../../components/ResidueWarning';
import { palletRowStep } from '../../lib/precool';
import { useOldRecords } from '../../lib/useOldRecords';
import type { PalletRow, PipelineStats, ReviewFilter, TodaySummary } from '../../lib/types';
import { buildTodo, itemDuties, type TodoItem, type TodoOpen } from './todo';

export type Screen = 'pallets' | 'containers' | 'people' | 'documents' | 'materials' | 'slips' | 'plots';
export type Target = { filter?: ReviewFilter; screen?: Screen; todo?: TodoOpen };
export type Attention = Target & { key: string; text: string; count?: number; danger?: boolean; duty: Duty[] };

export function useWorkData() {
  const { t } = useI18n();
  const { person, can } = useAuth();
  const now = new Date();
  const oldDay = useOldRecords();
  const [stats, setStats] = useState<PipelineStats | null>(null);
  const [today, setToday] = useState<TodaySummary | null>(null);
  // Lots where packed + rejected is more or less than came in (the owner's flag).
  const [overLots, setOverLots] = useState<string[]>([]);
  const [shortLots, setShortLots] = useState<string[]>([]);
  const [lowMaterials, setLowMaterials] = useState<string[]>([]);
  const [todo, setTodo] = useState<TodoItem[] | null>(null);
  const [hasFarms, setHasFarms] = useState(true);
  const [backup, setBackup] = useState<BackupState | null>(null);
  const [inPreCool, setInPreCool] = useState<PalletRow[]>([]);

  const load = useCallback(async () => {
    const [p, td, surveys, trips, pallets, drafts, visits, samples, passes, plans] = await Promise.all([
      getPipelineStats(),
      getTodaySummary(),
      getAllSurveysWithFarmer(),
      getHarvestTrips(),
      // Only pallets not yet in a container have work left.
      getUnloadedPallets(),
      getDrafts(),
      getFarmVisits(),
      getLabSamples(),
      getGatePasses(),
      getLotPlans(),
    ]);
    setStats(p);
    // Counted here so the warning and the list it opens always agree.
    setToday({ ...td, residueNotCleared: surveys.filter((s) => s.purchase_decision === 'BOUGHT' && !plotFinished(s) && residueNeedsAction(s.pcra_status, s.sampling_status)).length });
    getUnbalancedLots(new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString())
      .then((ls) => {
        const of = (b: 'EXTRA' | 'MISSING') => ls.filter((l) => l.balance === b).map((l) => l.lots.map(lotCode).join(', '));
        setOverLots(of('EXTRA'));
        setShortLots(of('MISSING'));
      })
      .catch(() => undefined);
    getLowMaterials().then((ms) => setLowMaterials(ms.map((m) => m.name))).catch(() => undefined);
    setHasFarms(surveys.length > 0);
    setBackup(await getBackupState());
    setTodo(
      // Only the jobs this person's duties cover.
      buildTodo(
        surveys,
        trips,
        pallets,
        (pl) => t('pallet.name', { number: pl.pallet_number ?? '—', date: formatTimestampDate(pl.packed_timestamp) }),
        (n) => t('todo.trip', { n }),
        drafts,
        formatStoredDate,
        (m) => t('coldChain.moistureLine', { level: t(`coldChain.moisture.${m}`).toLowerCase() }),
        (n) => t('belt.name', { n }),
        visits,
        samples,
        passes,
        plans,
        (p) => [t('work.pass', { no: p.pass_no }), p.crates_harvested ?? p.crates ? t('work.crates', { n: (p.crates_harvested ?? p.crates) as number }) : null].filter(Boolean).join(', '),
        (iso) => t('truck.since', { time: formatTimeOrTimestamp(iso) }),
      ).filter((item) => itemDuties(item).some(can)),
    );
    // Pallets in pre-cooling now, longest in first.
    setInPreCool(
      pallets
        .filter((pl) => palletRowStep(pl) === 'finish')
        .sort((a, b) => (a.pc_entry ?? '').localeCompare(b.pc_entry ?? ''))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, person]);

  // Also after something was saved in a small window (version moves).
  const { version } = useEditing();
  useEffect(() => {
    load();
  }, [load, version]);

  const attention: Attention[] = [];
  if (today) {
    if (today.residueNotCleared > 0)
      attention.push({ key: 'residue', duty: ['buying', 'lab'], danger: true, filter: 'RESIDUE_NOT_CLEARED', count: today.residueNotCleared, text: t('home.attn.residue') });
    // Typing in old paper records: "late" means nothing, so those stay quiet.
    if (today.harvestsOverdue > 0 && !oldDay)
      attention.push({ key: 'harvest', duty: ['harvest'], filter: 'HARVEST_DUE', count: today.harvestsOverdue, text: t('home.attn.harvestOverdue') });
    if (today.trucksLate > 0 && !oldDay)
      attention.push({ key: 'trucks', duty: ['weighing'], filter: 'AWAITING_UNLOADING', count: today.trucksLate, text: t('home.attn.trucksLate') });
    if (today.qcWaitingLong > 0 && !oldDay)
      attention.push({
        key: 'qc',
        duty: ['belt'],
        filter: 'AWAITING_PACKHOUSE_QC',
        count: today.qcWaitingLong === 1 ? undefined : today.qcWaitingLong,
        text:
          today.qcWaitingLong === 1
            ? t('home.attn.qcWaitingOne', { lot: today.oldestQcWaitLot ?? '', time: formatTimeOrTimestamp(today.oldestQcWaitSince, now) })
            : t('home.attn.qcWaitingMany'),
      });
  }

  if (overLots.length > 0)
    attention.push({
      key: 'overpack',
      duty: ['belt', 'packing'],
      danger: true,
      todo: { kind: 'packhouse' },
      count: overLots.length === 1 ? undefined : overLots.length,
      text: overLots.length === 1 ? t('home.attn.overpackOne', { lot: overLots[0] }) : t('home.attn.overpackMany'),
    });

  if (shortLots.length > 0)
    attention.push({
      key: 'short',
      duty: ['belt', 'packing'],
      todo: { kind: 'packhouse' },
      count: shortLots.length === 1 ? undefined : shortLots.length,
      text: shortLots.length === 1 ? t('home.attn.missingOne', { lot: shortLots[0] }) : t('home.attn.missingMany'),
    });

  if (lowMaterials.length > 0)
    attention.push({
      key: 'material',
      duty: ['packing'],
      danger: true,
      screen: 'materials',
      count: lowMaterials.length === 1 ? undefined : lowMaterials.length,
      text: lowMaterials.length === 1 ? t('home.attn.materialOne', { name: lowMaterials[0] }) : t('home.attn.materialMany'),
    });

  // Each person sees only the warnings about their own work.
  const myAttention = attention.filter((a) => a.duty.some(can));

  return { stats, today, lowMaterials, todo, hasFarms, backup, setBackup, inPreCool, load, attention: myAttention };
}
