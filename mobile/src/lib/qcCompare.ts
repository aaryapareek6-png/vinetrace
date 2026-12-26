// Importer QC comparison: what the importer found on arrival next to what we
// recorded for the same lot (farm, harvest, gate checks, cooling). One row
// per lot; a report covering two lots gives two rows. "By farm" averages
// each farm's importer score with formulas, so editing a row updates it.
// Pure: `node --test` runs it.

import { sheet, table, workbook } from './xlsx.ts';
import type { Column, Style } from './xlsx.ts';
import type { ClaimLot } from './claimPack.ts';
import type { ColdChainLogRecord, ImporterQcRecord } from './types';

/** "3", "3 / 4", "3-4", "3 to 4" → low and high; anything else → nulls. */
export function parseScore(text: string): { low: number | null; high: number | null } {
  const nums = (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.')));
  if (!nums.length) return { low: null, high: null };
  const a = nums[0];
  const b = nums.length > 1 ? nums[1] : a;
  return { low: Math.min(a, b), high: Math.max(a, b) };
}

/** A score the importer counts as below acceptable (4 = less than average). */
export const POOR_SCORE = 4;

export interface QcRow {
  container: string;
  loaded: string | null;
  reportRef: string | null;
  lot: string;
  farmer: string | null;
  mh: string | null;
  ggn: string | null;
  variety: string | null;
  boxes: number | null;
  harvested: string | null;
  packed: string | null;
  pcEnd: number | null;
  gateBrix: number | null;
  rejection: string | null;
  qcKg: number | null;
  inspectedOn: string | null;
  scoreLow: number | null;
  scoreHigh: number | null;
  storage: string | null;
  issues: string | null;
  brix: number | null;
  berryMm: number | null;
  firm: number | null;
  boxKg: number | null;
  cartonKg: number | null;
  pulp: number | null;
  berryDrop: string | null;
  cracking: string | null;
  shrivel: string | null;
  decay: string | null;
  remarks: string | null;
}

export interface QcContainerInput {
  container: { container_number: string; loading_date: string | null };
  reports: ImporterQcRecord[];
  lots: ClaimLot[];
  /** Which pallet each lot is on, and when each pallet was packed. */
  lines: Array<{ pallet_id: string; inward_lot_id: string }>;
  pallets: Array<{ pallet_id: string; packed_timestamp: string | null }>;
  coldChain: ColdChainLogRecord[];
  boxKg: Record<string, number>;
}

const nice = (v: string | null | undefined) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : null);

export function qcRows(input: QcContainerInput): QcRow[] {
  const rows: QcRow[] = [];
  for (const rep of input.reports) {
    for (const lotId of rep.lot_ids.split(',').map((s) => s.trim()).filter(Boolean)) {
      const lot = input.lots.find((l) => l.inward_lot_id === lotId);
      if (!lot) continue;
      const palletIds = new Set(input.lines.filter((l) => l.inward_lot_id === lotId).map((l) => l.pallet_id));
      const packed = input.pallets
        .filter((p) => palletIds.has(p.pallet_id) && p.packed_timestamp)
        .map((p) => p.packed_timestamp!)
        .sort()[0] ?? null;
      // The warmest pallet of the lot at the end of pre-cooling.
      const ends = input.coldChain
        .filter((x) => palletIds.has(x.pallet_id) && x.stage === 'PRE_COOLING' && x.exit_temp_celsius !== null)
        .map((x) => x.exit_temp_celsius!);
      const qcKg = lot.qc_berries_kg === null && lot.qc_bunch_kg === null ? null : (lot.qc_berries_kg ?? 0) + (lot.qc_bunch_kg ?? 0);
      rows.push({
        container: input.container.container_number,
        loaded: input.container.loading_date,
        reportRef: rep.report_ref,
        lot: lot.lot ?? '',
        farmer: lot.farmer,
        mh: lot.mh_code,
        ggn: lot.ggn,
        variety: lot.variety,
        boxes: lot.boxes,
        harvested: lot.harvest_time ?? lot.received_timestamp,
        packed,
        pcEnd: ends.length ? Math.max(...ends) : null,
        gateBrix: lot.sample_brix,
        rejection: nice(lot.rejection_level),
        qcKg,
        inspectedOn: rep.inspected_on,
        scoreLow: rep.score_low,
        scoreHigh: rep.score_high,
        storage: nice(rep.storage),
        issues: rep.issues,
        brix: rep.brix_avg,
        berryMm: rep.berry_mm_avg,
        firm: rep.firm_pct,
        boxKg: input.boxKg[lotId] ?? null,
        cartonKg: rep.carton_kg_avg,
        pulp: rep.pulp_c,
        berryDrop: rep.berry_drop,
        cracking: rep.cracking,
        shrivel: rep.shrivel,
        decay: rep.decay,
        remarks: rep.remarks,
      });
    }
  }
  return rows;
}

const poor = (r: QcRow): Style | undefined => ((r.scoreHigh ?? 0) >= POOR_SCORE ? 'flag' : undefined);

/** Column letters are used by the formulas below and by "By farm": keep the order. */
export const QC_COLUMNS: Column<QcRow>[] = [
  { header: 'Container', width: 14, value: (r) => r.container, style: 'code' }, // A
  { header: 'Loaded', width: 12, value: (r) => r.loaded, style: 'date' }, // B
  { header: 'Their report', width: 15, value: (r) => r.reportRef, style: 'code' }, // C
  { header: 'Lot', width: 10, value: (r) => r.lot, style: 'code' }, // D
  { header: 'Farmer', width: 20, value: (r) => r.farmer }, // E
  { header: 'MH code', width: 18, value: (r) => r.mh, style: 'code' }, // F
  { header: 'GGN', width: 15, value: (r) => r.ggn, style: 'code' }, // G
  { header: 'Variety', width: 15, value: (r) => r.variety }, // H
  { header: 'Our boxes', width: 9, value: (r) => r.boxes, sum: true }, // I
  { header: 'Harvested', width: 12, value: (r) => r.harvested, style: 'date' }, // J
  { header: 'Packed', width: 12, value: (r) => r.packed, style: 'date' }, // K
  { header: 'Pre-cool end °C (warmest pallet)', width: 11, value: (r) => r.pcEnd, style: 'decimal' }, // L
  { header: 'Our Brix at gate', width: 9, value: (r) => r.gateBrix, style: 'decimal' }, // M
  { header: 'Our rejection level', width: 11, value: (r) => r.rejection }, // N
  { header: 'Our QC rejected (kg)', width: 10, value: (r) => r.qcKg, style: 'decimal' }, // O
  { header: 'Inspected on', width: 12, value: (r) => r.inspectedOn, style: 'date' }, // P
  { header: 'Days harvest to inspection', width: 10, value: () => null, style: 'number', formula: (n) => `IF(OR(J${n}="",P${n}=""),"",INT(P${n})-INT(J${n}))` }, // Q
  { header: 'Their score (best)', width: 9, value: (r) => r.scoreLow, style: 'number', styleFor: poor }, // R
  { header: 'Their score (worst)', width: 9, value: (r) => r.scoreHigh, style: 'number', styleFor: poor }, // S
  { header: 'Storage potential', width: 10, value: (r) => r.storage }, // T
  { header: 'Their main issue', width: 18, value: (r) => r.issues }, // U
  { header: 'Their Brix', width: 8, value: (r) => r.brix, style: 'decimal' }, // V
  { header: 'Brix change', width: 8, value: () => null, formula: (n) => `IF(OR(M${n}="",V${n}=""),"",V${n}-M${n})` }, // W
  { header: 'Berry size (mm)', width: 8, value: (r) => r.berryMm, style: 'decimal' }, // X
  { header: 'Firm %', width: 7, value: (r) => r.firm, style: 'decimal' }, // Y
  { header: 'Box kg (packed as)', width: 9, value: (r) => r.boxKg, style: 'input' }, // Z
  { header: 'Their carton kg', width: 9, value: (r) => r.cartonKg, style: 'decimal' }, // AA
  { header: 'Overweight', width: 10, value: () => null, style: 'percent', formula: (n) => `IF(OR(Z${n}="",AA${n}=""),"",AA${n}/Z${n}-1)` }, // AB
  { header: 'Pulp on arrival °C', width: 9, value: (r) => r.pulp, style: 'decimal' }, // AC
  { header: 'Berry drop', width: 12, value: (r) => r.berryDrop }, // AD
  { header: 'Cracking', width: 14, value: (r) => r.cracking }, // AE
  { header: 'Shriveling', width: 10, value: (r) => r.shrivel }, // AF
  { header: 'Decay', width: 14, value: (r) => r.decay }, // AG
  { header: 'Their remarks', width: 28, value: (r) => r.remarks }, // AH
];

export function qcWorkbook(rows: QcRow[], subtitle: string): Uint8Array {
  const lots = sheet('Lots compared');
  table(lots, {
    title: 'Importer QC compared with our records',
    subtitle: `${subtitle}. Red: their score ${POOR_SCORE} or worse (1 excellent … 6 total loss)`,
    columns: QC_COLUMNS,
    rows,
  });

  const farms = [...new Set(rows.map((r) => r.farmer ?? '').filter(Boolean))].sort();
  const L = (c: string) => `'Lots compared'!$${c}:$${c}`;
  const avg = (col: string) => (n: number) => `IFERROR(AVERAGEIF(${L('E')},A${n},${L(col)}),"")`;
  const by = sheet('By farm');
  table(by, {
    title: 'Importer score by farm',
    subtitle: 'Averages of the "Lots compared" sheet; they follow any change made there.',
    columns: [
      { header: 'Farmer', width: 24, value: (f: string) => f },
      { header: 'Lots inspected', width: 10, value: () => null, style: 'number', formula: (n) => `COUNTIF(${L('E')},A${n})` },
      { header: 'Average score (worst)', width: 11, value: () => null, formula: avg('S') },
      { header: 'Average Brix change', width: 10, value: () => null, formula: avg('W') },
      { header: 'Average overweight', width: 11, value: () => null, style: 'percent', formula: avg('AB') },
      { header: 'Average days harvest to inspection', width: 13, value: () => null, formula: avg('Q') },
    ],
    rows: farms,
  });
  return workbook([lots, by]);
}
