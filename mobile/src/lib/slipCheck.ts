// "Check farmers and slips" (22 Dec 2026): every weight slip beside its
// farmer, GGN, MH code and rate, with anything that does not add up named.
// Only points things out; nothing is blocked or changed.
// One GGN on several farmers is normal here (owner), so it is not flagged.
// Pure: `node --test` runs it.

import { seasonOf } from './season.ts';
import { netWeightKg, sumRounds } from './weighing.ts';
import { col, put, sheet, table, workbook, type Cell, type Column, type Style } from './xlsx.ts';

/** One time on the scale. */
export interface SlipRound {
  crates: number;
  kg: number;
}

/** One weight slip as read from the phone's database. */
export interface SlipDbRow {
  inward_lot_id: string;
  received_timestamp: string;
  slip_number: string | null;
  lot: string | null;
  vehicle_number: string | null;
  crate_count: number;
  gross_weight_kg: number;
  tare_weight_kg: number;
  deduction_pct: number | null;
  net_weight_kg: number;
  slip_ggn: string | null;
  slip_mh: string | null;
  crates_harvested: number | null;
  sampling_purchase_id: string | null;
  rate_per_kg: number | null;
  farmer_id: string | null;
  /** The plot it came from (one survey is one plot). */
  survey_id?: string | null;
  plot_name?: string | null;
  /** In order. Empty on slips saved before rounds were kept. */
  rounds: SlipRound[];
}

export interface FarmerIn {
  farmer_id: string;
  full_name: string;
  village: string | null;
  phone_number: string | null;
  mh_code: string | null;
  ggn_number: string | null;
}

export type Problem =
  | 'noFarmer' | 'noSlip' | 'sameSlip' | 'noGgn' | 'ggnLength' | 'ggnDiffers' | 'noMh' | 'mhDiffers' | 'roundsDiffer' | 'netWrong' | 'cratesDiffer' | 'noRate';

export interface SlipRow extends SlipDbRow {
  farmer: FarmerIn | null;
  /** The rounds added up (or the slip's totals when it has no rounds). */
  addedCrates: number;
  addedKg: number;
  /** What the net weight comes to from those. */
  worked: number;
  /** Net x rate, or null without a rate. */
  amount: number | null;
  problems: Problem[];
}

const clean = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/\s+/g, '');
const r2 = (n: number) => Math.round(n * 100) / 100;

/** "457" and "0457" are one slip; slip books start again each season. */
function slipKey(r: SlipDbRow): string | null {
  const s = clean(r.slip_number);
  if (!s) return null;
  return `${seasonOf(r.received_timestamp)}|${/^\d+$/.test(s) ? parseInt(s, 10) : s}`;
}

export function checkSlips(rows: SlipDbRow[], farmers: FarmerIn[], withRate: boolean): SlipRow[] {
  const byId = new Map(farmers.map((f) => [f.farmer_id, f]));
  const uses = new Map<string, number>();
  for (const r of rows) {
    const k = slipKey(r);
    if (k) uses.set(k, (uses.get(k) ?? 0) + 1);
  }
  return rows.map((r) => {
    const farmer = (r.farmer_id && byId.get(r.farmer_id)) || null;
    const added = r.rounds.length ? sumRounds(r.rounds.map((x) => ({ crates: x.crates, grossKg: x.kg }))) : { crates: r.crate_count, grossKg: r.gross_weight_kg };
    const worked = netWeightKg(added.grossKg, added.crates, r.tare_weight_kg, r.deduction_pct);
    const key = slipKey(r);
    const [ggn, fGgn, mh, fMh] = [clean(r.slip_ggn), clean(farmer?.ggn_number), clean(r.slip_mh), clean(farmer?.mh_code)];
    const p: Problem[] = [];
    if (!farmer) p.push('noFarmer');
    if (!key) p.push('noSlip');
    else if (uses.get(key)! > 1) p.push('sameSlip');
    if (!ggn && !fGgn) p.push('noGgn');
    else if (ggn && fGgn && ggn !== fGgn) p.push('ggnDiffers');
    else if (!/^\d{13}$/.test(ggn || fGgn)) p.push('ggnLength');
    if (!mh && !fMh) p.push('noMh');
    else if (mh && fMh && mh !== fMh) p.push('mhDiffers');
    if (added.crates !== r.crate_count || Math.abs(added.grossKg - r.gross_weight_kg) > 0.01) p.push('roundsDiffer');
    // Half a kilo of room: older slips were rounded differently.
    if (Math.abs(worked - r.net_weight_kg) > 0.5) p.push('netWrong');
    if (r.crates_harvested !== null && r.crates_harvested > 0 && r.crates_harvested !== r.crate_count) p.push('cratesDiffer');
    if (withRate && !(r.rate_per_kg! > 0)) p.push('noRate');
    return { ...r, farmer, addedCrates: added.crates, addedKg: added.grossKg, worked, amount: r.rate_per_kg! > 0 ? r2(r.net_weight_kg * r.rate_per_kg!) : null, problems: p };
  });
}

export interface FarmerRow {
  farmer: FarmerIn;
  slips: number;
  crates: number;
  netKg: number;
  /** The same two from the rounds, as the Excel file works them out. */
  workedKg: number;
  workedAmount: number;
  /** Different rates paid, lowest first. */
  rates: number[];
  amount: number;
  /** Kg with no rate, so not in the amount. */
  noRateKg: number;
  problems: Problem[];
  slipProblems: number;
}

export function byFarmer(slips: SlipRow[], farmers: FarmerIn[]): FarmerRow[] {
  return farmers
    .map((f) => {
      const mine = slips.filter((s) => s.farmer_id === f.farmer_id);
      const ggn = clean(f.ggn_number);
      const problems: Problem[] = [];
      if (!ggn) problems.push('noGgn');
      else if (!/^\d{13}$/.test(ggn)) problems.push('ggnLength');
      if (!clean(f.mh_code)) problems.push('noMh');
      return {
        farmer: f,
        slips: mine.length,
        crates: mine.reduce((n, s) => n + s.crate_count, 0),
        netKg: r2(mine.reduce((n, s) => n + s.net_weight_kg, 0)),
        workedKg: r2(mine.reduce((n, s) => n + s.worked, 0)),
        workedAmount: r2(mine.reduce((n, s) => n + (s.rate_per_kg! > 0 ? r2(s.worked * s.rate_per_kg!) : 0), 0)),
        rates: [...new Set(mine.flatMap((s) => (s.rate_per_kg! > 0 ? [s.rate_per_kg!] : [])))].sort((a, b) => a - b),
        amount: r2(mine.reduce((n, s) => n + (s.amount ?? 0), 0)),
        noRateKg: r2(mine.reduce((n, s) => n + (s.amount === null ? s.net_weight_kg : 0), 0)),
        problems,
        slipProblems: mine.filter((s) => s.problems.length > 0).length,
      };
    })
    .sort((a, b) => a.farmer.full_name.localeCompare(b.farmer.full_name));
}

/** Matches a farmer, slip, lot, vehicle, GGN, MH code, village or phone number. */
export function matches(q: string, ...parts: Array<string | null | undefined>): boolean {
  const s = clean(q);
  return !s || parts.some((p) => clean(p).includes(s));
}

/** English, like the other Excel files. */
export const PROBLEM_TEXT: Record<Problem, string> = {
  noFarmer: 'No farmer linked',
  noSlip: 'No slip number',
  sameSlip: 'Slip number used twice',
  noGgn: 'No GGN',
  ggnLength: 'GGN is not 13 digits',
  ggnDiffers: "GGN on slip is not the farmer's",
  noMh: 'No MH code',
  mhDiffers: "MH code on slip is not the farmer's",
  roundsDiffer: 'Rounds do not add up to the total',
  netWrong: 'Net weight does not add up',
  cratesDiffer: 'Crates weighed are not the crates harvested',
  noRate: 'No rate',
};
const words = (p: Problem[]) => p.map((x) => PROBLEM_TEXT[x]).join('; ');

/** Two farmers with one name get their MH code added, so totals never mix. */
function farmerNames(farmers: FarmerIn[]): (f: FarmerIn | null) => string {
  const n = new Map<string, number>();
  for (const f of farmers) n.set(clean(f.full_name), (n.get(clean(f.full_name)) ?? 0) + 1);
  return (f) => (!f ? 'No farmer linked' : n.get(clean(f.full_name))! > 1 ? `${f.full_name} (${f.mh_code || f.village || f.farmer_id})` : f.full_name);
}

// ---- the Excel file ---------------------------------------------------------
// One page. One slip is one line, worked out left to right with formulas.
// Under it, one line per farmer with the totals in the same columns.

const plus = (v: number[]) => (v.length ? v.join('+') : null);
const after = (r: SlipRow) => r.addedKg - r.addedCrates * r.tare_weight_kg;

function slipsPage(slips: SlipRow[], farmers: FarmerRow[], title: string, subtitle: string, withRate: boolean, withChecks: boolean): Uint8Array {
  const name = farmerNames(farmers.map((f) => f.farmer));
  const rows = [...slips].sort(
    (a, b) =>
      Number(!a.farmer) - Number(!b.farmer) ||
      name(a.farmer).localeCompare(name(b.farmer)) ||
      a.received_timestamp.localeCompare(b.received_timestamp) ||
      (a.slip_number ?? '').localeCompare(b.slip_number ?? '', undefined, { numeric: true })
  );
  type C = Column<SlipRow> & { key: string };
  let L: (key: string) => string = () => '';
  const cols: C[] = [
    { key: 'farmer', header: 'Farmer', width: 24, value: (r) => name(r.farmer) },
    { key: 'date', header: 'Date', width: 12, value: (r) => r.received_timestamp, style: 'date' },
    { key: 'slip', header: 'Slip no.', width: 9, value: (r) => r.slip_number, style: 'code' },
    { key: 'lot', header: 'Lot', width: 12, value: (r) => r.lot, style: 'code' },
    { key: 'each', header: 'Weights', width: 24, value: (r) => r.rounds.map((x) => x.kg).join(' + ') },
    { key: 'gross', header: 'Total kg', width: 11, style: 'decimal', sum: true, value: (r) => r.addedKg, formula: (_, r) => plus(r.rounds.map((x) => x.kg)) },
    { key: 'crates', header: 'Crates', width: 9, style: 'number', sum: true, value: (r) => r.addedCrates, formula: (_, r) => plus(r.rounds.map((x) => x.crates)) },
    { key: 'one', header: 'One crate kg', width: 9, value: (r) => r.tare_weight_kg, style: 'text' },
    { key: 'empty', header: 'Empty crates kg', width: 11, style: 'decimal', sum: true, value: (r) => r2(r.addedCrates * r.tare_weight_kg), formula: (n) => `${L('crates')}${n}*${L('one')}${n}` },
    { key: 'after', header: 'Kg without crates', width: 12, style: 'decimal', sum: true, value: (r) => r2(after(r)), formula: (n) => `${L('gross')}${n}-${L('empty')}${n}` },
    { key: 'pct', header: 'Katla %', width: 8, value: (r) => r.deduction_pct ?? 0, style: 'text' },
    { key: 'cut', header: 'Katla kg', width: 10, style: 'decimal', sum: true, value: (r) => r2((after(r) * (r.deduction_pct ?? 0)) / 100), formula: (n) => `${L('after')}${n}*${L('pct')}${n}/100` },
    { key: 'net', header: 'Net kg', width: 12, style: 'decimal', sum: true, value: (r) => r.worked, formula: (n) => `MAX(0,ROUND(${L('after')}${n}-${L('cut')}${n},2))` },
    ...(withRate
      ? ([
          { key: 'rate', header: 'Rate ₹', width: 10, style: 'decimal', value: (r) => r.rate_per_kg },
          { key: 'amount', header: 'Amount ₹', width: 14, style: 'decimal', sum: true, value: (r) => (r.rate_per_kg! > 0 ? r2(r.worked * r.rate_per_kg!) : 0), formula: (n) => `ROUND(${L('net')}${n}*${L('rate')}${n},2)` },
        ] as C[])
      : []),
    ...(withChecks
      ? ([
          { key: 'saved', header: 'Net kg in app', width: 13, style: 'decimal', sum: true, value: (r) => r.net_weight_kg },
          { key: 'diff', header: 'Difference kg', width: 13, style: 'decimal', value: (r) => r2(r.worked - r.net_weight_kg), formula: (n) => `ROUND(${L('net')}${n}-${L('saved')}${n},2)` },
          { key: 'check', header: 'What to check', width: 42, value: (r) => words(r.problems) || 'OK', styleFor: (r) => (r.problems.length ? 'flag' : undefined) },
          { key: 'ggn', header: 'GGN', width: 16, value: (r) => r.slip_ggn, style: 'code' },
          { key: 'mh', header: 'MH code', width: 18, value: (r) => r.slip_mh, style: 'code' },
        ] as C[])
      : []),
  ];
  const at = (key: string) => cols.findIndex((c) => c.key === key);
  L = (key) => col(at(key));
  const sh = sheet('Weight slips');
  const end = table<SlipRow>(sh, { title, subtitle, rows, columns: cols, filterTotals: true });
  sh.freezeCols = 1;
  sh.repeatRows = [3, 3];

  // ---- one line per farmer, each total under its own column above
  const groups = new Map<string, SlipRow[]>();
  for (const r of rows) groups.set(name(r.farmer), [...(groups.get(name(r.farmer)) ?? []), r]);
  if (!groups.size) return workbook([sh]);
  const range = (key: string) => `$${L(key)}$5:$${L(key)}$${4 + rows.length}`;
  const totals = cols.filter((c) => c.sum && c.key !== 'saved');
  // Paid and left come straight after the amount.
  const paid = at('amount') + 1;
  const width = Math.max(cols.length, withRate ? paid + 2 : 0);
  if (withRate) for (const i of [paid, paid + 1]) sh.widths[i] = Math.max(sh.widths[i] ?? 0, 14);
  let r = end + 1;
  put(sh, 0, r, { v: groups.size > 1 ? 'Total of each farmer' : 'Total', s: 'title' });
  r += 1;
  const heads: Record<string, string> = { farmer: 'Farmer', date: 'Village', slip: 'Slips', lot: 'Mobile', ...(withRate ? { rate: 'Rate ₹' } : {}), ...(withChecks ? { ggn: 'GGN of farmer', mh: 'MH code of farmer' } : {}) };
  for (const c of totals) heads[c.key] = c.header;
  const line = (cells: Record<string, Cell>, left: Cell[], blank: Style) => {
    for (let i = 0; i < width; i++) {
      const key = cols[i]?.key;
      put(sh, i, r, withRate && (i === paid || i === paid + 1) ? left[i - paid] : (key && cells[key]) || { v: null, s: blank });
    }
    r += 1;
  };
  line(Object.fromEntries(Object.entries(heads).map(([k, v]) => [k, { v, s: 'header' as Style }])), [{ v: 'Paid ₹', s: 'header' }, { v: 'Still to pay ₹', s: 'header' }], 'header');
  const first = r + 1;
  let all = 0;
  for (const [who, list] of groups) {
    const f = list[0].farmer;
    const n = r + 1;
    const cells: Record<string, Cell> = {
      farmer: { v: who, s: 'text' },
      date: { v: f?.village ?? null, s: 'text' },
      slip: { f: `COUNTIF(${range('farmer')},$A${n})`, v: list.length, s: 'number' },
      lot: { v: f?.phone_number ?? null, s: 'code' },
      rate: { v: [...new Set(list.map((s) => s.rate_per_kg).filter((x): x is number => x! > 0))].join(', ') || null, s: 'text' },
      ggn: { v: f?.ggn_number ?? null, s: 'code' },
      mh: { v: f?.mh_code ?? null, s: 'code' },
    };
    let amount = 0;
    for (const c of totals) {
      const v = r2(list.reduce((t, s) => t + Number(c.value(s) ?? 0), 0));
      if (c.key === 'amount') amount = v;
      cells[c.key] = { f: `SUMIF(${range('farmer')},$A${n},${range(c.key)})`, v, s: c.style };
    }
    all += amount;
    line(cells, [{ v: null, s: 'input' }, { f: `${L('amount')}${n}-${col(paid)}${n}`, v: amount, s: 'decimal' }], 'text');
  }
  if (groups.size > 1) {
    const sum = (i: number, v: number, s: Style): Cell => ({ f: `SUM(${col(i)}${first}:${col(i)}${r})`, v: r2(v), s });
    const cells: Record<string, Cell> = { farmer: { v: 'Total', s: 'totalLabel' }, slip: sum(at('slip'), rows.length, 'total') };
    for (const c of totals) cells[c.key] = sum(at(c.key), rows.reduce((t, s) => t + Number(c.value(s) ?? 0), 0), c.style === 'decimal' ? 'totalDecimal' : 'total');
    line(cells, [sum(paid, 0, 'totalDecimal'), sum(paid + 1, all, 'totalDecimal')], 'totalLabel');
  }
  return workbook([sh]);
}

/** Everyone's slips on one page. */
export function slipCheckWorkbook(slips: SlipRow[], farmers: FarmerRow[], subtitle: string, withRate: boolean): Uint8Array {
  return slipsPage(slips, farmers, 'Weight slips', subtitle, withRate, true);
}

/** One farmer's slips, to give to the farmer: no checking columns. */
export function farmerStatement(slips: SlipRow[], farmer: FarmerRow, subtitle: string, withRate: boolean): Uint8Array {
  return slipsPage(slips, [farmer], `Weight slips, ${farmer.farmer.full_name}`, subtitle, withRate, false);
}
