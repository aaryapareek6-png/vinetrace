// The traceability chain for one farmer, lot, pallet or container, read
// straight from local SQLite. Every related record is a row you can tap to
// move along the chain, in either direction:
//   backward: container -> pallets -> lots -> grower, survey, harvest trip
//   forward:  grower -> lots -> pallets -> containers ("where did it go?")
// Renders content only; the caller wraps it in <Page flush>.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { currentSample, sealsOf } from '../../lib/labSample';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { KeyValueRow } from '../../components/KeyValueRow';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { visitReadings } from '../visits/VisitsScreen';
import { SPACING, TABULAR, TYPE } from '../../theme/tokens';
import { GRADE_OPTIONS, PCRA_STATUS_OPTIONS } from '../../data/options';
import {
  getColdChainForPallet,
  getEditsFor,
  getWeighRounds,
  getBeltEvents,
  getRejectionMarks,
  getLotRejects,
  getContainer,
  getContainerLines,
  getContainerHistory,
  getContainerPallets,
  getContainersForFarmer,
  getContainersForPallet,
  getFarmerById,
  getLot,
  getLotsForFarmer,
  getLotsTogether,
  getLotBelts,
  getPallet,
  getPackingOrder,
  getPackOutLines,
  getPalletContainerHistory,
  getPalletLines,
  getPalletLinesForFarmer,
  getPalletLinesForLot,
  getQcForLot,
  getSurveysForFarmer,
  getFarmVisits,
  getLabSamples,
  getGatePass,
  getLotPlan,
} from '../../lib/db';
import { boxText, orderName, packOutEstimate } from '../../lib/packing';
import { formatStoredDate, formatTimestamp, formatTimestampDate, lotCode, formatHistoryValue } from '../../lib/format';
import { columnLabelKey, RecordEditRow } from '../../lib/editing';
import { parseWatchOut, roundColumn, WATCH_OUT_OPTIONS } from '../../lib/weighing';
import { useEditing } from '../../lib/EditContext';
import { useAuth } from '../../lib/AuthContext';
import { mayTrace } from '../../lib/jobs';
import { beltsOf, isDecided, packLabel, packsOf } from '../../lib/lotPlan';
import { useBeltActions } from '../../lib/useBeltActions';
import { PrimaryButton } from '../../components/PrimaryButton';
import { DeleteRecord } from '../../components/DeleteRecord';
import { PackingListButtons } from '../../components/PackingListButtons';
import { ClaimPackButtons } from '../../components/ClaimPackButtons';
import { ImporterQcSection } from '../../components/ImporterQcSection';
import {
  ColdChainLogRecord,
  ContainerEventRow,
  ContainerRow,
  FarmerRecord,
  FieldSurveyWithFarmer,
  FarmVisitRecord,
  LabSampleRecord,
  GatePassRow,
  LotRow,
  PackhouseQcRecord,
  PalletLineRow,
  PalletRow,
  TraceTarget,
  WeighRoundRecord,
  BeltEventRecord,
  LotPlanRecord,
  LotRejectRecord,
  RejectionMarkRecord,
  PackingOrderRecord,
} from '../../lib/types';
import { formatAmount } from '../../lib/checks';
import { cameKg, lotBalance, shares, stockOfGroup, stockOfLot } from '../../lib/stock';
import { COLOR_RATING_OPTIONS, DEFECT_OPTIONS } from '../../data/options';
import { seenText } from '../../lib/seen';

interface Props {
  target: TraceTarget;
  onOpen: (target: TraceTarget) => void;
  /** Bump to reload (e.g. after a pallet was added to a container). */
  reloadKey?: number;
}

type Loaded =
  | { kind: 'farmer'; farmer: FarmerRecord; surveys: FieldSurveyWithFarmer[]; visits: FarmVisitRecord[]; lots: LotRow[]; lines: PalletLineRow[]; containers: ContainerRow[] }
  | {
      kind: 'lot';
      lot: LotRow; sample: LabSampleRecord | null; pass: GatePassRow | null;
      rounds: WeighRoundRecord[];
      belt: BeltEventRecord[];
      plan: LotPlanRecord | null;
      marks: RejectionMarkRecord[];
      rejects: LotRejectRecord[];
      /** The farmer's lots whose weight counts together with this one, itself included. */
      group: LotRow[];
      groupFinished: boolean;
      qc: PackhouseQcRecord[];
      lines: PalletLineRow[];
      containers: ContainerRow[];
      edits: RecordEditRow[];
      packOut: ReturnType<typeof packOutEstimate>;
    }
  | {
      kind: 'pallet';
      pallet: PalletRow;
      order: PackingOrderRecord | null;
      lines: PalletLineRow[];
      cold: ColdChainLogRecord[];
      containers: ContainerRow[];
      history: ContainerEventRow[];
      edits: RecordEditRow[];
    }
  | { kind: 'container'; container: ContainerRow; pallets: PalletRow[]; lines: PalletLineRow[]; history: ContainerEventRow[]; edits: RecordEditRow[] }
  | { kind: 'missing' };

async function load(target: TraceTarget): Promise<Loaded> {
  switch (target.kind) {
    case 'farmer': {
      const farmer = await getFarmerById(target.id);
      if (!farmer) return { kind: 'missing' };
      const [surveys, visits, lots, lines, containers] = await Promise.all([
        getSurveysForFarmer(target.id),
        getFarmVisits(target.id),
        getLotsForFarmer(target.id),
        getPalletLinesForFarmer(target.id),
        getContainersForFarmer(target.id),
      ]);
      return { kind: 'farmer', farmer, surveys, visits: visits.filter((v) => v.kind === 'VISIT'), lots, lines, containers };
    }
    case 'lot': {
      const lot = await getLot(target.id);
      if (!lot) return { kind: 'missing' };
      const [qc, lines, rounds, belt, marks, packLines] = await Promise.all([
        getQcForLot(target.id),
        getPalletLinesForLot(target.id),
        getWeighRounds(target.id),
        getBeltEvents(target.id),
        getRejectionMarks(target.id),
        getPackOutLines(target.id),
      ]);
      const rejects = await getLotRejects(target.id);
      const [group, belts] = await Promise.all([getLotsTogether(target.id), getLotBelts()]);
      const groupFinished = group.every((g) => belts[g.inward_lot_id]?.event === 'FINISH');
      const packOut = packOutEstimate(packLines, lot.net_weight_kg);
      const containerLists = await Promise.all(
        Array.from(new Set(lines.map((l) => l.pallet_id))).map((id) => getContainersForPallet(id))
      );
      const seen = new Set<string>();
      const containers = containerLists.flat().filter((c) => !seen.has(c.dispatch_id) && seen.add(c.dispatch_id));
      const edits = await getEditsFor([
        { table: 'packhouse_inward', id: lot.inward_lot_id },
        { table: 'weigh_rounds', id: lot.inward_lot_id },
        { table: 'harvest_logs', id: lot.harvest_id },
        // A trip has its gate pass's id.
        { table: 'gate_passes', id: lot.harvest_id },
        // Lab result changes on the farm's survey.
        ...(lot.survey_id ? [{ table: 'field_surveys', id: lot.survey_id }] : []),
        ...(lot.pre_harvest_id ? [{ table: 'pre_harvest_surveys', id: lot.pre_harvest_id }] : []),
        ...qc.map((q) => ({ table: 'packhouse_qc', id: q.packhouse_qc_id })),
        ...belt.map((b) => ({ table: 'belt_events', id: b.belt_event_id })),
        // The decision has the lot's id.
        { table: 'lot_plans', id: lot.inward_lot_id },
        ...marks.map((m) => ({ table: 'rejection_marks', id: m.mark_id })),
        ...rejects.map((r) => ({ table: 'lot_rejects', id: r.reject_id })),
      ]);
      const sample = lot.survey_id ? currentSample(await getLabSamples(lot.survey_id), lot.survey_id) : null;
      const pass = await getGatePass(lot.harvest_id);
      return { kind: 'lot', lot, sample, pass, rounds, belt, plan: await getLotPlan(target.id), marks, rejects, group, groupFinished, qc, lines, containers, edits, packOut };
    }
    case 'pallet': {
      const pallet = await getPallet(target.id);
      if (!pallet) return { kind: 'missing' };
      const [lines, cold, containers, history, order] = await Promise.all([
        getPalletLines(target.id),
        getColdChainForPallet(target.id),
        getContainersForPallet(target.id),
        getPalletContainerHistory(target.id),
        pallet.packing_order_id ? getPackingOrder(pallet.packing_order_id) : Promise.resolve(null),
      ]);
      const edits = await getEditsFor([
        { table: 'pallet_records', id: pallet.pallet_id },
        ...lines.map((l) => ({ table: 'pallet_lines', id: l.pallet_line_id })),
        ...cold.map((c) => ({ table: 'cold_chain_logs', id: c.cold_chain_id })),
      ]);
      return { kind: 'pallet', pallet, order, lines, cold, containers, history, edits };
    }
    case 'container': {
      const container = await getContainer(target.id);
      if (!container) return { kind: 'missing' };
      const [pallets, lines, history] = await Promise.all([
        getContainerPallets(target.id),
        getContainerLines(target.id),
        getContainerHistory(target.id),
      ]);
      const edits = await getEditsFor([{ table: 'container_dispatches', id: container.dispatch_id }]);
      return { kind: 'container', container, pallets, lines, history, edits };
    }
  }
}

// The history list only adds something once a pallet was taken out; a plain
// load is already shown as the current container / pallet list.
const hasTakeOut = (h: ContainerEventRow[]) => h.some((e) => e.action === 'REMOVED');

const dash = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

const LAB_COLUMNS: Record<string, string> = { pcra_status: 'lab.status', lab_name: 'lab.labName', lab_sample_id: 'lab.sampleId', pcra_pdf_url: 'labs.report' };

export function TraceView({ target, onOpen, reloadKey }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [data, setData] = useState<Loaded | null>(null);
  const { openEdit, version, canEdit, changed } = useEditing();
  const beltTaps = useBeltActions(changed);
  const { can, person } = useAuth();
  // Following a record on to the farmer, lot or container is not every job's business.
  const link = (to: TraceTarget) => (mayTrace(person) || to.kind === target.kind ? () => onOpen(to) : undefined);

  // Read again after a change without blanking the page (and losing the place on it).
  const shown = React.useRef('');
  useEffect(() => {
    let alive = true;
    const key = `${target.kind}:${target.id}`;
    if (shown.current !== key) setData(null);
    shown.current = key;
    load(target).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [target.kind, target.id, reloadKey, version]);

  if (!data) return null;
  if (data.kind === 'missing') {
    return <Text style={[TYPE.body, styles.pad, { color: colors.textMuted }]}>{t('trace.missing')}</Text>;
  }

  const palletName = (p: { pallet_number: string | null; packed_timestamp: string }) =>
    t('pallet.name', { number: dash(p.pallet_number), date: formatTimestampDate(p.packed_timestamp) });

  const block = (children: React.ReactNode) => <ListGroup padded>{children}</ListGroup>;
  const group = (children: React.ReactNode) => <ListGroup>{children}</ListGroup>;

  const title = (text: string, sub?: string) => (
    <View style={styles.titleWrap}>
      <Text accessibilityRole="header" style={[TYPE.title, { color: colors.text }]}>
        {text}
      </Text>
      {sub ? <Text style={[TYPE.small, styles.sub, { color: colors.textMuted }]}>{sub}</Text> : null}
    </View>
  );

  const editButton = (label: string, onPress: () => void) => !canEdit ? null : (
    <View style={styles.editWrap}>
      <PrimaryButton label={label} onPress={onPress} variant="text" style={styles.editBtn} />
    </View>
  );

  const fieldLabel = (table: string, col: string) => {
    const rc = roundColumn(col);
    if (table === 'weigh_rounds' && rc) {
      return t(rc.part === 'kg' ? 'weightSlip.roundKgHistory' : 'weightSlip.roundCratesHistory', { n: rc.n });
    }
    if (table === 'field_surveys' && LAB_COLUMNS[col]) return t(LAB_COLUMNS[col]);
    const key = columnLabelKey(table, col);
    return key ? t(key) : col;
  };
  // A lab result is stored as a code (PASSED_EU): show its words.
  const historyValue = (e: RecordEditRow, v: string | null) => {
    if (e.table_name === 'field_surveys' && e.column_name === 'pcra_status' && v) {
      const o = PCRA_STATUS_OPTIONS.find((x) => x.key === v);
      if (o) return t(o.labelKey);
    }
    if (e.table_name === 'lot_plans' && v) {
      if (e.column_name === 'sticker') return t(`plan.stickerShort.${v}`);
      if (e.column_name === 'packs') return packsOf({ packs: v }).map((x) => packLabel(x, t)).join(', ');
    }
    return formatHistoryValue(v);
  };

  // Every correction made to the records on this page, newest first.
  const changeHistory = (edits: RecordEditRow[]) =>
    edits.length === 0 ? null : (
      <>
        <ListSectionHeading title={t('edit.history')} />
        {group(edits.map((e, i) => (
          <ListRow
            key={e.edit_id}
            first={i === 0}
            title={t('edit.change', {
              field: fieldLabel(e.table_name, e.column_name),
              old: historyValue(e, e.old_value),
              new: historyValue(e, e.new_value),
            })}
            subtitle={[t(`edit.record.${e.table_name}`), formatTimestamp(e.edited_at), e.edited_by ? t('edit.by', { name: e.edited_by }) : null, e.note ? t('edit.because', { note: e.note }) : null]
              .filter(Boolean)
              .join('\n')}
          />
        )))}
      </>
    );

  const empty = (text: string) => (
    <Text style={[TYPE.body, styles.pad, styles.emptyText, { color: colors.textMuted }]}>{text}</Text>
  );

  const boxesText = (n: number) => (
    <Text style={[TYPE.bodyStrong, TABULAR, { color: colors.text }]}>{t('trace.boxes', { count: n })}</Text>
  );

  const containerRows = (containers: ContainerRow[]) =>
    containers.length === 0
      ? empty(t('trace.notLoaded'))
      : group(containers.map((c, i) => (
          <ListRow
            key={c.dispatch_id}
            first={i === 0}
            title={c.container_number}
            subtitle={[c.destination_market, formatStoredDate(c.loading_date)].filter(Boolean).join('\n')}
            right={boxesText(c.box_count)}
            onPress={link({ kind: 'container', id: c.dispatch_id })}
          />
        )));

  const lineToPalletRows = (lines: PalletLineRow[]) =>
    lines.length === 0
      ? empty(t('trace.notOnPallet'))
      : group(lines.map((l, i) => (
          <ListRow
            key={l.pallet_line_id}
            first={i === 0}
            title={palletName(l)}
            subtitle={[
              `${lotCode(l)}${l.farmer_full_name ? `, ${l.farmer_full_name}` : ''}`,
              [l.size_code && t('trace.size', { size: l.size_code }), l.layer_no && t('trace.layer', { layer: l.layer_no })]
                .filter(Boolean)
                .join(', '),
            ]
              .filter(Boolean)
              .join('\n')}
            right={boxesText(l.boxes)}
            onPress={link({ kind: 'pallet', id: l.pallet_id })}
          />
        )));

  // ---- Farmer: forward trace -------------------------------------------
  if (data.kind === 'farmer') {
    const f = data.farmer;
    return (
      <>
        {title(f.full_name, t('trace.kind.farmer'))}
        {block(
          <>
            <KeyValueRow label={t('trace.mhCode')} value={dash(f.mh_code)} />
            <KeyValueRow label={t('trace.ggn')} value={dash(f.ggn_number)} />
            <KeyValueRow label={t('trace.village')} value={[f.village, f.taluka].filter(Boolean).join(', ')} />
            <KeyValueRow label={t('trace.variety')} value={dash(f.grape_variety)} />
            <KeyValueRow label={t('trace.phone')} value={dash(f.phone_number)} />
          </>
        )}
        {editButton(t('farmer.correct'), () => openEdit({ kind: 'farmer', id: f.farmer_id, label: f.full_name }))}

        <ListSectionHeading title={t('trace.surveys')} />
        {data.surveys.length === 0
          ? empty(t('trace.none'))
          : group(data.surveys.map((s, i) => (
              <ListRow
                key={s.survey_id}
                first={i === 0}
                title={formatStoredDate(s.inspection_date)}
                subtitle={t('trace.surveySummary', { brix: dash(s.pulp_brix), mm: dash(s.berry_diameter_mm) })}
                right={<Text style={[TYPE.label, { color: colors.textMuted }]}>{t(`review.status.${s.review_status}`)}</Text>}
              />
            )))}
        {canEdit && data.surveys.length > 0 ? (
          <View style={styles.editWrap}>
            {data.surveys.map((s) => (
              <DeleteRecord
                key={`del-${s.survey_id}`}
                table="field_surveys"
                id={s.survey_id}
                label={t('delete.survey', { date: formatStoredDate(s.inspection_date) })}
                onDeleted={changed}
              />
            ))}
          </View>
        ) : null}

        {data.visits.length > 0 ? (
          <>
            <ListSectionHeading title={t('visit.title')} />
            {group(data.visits.map((v, i) => (
              <ListRow
                key={v.visit_id}
                first={i === 0}
                title={formatStoredDate(v.visit_date)}
                subtitle={[visitReadings(v, t), seenText(v, t), v.recorded_by ? t('visit.byLine', { name: v.recorded_by }) : null].filter(Boolean).join('\n')}
                onPress={canEdit ? () => openEdit({ kind: 'farmVisit', id: v.visit_id, label: f.full_name }) : undefined}
              />
            )))}
          </>
        ) : null}

        <ListSectionHeading title={t('trace.lots')} />
        {data.lots.length === 0
          ? empty(t('trace.none'))
          : group(data.lots.map((l, i) => (
              <ListRow
                key={l.inward_lot_id}
                first={i === 0}
                title={lotCode(l)}
                subtitle={`${formatTimestamp(l.received_timestamp)}\n${t('trace.netKg', { kg: l.net_weight_kg.toFixed(1) })}`}
                right={boxesText(l.boxes_on_pallets)}
                onPress={link({ kind: 'lot', id: l.inward_lot_id })}
              />
            )))}

        <ListSectionHeading title={t('trace.wherePallets')} />
        {lineToPalletRows(data.lines)}

        <ListSectionHeading title={t('trace.whereContainers')} />
        {containerRows(data.containers)}
      </>
    );
  }

  // ---- Lot: backward to the farm, forward to pallets and containers ----
  if (data.kind === 'lot') {
    const l = data.lot;
    const pcra = PCRA_STATUS_OPTIONS.find((o) => o.key === l.pcra_status);
    return (
      <>
        {title(t('trace.lotTitle', { code: lotCode(l) }), formatTimestamp(l.received_timestamp))}

        <ListSectionHeading title={t('trace.grower')} />
        {l.farmer_id ? (
          group(<ListRow
            first
            title={dash(l.farmer_full_name)}
            subtitle={[l.farmer_village, l.farmer_grape_variety].filter(Boolean).join(', ')}
            onPress={link({ kind: 'farmer', id: l.farmer_id as string })}
          />)
        ) : (
          empty(t('trace.none'))
        )}
        {block(
          <>
            <KeyValueRow label={t('trace.ggn')} value={dash(l.ggn_code || l.farmer_ggn_number)} />
            <KeyValueRow label={t('trace.mhCode')} value={dash(l.mh_code || l.farmer_mh_code)} />
          </>
        )}

        <ListSectionHeading title={t('trace.fieldSurvey')} />
        {block(
          <>
            <KeyValueRow label={t('review.date')} value={l.inspection_date ? formatStoredDate(l.inspection_date) : '—'} />
            <KeyValueRow label={t('review.brix')} value={dash(l.pulp_brix_at_survey)} />
            <KeyValueRow label={t('review.diameter')} value={dash(l.berry_diameter_mm)} />
            <KeyValueRow label={t('lab.status')} value={pcra ? t(pcra.labelKey) : dash(l.pcra_status)} />
            <KeyValueRow label={t('lab.labName')} value={dash(l.lab_name)} />
            <KeyValueRow label={t('trace.labSample')} value={dash(l.lab_sample_id || data.sample?.slip_no)} />
            {data.sample?.sample_date ? (
              <>
                <KeyValueRow label={t('labs.col.sample_date')} value={formatStoredDate(data.sample.sample_date)} />
                <KeyValueRow label={t('labs.col.reg_4b')} value={dash(data.sample.reg_4b)} />
                <KeyValueRow label={t('labs.seals')} value={dash(sealsOf(data.sample).join(', ') || null)} />
              </>
            ) : null}
          </>
        )}
        {l.survey_id ? (
          <View style={styles.editWrap}>
            <DeleteRecord table="field_surveys" id={l.survey_id} label={t('delete.surveyOfLot')} onDeleted={changed} />
          </View>
        ) : null}

        {l.pre_harvest_id ? (
          <>
            <ListSectionHeading title={t('trace.harvestPlan')} />
            {block(
              <>
                <KeyValueRow label={t('preHarvest.responsiblePerson')} value={dash(l.plan_responsible_person || null)} />
                <KeyValueRow label={t('preHarvest.scheduledDate')} value={l.plan_date ? formatStoredDate(l.plan_date) : '—'} />
                <KeyValueRow label={t('preHarvest.numberOfMen')} value={dash(l.plan_men)} />
                {!!l.plan_gate_pass && <KeyValueRow label={t('preHarvest.gatePassNumber')} value={l.plan_gate_pass} />}
              </>
            )}
            {editButton(t('edit.button.harvestPlan'), () =>
              openEdit({ kind: 'harvestPlan', id: l.pre_harvest_id as string, label: t('trace.lotTitle', { code: lotCode(l) }) })
            )}
          </>
        ) : null}

        <ListSectionHeading title={t('trace.harvestTrip')} />
        {block(
          <>
            {data.pass && (
              <>
                <KeyValueRow label={t('gate.col.pass_no')} value={`${data.pass.pass_no}, ${formatStoredDate(data.pass.pass_date)}`} />
                <KeyValueRow label={t('gate.col.truck_no')} value={dash(data.pass.truck_no)} />
                <KeyValueRow label={t('gate.col.driver_name')} value={dash(data.pass.driver_name)} />
                <KeyValueRow label={t('gate.col.crates')} value={dash(data.pass.crates)} />
                <KeyValueRow label={t('gate.col.lab_seal')} value={dash(data.pass.lab_seal)} />
              </>
            )}
            <KeyValueRow label={t('trace.teamLeader')} value={dash(l.team_leader_name)} />
            <KeyValueRow label={t('trace.left')} value={dash(formatTimestamp(l.departure_time))} />
            {/* Older trips only: Gate weighing writes the truck's own times now. */}
            {l.arrival_time && !l.truck_in_at ? <KeyValueRow label={t('trace.arrived')} value={formatTimestamp(l.arrival_time)} /> : null}
            <KeyValueRow label={t('trace.seal')} value={dash(l.harvest_seal_number)} />
            <KeyValueRow label={t('trace.cratesHarvested')} value={dash(l.crates_harvested)} />
          </>
        )}
        {editButton(t('edit.button.harvest'), () =>
          openEdit({ kind: 'harvest', id: l.harvest_id, label: t('trace.lotTitle', { code: lotCode(l) }) })
        )}

        <ListSectionHeading title={t('trace.atPackhouse')} />
        {block(
          <>
            <KeyValueRow label={t('weightSlip.slipNumber')} value={dash(l.slip_number)} />
            <KeyValueRow label={t('weightSlip.vehicleNumber')} value={dash(l.vehicle_number)} />
            {l.truck_in_at ? <KeyValueRow label={t('truck.in')} value={formatTimestamp(l.truck_in_at)} /> : null}
            {l.truck_out_at ? <KeyValueRow label={t('truck.out')} value={formatTimestamp(l.truck_out_at)} /> : null}
            {data.rounds.map((r, i) => (
              <KeyValueRow
                key={r.weigh_round_id}
                label={t('weightSlip.round', { n: i + 1 })}
                value={t('trace.roundValue', { crates: r.crates, kg: r.gross_kg })}
              />
            ))}
            <KeyValueRow label={t('weightSlip.crateCount')} value={dash(l.crate_count)} />
            <KeyValueRow label={t('weightSlip.emptyCrates')} value={`${(l.crate_count * l.tare_weight_kg).toFixed(1)} kg`} />
            <KeyValueRow label={t('trace.netWeight')} value={`${l.net_weight_kg.toFixed(1)} kg`} />
            {(() => {
              // Packing floor (owner): what this lot packed, lost at QC and still has.
              const s = stockOfLot(l);
              const together = stockOfGroup(data.group);
              const alone = data.group.length < 2;
              // A lot counted with others can hold their boxes: a % of it alone would mislead.
              const pct = alone ? shares(cameKg(l), s) : null;
              const all = shares(together.cameKg, together);
              const kgPct = (kg: number, p: number | undefined) => (p === undefined ? `${formatAmount(kg)} kg` : t('stock.pct', { kg: formatAmount(kg), pct: p }));
              const balance = lotBalance(data.group, data.groupFinished);
              return (
                <>
                  <KeyValueRow label={t('stock.came')} value={`${formatAmount(cameKg(l))} kg`} />
                  <KeyValueRow
                    label={t('stock.packed')}
                    value={`${kgPct(s.packedKg, pct?.packed)}${s.unweighedBoxes ? ` ${t('stock.plusBoxes', { n: s.unweighedBoxes })}` : ''}`}
                  />
                  <KeyValueRow label={t('stock.rejected')} value={kgPct(s.rejectedKg, pct?.rejected)} />
                  {!alone && (
                    <>
                      <KeyValueRow label={t('stock.together')} value={data.group.map(lotCode).join(', ')} />
                      <KeyValueRow label={t('stock.came')} value={`${formatAmount(together.cameKg)} kg`} />
                      <KeyValueRow label={t('stock.packed')} value={kgPct(together.packedKg, all?.packed)} />
                      <KeyValueRow label={t('stock.rejected')} value={kgPct(together.rejectedKg, all?.rejected)} />
                    </>
                  )}
                  <KeyValueRow
                    label={t('stock.left')}
                    value={together.leftKg >= 0 ? `${formatAmount(together.leftKg)} kg` : t('stock.overBy', { kg: formatAmount(-together.leftKg) })}
                  />
                  {balance && (
                    <Text style={[TYPE.small, { color: colors.statusRejected, paddingVertical: SPACING.xs }]}>
                      {t(balance === 'EXTRA' ? 'stock.extra' : 'stock.missing', { kg: formatAmount(Math.abs(together.leftKg)) })}
                    </Text>
                  )}
                </>
              );
            })()}
            <KeyValueRow
              label={t('weightSlip.watchOut')}
              value={dash(
                parseWatchOut(l.watch_out ?? null)
                  .map((k) => {
                    const o = WATCH_OUT_OPTIONS.find((x) => x.key === k);
                    const label = o ? t(o.labelKey) : k;
                    return k === 'OTHER' && l.watch_out_note ? `${label}: ${l.watch_out_note}` : label;
                  })
                  .join(', ') || null
              )}
            />
            {/* The same reading as in the quality check is shown once. */}
            {!data.qc.some((q) => q.pulp_temp_c === l.pulp_temp_celsius) && <KeyValueRow label={t('weightSlip.pulpTemp')} value={dash(l.pulp_temp_celsius)} />}
            {!data.qc.some((q) => q.brix === l.sample_brix) && <KeyValueRow label={t('weightSlip.sampleBrix')} value={dash(l.sample_brix)} />}
            <KeyValueRow label={t('weightSlip.holdingRoom')} value={dash(l.assigned_holding_room?.split(',').join(', '))} />
            {data.qc.map((q) => (
              <React.Fragment key={q.packhouse_qc_id}>
                {/* No longer asked; older checks still show what was weighed. */}
                {q.berries_rejected_kg !== null && (
                  <KeyValueRow label={t('trace.berriesRejected')} value={dash(q.berries_rejected_kg)} />
                )}
                {q.bunch_rejected_kg !== null && (
                  <KeyValueRow label={t('trace.bunchesRejected')} value={dash(q.bunch_rejected_kg)} />
                )}
                {q.conveyor_belt ? <KeyValueRow label={t('trace.belt')} value={q.conveyor_belt} /> : null}
                {q.brix != null && <KeyValueRow label={t('packhouseQc.brix')} value={dash(q.brix)} />}
                {q.berry_size_mm != null && <KeyValueRow label={t('packhouseQc.berrySize')} value={dash(q.berry_size_mm)} />}
                {q.colour ? <KeyValueRow label={t('packhouseQc.colour')} value={t(COLOR_RATING_OPTIONS.find((o) => o.key === q.colour)?.labelKey ?? q.colour)} /> : null}
                {q.pulp_temp_c != null && <KeyValueRow label={t('packhouseQc.pulpTemp')} value={dash(q.pulp_temp_c)} />}
                {q.defects ? (
                  <KeyValueRow
                    label={t('packhouseQc.defects')}
                    value={q.defects.split(',').map((k) => t(DEFECT_OPTIONS.find((o) => o.key === k)?.labelKey ?? k)).join(', ')}
                  />
                ) : null}
                {q.checked_by ? <KeyValueRow label={t('packhouseQc.checkedBy')} value={q.checked_by} /> : null}
              </React.Fragment>
            ))}
          </>
        )}
        {editButton(t('edit.button.weightSlip'), () =>
          openEdit({ kind: 'weightSlip', id: l.inward_lot_id, label: t('trace.lotTitle', { code: lotCode(l) }) })
        )}
        {data.qc.map((q) => (
          <React.Fragment key={q.packhouse_qc_id}>
            {editButton(t('edit.button.qc'), () =>
              openEdit({ kind: 'qc', id: q.packhouse_qc_id, label: t('trace.lotTitle', { code: lotCode(l) }) })
            )}
          </React.Fragment>
        ))}

        {(data.plan || can('belt')) && (
          <>
            <ListSectionHeading title={t('edit.record.lot_plans')} />
            {block(
              isDecided(data.plan) && data.plan ? (
                <>
                  <KeyValueRow label={t('plan.col.belts')} value={dash(beltsOf(data.plan).join(', '))} />
                  <KeyValueRow label={t('plan.col.packs')} value={dash(packsOf(data.plan).map((x) => packLabel(x, t)).join(', '))} />
                  <KeyValueRow label={t('plan.col.sticker')} value={data.plan.sticker ? t(`plan.stickerShort.${data.plan.sticker}`) : '—'} />
                  {data.plan.note ? <KeyValueRow label={t('plan.note')} value={data.plan.note} /> : null}
                  {data.plan.recorded_by ? <KeyValueRow label={t('plan.by')} value={data.plan.recorded_by} /> : null}
                </>
              ) : (
                <Text style={[TYPE.body, { color: colors.textMuted }]}>{t('plan.none')}</Text>
              )
            )}
            {can('belt') && (
              <View style={styles.editWrap}>
                <PrimaryButton
                  label={t(isDecided(data.plan) ? 'plan.change' : 'plan.decide')}
                  onPress={() => beltTaps.decide({ inward_lot_id: l.inward_lot_id, label: [lotCode(l), l.farmer_full_name].filter(Boolean).join(', ') })}
                  variant="text"
                  style={styles.editBtn}
                />
              </View>
            )}
            {beltTaps.element}
          </>
        )}

        {data.belt.length + data.marks.length > 0 && (
          <>
            <ListSectionHeading title={t('trace.onBelt')} />
            {group(
              [
                ...data.belt.map((b) => ({
                  at: b.at,
                  key: b.belt_event_id,
                  title:
                    t(`trace.belt.${b.event}`, { n: b.belt_no }) + (b.event === 'PAUSE' && b.reason ? `: ${b.reason}` : ''),
                  open: () => openEdit({ kind: 'beltEvent' as const, id: b.belt_event_id, label: t('trace.lotTitle', { code: lotCode(l) }) }),
                })),
                ...data.marks.map((m) => ({
                  at: m.at,
                  key: m.mark_id,
                  title: t('trace.rejectionLevel', { level: t(`belt.level.${m.level}`) }),
                  open: () => openEdit({ kind: 'rejectionMark' as const, id: m.mark_id, label: t('trace.lotTitle', { code: lotCode(l) }) }),
                })),
              ]
                // Same-time taps keep their saved order (the lists come sorted).
                .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
                .map((row, i) => (
                  <ListRow key={row.key} first={i === 0} title={row.title} subtitle={formatTimestamp(row.at)} onPress={canEdit ? row.open : undefined} />
                ))
            )}
          </>
        )}

        {data.rejects.length > 0 && (
          <>
            <ListSectionHeading title={t('lotRejects.list')} />
            {group(
              data.rejects.map((r, i) => (
                <ListRow
                  key={r.reject_id}
                  first={i === 0}
                  title={r.kg > 0 ? t('lotRejects.row', { kg: formatAmount(r.kg) }) : t('lotRejects.rowNone')}
                  subtitle={[formatTimestamp(r.weighed_at), r.recorded_by].filter(Boolean).join('\n')}
                  onPress={canEdit ? () => openEdit({ kind: 'lotReject', id: r.reject_id, label: t('trace.lotTitle', { code: lotCode(l) }) }) : undefined}
                />
              ))
            )}
          </>
        )}

        <ListSectionHeading title={t('trace.onPallets')} />
        {lineToPalletRows(data.lines)}
        {data.packOut && (
          <>
            <ListSectionHeading title={t('trace.packOut')} />
            {block(
              <>
                <Text style={[TYPE.body, { color: colors.text }]}>
                  {data.packOut.overPacked
                    ? t('trace.packOutOver')
                    : t('trace.packOutLine', {
                        packed: formatAmount(data.packOut.packedKg),
                        net: formatAmount(data.lot.net_weight_kg),
                        pct: data.packOut.notPackedPct,
                      })}
                </Text>
                <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('trace.packOutNote')}</Text>
              </>
            )}
          </>
        )}

        <ListSectionHeading title={t('trace.inContainers')} />
        {containerRows(data.containers)}

        {changeHistory(data.edits)}
      </>
    );
  }

  // ---- Pallet -------------------------------------------------------------
  if (data.kind === 'pallet') {
    const p = data.pallet;
    const grade = GRADE_OPTIONS.find((o) => o.key === p.grade_category);
    return (
      <>
        {title(t('pallet.title', { number: dash(p.pallet_number) }), formatTimestamp(p.packed_timestamp))}
        {block(
          <>
            <KeyValueRow label={t('pallet.signedBy')} value={dash(p.signed_by)} />
            <KeyValueRow label={t('pallet.totalBoxes')} value={String(p.line_boxes)} />
            <KeyValueRow label={t('pallet.pulpTemp')} value={dash(p.pulp_temp_celsius)} />
            <KeyValueRow label={t('palletization.gradeCategory')} value={grade ? t(grade.labelKey) : '—'} />
            <KeyValueRow label={t('palletization.packageType')} value={dash(p.package_type)} />
            <KeyValueRow label={t('pallet.boxGrossKg')} value={dash(p.box_gross_kg)} />
            <KeyValueRow label={t('pallet.labelState')} value={p.label_state ? t(`pallet.label.${p.label_state}`) : '—'} />
            {data.order ? (
              <KeyValueRow
                label={t('trace.order')}
                value={[orderName(data.order), boxText(data.order, (s) => t(`order.style.${s}`).toLowerCase())].filter(Boolean).join(', ')}
              />
            ) : null}
            {p.antiroom_notes ? <KeyValueRow label={t('palletization.antiroomNotes')} value={p.antiroom_notes} /> : null}
          </>
        )}
        {editButton(t('edit.button.pallet'), () =>
          openEdit({ kind: 'pallet', id: p.pallet_id, label: palletName(p) })
        )}

        <ListSectionHeading title={t('pallet.packingDetails')} />
        {data.lines.length === 0
          ? empty(t('trace.none'))
          : group(data.lines.map((l, i) => (
              <ListRow
                key={l.pallet_line_id}
                first={i === 0}
                title={`${lotCode(l)}${l.farmer_full_name ? `, ${l.farmer_full_name}` : ''}`}
                subtitle={[
                  t('pallet.ggnLine', { ggn: dash(l.farmer_ggn_number) }),
                  t('pallet.mhLine', { mh: dash(l.farmer_mh_code) }),
                  [l.size_code && t('trace.size', { size: l.size_code }), l.layer_no && t('trace.layer', { layer: l.layer_no })]
                    .filter(Boolean)
                    .join(', '),
                ]
                  .filter(Boolean)
                  .join('\n')}
                right={boxesText(l.boxes)}
                onPress={link({ kind: 'lot', id: l.inward_lot_id })}
              />
            )))}
        {data.lines.map((l, i) => (
          <React.Fragment key={`edit-${l.pallet_line_id}`}>
            {editButton(t('edit.button.palletLine', { n: i + 1, code: lotCode(l), boxes: l.boxes }), () =>
              openEdit({ kind: 'palletLine', id: l.pallet_line_id, label: palletName(p) })
            )}
          </React.Fragment>
        ))}

        <ListSectionHeading title={t('trace.coldChain')} />
        {data.cold.length === 0
          ? empty(t('trace.noColdChain'))
          : block(
              data.cold.map((c) => (
                <KeyValueRow
                  key={c.cold_chain_id}
                  label={[
                    c.stage === 'PRE_COOLING' ? t('coldChain.preCoolingTitle') : t('coldChain.coldStorageTitle'),
                    c.round_no != null ? t('coldChain.round', { n: c.round_no }) : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  value={[
                    c.target_temp_celsius != null ? t('trace.target', { temp: formatAmount(c.target_temp_celsius) }) : null,
                    c.temp_celsius != null ? `${c.temp_celsius} °C` : null,
                    c.grid_position ? t('trace.grid', { grid: c.grid_position }) : null,
                    c.entry_time ? t('trace.in', { time: formatTimestamp(c.entry_time) }) : null,
                    c.exit_time ? t('trace.out', { time: formatTimestamp(c.exit_time) }) : null,
                    c.exit_temp_celsius != null ? t('trace.reached', { temp: formatAmount(c.exit_temp_celsius) }) : null,
                    c.moisture_level ? t('trace.moisture', { level: t(`coldChain.moisture.${c.moisture_level}`) }) : null,
                    // A round started since stage 4 and not finished yet.
                    c.round_no != null && !c.exit_time ? t('trace.notFinished') : null,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                />
              ))
            )}
        {data.cold.map((c) => (
          <React.Fragment key={`edit-${c.cold_chain_id}`}>
            {editButton(
              t(c.stage === 'PRE_COOLING' ? 'edit.button.preCooling' : 'edit.button.coldStorage'),
              () => openEdit({ kind: 'coldChain', id: c.cold_chain_id, label: palletName(p) })
            )}
          </React.Fragment>
        ))}

        <ListSectionHeading title={t('trace.container')} />
        {containerRows(data.containers)}

        {hasTakeOut(data.history) && (
          <>
            <ListSectionHeading title={t('trace.loadingHistory')} />
            {group(data.history.map((e, i) => (
              <ListRow
                key={e.event_id}
                first={i === 0}
                title={t(e.action === 'LOADED' ? 'trace.loadedInto' : 'trace.takenOutOf', {
                  container: dash(e.container_number),
                })}
                subtitle={[
                  e.position != null ? t('trace.atPosition', { position: String(e.position).padStart(2, '0') }) : null,
                  formatTimestamp(e.event_at),
                ]
                  .filter(Boolean)
                  .join('\n')}
                onPress={link({ kind: 'container', id: e.dispatch_id })}
              />
            )))}
          </>
        )}

        {changeHistory(data.edits)}
      </>
    );
  }

  // ---- Container: backward to every pallet, lot and grower ---------------
  const c = data.container;
  const growers = new Map<string, { id: string | null; name: string; mh: string; boxes: number; lots: Set<string> }>();
  for (const l of data.lines) {
    const key = l.farmer_id ?? `?${lotCode(l)}`;
    const g = growers.get(key) ?? {
      id: l.farmer_id,
      name: l.farmer_full_name ?? t('trace.unknownGrower'),
      mh: l.farmer_mh_code ?? '',
      boxes: 0,
      lots: new Set<string>(),
    };
    g.boxes += l.boxes;
    g.lots.add(lotCode(l));
    growers.set(key, g);
  }

  return (
    <>
      {title(c.container_number, t('trace.kind.container'))}
      {block(
        <>
          <KeyValueRow label={t('dispatch.destinationMarket')} value={dash(c.destination_market)} />
          <KeyValueRow label={t('dispatch.loadingDate')} value={c.loading_date ? formatStoredDate(c.loading_date) : '—'} />
          <KeyValueRow label={t('container.pallets')} value={String(c.pallet_count)} />
          <KeyValueRow label={t('pallet.totalBoxes')} value={String(c.box_count)} />
        </>
      )}

      <ListSectionHeading title={t('container.pallets')} />
      {data.pallets.length === 0
        ? empty(t('container.noPallets'))
        : group(data.pallets.map((p, i) => (
            <ListRow
              key={p.pallet_id}
              first={i === 0}
              title={t('container.positionTitle', { position: String(p.pallet_position ?? '').padStart(2, '0') })}
              subtitle={`${palletName(p)}\n${dash(p.lot_codes)}${
                p.is_mini_pallet ? `, ${t('container.miniLine', { note: p.device_note ?? '' }).replace(/:\s*$/, '')}` : ''
              }`}
              right={boxesText(p.line_boxes)}
              onPress={link({ kind: 'pallet', id: p.pallet_id })}
            />
          )))}

      {hasTakeOut(data.history) && (
        <>
          <ListSectionHeading title={t('trace.loadingHistory')} />
          {group(data.history.map((e, i) => {
            const name = e.packed_timestamp
              ? palletName({ pallet_number: e.pallet_number ?? null, packed_timestamp: e.packed_timestamp })
              : '—';
            return (
              <ListRow
                key={e.event_id}
                first={i === 0}
                title={t(e.action === 'LOADED' ? 'trace.palletLoaded' : 'trace.palletTakenOut', { name })}
                subtitle={[
                  e.position != null ? t('trace.atPosition', { position: String(e.position).padStart(2, '0') }) : null,
                  formatTimestamp(e.event_at),
                ]
                  .filter(Boolean)
                  .join('\n')}
                onPress={link({ kind: 'pallet', id: e.pallet_id })}
              />
            );
          }))}
        </>
      )}

      <ListSectionHeading title={t('container.growers')} />
      {growers.size === 0
        ? empty(t('trace.none'))
        : group(Array.from(growers.values()).map((g, i) => (
            <ListRow
              key={`${g.id ?? g.name}-${i}`}
              first={i === 0}
              title={g.name}
              subtitle={[g.mh, Array.from(g.lots).join(', ')].filter(Boolean).join('\n')}
              right={boxesText(g.boxes)}
              onPress={g.id ? link({ kind: 'farmer', id: g.id }) : undefined}
            />
          )))}

      {(can('containers') || can('reports')) && <PackingListButtons dispatchId={c.dispatch_id} palletCount={data.pallets.length} />}
      {can('reports') && <ClaimPackButtons dispatchId={c.dispatch_id} palletCount={data.pallets.length} />}
      {can('reports') && <ImporterQcSection dispatchId={c.dispatch_id} lines={data.lines} />}

      <ListSectionHeading title={t('container.shippingDetails')} />
      {block(
        <>
          <KeyValueRow label={t('dispatch.loadingNumber')} value={dash(c.loading_number)} />
          <KeyValueRow label={t('dispatch.boxType')} value={dash(c.box_type)} />
          <KeyValueRow label={t('dispatch.reeferTemp')} value={dash(c.reefer_set_temp_celsius)} />
          <KeyValueRow label={t('dispatch.freshAirVent')} value={dash(c.fresh_air_vent_cmh)} />
          <KeyValueRow label={t('dispatch.logger1')} value={dash(c.logger_1_id)} />
          <KeyValueRow label={t('dispatch.logger2')} value={dash(c.logger_2_id)} />
          <KeyValueRow label={t('dispatch.rfidSeal')} value={dash(c.rfid_seal_number)} />
          {c.phytosanitary_cert_number ? <KeyValueRow label={t('dispatch.phytoCert')} value={c.phytosanitary_cert_number} /> : null}
          <KeyValueRow label={t('dispatch.invoiceNumber')} value={dash(c.invoice_number)} />
          <KeyValueRow label={t('dispatch.supervisorName')} value={dash(c.supervisor_name)} />
        </>
      )}
      {editButton(t('edit.button.container'), () =>
        openEdit({ kind: 'container', id: c.dispatch_id, label: c.container_number })
      )}

      {changeHistory(data.edits)}
    </>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: SPACING.md },
  titleWrap: { paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, paddingBottom: SPACING.md },
  sub: { marginTop: SPACING.xs },
  emptyText: { paddingBottom: SPACING.sm },
  editWrap: { paddingHorizontal: SPACING.md, paddingTop: SPACING.xs },
  editBtn: { alignSelf: 'flex-start' },
});
