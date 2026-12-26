// Cost sheet: one Excel sheet per market (a column per pack type) and a
// farmer purchase sheet. Every price, rate and percentage is a yellow input
// cell; every formula points at those cells, never at a number typed inside
// it. The owner can change any input, add a pack by copying a column, or
// rename anything. Pure: `node --test` runs it.

import { put, ref, sheet, workbook } from './xlsx.ts';
import type { Sheet, Style } from './xlsx.ts';

export interface PackDefaults {
  pack: string;
  boxKg: number;
  grapeKgPerBox: number;
  boxes: number;
  carton: number;
  liner: number;
  bubble: number;
  punnetsPerBox: number;
  punnetPrice: number;
  guard: number;
  pcCs: number;
  labour: number;
  clearing: number;
  cornerPost: number;
  pallet: number;
  strapping: number;
  pinsTemp: number;
  importerExp: number;
  cushCs: number;
  cushLabour: number;
  cushSaving: number;
  cushGst: number;
  cushTma: number;
}

export interface MarketDefaults {
  name: string;
  freightUsd: number;
  currency: 'EUR' | 'USD';
  priceFactor: number;
  margins: [number, number, number];
  rodtp: number;
  packs: PackDefaults[];
}

const pack = (p: Partial<PackDefaults> & Pick<PackDefaults, 'pack' | 'boxKg' | 'grapeKgPerBox' | 'boxes'>): PackDefaults => ({
  carton: 0, liner: 0, bubble: 0, punnetsPerBox: 0, punnetPrice: 0, guard: 0, pcCs: 0, labour: 0, clearing: 0,
  cornerPost: 0, pallet: 0, strapping: 0, pinsTemp: 0, importerExp: 0, cushCs: 0, cushLabour: 0, cushSaving: 0, cushGst: 0, cushTma: 0,
  ...p,
});

/** Starting values, from the owner's own cost sheet; all can be changed in Excel. */
export const DEFAULT_MARKETS: MarketDefaults[] = [
  {
    name: 'EU', freightUsd: 2500, currency: 'EUR', priceFactor: 1, margins: [0.07, 0.125, 0.25], rodtp: 0.025,
    packs: [
      pack({ pack: '5 kg punnet', boxKg: 5, grapeKgPerBox: 5.2, boxes: 2496, carton: 48, liner: 4, punnetsPerBox: 10, punnetPrice: 2.9, guard: 13, pcCs: 5, labour: 9, clearing: 50000, cornerPost: 6000, pallet: 15000, strapping: 2000, pinsTemp: 1000, importerExp: 3, cushCs: 3, cushLabour: 4, cushGst: 25000 }),
      pack({ pack: '4.5 kg poly bag', boxKg: 4.5, grapeKgPerBox: 4.6, boxes: 3500, carton: 46, liner: 3.5, punnetsPerBox: 8, punnetPrice: 0.7, guard: 9, pcCs: 5, labour: 9, clearing: 50000, cornerPost: 6000, pallet: 15000, strapping: 2000, pinsTemp: 1000, importerExp: 1.55, cushCs: 2, cushLabour: 3, cushGst: 25000, cushTma: 35000 }),
      pack({ pack: '4.5 kg paper bag', boxKg: 4.5, grapeKgPerBox: 4.6, boxes: 3500, carton: 46, liner: 3.5, punnetsPerBox: 8, punnetPrice: 1.35, guard: 9, pcCs: 5, labour: 9, clearing: 50000, cornerPost: 6000, pallet: 15000, strapping: 2000, pinsTemp: 1000, importerExp: 1.55, cushCs: 2, cushLabour: 3, cushGst: 25000, cushTma: 35000 }),
    ],
  },
  {
    name: 'Russia', freightUsd: 8000, currency: 'USD', priceFactor: 1.05, margins: [0.07, 0.125, 0.25], rodtp: 0.03,
    packs: [
      pack({ pack: '8.2 kg poly', boxKg: 8.2, grapeKgPerBox: 8.3, boxes: 2232, carton: 65, liner: 4, punnetsPerBox: 14, punnetPrice: 0.6, guard: 13, pcCs: 5, labour: 9, clearing: 55000, cornerPost: 6000, pallet: 15000, strapping: 2000, pinsTemp: 1000, cushCs: 3, cushLabour: 4.5, cushSaving: 2.5, cushGst: 25000 }),
      pack({ pack: '4.5 kg poly bag', boxKg: 4.5, grapeKgPerBox: 4.6, boxes: 3672, carton: 65, liner: 3.5, punnetsPerBox: 8, punnetPrice: 0.6, guard: 7.5, pcCs: 5, labour: 9, clearing: 55000, cornerPost: 6000, pallet: 15000, strapping: 2000, pinsTemp: 1000, cushCs: 2, cushLabour: 3, cushSaving: 2.5, cushGst: 25000, cushTma: 35000 }),
    ],
  },
  {
    name: 'UAE', freightUsd: 0, currency: 'USD', priceFactor: 1, margins: [0.07, 0.125, 0.25], rodtp: 0,
    packs: [
      pack({ pack: '5 kg punnet', boxKg: 5, grapeKgPerBox: 5.2, boxes: 2496, carton: 50, liner: 4, punnetsPerBox: 10, punnetPrice: 3, guard: 13, pcCs: 4.5, labour: 9.5, cornerPost: 6000, pallet: 12500, strapping: 1250, pinsTemp: 2000, cushCs: 2, cushLabour: 1.5, cushSaving: 2.5 }),
      pack({ pack: '4.5 kg poly bag', boxKg: 4.5, grapeKgPerBox: 4.6, boxes: 3500, carton: 45, liner: 3, bubble: 1.25, punnetsPerBox: 8, punnetPrice: 0.65, guard: 7, pcCs: 4.5, labour: 6, clearing: 50000, cornerPost: 6000, pallet: 12500, strapping: 2000, pinsTemp: 750, cushCs: 2, cushLabour: 2, cushSaving: 2.5 }),
    ],
  },
];

export interface CostToday {
  /** Grape price paid to farmers today, INR per kg. */
  grapePrice: number;
  usdRate: number;
  eurRate: number;
}

export const DEFAULT_TODAY: CostToday = { grapePrice: 146, usdRate: 91, eurRate: 100 };

// Rows of a market sheet: [key, label, style]. Inputs first, then the sums.
type Row = [key: string, label: string, style: Style];

const PACK_INPUTS: Array<[keyof PackDefaults, string, Style]> = [
  ['pack', 'Pack', 'inputText'],
  ['boxKg', 'Box weight (kg)', 'input'],
  ['grapeKgPerBox', 'Grapes per box, with extra (kg)', 'input'],
  ['boxes', 'Boxes per container', 'input'],
  ['carton', 'Carton (₹ per box)', 'input'],
  ['liner', 'Liner (₹ per box)', 'input'],
  ['bubble', 'Bubble sheet (₹ per box)', 'input'],
  ['punnetsPerBox', 'Punnets or pouches per box', 'input'],
  ['punnetPrice', 'Punnet or pouch (₹ each)', 'input'],
  ['guard', 'Grape guard (₹ per box)', 'input'],
  ['pcCs', 'Pre-cooling and cold store (₹ per kg)', 'input'],
  ['labour', 'Local transport and labour (₹ per kg)', 'input'],
  ['clearing', 'Clearing and transport (₹ per container)', 'input'],
  ['cornerPost', 'Corner posts (₹ per container)', 'input'],
  ['pallet', 'Pallets (₹ per container)', 'input'],
  ['strapping', 'Strapping (₹ per container)', 'input'],
  ['pinsTemp', 'Pins and temperature recorder (₹ per container)', 'input'],
  ['importerExp', "Importer's expenses (sale currency per box)", 'input'],
  ['cushCs', 'Cushion: cold store charges (₹ per kg)', 'input'],
  ['cushLabour', 'Cushion: labour and transport (₹ per kg)', 'input'],
  ['cushSaving', 'Cushion: purchase saving (₹ per kg)', 'input'],
  ['cushGst', 'Cushion: other assistance, GST (₹)', 'input'],
  ['cushTma', 'Cushion: TMA (₹)', 'input'],
];

/** Builds one market sheet. Returns the row of each key (0-based) for tests. */
export function marketSheet(m: MarketDefaults, today: CostToday, subtitle: string): { sh: Sheet; rows: Record<string, number> } {
  const sh = sheet(`Costs ${m.name}`);
  sh.landscape = false;
  sh.widths = [46, ...m.packs.map(() => 16)];
  put(sh, 0, 0, { v: `Cost sheet: ${m.name}`, s: 'title' });
  put(sh, 0, 1, { v: subtitle, s: 'subtitle' });
  put(sh, 0, 2, { v: 'Yellow cells are prices and rates: change them and every total updates.', s: 'subtitle' });

  const rows: Record<string, number> = {};
  let r = 4;
  const marketInput = (key: string, label: string, v: number | string, s: Style) => {
    rows[key] = r;
    put(sh, 0, r, { v: label, s: 'label' });
    put(sh, 1, r, { v, s });
    r += 1;
  };
  const saleRate = m.currency === 'EUR' ? today.eurRate : today.usdRate;
  marketInput('freightUsd', 'Sea freight (USD per container)', m.freightUsd, 'input');
  marketInput('usdRate', 'USD rate (₹)', today.usdRate, 'input');
  marketInput('currency', 'Sale currency', m.currency, 'inputText');
  marketInput('saleRate', 'Sale currency rate (₹)', saleRate, 'input');
  marketInput('grapeToday', 'Grape price today (₹ per kg)', today.grapePrice, 'input');
  marketInput('priceFactor', 'Grape price for this market (× today)', m.priceFactor, 'percentInput');
  marketInput('m1', 'Offer margin 1', m.margins[0], 'percentInput');
  marketInput('m2', 'Offer margin 2', m.margins[1], 'percentInput');
  marketInput('m3', 'Offer margin 3', m.margins[2], 'percentInput');
  marketInput('rodtp', 'Cushion: RoDTEP (% of total)', m.rodtp, 'percentInput');
  const $ = (key: string) => `$B$${rows[key] + 1}`;

  r += 1;
  put(sh, 0, r, { v: 'Per pack type', s: 'header' });
  m.packs.forEach((_, i) => put(sh, i + 1, r, { v: `Pack ${i + 1}`, s: 'header' }));
  sh.freezeRows = r + 1;
  r += 1;
  for (const [key, label, s] of PACK_INPUTS) {
    rows[key] = r;
    put(sh, 0, r, { v: label, s: 'text' });
    m.packs.forEach((p, i) => put(sh, i + 1, r, { v: p[key], s }));
    r += 1;
  }
  // Grape price for each pack: today's price × the market factor (can be overwritten).
  rows.grapePrice = r;
  put(sh, 0, r, { v: 'Grape price (₹ per kg)', s: 'text' });
  m.packs.forEach((_, i) => put(sh, i + 1, r, { f: `${$('grapeToday')}*${$('priceFactor')}`, s: 'input' }));
  r += 2;

  const calc: Array<[string, string, (c: (k: string) => string) => string, Style]> = [
    ['grapeKg', 'Grapes in container (kg)', (c) => `${c('boxes')}*${c('grapeKgPerBox')}`, 'number'],
    ['grapeCost', 'Grapes (₹)', (c) => `${c('grapeKg')}*${c('grapePrice')}`, 'number'],
    ['pcCsCost', 'Pre-cooling and cold store (₹)', (c) => `${c('grapeKg')}*${c('pcCs')}`, 'number'],
    ['cartonCost', 'Cartons (₹)', (c) => `${c('boxes')}*${c('carton')}`, 'number'],
    ['linerCost', 'Liners (₹)', (c) => `${c('boxes')}*${c('liner')}`, 'number'],
    ['bubbleCost', 'Bubble sheets (₹)', (c) => `${c('boxes')}*${c('bubble')}`, 'number'],
    ['punnetCost', 'Punnets or pouches (₹)', (c) => `${c('boxes')}*${c('punnetsPerBox')}*${c('punnetPrice')}`, 'number'],
    ['guardCost', 'Grape guards (₹)', (c) => `${c('boxes')}*${c('guard')}`, 'number'],
    ['labourCost', 'Local transport and labour (₹)', (c) => `${c('grapeKg')}*${c('labour')}`, 'number'],
    ['fixedCost', 'Corner posts, pallets, strapping, recorder (₹)', (c) => `${c('cornerPost')}+${c('pallet')}+${c('strapping')}+${c('pinsTemp')}`, 'number'],
    ['packing', 'Packing and handling (₹)', (c) => `SUM(${c('pcCsCost')}:${c('labourCost')})+${c('fixedCost')}`, 'total'],
    ['freight', 'Sea freight (₹)', () => `${$('freightUsd')}*${$('usdRate')}`, 'number'],
    ['total', 'Total cost (₹)', (c) => `${c('grapeCost')}+${c('packing')}+${c('clearing')}+${c('freight')}`, 'total'],
    ['grapePerBox', 'Per box: grapes (₹)', (c) => `IFERROR(${c('grapeCost')}/${c('boxes')},"")`, 'decimal'],
    ['packPerBox', 'Per box: packing and handling (₹)', (c) => `IFERROR(${c('packing')}/${c('boxes')},"")`, 'decimal'],
    ['freightPerBox', 'Per box: freight and clearing (₹)', (c) => `IFERROR((${c('freight')}+${c('clearing')})/${c('boxes')},"")`, 'decimal'],
    ['perBox', 'Cost per box (₹)', (c) => `IFERROR(${c('total')}/${c('boxes')},"")`, 'totalDecimal'],
    ['perKg', 'Cost per kg packed (₹)', (c) => `IFERROR(${c('perBox')}/${c('boxKg')},"")`, 'decimal'],
    ['perBoxCur', 'Cost per box (sale currency)', (c) => `IFERROR(${c('perBox')}/${$('saleRate')},"")`, 'totalDecimal'],
    ['minSale', 'Lowest sale price per box, with importer expenses', (c) => `IFERROR(${c('perBoxCur')}+${c('importerExp')},"")`, 'decimal'],
    ['offer1', 'Offer per box at margin 1', (c) => `IFERROR(${c('perBoxCur')}*(1+${$('m1')}),"")`, 'decimal'],
    ['offer2', 'Offer per box at margin 2', (c) => `IFERROR(${c('perBoxCur')}*(1+${$('m2')}),"")`, 'decimal'],
    ['offer3', 'Offer per box at margin 3', (c) => `IFERROR(${c('perBoxCur')}*(1+${$('m3')}),"")`, 'decimal'],
    ['offer1Kg', 'Offer per kg at margin 1', (c) => `IFERROR(${c('offer1')}/${c('boxKg')},"")`, 'decimal'],
    ['cRodtp', 'Cushion: RoDTEP (₹)', (c) => `${c('total')}*${$('rodtp')}`, 'number'],
    ['cCs', 'Cushion: cold store charges (₹)', (c) => `${c('grapeKg')}*${c('cushCs')}`, 'number'],
    ['cLabour', 'Cushion: labour and transport (₹)', (c) => `${c('grapeKg')}*${c('cushLabour')}`, 'number'],
    ['cSaving', 'Cushion: purchase saving (₹)', (c) => `${c('grapeKg')}*${c('cushSaving')}`, 'number'],
    ['cGst', 'Cushion: other assistance, GST (₹)', (c) => `${c('cushGst')}`, 'number'],
    ['cTma', 'Cushion: TMA (₹)', (c) => `${c('cushTma')}`, 'number'],
    ['cushion', 'Total cushion (₹)', (c) => `SUM(${c('cRodtp')}:${c('cTma')})`, 'total'],
    ['cushionKg', 'Cushion per kg (₹)', (c) => `IFERROR(${c('cushion')}/${c('grapeKg')},"")`, 'decimal'],
    ['worst', 'Worst case: total after cushion (₹)', (c) => `${c('total')}-${c('cushion')}`, 'total'],
    ['worstBox', 'Worst case: per box (₹)', (c) => `IFERROR(${c('worst')}/${c('boxes')},"")`, 'decimal'],
    ['worstBoxCur', 'Worst case: per box (sale currency)', (c) => `IFERROR(${c('worstBox')}/${$('saleRate')},"")`, 'totalDecimal'],
    ['worstSale', 'Worst case: lowest sale per box, with importer expenses', (c) => `IFERROR(${c('worstBoxCur')}+${c('importerExp')},"")`, 'decimal'],
  ];
  put(sh, 0, r, { v: 'Worked out', s: 'header' });
  m.packs.forEach((_, i) => put(sh, i + 1, r, { f: `${ref(i + 1, rows.pack)}`, s: 'header' }));
  r += 1;
  for (const [key, label, formula, s] of calc) {
    rows[key] = r;
    put(sh, 0, r, { v: label, s: s === 'total' || s === 'totalDecimal' ? 'totalLabel' : 'text' });
    m.packs.forEach((_, i) => {
      const c = (k: string) => ref(i + 1, rows[k]);
      put(sh, i + 1, r, { f: formula(c), s });
    });
    r += 1;
  }
  return { sh, rows };
}

export interface FarmerPurchaseRow {
  date: string | null;
  farmer: string;
  kg: number;
  rate: number | null;
}

/** Farmer purchases: what each farm cost, and per export kg after local sales. */
export function farmerSheet(rows: FarmerPurchaseRow[], subtitle: string, spare = 10): Sheet {
  const sh = sheet('Farmer purchases');
  sh.widths = [13, 24, 12, 11, 12, 14, 12, 12, 11, 11, 13, 14, 13];
  put(sh, 0, 0, { v: 'Farmer purchases', s: 'title' });
  put(sh, 0, 1, { v: subtitle, s: 'subtitle' });
  put(sh, 0, 3, { v: 'Sampling charge per farmer (₹)', s: 'label' });
  put(sh, 2, 3, { v: 6800, s: 'input' });
  put(sh, 0, 4, { v: 'Share sent for export', s: 'label' });
  put(sh, 2, 4, { v: 0.85, s: 'percentInput' });
  const headers = ['Date', 'Farmer', 'Kg received', 'Rate (₹/kg)', 'Sampling (₹)', 'Paid to farmer (₹)', '₹ per kg', 'Export kg', 'Local kg', 'Local rate (₹/kg)', 'Local sale (₹)', 'Cost after local (₹)', '₹ per export kg'];
  const head = 6;
  headers.forEach((h, i) => put(sh, i, head, { v: h, s: 'header' }));
  sh.freezeRows = head + 1;
  const total = rows.length + spare;
  for (let i = 0; i < total; i++) {
    const r = head + 1 + i;
    const n = r + 1;
    const row = rows[i];
    put(sh, 0, r, { v: row?.date ?? null, s: 'date' });
    put(sh, 1, r, { v: row?.farmer ?? null, s: 'text' });
    put(sh, 2, r, { v: row ? Math.round(row.kg * 10) / 10 : null, s: 'decimal' });
    put(sh, 3, r, { v: row?.rate ?? null, s: 'input' });
    // Blank until kg is filled: no #DIV/0! in empty rows.
    const when = (f: string) => `IF(C${n}="","",${f})`;
    put(sh, 4, r, { f: when('$C$4'), s: 'number' });
    put(sh, 5, r, { f: when(`C${n}*D${n}+E${n}`), s: 'number' });
    put(sh, 6, r, { f: when(`IFERROR(F${n}/C${n},"")`), s: 'decimal' });
    put(sh, 7, r, { f: when(`C${n}*$C$5`), s: 'decimal' });
    put(sh, 8, r, { f: when(`C${n}-H${n}`), s: 'decimal' });
    put(sh, 9, r, { v: null, s: 'input' });
    put(sh, 10, r, { f: when(`I${n}*J${n}`), s: 'number' });
    put(sh, 11, r, { f: when(`F${n}-K${n}`), s: 'number' });
    put(sh, 12, r, { f: when(`IFERROR(L${n}/H${n},"")`), s: 'decimal' });
  }
  const last = head + total;
  const tr = last + 1;
  put(sh, 0, tr, { v: 'Total', s: 'totalLabel' });
  put(sh, 1, tr, { v: null, s: 'totalLabel' });
  for (const c of [2, 5, 7, 8, 10, 11]) {
    const L = String.fromCharCode(65 + c);
    put(sh, c, tr, { f: `SUM(${L}${head + 2}:${L}${last + 1})`, s: c === 2 || c === 7 || c === 8 ? 'totalDecimal' : 'total' });
  }
  for (const c of [3, 4, 6, 9, 12]) put(sh, c, tr, { v: null, s: 'totalLabel' });
  sh.filter = `A${head + 1}:M${last + 1}`;
  return sh;
}

export function costWorkbook(markets: MarketDefaults[], today: CostToday, farmers: FarmerPurchaseRow[], subtitle: string): Uint8Array {
  return workbook([...markets.map((m) => marketSheet(m, today, subtitle).sh), farmerSheet(farmers, subtitle)]);
}
