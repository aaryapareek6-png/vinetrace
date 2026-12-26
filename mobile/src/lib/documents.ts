// Records for the Documents section (owner, Dec 2026): everything the phone
// knows about one lot, one farmer, or the grapes still in stock, as a
// document (see docLayout.ts). English, for buyers and auditors.
// Pure: `node --test` runs it.

import { seenEnglish } from './seen.ts';
import { sealsOf } from './labSample.ts';
import { keepFilled, type Doc, type DocSection } from './docLayout.ts';
import { formatStoredDate, formatTimestamp, formatTimestampDate } from './format.ts';
import { usedPerDay } from './materials.ts';
import { localDay } from './packing.ts';
import { cameKg, lotsTogether, shares, stockOfGroup, stockOfLot, stockTotals } from './stock.ts';
import type { ContainerRow, FarmerRecord, FarmVisitRecord, FieldSurveyRecord, GatePassRecord, LotPlanRecord, LabSampleRecord, LotRow, MaterialMoveRecord, MaterialRow, PackhouseQcRecord, PalletLineRow } from './types';

const kg = (v: number | null | undefined) => (v === null || v === undefined ? '' : `${Math.round(v * 100) / 100} kg`);
const r2 = (v: number) => Math.round(v * 100) / 100;
const code = (l: { l_code?: string | null; lot_number?: string | null }) => l.l_code || l.lot_number || '';

export const LAB_RESULT: Record<string, string> = {
  PENDING: 'Waiting for result',
  PASSED_EU: 'Passed, fit for Europe (EU)',
  PASSED_NON_EU: 'Passed, not for Europe (EU)',
  FAILED: 'Failed',
};

/** "850 kg (91.4%)" */
function kgPct(v: number, pct: number | undefined): string {
  return pct === undefined ? kg(v) : `${kg(v)} (${pct}%)`;
}

/** What is left of lots counted as one. */
function stockLine(lots: LotRow[]): string {
  const s = stockOfGroup(lots);
  if (s.over) return `${kg(-s.leftKg)} more than came in`;
  return kg(s.leftKg);
}
const codes = (lots: LotRow[]) => lots.map(code).join(', ');

function palletTable(lines: PalletLineRow[], withLot: boolean): DocSection['table'] {
  const head = [...(withLot ? ['Lot'] : []), 'Pallet', 'Boxes', 'Kg per box', 'Size', 'Packed kg', 'Packed on'];
  const rows = lines.map((l) => [
    ...(withLot ? [code(l)] : []),
    l.pallet_number,
    l.boxes,
    l.box_kg ?? null,
    l.size_code ?? '',
    l.box_kg ? r2(l.boxes * l.box_kg) : null,
    formatTimestamp(l.packed_timestamp),
  ]);
  const off = withLot ? 1 : 0;
  const boxes = lines.reduce((s, l) => s + l.boxes, 0);
  const packed = r2(lines.reduce((s, l) => s + (l.box_kg ? l.boxes * l.box_kg : 0), 0));
  const foot = [...(withLot ? [''] : []), 'Total', boxes, null, null, packed, null];
  return { head, rows, foot, numeric: [1 + off, 2 + off, 4 + off] };
}

function containerTable(containers: ContainerRow[]): DocSection['table'] {
  return {
    head: ['Container', 'Loaded on', 'Going to', 'Invoice', 'Seal'],
    rows: containers.map((c) => [c.container_number, formatStoredDate(c.loading_date), c.destination_market ?? '', c.invoice_number ?? '', c.rfid_seal_number ?? '']),
  };
}

const STICKER = { WITH: 'With sticker', WITHOUT: 'Without sticker', BOTH: 'Some with, some without' };

export interface LotDocInput {
  lot: LotRow;
  /** The farmer's lots whose weight counts together with this one, itself included. */
  group?: LotRow[];
  /** The farm's lab sample, if one was taken. */
  sample?: LabSampleRecord | null;
  /** The gate pass its truck went with, if any. */
  pass?: GatePassRecord | null;
  /** The packhouse supervisor's decision, if any. */
  plan?: LotPlanRecord | null;
  qc: PackhouseQcRecord[];
  lines: PalletLineRow[];
  containers: ContainerRow[];
  company: string;
  made: string;
}

export function lotDoc({ lot, group = [lot], sample, pass, plan, qc, lines, containers, company, made }: LotDocInput): Doc {
  const s = stockOfLot(lot);
  const together = stockOfGroup(group);
  const alone = group.length < 2;
  const pct = (came: number, x: typeof s) => shares(came, x) ?? undefined;
  return {
    title: `Lot record ${code(lot)}`,
    subtitle: [company, made].filter(Boolean).join(', '),
    sections: [
      {
        title: 'Lot',
        pairs: keepFilled([
          ['Lot code', code(lot)],
          ['Weight slip', lot.slip_number],
          ['Received', formatTimestamp(lot.received_timestamp)],
          ['Vehicle', lot.vehicle_number],
          ['Kept in', lot.assigned_holding_room],
        ]),
      },
      {
        title: 'Grower',
        pairs: keepFilled([
          ['Farmer', lot.farmer_full_name],
          ['Village', lot.farmer_village],
          ['MH code', lot.mh_code || lot.farmer_mh_code],
          ['GGN', lot.ggn_code || lot.farmer_ggn_number],
          ['Variety', lot.farmer_grape_variety],
        ]),
      },
      {
        title: 'Field check and lab',
        pairs: keepFilled([
          ['Field check on', formatStoredDate(lot.inspection_date)],
          ['Brix at field check', lot.pulp_brix_at_survey],
          ['Berry size (mm)', lot.berry_diameter_mm],
          ['Lab', lot.lab_name],
          ['Lab sample', lot.lab_sample_id || sample?.slip_no],
          ['Sample taken on', formatStoredDate(sample?.sample_date ?? null)],
          ['4B number', sample?.reg_4b],
          ['Sample seals', sample ? sealsOf(sample).join(', ') : ''],
          ['Lab result', lot.pcra_status ? LAB_RESULT[lot.pcra_status] ?? lot.pcra_status : ''],
        ]),
      },
      {
        title: 'Harvest',
        pairs: keepFilled([
          ['Harvest planned on', formatStoredDate(lot.plan_date)],
          ['Responsible', lot.plan_responsible_person],
          ['Gate pass', pass?.pass_no],
          ['Lab seal on the pass', pass?.lab_seal],
          ['Driver', pass?.driver_name],
          ['Team leader', lot.team_leader_name],
          ['Left the farm', formatTimestamp(lot.departure_time)],
          ['Reached packhouse', lot.arrival_time && !lot.truck_in_at ? formatTimestamp(lot.arrival_time) : ''],
          ['Seal', lot.harvest_seal_number],
          ['Crates harvested', lot.crates_harvested],
        ]),
      },
      {
        title: 'Weight slip',
        pairs: keepFilled([
          ['Truck came in', lot.truck_in_at ? formatTimestamp(lot.truck_in_at) : ''],
          ['Truck left', lot.truck_out_at ? formatTimestamp(lot.truck_out_at) : ''],
          ['Crates', lot.crate_count],
          ['Gross weight', kg(lot.gross_weight_kg)],
          ['Weight of one empty crate', kg(lot.tare_weight_kg)],
          ['Less', lot.deduction_pct ? `${lot.deduction_pct}%` : ''],
          ['Net weight', kg(lot.net_weight_kg)],
          ['Pulp temperature', lot.pulp_temp_celsius != null ? `${lot.pulp_temp_celsius} °C` : ''],
          ['Brix', lot.sample_brix],
        ]),
      },
      {
        title: 'Packing decision',
        pairs: keepFilled([
          ['Belts', plan?.belts],
          ['Packed in', plan?.packs],
          ['Sticker', plan?.sticker ? STICKER[plan.sticker] : ''],
          ['Note', plan?.note],
          ['Decided by', plan?.recorded_by],
        ]),
      },
      {
        title: 'Quality check',
        table: {
          head: ['Checked on', 'By', 'Brix', 'Berry mm', 'Colour', 'Berries out kg', 'Bunches out kg', 'Notes'],
          rows: qc.map((q) => [
            formatTimestamp(q.created_at),
            q.checked_by ?? '',
            q.brix ?? null,
            q.berry_size_mm ?? null,
            q.colour ?? '',
            q.berries_rejected_kg ?? null,
            q.bunch_rejected_kg ?? null,
            [q.defects, q.notes].filter(Boolean).join('; '),
          ]),
          numeric: [2, 3, 5, 6],
        },
      },
      { title: 'Pallets', table: palletTable(lines, false) },
      { title: 'Containers', table: containerTable(containers) },
      {
        title: 'Stock',
        pairs: keepFilled([
          ['Came in, after empty crates', kg(cameKg(lot))],
          ['Packed in boxes', kgPct(s.packedKg, alone ? pct(cameKg(lot), s)?.packed : undefined)],
          ['Rejected', kgPct(s.rejectedKg, alone ? pct(cameKg(lot), s)?.rejected : undefined)],
          ['Weight counted together', alone ? '' : codes(group)],
          ['Came in together', alone ? '' : kg(together.cameKg)],
          ['Packed together', alone ? '' : kgPct(together.packedKg, pct(together.cameKg, together)?.packed)],
          ['Rejected together', alone ? '' : kgPct(together.rejectedKg, pct(together.cameKg, together)?.rejected)],
          [together.over ? 'Over-packed' : 'Still here', stockLine(group)],
          ['Boxes with no box weight', s.unweighedBoxes || ''],
        ]),
      },
    ],
  };
}

export interface FarmerDocInput {
  farmer: FarmerRecord;
  surveys: FieldSurveyRecord[];
  /** Repeat visits; plans (only a next date) are left out. */
  visits?: FarmVisitRecord[];
  samples?: LabSampleRecord[];
  lots: LotRow[];
  lines: PalletLineRow[];
  containers: ContainerRow[];
  company: string;
  made: string;
}

export function farmerDoc({ farmer, surveys, visits = [], samples = [], lots, lines, containers, company, made }: FarmerDocInput): Doc {
  // Written once for lots counted together, on the first of them.
  const together = lotsTogether(lots);
  const left = (l: LotRow) => {
    const g = together.find((x) => x.includes(l)) ?? [l];
    if (g[0] !== l) return `with ${code(g[0])}`;
    return g.length > 1 ? `${stockLine(g)} (${codes(g)})` : stockLine(g);
  };
  return {
    title: `Farmer record ${farmer.full_name}`,
    subtitle: [company, made].filter(Boolean).join(', '),
    sections: [
      {
        title: 'Farmer',
        pairs: keepFilled([
          ['Name', farmer.full_name],
          ['Phone', farmer.phone_number],
          ['Village', farmer.village],
          ['Taluka', farmer.taluka],
          ['District', farmer.district],
          ['MH code', farmer.mh_code || 'Not given yet'],
          ['GGN', farmer.ggn_number],
          ['Acres', farmer.total_acreage],
          ['Variety', farmer.grape_variety],
        ]),
      },
      {
        title: 'Field checks and lab',
        table: {
          head: ['Checked on', 'Brix', 'Berry mm', 'Expected harvest', 'Lab', 'Lab sample', 'Lab result'],
          rows: surveys.map((s) => [
            formatStoredDate(s.inspection_date),
            s.pulp_brix ?? null,
            s.berry_diameter_mm ?? null,
            formatStoredDate(s.expected_harvest_date),
            s.lab_name ?? '',
            s.lab_sample_id ?? '',
            s.pcra_status ? LAB_RESULT[s.pcra_status] ?? s.pcra_status : '',
          ]),
          numeric: [1, 2],
        },
      },
      {
        title: 'Farm visits',
        table: {
          head: ['Visited on', 'Visited by', 'Brix', 'Berry mm', 'What was seen', 'Next visit'],
          rows: visits
            .filter((v) => v.kind === 'VISIT')
            .sort((a, b) => a.visit_date.localeCompare(b.visit_date))
            .map((v) => [formatStoredDate(v.visit_date), v.recorded_by ?? '', v.pulp_brix, v.berry_diameter_mm, seenEnglish(v) ?? '', v.next_date ? formatStoredDate(v.next_date) : 'No more visits']),
          numeric: [2, 3],
        },
      },
      {
        title: 'Lab samples',
        table: {
          head: ['Taken on', 'Plot', '4B number', 'MH code', 'Slip number', 'Seals', 'Taken by'],
          rows: samples
            .filter((x) => x.sample_date)
            .sort((a, b) => (a.sample_date as string).localeCompare(b.sample_date as string))
            .map((x) => [
              formatStoredDate(x.sample_date),
              surveys.find((f) => f.survey_id === x.survey_id)?.plot_name ?? '',
              x.reg_4b ?? '',
              x.mh_code ?? '',
              x.slip_no ?? '',
              sealsOf(x).join(', '),
              x.recorded_by ?? '',
            ]),
        },
      },
      {
        title: 'Lots',
        table: {
          head: ['Lot', 'Received', 'Weight slip', 'Crates', 'Net kg', 'Packed kg', 'Still here'],
          rows: lots.map((l) => [code(l), formatTimestamp(l.received_timestamp), l.slip_number ?? '', l.crate_count, l.net_weight_kg, stockOfLot(l).packedKg, left(l)]),
          foot: ['Total', null, null, lots.reduce((s, l) => s + l.crate_count, 0), r2(lots.reduce((s, l) => s + l.net_weight_kg, 0)), null, null],
          numeric: [3, 4, 5],
        },
      },
      { title: 'Pallets', table: palletTable(lines, true) },
      { title: 'Containers', table: containerTable(containers) },
    ],
  };
}

export function stockDoc({ groups, label, company, made }: { groups: LotRow[][]; label: string; company: string; made: string }): Doc {
  const rows = groups.map((ls) => ({ ls, s: stockOfGroup(ls) }));
  const t = stockTotals(rows.map(({ s }) => s));
  return {
    title: 'Grapes in stock',
    subtitle: [company, label, made].filter(Boolean).join(', '),
    sections: [
      {
        title: 'Lots',
        table: {
          head: ['Lot', 'Farmer', 'Received', 'Came in kg', 'Packed kg', 'Packed %', 'Rejected kg', 'Rejected %', 'Still here kg'],
          rows: rows.map(({ ls, s }) => [codes(ls), ls[0].farmer_full_name ?? '', [...new Set(ls.map((l) => formatTimestampDate(l.received_timestamp)))].reverse().join(', '), s.cameKg, s.packedKg, shares(s.cameKg, s)?.packed ?? null, s.rejectedKg, shares(s.cameKg, s)?.rejected ?? null, s.leftKg]),
          foot: ['Total', null, null, t.inKg, t.packedKg, shares(t.inKg, t)?.packed ?? null, t.rejectedKg, shares(t.inKg, t)?.rejected ?? null, t.leftKg],
          numeric: [3, 4, 5, 6, 7, 8],
        },
        note: 'Came in kg is the weight after empty crates, before the deduction. One farmer\'s lots of the same or following days are counted together. Packed kg is boxes x kg per box. Boxes with no box weight are not counted.',
      },
    ],
  };
}

/** Packing material: stock of each now, then deliveries, issues and counts in the period. */
export function materialsDoc({ materials, moves, sinceIso = null, label, company, made }: { materials: MaterialRow[]; moves: MaterialMoveRecord[]; sinceIso?: string | null; label: string; company: string; made: string }): Doc {
  const name = new Map(materials.map((m) => [m.material_id, m.name]));
  const unit = new Map(materials.map((m) => [m.material_id, m.unit ?? '']));
  const of = (kind: MaterialMoveRecord['kind']) => moves.filter((v) => v.kind === kind);
  const when = (v: MaterialMoveRecord) => formatTimestamp(v.moved_at);
  const onPallets = materials
    .flatMap((m) => usedPerDay(m.used.filter((u) => u.moved_at >= (sinceIso ?? '')), localDay).map((u) => ({ m, u })))
    .sort((a, b) => (a.u.moved_at < b.u.moved_at ? -1 : a.u.moved_at > b.u.moved_at ? 1 : 0));
  return {
    title: 'Packing material',
    subtitle: [company, label, made].filter(Boolean).join(', '),
    sections: [
      {
        title: 'Stock now',
        table: {
          head: ['Material', 'Unit', 'In stock', 'Warn at', 'Last counted', 'Note'],
          rows: materials.map((m) => [
            m.name,
            m.unit ?? '',
            m.stock,
            m.low_at ?? null,
            m.last_count_at ? formatTimestamp(m.last_count_at) : '',
            [m.short ? `${m.short} more used than there was` : m.low ? 'Low' : '', m.unknown_boxes ? `${m.unknown_boxes} boxes not taken off: pack or weight not known` : '']
              .filter(Boolean)
              .join('. '),
          ]),
          numeric: [2, 3],
        },
      },
      {
        title: 'Deliveries',
        table: {
          head: ['When', 'Material', 'Quantity', 'Unit', 'Supplier', 'Bill or slip', 'Written by'],
          rows: of('IN').map((v) => [when(v), name.get(v.material_id) ?? '', v.qty, unit.get(v.material_id) ?? '', v.supplier ?? '', v.slip_number ?? '', v.recorded_by ?? '']),
          numeric: [2],
        },
      },
      {
        title: 'Used on pallets',
        table: {
          head: ['Day', 'Material', 'Quantity', 'Unit', 'Pallets'],
          rows: onPallets.map(({ m, u }) => [formatTimestampDate(u.moved_at), m.name, u.qty, m.unit ?? '', u.pallets]),
          numeric: [2, 4],
        },
      },
      {
        title: 'Issued or used',
        table: {
          head: ['When', 'Material', 'Quantity', 'Unit', 'For', 'Written by'],
          rows: of('OUT').map((v) => [when(v), name.get(v.material_id) ?? '', v.qty, unit.get(v.material_id) ?? '', v.notes ?? '', v.recorded_by ?? '']),
          numeric: [2],
        },
      },
      {
        title: 'Counts',
        table: {
          head: ['When', 'Material', 'Counted', 'Unit', 'Notes', 'Written by'],
          rows: of('COUNT').map((v) => [when(v), name.get(v.material_id) ?? '', v.qty, unit.get(v.material_id) ?? '', v.notes ?? '', v.recorded_by ?? '']),
          numeric: [2],
        },
      },
    ],
  };
}
