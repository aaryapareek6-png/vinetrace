// Claim evidence pack for one container: the shipper's proof that the fruit
// left in good condition and how it was kept: consignment, transport,
// harvest and packing dates, product age at loading, each pallet's cold
// chain, and each lot's origin and checks. A PDF for sending, and the same
// data as an Excel file the owner can change. In English (goes to buyers,
// surveyors, insurers). Pure: `node --test` runs it.

import { formatStoredDate, formatTimestamp } from './format.ts';
import { put, sheet, table, workbook } from './xlsx.ts';
import type { ColdChainLogRecord, ContainerRow, PalletRow } from './types';

export interface ClaimLot {
  inward_lot_id: string;
  lot: string | null;
  received_timestamp: string | null;
  gate_pulp: number | null;
  sample_brix: number | null;
  net_weight_kg: number | null;
  harvest_time: string | null;
  farmer: string | null;
  mh_code: string | null;
  ggn: string | null;
  variety: string | null;
  lab_sample_id: string | null;
  pcra_status: string | null;
  sampling_status: string | null;
  boxes: number;
  qc_berries_kg: number | null;
  qc_bunch_kg: number | null;
  rejection_level: string | null;
}

export interface ClaimData {
  container: ContainerRow;
  pallets: PalletRow[];
  /** Lot codes on each pallet, by pallet id. */
  palletLots: Record<string, string[]>;
  lots: ClaimLot[];
  coldChain: ColdChainLogRecord[];
  buyers: string[];
  packs: string[];
  /** The owner's own remarks for this claim (may be empty). */
  note: string;
  made: string;
}

const DAY = 86400000;
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};
const storedDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Days from harvest (else receipt) to loading: oldest and newest lot. Null when unknown. */
export function productAge(lots: ClaimLot[], loadingDate: string | null): { min: number; max: number } | null {
  if (!loadingDate) return null;
  const load = storedDay(loadingDate);
  const ages = lots
    .map((l) => l.harvest_time || l.received_timestamp)
    .filter((t): t is string => !!t && !isNaN(new Date(t).getTime()))
    .map((t) => Math.round((load - dayOf(t)) / DAY));
  if (!ages.length) return null;
  return { min: Math.min(...ages), max: Math.max(...ages) };
}

/** Earliest and latest of some timestamps, as "12 Jan 2026 to 15 Jan 2026". */
export function dateSpan(stamps: Array<string | null | undefined>): string {
  const ok = stamps.filter((t): t is string => !!t && !isNaN(new Date(t).getTime())).sort();
  if (!ok.length) return '';
  const a = formatStoredDate(ok[0].slice(0, 10));
  const b = formatStoredDate(ok[ok.length - 1].slice(0, 10));
  return a === b ? a : `${a} to ${b}`;
}

const nice = (v: string | null | undefined) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : '');
const num = (v: number | null | undefined, unit = '') => (v === null || v === undefined ? '' : `${v}${unit}`);

/** The facts at the top of the pack, skipping empty ones. */
export function claimFacts(d: ClaimData): Array<[string, string, Array<[string, string]>]> {
  const c = d.container;
  const varieties = [...new Set(d.lots.map((l) => l.variety).filter(Boolean))].join(', ');
  const age = productAge(d.lots, c.loading_date);
  const pcEnd = d.coldChain.filter((x) => x.stage === 'PRE_COOLING' && x.exit_temp_celsius !== null).map((x) => x.exit_temp_celsius!);
  const keep = (rows: Array<[string, string]>) => rows.filter(([, v]) => v !== '');
  return [
    ['Consignment', '', keep([
      ['Cartons', String(c.box_count)],
      ['Pallets', String(c.pallet_count)],
      ['Variety', varieties],
      ['Packing', d.packs.join('; ')],
      ['Packed for', d.buyers.join('; ')],
      ['Destination', c.destination_market ?? ''],
      ['Invoice no.', c.invoice_number ?? ''],
    ])],
    ['Transport', '', keep([
      ['Container no.', c.container_number],
      ['Bill of lading', c.bill_of_lading ?? ''],
      ['Vessel / voyage', c.vessel_voyage ?? ''],
      ['Seal', c.rfid_seal_number ?? ''],
      ['Reefer set temperature', num(c.reefer_set_temp_celsius, ' °C')],
      ['Fresh air vent', num(c.fresh_air_vent_cmh, ' CMH')],
      ['Temperature loggers', [c.logger_1_id, c.logger_2_id].filter(Boolean).join(', ')],
      ['Phytosanitary certificate', c.phytosanitary_cert_number ?? ''],
      ['Loading date', c.loading_date ? formatStoredDate(c.loading_date) : ''],
      ['Loading approved', c.approved_at ? `${formatTimestamp(c.approved_at)}${c.approved_by ? `, by ${c.approved_by}` : ''}` : ''],
    ])],
    ['Harvest, packing and cooling', '', keep([
      ['Harvested', dateSpan(d.lots.map((l) => l.harvest_time))],
      ['Received at packhouse', dateSpan(d.lots.map((l) => l.received_timestamp))],
      ['Packed', dateSpan(d.pallets.map((p) => p.packed_timestamp))],
      ['Product age at loading', age ? (age.min === age.max ? `${age.min} days` : `${age.min} to ${age.max} days`) : ''],
      ['Pre-cooling end temperature', pcEnd.length ? (Math.min(...pcEnd) === Math.max(...pcEnd) ? `${pcEnd[0]} °C` : `${Math.min(...pcEnd)} to ${Math.max(...pcEnd)} °C`) : ''],
    ])],
  ];
}

function palletRows(d: ClaimData) {
  return d.pallets.map((p) => {
    const cc = d.coldChain.filter((x) => x.pallet_id === p.pallet_id);
    const pc = cc.filter((x) => x.stage === 'PRE_COOLING').at(-1);
    const cs = cc.filter((x) => x.stage === 'COLD_STORAGE').at(-1);
    return {
      position: p.pallet_position,
      pallet: p.pallet_number ?? '',
      packed: p.packed_timestamp,
      boxes: p.line_boxes,
      lots: (d.palletLots[p.pallet_id] ?? []).join(', '),
      packPulp: p.pulp_temp_celsius ?? null,
      pcIn: pc?.entry_time ?? null,
      pcOut: pc?.exit_time ?? null,
      pcEnd: pc?.exit_temp_celsius ?? null,
      pcMoisture: nice(pc?.moisture_level),
      csIn: cs?.entry_time ?? null,
      csTemp: cs?.temp_celsius ?? null,
      note: p.is_mini_pallet ? `Mini pallet${p.device_note ? `: ${p.device_note}` : ''}` : '',
    };
  });
}

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ts = (v: string | null) => (v ? formatTimestamp(v) : '');

export function claimHtml(d: ClaimData): string {
  const facts = claimFacts(d)
    .map(([title, , rows]) => (rows.length ? `<div><h2>${esc(title)}</h2><table class="meta">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table></div>` : ''))
    .join('');
  const pallets = palletRows(d)
    .map((r) => `<tr><td class="num">${esc(r.position)}</td><td>${esc(r.pallet)}</td><td class="nw">${esc(ts(r.packed))}</td><td class="num">${esc(r.boxes)}</td><td>${esc(r.lots)}</td><td class="num">${esc(num(r.packPulp))}</td><td class="nw">${esc(ts(r.pcIn))}</td><td class="nw">${esc(ts(r.pcOut))}</td><td class="num">${esc(num(r.pcEnd))}</td><td>${esc(r.pcMoisture)}</td><td class="nw">${esc(ts(r.csIn))}</td><td class="num">${esc(num(r.csTemp))}</td><td>${esc(r.note)}</td></tr>`)
    .join('');
  const lots = d.lots
    .map((l) => `<tr><td>${esc(l.lot)}</td><td>${esc(l.farmer)}</td><td>${esc(l.mh_code)}</td><td>${esc(l.ggn)}</td><td class="nw">${esc(ts(l.harvest_time))}</td><td class="nw">${esc(ts(l.received_timestamp))}</td><td class="num">${esc(num(l.gate_pulp))}</td><td class="num">${esc(num(l.sample_brix))}</td><td>${esc(l.lab_sample_id)}</td><td>${esc(nice(l.pcra_status))}</td><td>${esc(nice(l.rejection_level))}</td><td class="num">${esc(num(l.boxes))}</td></tr>`)
    .join('');
  const note = d.note.trim()
    ? `<p class="note">${esc(d.note.trim()).replace(/\n/g, '<br>')}</p>`
    : '<div class="lines"></div>';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Claim pack ${esc(d.container.container_number)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: Helvetica, Arial, sans-serif; color: #222; font-size: 9.5pt; margin: 0; }
  h1 { font-size: 16pt; margin: 0 0 1mm; color: #33521C; }
  .sub { color: #666; margin-bottom: 4mm; }
  h2 { font-size: 11pt; margin: 5mm 0 2mm; color: #33521C; border-bottom: 0.4mm solid #33521C; padding-bottom: 1mm; }
  .cols { display: flex; gap: 8mm; } .cols > div { flex: 1; }
  .meta { border-collapse: collapse; } .meta th { text-align: left; font-weight: 600; padding: 0.8mm 5mm 0.8mm 0; color: #555; white-space: nowrap; vertical-align: top; } .meta td { padding: 0.8mm 0; }
  .list { border-collapse: collapse; width: 100%; page-break-inside: auto; } .list tr { page-break-inside: avoid; }
  .list th, .list td { border: 0.3mm solid #bbb; padding: 1mm 1.4mm; text-align: left; vertical-align: top; }
  .list th { background: #33521C; color: #fff; font-weight: 600; } .list .num { text-align: right; } .list .nw { white-space: nowrap; }
  .note { border: 0.3mm solid #bbb; padding: 3mm; } .lines { height: 30mm; border: 0.3mm solid #bbb; }
  .foot { margin-top: 4mm; color: #666; font-size: 8pt; }
</style></head><body>
<h1>Shipper's evidence: container ${esc(d.container.container_number)}</h1>
<div class="sub">VineTrace, India, ${esc(d.made)}</div>
<div class="cols">${facts}</div>
<h2>Pallets: packing and cold chain</h2>
<table class="list"><thead><tr><th>Pos.</th><th>Pallet</th><th>Packed</th><th>Boxes</th><th>Lots</th><th>Pulp at packing °C</th><th>Pre-cool in</th><th>Pre-cool out</th><th>End temp °C</th><th>Moisture</th><th>Cold store in</th><th>Cold store °C</th><th>Note</th></tr></thead><tbody>${pallets}</tbody></table>
<h2>Lots: origin and checks</h2>
<table class="list"><thead><tr><th>Lot</th><th>Farmer</th><th>MH code</th><th>GGN</th><th>Harvested</th><th>Received</th><th>Pulp at gate °C</th><th>Brix</th><th>Lab report</th><th>Residue result</th><th>Rejection level</th><th>Boxes</th></tr></thead><tbody>${lots}</tbody></table>
<h2>Remarks</h2>${note}
<div class="foot">From the records kept at the packhouse at the time of each step.</div>
</body></html>`;
}

/** The same evidence as an Excel file, every cell editable. */
export function claimWorkbook(d: ClaimData): Uint8Array {
  const sum = sheet('Summary');
  sum.landscape = false;
  sum.widths = [30, 50];
  put(sum, 0, 0, { v: `Shipper's evidence: container ${d.container.container_number}`, s: 'title' });
  put(sum, 0, 1, { v: `VineTrace, India, ${d.made}`, s: 'subtitle' });
  let r = 3;
  for (const [title, , rows] of claimFacts(d)) {
    if (!rows.length) continue;
    put(sum, 0, r, { v: title, s: 'header' });
    put(sum, 1, r, { v: null, s: 'header' });
    r += 1;
    for (const [k, v] of rows) {
      put(sum, 0, r, { v: k, s: 'label' });
      put(sum, 1, r, { v, s: 'text' });
      r += 1;
    }
    r += 1;
  }
  put(sum, 0, r, { v: 'Remarks', s: 'header' });
  put(sum, 1, r, { v: null, s: 'header' });
  put(sum, 0, r + 1, { v: d.note.trim() || null, s: 'inputText' });
  put(sum, 1, r + 1, { v: null, s: 'inputText' });
  sum.merges.push(`A${r + 2}:B${r + 6}`);

  const pal = sheet('Pallets');
  table(pal, {
    title: 'Pallets: packing and cold chain',
    subtitle: `Container ${d.container.container_number}`,
    columns: [
      { header: 'Position', width: 9, value: (x) => x.position },
      { header: 'Pallet', width: 10, value: (x) => x.pallet, style: 'code' },
      { header: 'Packed', width: 17, value: (x) => x.packed, style: 'datetime' },
      { header: 'Boxes', width: 8, value: (x) => x.boxes, sum: true },
      { header: 'Lots', width: 20, value: (x) => x.lots },
      { header: 'Pulp at packing (°C)', width: 11, value: (x) => x.packPulp, style: 'decimal' },
      { header: 'Pre-cool in', width: 17, value: (x) => x.pcIn, style: 'datetime' },
      { header: 'Pre-cool out', width: 17, value: (x) => x.pcOut, style: 'datetime' },
      { header: 'End temp (°C)', width: 10, value: (x) => x.pcEnd, style: 'decimal' },
      { header: 'Moisture', width: 11, value: (x) => x.pcMoisture },
      { header: 'Cold store in', width: 17, value: (x) => x.csIn, style: 'datetime' },
      { header: 'Cold store (°C)', width: 10, value: (x) => x.csTemp, style: 'decimal' },
      { header: 'Note', width: 22, value: (x) => x.note },
    ],
    rows: palletRows(d),
  });

  const lot = sheet('Lots');
  table(lot, {
    title: 'Lots: origin and checks',
    subtitle: `Container ${d.container.container_number}`,
    columns: [
      { header: 'Lot', width: 11, value: (l: ClaimLot) => l.lot, style: 'code' },
      { header: 'Farmer', width: 22, value: (l) => l.farmer },
      { header: 'MH code', width: 18, value: (l) => l.mh_code, style: 'code' },
      { header: 'GGN', width: 16, value: (l) => l.ggn, style: 'code' },
      { header: 'Variety', width: 16, value: (l) => l.variety },
      { header: 'Harvested', width: 17, value: (l) => l.harvest_time, style: 'datetime' },
      { header: 'Received', width: 17, value: (l) => l.received_timestamp, style: 'datetime' },
      { header: 'Pulp at gate (°C)', width: 10, value: (l) => l.gate_pulp, style: 'decimal' },
      { header: 'Brix', width: 7, value: (l) => l.sample_brix, style: 'decimal' },
      { header: 'Lab report', width: 18, value: (l) => l.lab_sample_id, style: 'code' },
      { header: 'Residue result', width: 14, value: (l) => nice(l.pcra_status) },
      { header: 'Rejection level', width: 12, value: (l) => nice(l.rejection_level) },
      { header: 'QC berries rejected (kg)', width: 12, value: (l) => l.qc_berries_kg, style: 'decimal' },
      { header: 'QC bunches rejected (kg)', width: 12, value: (l) => l.qc_bunch_kg, style: 'decimal' },
      { header: 'Boxes', width: 8, value: (l) => l.boxes, sum: true },
    ],
    rows: d.lots,
  });
  return workbook([sum, pal, lot]);
}
