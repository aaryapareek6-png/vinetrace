// Packhouse today: the supervisor's screen, open all day. Each belt in use
// with its lot, what to watch out for, Pause / Finished, and a one-tap
// rejection level; then the lots waiting or paused, each one tap from a
// belt. Packing orders sit at the top; the day's rejects at the bottom.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ChipSelector } from '../../components/ChipSelector';
import { WatchOutCard } from '../../components/WatchOutCard';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { addRejectionMark, getDayRejectRounds, getDayRejectsSince, getEditsFor, getLotBelts, getLotPlans, getPackhouseLots, getPackingOrders, getStockGroups, saveRunOrder } from '../../lib/db';
import { lotBalance, shares, stockOfGroup, stockTotals } from '../../lib/stock';
import { LotRejectsSheet } from '../../components/LotRejectsSheet';
import { boxText, groupRejectsByDay, localDay, orderName, rejectAmount } from '../../lib/packing';
import { formatAmount } from '../../lib/checks';
import { useEditing } from '../../lib/EditContext';
import { useAuth } from '../../lib/AuthContext';
import { mayTrace } from '../../lib/jobs';
import { RecordEditRow } from '../../lib/editing';
import { SyncEngineState } from '../../lib/useSyncEngine';
import { ChangeHistory } from '../../components/ChangeHistory';
import { ReportsScreen } from './ReportsScreen';
import { PackingOrderForm } from './PackingOrderForm';
import { DayRejectsForm } from './DayRejectsForm';
import { beltBoard, oneAtATime } from '../../lib/belt';
import { inRunOrder, planText } from '../../lib/lotPlan';
import { RunOrderSheet } from '../../components/RunOrderSheet';
import { reportError } from '../../lib/reportError';
import { useBeltActions } from '../../lib/useBeltActions';
import { formatStoredDate, formatTimeOrTimestamp, lotCode } from '../../lib/format';
import { DayRejectRecord, DayRejectRoundRecord, LotPlanRecord, LotRow, PackhouseLotRow, PackingOrderRow, RejectionLevel, TraceTarget } from '../../lib/types';

/** Where the tab opens: today's screen, or straight on a form (from Home). */
export type PackhouseStart = { view: 'newOrder' } | { view: 'newRejects'; date?: string } | { view: 'reports' } | null;

interface Props {
  sync: SyncEngineState;
  start?: PackhouseStart;
  /** Called when a form opened through `start` closes. */
  onStartUsed?: () => void;
  onOpenQc: (inwardLotId: string, label: string) => void;
  onTrace: (target: TraceTarget) => void;
}

const LEVELS: RejectionLevel[] = ['LOW', 'MODERATE', 'HIGH'];
/** Rejects are entered, and their rate added, a day or more later: this many days stay listed. */
const REJECT_DAYS = 7;
// Grapes in stock (owner): lots received in the last two weeks.
const STOCK_DAYS = 14;
function stockFrom(): string {
  return new Date(Date.now() - STOCK_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
function rejectsFrom(): string {
  const d = new Date();
  d.setDate(d.getDate() - (REJECT_DAYS - 1));
  return localDay(d.toISOString());
}

export function PackhouseTodayScreen({ sync, start, onStartUsed, onOpenQc, onTrace }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { openEdit, version, canEdit } = useEditing();
  const { can, person, owner } = useAuth();
  const [view, setView] = useState<PackhouseStart>(start ?? null);
  const [lots, setLots] = useState<PackhouseLotRow[] | null>(null);
  const [plans, setPlans] = useState<Record<string, LotPlanRecord>>({});
  const [orders, setOrders] = useState<PackingOrderRow[]>([]);
  const [showLoaded, setShowLoaded] = useState(false);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [orderEdits, setOrderEdits] = useState<RecordEditRow[]>([]);
  const [rejects, setRejects] = useState<DayRejectRecord[]>([]);
  const [openReject, setOpenReject] = useState<string | null>(null);
  const [rejectRounds, setRejectRounds] = useState<DayRejectRoundRecord[]>([]);
  const [rejectEdits, setRejectEdits] = useState<RecordEditRow[]>([]);
  const [stockGroups, setStockGroups] = useState<LotRow[][]>([]);
  const [finished, setFinished] = useState<Set<string>>(new Set());
  /** Lots that have been on a belt: only those can have rejects. */
  const [started, setStarted] = useState<Set<string>>(new Set());
  /** The lot whose rejects are being written. */
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [ordering, setOrdering] = useState(false);

  const reload = useCallback(() => {
    getPackhouseLots().then(setLots);
    getLotPlans().then(setPlans);
    // All orders: open ones on top, loaded ones folded away but still reachable.
    getPackingOrders(false).then(setOrders);
    getDayRejectsSince(rejectsFrom()).then(setRejects);
    getStockGroups(stockFrom()).then(setStockGroups);
    getLotBelts().then((b) => {
      setStarted(new Set(Object.keys(b)));
      setFinished(new Set(Object.keys(b).filter((id) => b[id].event === 'FINISH')));
    });
  }, []);
  // Also after a correction (version moves), so the lists show it.
  useEffect(reload, [reload, version]);
  useEffect(() => {
    if (openOrder) getEditsFor([{ table: 'packing_orders', id: openOrder }]).then(setOrderEdits);
  }, [openOrder, version]);
  useEffect(() => {
    if (!openReject) return;
    getDayRejectRounds(openReject).then(async (rs) => {
      setRejectRounds(rs);
      setRejectEdits(
        await getEditsFor([
          { table: 'day_rejects', id: openReject },
          ...rs.map((r) => ({ table: 'day_reject_rounds', id: r.round_id })),
        ])
      );
    });
  }, [openReject, version]);
  const belt = useBeltActions(reload);
  // A quick double tap on a level saves one mark.
  const mark = useRef(oneAtATime(async (lotId: string, level: RejectionLevel) => addRejectionMark(lotId, level))).current;

  if (view?.view === 'newOrder') {
    return (
      <PackingOrderForm
        sync={sync}
        onDone={() => {
          setView(null);
          onStartUsed?.();
          reload();
        }}
      />
    );
  }
  if (view?.view === 'reports') {
    return (
      <ReportsScreen
        onDone={() => {
          setView(null);
          onStartUsed?.();
        }}
      />
    );
  }
  if (view?.view === 'newRejects') {
    return (
      <DayRejectsForm
        sync={sync}
        date={view.date}
        onDone={() => {
          setView(null);
          onStartUsed?.();
          reload();
        }}
      />
    );
  }
  if (!lots) return null;

  // "5 kg pouch": the style word in lower case inside the box text.
  const styleLabel = (s: string) => t(`order.style.${s}`).toLowerCase();
  const progress = (o: PackingOrderRow) =>
    [
      o.target_pallets !== null
        ? t('packhouse.orderPallets', { done: o.pallets_packed, target: o.target_pallets })
        : t('packhouse.orderPalletsOnly', { done: o.pallets_packed }),
      o.target_boxes !== null
        ? t('packhouse.orderBoxes', { done: o.boxes_packed, target: o.target_boxes })
        : t('packhouse.orderBoxesOnly', { done: o.boxes_packed }),
      o.due_date ? t('packhouse.orderDue', { date: formatStoredDate(o.due_date) }) : null,
    ]
      .filter(Boolean)
      .join(', ');

  const name = (l: PackhouseLotRow) => [lotCode(l), l.farmer_full_name].filter(Boolean).join(', ');
  const board = beltBoard(Object.fromEntries(lots.map((l) => [l.inward_lot_id, { on: l.belts ?? [] }])));
  const onBelt = new Set(Object.values(board));
  const waiting = inRunOrder(lots.filter((l) => !onBelt.has(l.inward_lot_id)), plans);

  const orderRow = (o: PackingOrderRow, i: number) => {
    const open = openOrder === o.packing_order_id;
    return (
      <ListRow
        key={o.packing_order_id}
        first={i === 0}
        title={[orderName(o), boxText(o, styleLabel)].filter(Boolean).join(', ')}
        subtitle={[progress(o), open && o.container_number ? `${o.buyer}, ${o.country}` : null, open ? o.notes : null]
          .filter(Boolean)
          .join('\n')}
        onPress={() => setOpenOrder(open ? null : o.packing_order_id)}
        footer={
          open ? (
            <>
              <ChangeHistory edits={orderEdits} />
              {canEdit && <PrimaryButton
                label={t('packhouse.correctOrder')}
                onPress={() => openEdit({ kind: 'packingOrder', id: o.packing_order_id, label: orderName(o) })}
                variant="outline"
                style={styles.gapTop}
              />}
            </>
          ) : undefined
        }
      />
    );
  };
  const openOrders = orders.filter((o) => o.status === 'OPEN');
  // Loaded orders stay reachable: a wrong 'Loaded' can be put back through Correct.
  const loadedOrders = orders.filter((o) => o.status !== 'OPEN');

  return (
    <>
      <Page>
        <PageTitle title={t('packhouse.title')} description={t('packhouse.description')} />
        {(can('reports') || can('prices')) && (
          <PrimaryButton label={t('reports.open')} onPress={() => setView({ view: 'reports' })} variant="outline" style={styles.reports} />
        )}

        <ListSectionHeading title={t('packhouse.orders')} />
        {openOrders.length === 0 ? (
          <Text style={[TYPE.body, styles.gap, { color: colors.textMuted }]}>{t('packhouse.ordersEmpty')}</Text>
        ) : (
          <ListGroup>{openOrders.map(orderRow)}</ListGroup>
        )}
        {loadedOrders.length > 0 && (
          <PrimaryButton
            label={t(showLoaded ? 'packhouse.hideLoaded' : 'packhouse.showLoaded', { n: loadedOrders.length })}
            onPress={() => setShowLoaded((v) => !v)}
            variant="text"
            style={styles.left}
          />
        )}
        {showLoaded && loadedOrders.length > 0 && <ListGroup>{loadedOrders.map(orderRow)}</ListGroup>}
        {can('packing') && (
          <PrimaryButton label={t('packhouse.newOrder')} onPress={() => setView({ view: 'newOrder' })} variant="outline" style={styles.gapTop} />
        )}

        {/* Belts, lots waiting and the day's rejects: the belt and QC duty. */}
        {can('belt') && (
          <>
        {Object.entries(board)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([no, lotId]) => {
            const l = lots.find((x) => x.inward_lot_id === lotId);
            if (!l) return null;
            const tap = l.belts?.find((e) => e.belt_no === Number(no));
            const others = Object.keys(board).filter((n) => n !== no && board[Number(n)] === lotId);
            const ref = { inward_lot_id: l.inward_lot_id, label: name(l) };
            return (
              <React.Fragment key={no}>
                <ListSectionHeading title={t('packhouse.belt', { n: no })} />
                <ListGroup padded>
                  <Text style={[TYPE.heading, { color: colors.text }]}>{name(l)}</Text>
                  <Text style={[TYPE.small, styles.gap, { color: colors.textMuted }]}>
                    {t('packhouse.onSince', { time: formatTimeOrTimestamp(tap?.at ?? l.latest_at) })}
                    {others.length > 0 && `\n${t('packhouse.alsoOn', { n: others.join(', ') })}`}
                  </Text>
                  <Text style={[TYPE.bodyStrong, styles.gap, { color: colors.text }]}>
                    {planText(plans[l.inward_lot_id], t) ?? t('plan.none')}
                  </Text>
                  <WatchOutCard lot={l} />
                  <ChipSelector
                    label={t('belt.level')}
                    hint={t('packhouse.levelHint')}
                    options={LEVELS.map((k) => ({ key: k, label: t(`belt.level.${k}`) }))}
                    selected={l.latest_level ? [l.latest_level] : []}
                    onChange={(keys) => {
                      const k = keys.find((x) => x !== l.latest_level) as RejectionLevel | undefined;
                      if (k) mark(l.inward_lot_id, k).then(reload).catch(reportError);
                    }}
                    oneRow
                  />
                  <View style={styles.row}>
                    <PrimaryButton label={t('packhouse.pause')} onPress={() => belt.pause(l.inward_lot_id, Number(no), name(l))} variant="outline" style={styles.flex} />
                    <PrimaryButton label={t(others.length ? 'packhouse.finishAll' : 'packhouse.finish')} onPress={() => belt.finish(l.inward_lot_id)} variant="outline" style={styles.flex} />
                  </View>
                  {!l.qc_done && (
                    <PrimaryButton label={t('packhouse.qualityCheck')} onPress={() => onOpenQc(l.inward_lot_id, lotCode(l))} style={styles.gapTop} />
                  )}
                  <View style={styles.row}>
                    <PrimaryButton label={t('plan.change')} onPress={() => belt.decide(ref)} variant="outline" style={styles.flex} />
                    <PrimaryButton label={t('packhouse.anotherBelt')} onPress={() => belt.putOn(ref)} variant="outline" style={styles.flex} />
                  </View>
                  <PrimaryButton label={t('lotRejects.add')} onPress={() => setRejecting(l.inward_lot_id)} variant="outline" style={styles.gapTop} />
                  {mayTrace(person) && (
                  <PrimaryButton
                    label={t('packhouse.openLot')}
                    onPress={() => onTrace({ kind: 'lot', id: l.inward_lot_id })}
                    variant="text"
                  />
                  )}
                </ListGroup>
              </React.Fragment>
            );
          })}

        <ListSectionHeading title={t('packhouse.waiting')} />
        {waiting.length === 0 ? (
          <Text style={[TYPE.body, { color: colors.textMuted }]}>
            {Object.keys(board).length ? t('packhouse.noneWaiting') : t('packhouse.empty')}
          </Text>
        ) : (
          <>
          {waiting.length > 1 && (
            <PrimaryButton label={t('runOrder.open')} onPress={() => setOrdering(true)} variant="outline" style={styles.gap} />
          )}
          <ListGroup>
            {waiting.map((l, i) => {
              const paused = l.latest_event === 'PAUSE';
              const plan = planText(plans[l.inward_lot_id], t);
              const ref = { inward_lot_id: l.inward_lot_id, label: name(l) };
              const status = paused
                ? [
                    t('packhouse.pausedSince', { n: l.latest_belt_no ?? 1, time: formatTimeOrTimestamp(l.latest_at) }),
                    l.latest_reason,
                  ]
                    .filter(Boolean)
                    .join(': ')
                : t('packhouse.waitingSince', { time: formatTimeOrTimestamp(l.received_timestamp) });
              return (
                <ListRow
                  key={l.inward_lot_id}
                  first={i === 0}
                  title={l.turn ? `${l.turn}. ${name(l)}` : name(l)}
                  subtitle={[status, plan ?? t('plan.none')].filter(Boolean).join('\n')}
                  footer={
                    <View style={styles.row}>
                      <PrimaryButton label={t(plan ? 'plan.change' : 'plan.decide')} onPress={() => belt.decide(ref)} variant="outline" style={styles.flex} />
                      <PrimaryButton label={t('packhouse.putOn')} onPress={() => belt.putOn(ref)} style={styles.flex} />
                    </View>
                  }
                />
              );
            })}
          </ListGroup>
          </>
        )}

        {stockGroups.length > 0 && (() => {
          const rows = stockGroups.map((ls) => {
            const done = ls.every((l) => finished.has(l.inward_lot_id));
            return { ls, s: stockOfGroup(ls), done, balance: lotBalance(ls, done) };
          });
          const total = stockTotals(rows.map((r) => r.s));
          // Lots fully packed drop off the list, and finished ones that add up; one that doesn't always shows.
          const adds = (r: (typeof rows)[number]) => r.done && r.ls.every((l) => l.rejects_weighed > 0) && r.s.packedKg > 0 && r.s.unweighedBoxes === 0;
          const open = rows.filter((r) => r.balance || (Math.abs(r.s.leftKg) >= 1 && !adds(r)));
          const withPct = (kg: number, pct: number | undefined) => t(pct === undefined ? 'lotRejects.row' : 'stock.pct', { kg: formatAmount(kg), pct: pct ?? 0 });
          const totalPct = shares(total.inKg, total);
          return (
            <>
              <ListSectionHeading title={t('stock.title')} />
              <Text style={[TYPE.small, styles.gap, { color: colors.textMuted }]}>{t('stock.hint', { days: STOCK_DAYS })}</Text>
              <Text style={[TYPE.bodyStrong, TABULAR, styles.gap, { color: colors.text }]}>
                {t('stock.totals', {
                  inKg: formatAmount(total.inKg),
                  packed: withPct(total.packedKg, totalPct?.packed),
                  rejected: withPct(total.rejectedKg, totalPct?.rejected),
                  left: formatAmount(total.leftKg),
                })}
              </Text>
              {open.length === 0 ? (
                <Text style={[TYPE.body, styles.gap, { color: colors.textMuted }]}>{t('stock.allPacked')}</Text>
              ) : (
                <ListGroup>
                  {open.map(({ ls, s, balance }, i) => {
                    const l = ls[0];
                    const alone = ls.length === 1;
                    const canReject = ls.filter((x) => started.has(x.inward_lot_id) || x.boxes_on_pallets > 0);
                    return (
                    <ListRow
                      key={l.inward_lot_id}
                      first={i === 0}
                      title={[l.farmer_full_name, ls.map(lotCode).join(', ')].filter(Boolean).join('\n')}
                      subtitle={t('stock.lotLine', {
                        inKg: formatAmount(s.cameKg),
                        packed: withPct(s.packedKg, shares(s.cameKg, s)?.packed),
                        rejected: withPct(s.rejectedKg, shares(s.cameKg, s)?.rejected),
                      }) + (s.unweighedBoxes ? `\n${t('stock.plusBoxes', { n: s.unweighedBoxes })}` : '')}
                      right={
                        <Text style={[TYPE.bodyStrong, TABULAR, { color: balance ? colors.statusRejected : colors.text }]}>
                          {s.leftKg >= 0 ? `${formatAmount(s.leftKg)} kg` : t('stock.overBy', { kg: formatAmount(-s.leftKg) })}
                        </Text>
                      }
                      onPress={mayTrace(person) ? () => onTrace(alone || !l.farmer_id ? { kind: 'lot', id: l.inward_lot_id } : { kind: 'farmer', id: l.farmer_id }) : undefined}
                      footer={
                        canReject.length > 0 ? (
                          <>
                            {canReject.map((x) => (
                              <PrimaryButton
                                key={x.inward_lot_id}
                                label={alone ? t('lotRejects.add') : t('lotRejects.addFor', { lot: lotCode(x) })}
                                onPress={() => setRejecting(x.inward_lot_id)}
                                variant="outline"
                                style={styles.gapTop}
                              />
                            ))}
                          </>
                        ) : undefined
                      }
                    >
                      {balance ? (
                        <Text style={[TYPE.small, { color: colors.statusRejected }]}>
                          {t(balance === 'EXTRA' ? 'stock.extra' : 'stock.missing', { kg: formatAmount(Math.abs(s.leftKg)) })}
                        </Text>
                      ) : null}
                    </ListRow>
                    );
                  })}
                </ListGroup>
              )}
            </>
          );
        })()}

        {/* Rejects sold to a buyer, with the rate: Admins only since rejects are weighed per lot (owner, 23 Dec 2026). */}
        {owner && (
          <>
        <ListSectionHeading title={t('packhouse.rejects')} />
        {groupRejectsByDay(rejects, localDay(new Date().toISOString()), REJECT_DAYS).map((g, gi) => (
          <React.Fragment key={g.day}>
            <Text style={[TYPE.label, styles.gapTop, { color: colors.text }]}>
              {gi === 0 ? t('packhouse.rejectsToday') : formatStoredDate(g.day)}
            </Text>
            {g.items.length === 0 ? (
              <Text style={[TYPE.body, styles.gap, { color: colors.textMuted }]}>{t('packhouse.rejectsEmpty')}</Text>
            ) : (
              <>
                <ListGroup>
              {g.items.map((r, i) => {
                const open = openReject === r.day_reject_id;
                const amount = rejectAmount(r.total_kg, r.rate_per_kg);
                return (
                  <ListRow
                    key={r.day_reject_id}
                    first={i === 0}
                    title={t('packhouse.rejectRow', { slip: r.slip_number ?? '—', buyer: r.buyer_name ?? '—', kg: formatAmount(r.total_kg) })}
                    subtitle={amount !== null && can('prices') ? t('packhouse.rejectAmount', { amount: formatAmount(amount) }) : undefined}
                    onPress={() => setOpenReject(open ? null : r.day_reject_id)}
                    footer={
                      open ? (
                        <View style={styles.gapTop}>
                          {rejectRounds.map((rd) => !canEdit ? (
                            <Text key={rd.round_id} style={[TYPE.body, { color: colors.text }]}>
                              {t('rejects.roundLine', { n: rd.round_no, kg: formatAmount(rd.kg) })}
                            </Text>
                          ) : (
                            <PrimaryButton
                              key={rd.round_id}
                              label={t('rejects.roundLine', { n: rd.round_no, kg: formatAmount(rd.kg) })}
                              onPress={() =>
                                openEdit({ kind: 'dayRejectRound', id: rd.round_id, label: t('rejects.round', { n: rd.round_no }) })
                              }
                              variant="text"
                              style={styles.left}
                            />
                          ))}
                          {r.notes ? <Text style={[TYPE.small, { color: colors.textMuted }]}>{r.notes}</Text> : null}
                          <ChangeHistory
                            edits={rejectEdits}
                            fieldName={(e) => {
                              const rd = rejectRounds.find((x) => x.round_id === e.record_id);
                              return rd ? t('rejects.roundKg', { n: rd.round_no }) : null;
                            }}
                          />
                          {canEdit && (
                            <PrimaryButton
                              label={t('packhouse.correctEntry')}
                              onPress={() => openEdit({ kind: 'dayReject', id: r.day_reject_id, label: r.slip_number ?? undefined })}
                              variant="outline"
                              style={styles.gapTop}
                            />
                          )}
                        </View>
                      ) : undefined
                    }
                  />
                );
              })}
                </ListGroup>
                <Text style={[TYPE.bodyStrong, styles.gapTop, { color: colors.text }]}>
                  {t('packhouse.rejectsDayTotal', { kg: formatAmount(g.items.reduce((a, r) => a + r.total_kg, 0)) })}
                </Text>
              </>
            )}
          </React.Fragment>
        ))}
        <PrimaryButton label={t('packhouse.addRejects')} onPress={() => setView({ view: 'newRejects' })} variant="outline" style={styles.gapTop} />
          </>
        )}
          </>
        )}
      </Page>
      {rejecting && (
        <LotRejectsSheet
          lotId={rejecting}
          sync={sync}
          onDone={(saved) => {
            setRejecting(null);
            if (saved) reload();
          }}
        />
      )}
      {belt.element}
      {ordering && (
        <RunOrderSheet
          lots={waiting.map((l) => ({ id: l.inward_lot_id, label: name(l), turn: l.turn }))}
          onCancel={() => setOrdering(false)}
          onSave={async (ordered) => {
            await saveRunOrder(ordered, waiting.map((l) => l.inward_lot_id));
            setOrdering(false);
            reload();
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  reports: { marginBottom: SPACING.md },
  row: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  flex: { flex: 1 },
  gap: { marginBottom: SPACING.sm },
  gapTop: { marginTop: SPACING.sm },
  left: { alignSelf: 'flex-start' },
});
