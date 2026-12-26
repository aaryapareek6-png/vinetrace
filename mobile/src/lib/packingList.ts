// Container packing list for the buyer, with every field of the lists the owner
// used to type (AI-004, AI-062) and correct totals: one row per GGN, size and
// box on a pallet, in loading order. Exported as Excel or PDF. Always in
// English, since it goes to the importer, whatever language the app is in.

import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { getContainer, getContainerLines, getContainerPallets } from './db';
import { wrapAtCommas, cargoTotals, inventoryText, isoWeek, missingForList, packKind, packSummary, targetMarket, unevenGross } from './packs';
import { boxKgFromText } from './stock';
import { put, sheet, table, workbook, XLSX_MIME, type Column } from './xlsx';
import { shareFile, XLSX_UTI } from './share';
import { miniText } from './loading';
import { formatStoredDate, formatTimestamp, formatTimestampDate, lotCode } from './format';
import { ContainerRow, PalletLineRow, PalletRow } from './types';

const GRADE_LABELS: Record<string, string> = {
  EU_PREMIUM: 'EU premium',
  NON_EU_COMMERCIAL: 'Non-EU commercial',
  DOMESTIC: 'Domestic',
  DISCARD: 'Discard',
};

const LABELS: Record<string, string> = { LABELLED: 'Labelled', UNLABELLED: 'Unlabelled' };

export interface PackingListRow {
  position: string;
  pallet: string;
  packed: string;
  grade: string;
  /** "Punnet" / "Pouch", else the package type as written. */
  pack: string;
  /** Packs in a box, e.g. "10x500". */
  inventory: string;
  variety: string;
  lot: string;
  grower: string;
  ggn: string;
  mhCode: string;
  size: string;
  cartons: number;
  /** Kg of one box: grapes only, and with packing. Null when not written. */
  netKg: number | null;
  grossKg: number | null;
  netTotal: number | null;
  grossTotal: number | null;
  label: string;
  /** When the lot left the farm (ISO), or ''. */
  harvested: string;
  /** "Mini pallet: GPS logger" on the marked pallet's first row. */
  note: string;
}

export interface PackingList {
  container: ContainerRow;
  rows: PackingListRow[];
  palletCount: number;
  totals: ReturnType<typeof cargoTotals>;
  summary: ReturnType<typeof packSummary>;
  /** Still blank on the list, and box weights that look like a typing slip. */
  missing: ReturnType<typeof missingForList>;
  uneven: string[];
}

const pad2 = (n: number | null) => (n === null ? '' : String(n).padStart(2, '0'));
const times = (n: number, kg: number | null) => (kg === null ? null : Math.round(n * kg * 100) / 100);

export async function buildPackingList(dispatchId: string): Promise<PackingList | null> {
  const container = await getContainer(dispatchId);
  if (!container) return null;
  const [pallets, lines] = await Promise.all([getContainerPallets(dispatchId), getContainerLines(dispatchId)]);
  const byPallet = new Map<string, PalletLineRow[]>();
  for (const l of lines) byPallet.set(l.pallet_id, [...(byPallet.get(l.pallet_id) ?? []), l]);
  const row = (p: PalletRow, l: PalletLineRow | null, i: number): PackingListRow => {
    const kind = packKind(p.package_type);
    const cartons = l?.boxes ?? 0;
    const netKg = l ? l.box_kg ?? boxKgFromText(p.package_type) : null;
    const grossKg = p.box_gross_kg ?? null;
    return {
      position: pad2(p.pallet_position),
      pallet: p.pallet_number ?? '',
      packed: formatTimestamp(p.packed_timestamp),
      grade: p.grade_category ? GRADE_LABELS[p.grade_category] ?? p.grade_category : '',
      pack: kind === 'PUNNET' ? 'Punnet' : kind === 'POUCH' ? 'Pouch' : p.package_type ?? '',
      inventory: inventoryText(kind, netKg),
      variety: l?.farmer_grape_variety ?? '',
      lot: l ? lotCode(l) : '',
      grower: l?.farmer_full_name ?? '',
      ggn: l?.lot_ggn_code || l?.farmer_ggn_number || '',
      mhCode: l?.lot_mh_code || l?.farmer_mh_code || '',
      size: l?.size_code ?? '',
      cartons,
      netKg,
      grossKg,
      netTotal: times(cartons, netKg),
      grossTotal: times(cartons, grossKg),
      label: LABELS[p.label_state ?? ''] ?? '',
      harvested: l?.harvest_departure ?? '',
      note: p.is_mini_pallet && i === 0 ? miniText(p.device_note) : '',
    };
  };
  const rows = pallets.flatMap((p) => {
    const pl = byPallet.get(p.pallet_id) ?? [];
    return pl.length ? pl.map((l, i) => row(p, l, i)) : [row(p, null, 0)];
  });
  return {
    container,
    rows,
    palletCount: pallets.length,
    totals: cargoTotals(rows),
    summary: packSummary(rows),
    missing: missingForList(container, rows),
    uneven: unevenGross(rows),
  };
}

// For European buyers: 15,755 and 1,234,567, not lakhs.
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const kg = (n: number) => `${num(n)} kg`;

/** The same for every pallet, so said once above the table on paper. */
const cargoFields = (c: ContainerRow): Array<[string, string]> => [
  ['Commodity', 'Grapes'],
  ['Mark', 'VINETRACE'],
  ['Country of origin', 'India'],
  ['Target market', targetMarket(c.destination_market)],
];

const present = (list: Array<[string, string | number | null | undefined]>): Array<[string, string]> =>
  list.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '').map(([k, v]) => [k, String(v)]);

const day = (d: string | null | undefined) => (d ? formatStoredDate(d) : null);

/** Shipment details above the table, in three blocks. Empty ones are left out. */
function headerBlocks(pl: PackingList): Array<Array<[string, string]>> {
  const c = pl.container;
  // A total with boxes of unknown weight in it would be wrong: say so.
  const total = (sum: number, unknown: number) =>
    unknown === 0 ? kg(sum) : sum > 0 ? `${kg(sum)} (${unknown} cartons without a weight not counted)` : null;
  const labels = [...new Set(pl.rows.filter((r) => r.cartons > 0).map((r) => r.label))];
  return [
    present([
      ['From', 'VineTrace, India'],
      ['To', c.consignee],
      ['Destination', c.destination_market],
      ['Loading date', day(c.loading_date)],
      ['Order no.', c.loading_number],
      ['Invoice no.', c.invoice_number],
      ['Our reference', c.sender_ref],
      ['Booking reference', c.booking_ref],
    ]),
    present([
      ['Vessel / voyage', c.vessel_voyage],
      ['Shipping line', c.shipping_line],
      ['Port of loading', c.pol],
      ['Port of discharge', c.pod],
      ['Load week', isoWeek(c.loading_date)],
      ['ETD', day(c.etd)],
      ['ETA', day(c.eta)],
      ['Bill of lading', c.bill_of_lading],
    ]),
    present([
      ['Container', c.container_number],
      ['Container type', c.container_type],
      ['Seal no.', c.rfid_seal_number],
      ['Temp. recorder', [c.logger_1_id, c.logger_2_id].filter(Boolean).join(', ')],
      ['Set temperature (°C)', c.reefer_set_temp_celsius],
      ['PHC', c.phytosanitary_cert_number],
      ['Boxes', labels.length === 1 && labels[0] ? labels[0] : labels.length > 1 ? 'Labelled and unlabelled, see list' : null],
      ['Cargo net weight', total(pl.totals.netKg, pl.totals.noNet)],
      ['Cargo gross weight', total(pl.totals.grossKg, pl.totals.noGross)],
    ]),
  ];
}

const fileBase = (c: ContainerRow) => `Packing list ${c.booking_ref || ''} ${c.container_number}`.replace(/[^\w .-]/g, '').replace(/ +/g, ' ');

// ---- PDF (HTML) -----------------------------------------------------------

const esc = (s: string | number | null) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface PaperCol {
  head: string;
  cell: (r: PackingListRow) => string | number | null;
  num?: boolean;
  /** Said once per pallet; its other rows leave it blank. */
  pallet?: boolean;
}
const PAPER: PaperCol[] = [
  { head: 'Pos.', cell: (r) => r.position, pallet: true },
  { head: 'Pallet', cell: (r) => r.pallet, pallet: true },
  { head: 'GGN', cell: (r) => r.ggn },
  { head: 'Lot', cell: (r) => r.lot },
  { head: 'Variety', cell: (r) => r.variety },
  { head: 'Grade', cell: (r) => r.grade, pallet: true },
  { head: 'Pack', cell: (r) => r.pack, pallet: true },
  { head: 'Inventory', cell: (r) => r.inventory },
  { head: 'Size', cell: (r) => r.size },
  { head: 'Label', cell: (r) => r.label, pallet: true },
  { head: 'Harvested', cell: (r) => (r.harvested ? formatTimestampDate(r.harvested) : '') },
  { head: 'Cartons', cell: (r) => r.cartons, num: true },
  { head: 'Net / box', cell: (r) => r.netKg, num: true },
  { head: 'Gross / box', cell: (r) => r.grossKg, num: true },
  { head: 'Net kg', cell: (r) => r.netTotal, num: true },
  { head: 'Gross kg', cell: (r) => r.grossTotal, num: true },
];

export function packingListHtml(pl: PackingList): string {
  const blocks = headerBlocks(pl)
    .map((b) => `<table class="meta">${b.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`)
    .join('');
  const cls = (c: PaperCol) => (c.num ? ' class="num"' : '');
  const body = pl.rows
    .map((r, i) => {
      const same = i > 0 && pl.rows[i - 1].position === r.position && pl.rows[i - 1].pallet === r.pallet;
      return `<tr${same ? '' : ' class="first"'}>${PAPER.map((c) => `<td${cls(c)}>${same && c.pallet ? '' : esc(c.cell(r))}</td>`).join('')}</tr>`;
    })
    .join('');
  const notes = pl.rows.filter((r) => r.note).map((r) => `Position ${r.position}: ${r.note}`);
  const sum = pl.summary
    .map((s) => `<tr>${[s.pack, s.size, s.label].map((v) => `<td>${esc(v)}</td>`).join('')}${[s.pallets, num(s.cartons), s.netKg ? num(s.netKg) : ''].map((v) => `<td class="num">${esc(v)}</td>`).join('')}</tr>`)
    .join('');
  const t = pl.totals;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(fileBase(pl.container))}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: Helvetica, Arial, sans-serif; color: #222; font-size: 8.5pt; margin: 0; }
  h1 { font-size: 15pt; margin: 0 0 3mm; }
  h2 { font-size: 10pt; margin: 5mm 0 1.5mm; }
  .blocks { display: flex; gap: 8mm; margin-bottom: 3mm; }
  .meta { border-collapse: collapse; flex: 1; align-self: flex-start; }
  .meta th { text-align: left; font-weight: 600; padding: 0.6mm 3mm 0.6mm 0; color: #555; white-space: nowrap; vertical-align: top; }
  .meta td { padding: 0.6mm 0; white-space: pre-line; }
  .cargo { margin: 0 0 3mm; color: #555; }
  .list { border-collapse: collapse; }
  .full { width: 100%; }
  .list th, .list td { border: 0.3mm solid #999; padding: 0.9mm 1.3mm; text-align: left; vertical-align: top; }
  .list th { background: #eee; font-weight: 600; }
  .list .num { text-align: right; white-space: nowrap; }
  .list thead { display: table-header-group; }
  .list tr { break-inside: avoid; }
  .list tbody tr:not(.first) td { border-top-color: #ddd; }
  .list tr.total td { font-weight: 600; }
  .summary { break-inside: avoid; }
  .foot { margin-top: 4mm; color: #555; font-size: 7.5pt; }
</style></head><body>
<h1>Packing list</h1>
<div class="blocks">${blocks}</div>
<p class="cargo">${esc(cargoFields(pl.container).map(([k, v]) => `${k}: ${v}`).join(', '))}</p>
<table class="list full">
<thead><tr>${PAPER.map((c) => `<th${cls(c)}>${esc(c.head)}</th>`).join('')}</tr></thead>
<tbody>${body}
<tr class="first total"><td colspan="11">Total, ${esc(pl.palletCount)} pallets</td><td class="num">${num(t.cartons)}</td><td></td><td></td><td class="num">${t.netKg ? num(t.netKg) : ''}</td><td class="num">${t.grossKg ? num(t.grossKg) : ''}</td></tr></tbody>
</table>
<div class="summary"><h2>By pack and size</h2>
<table class="list"><thead><tr><th>Pack</th><th>Size</th><th>Label</th><th class="num">Pallets</th><th class="num">Cartons</th><th class="num">Net kg</th></tr></thead><tbody>${sum.replace(/<tr>/g, '<tr class="first">')}</tbody></table></div>
<div class="foot">${notes.length ? `${esc(notes.join('. '))}.<br>` : ''}VineTrace. Printed ${esc(formatTimestamp(new Date().toISOString()))}.</div>
</body></html>`;
}

// ---- Export ---------------------------------------------------------------

export function downloadOnWeb(content: string, name: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The packing list as an Excel file: the list as the importer knows it, and who grew what. */
export function packingListWorkbook(pl: PackingList): Uint8Array {
  const c = pl.container;
  const list = sheet('Packing list');
  put(list, 0, 0, { v: 'Packing list', s: 'title' });
  const blocks = headerBlocks(pl);
  // Each block: its words in one column, the values two columns on. A long
  // address goes over several rows, so the next block doesn't cover it.
  let bottom = 2;
  [0, 7, 14].forEach((x, b) => {
    let y = 2;
    for (const [k, v] of blocks[b]) {
      put(list, x, y, { v: k, s: 'subtitle' });
      for (const line of wrapAtCommas(v, 60)) {
        put(list, x + 2, y, { v: line, s: 'plain' });
        y += 1;
      }
    }
    bottom = Math.max(bottom, y);
  });
  type Col = Column<PackingListRow>;
  const text = (header: string, width: number, value: Col['value'], style: Col['style'] = 'text'): Col => ({ header, width, value, style });
  const figure = (header: string, value: Col['value'], sum = false, style: Col['style'] = 'decimal'): Col => ({ header, width: 11, value, style, sum });
  const end = table(list, {
    startRow: bottom + 1,
    title: `${pl.palletCount} pallets, ${pl.totals.cartons} cartons`,
    columns: [
      text('Pos.', 7, (r) => r.position, 'code'),
      text('Pallet', 10, (r) => r.pallet, 'code'),
      text('GGN', 16, (r) => r.ggn, 'code'),
      text('Commodity', 11, () => 'Grapes'),
      text('PHC', 21, () => c.phytosanitary_cert_number, 'code'),
      text('Variety', 19, (r) => r.variety),
      text('Mark', 8, () => 'VINETRACE'),
      text('Grade', 12, (r) => r.grade),
      text('Pack', 11, (r) => r.pack),
      text('Inventory', 11, (r) => r.inventory),
      text('Size', 7, (r) => r.size),
      text('Label', 11, (r) => r.label),
      figure('Cartons', (r) => r.cartons, true, 'number'),
      figure('Net kg per box', (r) => r.netKg),
      figure('Gross kg per box', (r) => r.grossKg),
      figure('Net kg', (r) => r.netTotal, true),
      figure('Gross kg', (r) => r.grossTotal, true),
      text('Target market', 10, () => targetMarket(c.destination_market)),
      text('Country', 9, () => 'India'),
      text('Harvest date', 13, (r) => (r.harvested ? new Date(r.harvested) : null), 'date'),
      text('Temp. recorder', 16, () => c.logger_1_id, 'code'),
    ],
    rows: pl.rows,
  });
  table(list, {
    startRow: end + 1,
    title: 'By pack and size',
    columns: [
      { header: 'Pack', width: 7, value: (s) => s.pack },
      { header: 'Size', width: 8, value: (s) => s.size },
      { header: 'Label', width: 16, value: (s) => s.label },
      { header: 'Pallets', width: 11, value: (s) => s.pallets, style: 'number' },
      { header: 'Cartons', width: 11, value: (s) => s.cartons, style: 'number', sum: true },
      { header: 'Net kg', width: 11, value: (s) => s.netKg || null, style: 'decimal', sum: true },
    ],
    rows: pl.summary,
  });
  list.filter = undefined;
  const who = sheet('Traceability');
  table(who, {
    title: `Who grew what, ${c.container_number}`,
    subtitle: `VineTrace, Made ${formatTimestamp(new Date().toISOString())}`,
    columns: [
      text('Pos.', 7, (r) => r.position, 'code'),
      text('Pallet', 8, (r) => r.pallet, 'code'),
      text('Packed', 18, (r) => r.packed),
      text('Lot', 12, (r) => r.lot, 'code'),
      text('Grower', 24, (r) => r.grower),
      text('GGN', 16, (r) => r.ggn, 'code'),
      text('MH code', 20, (r) => r.mhCode, 'code'),
      figure('Cartons', (r) => r.cartons, true, 'number'),
      text('Note', 26, (r) => r.note),
    ],
    rows: pl.rows,
  });
  return workbook([list, who]);
}

/** Save or share the spreadsheet. Web downloads it; phones open the share sheet. */
export async function exportPackingListXlsx(pl: PackingList): Promise<void> {
  await shareFile(`${fileBase(pl.container)}.xlsx`, packingListWorkbook(pl), XLSX_MIME, XLSX_UTI);
}

/** A CSV sheet: web downloads it, phones share it (save, WhatsApp, mail). */
export async function shareCsv(name: string, csv: string): Promise<void> {
  if (Platform.OS === 'web') {
    downloadOnWeb(csv, name, 'text/csv;charset=utf-8');
    return;
  }
  const uri = `${FileSystem.cacheDirectory}${encodeURIComponent(name)}`;
  await FileSystem.writeAsStringAsync(uri, csv);
  await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: name, UTI: 'public.comma-separated-values-text' });
}

/** Make the PDF. Web opens the print dialog (choose "Save as PDF"); phones share the file. */
export async function exportPackingListPdf(pl: PackingList): Promise<void> {
  await sharePdf(packingListHtml(pl), fileBase(pl.container));
}

/** Print an A4 landscape page: the browser's print view on web, a shared PDF file on phones. */
export async function sharePdf(html: string, name: string, upright = false): Promise<void> {
  if (Platform.OS === 'web') {
    // A hidden frame, so nothing is blocked as a pop-up.
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow?.document;
    if (!doc) throw new Error('Could not open the print view.');
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 250);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: upright ? 595 : 842, height: upright ? 842 : 595 });
  const named = `${FileSystem.cacheDirectory}${encodeURIComponent(`${name}.pdf`)}`;
  await FileSystem.deleteAsync(named, { idempotent: true });
  await FileSystem.moveAsync({ from: uri, to: named });
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', dialogTitle: name, UTI: 'com.adobe.pdf' });
}
