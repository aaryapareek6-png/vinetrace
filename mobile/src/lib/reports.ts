// The pallet register and weekly shipment summary as one Excel file.
// Pure (no React Native or expo imports), so `node --test` runs it.
// Columns are the owner's choice (saved in settings); empty data is left
// blank, never a reason to refuse. In English: it goes to buyers and the office.

import { put, sheet, table, workbook } from './xlsx.ts';
import type { Column } from './xlsx.ts';
import type { ShippedContainerRow } from './types';
import { SHIPPED_COLUMNS, type ShippedRow } from './csv.ts';

export interface RegisterDbRow {
  pallet_id: string;
  pallet_number: string | null;
  packed_timestamp: string;
  antiroom_notes: string | null;
  grade_category: string | null;
  size_code: string | null;
  boxes: number;
  l_code: string | null;
  lot_number: string | null;
  lot_ggn: string | null;
  lot_mh: string | null;
  farmer_name: string | null;
  farmer_mh: string | null;
  farmer_ggn: string | null;
  grape_variety: string | null;
  lab_sample_id: string | null;
  buyer: string | null;
  order_country: string | null;
  box_kg: number | null;
  box_label: string | null;
  pack_style: string | null;
  pallet_position: number | null;
  container_number: string | null;
  destination_market: string | null;
  invoice_number: string | null;
  loading_date: string | null;
  approved_at: string | null;
  pc_temp: number | null;
  pc_exit_temp: number | null;
  pc_in: string | null;
  pc_out: string | null;
  pc_moisture: string | null;
  cs_temp: number | null;
  cs_in: string | null;
  cs_moisture: string | null;
}

/** "PRE_COOLING" → "Pre cooling". */
export const nice = (v: string | null | undefined) =>
  v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : '';

export function palletStatus(r: RegisterDbRow): string {
  if (r.approved_at) return 'Dispatched';
  if (r.container_number) return 'Loaded';
  if (r.cs_in || r.cs_temp !== null) return 'Cold store';
  if (r.pc_in || r.pc_temp !== null) return 'Pre-cooling';
  return 'Packed';
}

export const lotOf = (r: RegisterDbRow) => r.l_code || r.lot_number || '';

export interface RegisterColumn extends Column<RegisterDbRow> {
  key: string;
}

const C = (key: string, header: string, width: number, value: RegisterColumn['value'], extra: Partial<RegisterColumn> = {}): RegisterColumn => ({
  key,
  header,
  width,
  value,
  ...extra,
});

/** Every column the register can have, in the owner's sheet order. */
export const REGISTER_COLUMNS: RegisterColumn[] = [
  C('pallet', 'Pallet no.', 10, (r) => r.pallet_number, { style: 'code' }),
  C('packed', 'Packed', 17, (r) => r.packed_timestamp, { style: 'datetime' }),
  C('position', 'Position', 9, (r) => r.pallet_position),
  C('country', 'Country', 10, (r) => r.destination_market || r.order_country),
  C('farmer', 'Farmer', 22, (r) => r.farmer_name),
  C('status', 'Status', 12, (r) => palletStatus(r)),
  C('buyer', 'Packed for', 16, (r) => r.buyer),
  C('mh', 'MH code', 18, (r) => r.lot_mh || r.farmer_mh, { style: 'code' }),
  C('packSize', 'Pack size', 11, (r) => r.box_label || (r.box_kg ? `${r.box_kg} kg` : null)),
  C('size', 'Size', 7, (r) => r.size_code),
  C('packedIn', 'Packed in', 11, (r) => nice(r.pack_style)),
  C('boxes', 'Boxes', 8, (r) => r.boxes, { sum: true }),
  C('lot', 'Lot code', 11, (r) => lotOf(r), { style: 'code' }),
  C('ggn', 'GGN', 16, (r) => r.lot_ggn || r.farmer_ggn, { style: 'code' }),
  C('invoice', 'Invoice no.', 12, (r) => r.invoice_number, { style: 'code' }),
  C('container', 'Container no.', 15, (r) => r.container_number, { style: 'code' }),
  C('variety', 'Variety', 17, (r) => r.grape_variety),
  C('grade', 'Grade', 14, (r) => nice(r.grade_category)),
  C('remark', 'Storage remark', 22, (r) => r.antiroom_notes),
  C('lotScore', 'Lot score', 9, () => null),
  C('pcTemp', 'Pre-cool temp (°C)', 11, (r) => r.pc_exit_temp ?? r.pc_temp, { style: 'decimal' }),
  C('pcTime', 'Pre-cool done', 17, (r) => r.pc_out || r.pc_in, { style: 'datetime' }),
  C('pcMoisture', 'Pre-cool moisture', 12, (r) => nice(r.pc_moisture)),
  C('csTemp', 'Cold room temp (°C)', 11, (r) => r.cs_temp, { style: 'decimal' }),
  C('csTime', 'Into cold room', 17, (r) => r.cs_in, { style: 'datetime' }),
  C('csMoisture', 'Cold room moisture', 12, (r) => nice(r.cs_moisture)),
  C('labReport', 'Lab report no.', 18, (r) => r.lab_sample_id, { style: 'code' }),
];

export const DEFAULT_REGISTER_KEYS = REGISTER_COLUMNS.map((c) => c.key);

// ---- weeks (Monday to Sunday, ISO numbers, like "WEEK 002") ------------------

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The Monday-to-Sunday week holding `day`, with its ISO year and number. */
export function weekOf(day: Date): { from: string; to: string; year: number; week: number } {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const year = thursday.getFullYear();
  const jan4 = new Date(year, 0, 4);
  const firstMonday = new Date(jan4);
  firstMonday.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
  const week = Math.round((monday.getTime() - firstMonday.getTime()) / (7 * 86400000)) + 1;
  return { from: ymd(monday), to: ymd(sunday), year, week };
}

export const weekLabel = (w: { year: number; week: number }) => `Week ${String(w.week).padStart(3, '0')}, ${w.year}`;

/** "2025-W03" for a stored YYYY-MM-DD date (blank if none). */
export function weekKey(date: string | null): string {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  const w = weekOf(new Date(y, m - 1, d));
  return `${w.year}-W${String(w.week).padStart(2, '0')}`;
}

// ---- the workbook --------------------------------------------------------------

export interface RegisterOptions {
  company: string;
  /** e.g. "Week 003, 2025" or "Whole season". */
  period: string;
  /** Column keys to include, in order (unknown keys ignored). */
  columns: string[];
  /** Printed on each sheet, e.g. "Made 20 Dec 2026 10:30". */
  made: string;
}

export function registerWorkbook(rows: RegisterDbRow[], shipped: ShippedContainerRow[], o: RegisterOptions): Uint8Array {
  const chosen = o.columns.map((k) => REGISTER_COLUMNS.find((c) => c.key === k)).filter((c): c is RegisterColumn => !!c);
  const cols = chosen.length ? chosen : REGISTER_COLUMNS;
  const sub = `${o.company}, ${o.period}, ${o.made}`;

  const reg = sheet('Pallet register');
  table(reg, { title: 'Pallet register', subtitle: sub, columns: cols, rows });

  // Weekly shipment data: one row per shipped container, then totals by week
  // as SUMIF formulas, so rows the owner adds or edits are counted too.
  const sum = sheet('Weekly summary');
  const shipCols: Column<ShippedContainerRow>[] = [
    { header: 'Week', width: 10, value: (c) => weekKey(c.loading_date), style: 'code' },
    { header: 'Loading date', width: 13, value: (c) => c.loading_date, style: 'date' },
    { header: 'Container no.', width: 15, value: (c) => c.container_number, style: 'code' },
    { header: 'Country', width: 10, value: (c) => c.destination_market },
    { header: 'Packed for', width: 18, value: (c) => c.buyers },
    { header: 'Invoice no.', width: 12, value: (c) => c.invoice_number, style: 'code' },
    { header: 'Pallets', width: 8, value: (c) => c.pallet_count, sum: true },
    { header: 'Boxes', width: 9, value: (c) => c.box_count, sum: true },
    { header: 'Farmers', width: 30, value: (c) => c.farmers },
    { header: 'Lots', width: 24, value: (c) => c.lots },
    { header: 'Approved by', width: 16, value: (c) => c.approved_by },
  ];
  const ordered = [...shipped].sort((a, b) => (a.loading_date ?? '').localeCompare(b.loading_date ?? ''));
  const after = table(sum, { title: 'Weekly shipment data', subtitle: sub, columns: shipCols, rows: ordered });
  const first = 5;
  const last = 4 + ordered.length;
  const weeks = [...new Set(ordered.map((c) => weekKey(c.loading_date)).filter(Boolean))];
  if (weeks.length) {
    let r = after + 1;
    put(sum, 0, r, { v: 'By week', s: 'label' });
    r += 1;
    ['Week', 'Containers', 'Pallets', 'Boxes'].forEach((h, i) => put(sum, i, r, { v: h, s: 'header' }));
    for (const w of weeks) {
      r += 1;
      const here = ordered.filter((c) => weekKey(c.loading_date) === w);
      const row = r + 1;
      put(sum, 0, r, { v: w, s: 'code' });
      put(sum, 1, r, { f: `COUNTIF($A$${first}:$A$${last},A${row})`, v: here.length, s: 'number' });
      put(sum, 2, r, { f: `SUMIF($A$${first}:$A$${last},A${row},$G$${first}:$G$${last})`, v: here.reduce((s, c) => s + c.pallet_count, 0), s: 'number' });
      put(sum, 3, r, { f: `SUMIF($A$${first}:$A$${last},A${row},$H$${first}:$H$${last})`, v: here.reduce((s, c) => s + c.box_count, 0), s: 'number' });
    }
  }

  // One row per lot: where it came from and how many boxes it made.
  const lots = new Map<string, { r: RegisterDbRow; boxes: number; pallets: Set<string> }>();
  for (const r of rows) {
    const k = lotOf(r) || `(no lot) ${r.pallet_id}`;
    const e = lots.get(k) ?? { r, boxes: 0, pallets: new Set<string>() };
    e.boxes += r.boxes;
    e.pallets.add(r.pallet_id);
    lots.set(k, e);
  }
  const lotSheet = sheet('Lots');
  table(lotSheet, {
    title: 'Lots',
    subtitle: sub,
    columns: [
      { header: 'Lot code', width: 11, value: (e) => lotOf(e.r), style: 'code' },
      { header: 'First packed', width: 13, value: (e) => e.r.packed_timestamp, style: 'date' },
      { header: 'Farmer', width: 22, value: (e) => e.r.farmer_name },
      { header: 'MH code', width: 18, value: (e) => e.r.lot_mh || e.r.farmer_mh, style: 'code' },
      { header: 'GGN', width: 16, value: (e) => e.r.lot_ggn || e.r.farmer_ggn, style: 'code' },
      { header: 'Lab report no.', width: 18, value: (e) => e.r.lab_sample_id, style: 'code' },
      { header: 'Variety', width: 17, value: (e) => e.r.grape_variety },
      { header: 'Pallets', width: 8, value: (e) => e.pallets.size, sum: true },
      { header: 'Boxes', width: 8, value: (e) => e.boxes, sum: true },
    ],
    rows: [...lots.values()],
  });

  return workbook([reg, sum, lotSheet]);
}

/** Every shipped container (the Containers screen's sheet). Dates as stored. */
export function shippedWorkbook(rows: ShippedRow[], made: string): Uint8Array {
  const sh = sheet('Shipped containers');
  const style: Partial<Record<keyof ShippedRow, Column<ShippedRow>['style']>> = {
    container: 'code', loadingDate: 'date', approvedAt: 'datetime', pallets: 'number', boxes: 'number', seal: 'code', phyto: 'code', invoice: 'code',
  };
  const width: Partial<Record<keyof ShippedRow, number>> = { container: 15, farmers: 30, lots: 24, approvedAt: 17, buyer: 18 };
  table(sh, {
    title: 'Shipped containers',
    subtitle: `VineTrace, ${rows.length} containers, ${made}`,
    columns: SHIPPED_COLUMNS.map(([k, h]) => ({
      header: h,
      width: width[k] ?? 12,
      value: (r: ShippedRow) => r[k],
      style: style[k] ?? 'text',
      sum: k === 'pallets' || k === 'boxes',
    })),
    rows,
  });
  return workbook([sh]);
}
