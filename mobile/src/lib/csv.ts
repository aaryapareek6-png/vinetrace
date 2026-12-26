// Spreadsheets as CSV (they open in Excel): the cell quoting shared by the
// packing list and the shipped containers sheet. Pure: no React Native or
// expo imports, so `node --test` can run it. Sheets are in English, since
// they go to people outside the company.

export function csvCell(v: string | number): string {
  const s = String(v);
  // Quote everything textual: keeps leading zeros (position "01", GGN) and
  // commas intact. ="..." makes Excel keep long digit strings as text.
  if (typeof v === 'number') return s;
  if (/^\d{8,}$/.test(s) || /^0\d+$/.test(s)) return `="${s}"`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Lines joined for Excel, with a BOM so it reads UTF-8 (grower names, °C, Marathi). */
export function csvDocument(lines: string[]): string {
  return '\uFEFF' + lines.join('\r\n');
}

/** One approved container on the shipped containers sheet. */
export interface ShippedRow {
  container: string;
  country: string;
  buyer: string;
  loadingDate: string;
  approvedBy: string;
  approvedAt: string;
  pallets: number;
  boxes: number;
  farmers: string;
  lots: string;
  seal: string;
  phyto: string;
  invoice: string;
}

export const SHIPPED_COLUMNS: Array<[keyof ShippedRow, string]> = [
  ['container', 'Container'],
  ['country', 'Country'],
  ['buyer', 'Buyer'],
  ['loadingDate', 'Loading date'],
  ['approvedBy', 'Approved by'],
  ['approvedAt', 'Approved at'],
  ['pallets', 'Pallets'],
  ['boxes', 'Boxes'],
  ['farmers', 'Farmers'],
  ['lots', 'Lots'],
  ['seal', 'Seal'],
  ['phyto', 'Phyto cert.'],
  ['invoice', 'Invoice'],
];

export function shippedCsv(rows: ShippedRow[]): string {
  const lines = [csvCell('Shipped containers'), ''];
  lines.push(SHIPPED_COLUMNS.map(([, h]) => csvCell(h)).join(','));
  for (const r of rows) lines.push(SHIPPED_COLUMNS.map(([k]) => csvCell(r[k])).join(','));
  lines.push('', `${csvCell('Containers')},${rows.length}`);
  return csvDocument(lines);
}
