// Real Excel files (.xlsx): styled headers, widths, frozen header, filters,
// numbers as numbers, dates as dates, long codes as text, and live formulas.
// Nothing is locked: the owner can change any cell. Pure: `node --test` runs it.

import { zip } from './zip.ts';

export type Style =
  | 'text'
  | 'number'
  | 'decimal'
  | 'date'
  | 'datetime'
  | 'time'
  | 'code'
  | 'header'
  | 'title'
  | 'subtitle'
  | 'label'
  | 'totalLabel'
  | 'total'
  | 'totalDecimal'
  | 'input'
  | 'inputText'
  | 'percentInput'
  | 'percent'
  | 'flag'
  | 'plain';

/** A cell: plain value, or with a style, or a formula (with an optional cached value). */
export type Cell =
  | string
  | number
  | null
  | undefined
  | { v: string | number | Date | null; s?: Style }
  | { f: string; v?: number; s?: Style };

export interface Sheet {
  name: string;
  /** 'A1' → cell. Use `put`/`table` to fill. */
  cells: Map<string, Cell>;
  widths: number[];
  merges: string[];
  /** Rows above this stay in view when scrolling (0 = none). */
  freezeRows: number;
  filter?: string;
  landscape: boolean;
  /** Columns that stay in view when scrolling right. */
  freezeCols?: number;
  /** Rows (first, last; from 0) printed again on every page. */
  repeatRows?: [number, number];
}

export function sheet(name: string): Sheet {
  return { name: safeSheetName(name), cells: new Map(), widths: [], merges: [], freezeRows: 0, landscape: true };
}

export function safeSheetName(name: string): string {
  return name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
}

/** Column letters: 0 → A, 26 → AA. */
export function col(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export const ref = (c: number, r: number) => `${col(c)}${r + 1}`;

export function put(sh: Sheet, c: number, r: number, cell: Cell) {
  sh.cells.set(ref(c, r), cell);
}

export interface Column<T> {
  header: string;
  width: number;
  value: (row: T) => string | number | Date | null | undefined;
  style?: Style;
  /** Add a SUM formula for this column in the totals row. */
  sum?: boolean;
  /**
   * A formula for this column instead of a value, given the row's Excel row
   * number (from 1). `value`, when it gives a number, is kept as the answer
   * phones show without working it out. Null: this row has just the value.
   */
  formula?: (excelRow: number, row: T) => string | null;
  /** A style for one row's cell (e.g. a flag), else `style`. */
  styleFor?: (row: T) => Style | undefined;
}

/**
 * A standard table: title, a line under it, header row, data rows, a totals
 * row with SUM formulas. Header stays in view; filters on the header.
 * Returns the row index after the table.
 */
export function table<T>(
  sh: Sheet,
  opts: { title: string; subtitle?: string; columns: Column<T>[]; rows: T[]; totalsLabel?: string; startRow?: number; /** Totals follow the filter: only the rows in view. */ filterTotals?: boolean },
): number {
  const { columns, rows } = opts;
  let r = opts.startRow ?? 0;
  put(sh, 0, r, { v: opts.title, s: 'title' });
  r += 1;
  if (opts.subtitle) put(sh, 0, r, { v: opts.subtitle, s: 'subtitle' });
  r += 2;
  const headerRow = r;
  columns.forEach((c, i) => {
    put(sh, i, r, { v: c.header, s: 'header' });
    sh.widths[i] = Math.max(sh.widths[i] ?? 0, c.width);
  });
  r += 1;
  const first = r;
  for (const row of rows) {
    columns.forEach((c, i) => {
      const v = c.value(row);
      const f = c.formula?.(r + 1, row);
      if (f) {
        put(sh, i, r, { f, v: typeof v === 'number' ? v : undefined, s: c.styleFor?.(row) ?? c.style ?? 'decimal' });
        return;
      }
      if (v === null || v === undefined || v === '') {
        put(sh, i, r, { v: null, s: c.style ?? 'text' });
        return;
      }
      const s = c.styleFor?.(row) ?? c.style ?? (typeof v === 'number' ? 'number' : v instanceof Date ? 'date' : 'text');
      put(sh, i, r, { v, s });
    });
    r += 1;
  }
  const last = r - 1;
  if (!opts.startRow) sh.freezeRows = headerRow + 1;
  sh.filter = `${ref(0, headerRow)}:${ref(columns.length - 1, Math.max(last, headerRow))}`;
  if (columns.some((c) => c.sum)) {
    put(sh, 0, r, { v: opts.totalsLabel ?? 'Total', s: 'totalLabel' });
    columns.forEach((c, i) => {
      if (i === 0) return;
      if (!c.sum) {
        put(sh, i, r, { v: null, s: 'totalLabel' });
        return;
      }
      const cached = rows.reduce((s, row) => {
        const v = c.value(row);
        return s + (typeof v === 'number' ? v : 0);
      }, 0);
      const range = rows.length ? `${ref(i, first)}:${ref(i, last)}` : null;
      put(sh, i, r, { f: range ? (opts.filterTotals ? `SUBTOTAL(9,${range})` : `SUM(${range})`) : '0', v: cached, s: c.style === 'decimal' ? 'totalDecimal' : 'total' });
    });
    r += 1;
  }
  return r;
}

// ---- dates -------------------------------------------------------------------

/** Excel day number. 'YYYY-MM-DD' is that day; a timestamp uses this phone's local time. */
export function excelDate(v: Date | string): number | null {
  let d: Date;
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (m) return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000;
    d = new Date(v);
  } else d = v;
  if (isNaN(d.getTime())) return null;
  const local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  return (local - Date.UTC(1899, 11, 30)) / 86400000;
}

// ---- XML -----------------------------------------------------------------------

const xml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters XML 1.0 can't hold.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

// Style ids, matching cellXfs in STYLES below.
const XF: Record<Style, number> = {
  plain: 0,
  title: 1,
  subtitle: 2,
  header: 3,
  text: 4,
  number: 5,
  decimal: 6,
  date: 7,
  code: 8,
  totalLabel: 9,
  total: 10,
  input: 11,
  inputText: 12,
  totalDecimal: 13,
  datetime: 14,
  time: 15,
  label: 16,
  percentInput: 17,
  percent: 18,
  flag: 19,
};

const GREEN = 'FF33521C';
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/><numFmt numFmtId="165" formatCode="dd\\-mmm\\-yyyy hh:mm"/><numFmt numFmtId="166" formatCode="hh:mm"/><numFmt numFmtId="167" formatCode="0.0%"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="${GREEN}"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${GREEN}"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EFD9"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2C2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF6D5CF"/></patternFill></fill></fills>
<borders count="3"><border/><border><left style="thin"><color rgb="FFC8C8C8"/></left><right style="thin"><color rgb="FFC8C8C8"/></right><top style="thin"><color rgb="FFC8C8C8"/></top><bottom style="thin"><color rgb="FFC8C8C8"/></bottom></border><border><left style="thin"><color rgb="FFC8C8C8"/></left><right style="thin"><color rgb="FFC8C8C8"/></right><top style="medium"><color rgb="${GREEN}"/></top><bottom style="medium"><color rgb="${GREEN}"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="20">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="4" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
<xf numFmtId="4" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="167" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function cellXml(r: string, cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell !== 'object') return cellXml(r, { v: cell });
  const s = XF[cell.s ?? 'plain'];
  if ('f' in cell) {
    const cached = typeof cell.v === 'number' && isFinite(cell.v) ? `<v>${cell.v}</v>` : '';
    return `<c r="${r}" s="${s}"><f>${xml(cell.f)}</f>${cached}</c>`;
  }
  const v = cell.v;
  if (v === null || v === undefined || v === '') return `<c r="${r}" s="${s}"/>`;
  const style = cell.s ?? 'plain';
  if (v instanceof Date || ((style === 'date' || style === 'datetime' || style === 'time') && typeof v === 'string')) {
    const n = excelDate(v as Date | string);
    if (n !== null) return `<c r="${r}" s="${s}"><v>${n}</v></c>`;
    return `<c r="${r}" s="${XF.text}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  }
  if (typeof v === 'number' && isFinite(v)) return `<c r="${r}" s="${s}"><v>${v}</v></c>`;
  return `<c r="${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
}

const splitRef = (r: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(r)!;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return { c: c - 1, r: Number(m[2]) - 1 };
};

function sheetXml(sh: Sheet): string {
  const rows = new Map<number, Array<[number, string]>>();
  for (const [r, cell] of sh.cells) {
    const p = splitRef(r);
    const x = cellXml(r, cell);
    if (!x) continue;
    if (!rows.has(p.r)) rows.set(p.r, []);
    rows.get(p.r)!.push([p.c, x]);
  }
  const data = [...rows.keys()]
    .sort((a, b) => a - b)
    .map((r) => `<row r="${r + 1}">${rows.get(r)!.sort((a, b) => a[0] - b[0]).map(([, x]) => x).join('')}</row>`)
    .join('');
  const fc = sh.freezeCols ?? 0;
  const freeze =
    sh.freezeRows || fc
      ? `<pane${fc ? ` xSplit="${fc}"` : ''}${sh.freezeRows ? ` ySplit="${sh.freezeRows}"` : ''} topLeftCell="${ref(fc, sh.freezeRows)}" activePane="${fc && sh.freezeRows ? 'bottomRight' : fc ? 'topRight' : 'bottomLeft'}" state="frozen"/>`
      : '';
  const cols = sh.widths.length
    ? `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 10}" customWidth="1"/>`).join('')}</cols>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0">${freeze}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData>${
    sh.filter ? `<autoFilter ref="${sh.filter}"/>` : ''
  }${sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${
    sh.landscape ? 'landscape' : 'portrait'
  }" fitToWidth="1" fitToHeight="0"/>${sh.repeatRows ? '<headerFooter><oddFooter>&amp;CPage &amp;P of &amp;N</oddFooter></headerFooter>' : ''}</worksheet>`;
}

/** The workbook as .xlsx bytes. */
export function workbook(sheets: Sheet[]): Uint8Array {
  const names = new Set<string>();
  for (const s of sheets) {
    let n = s.name;
    for (let i = 2; names.has(n.toLowerCase()); i++) n = `${s.name.slice(0, 28)} ${i}`;
    s.name = n;
    names.add(n.toLowerCase());
  }
  const defined = sheets
    .map((s, i) => {
      const titles = s.repeatRows
        ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xml(s.name.replace(/'/g, "''"))}'!$${s.repeatRows[0] + 1}:$${s.repeatRows[1] + 1}</definedName>`
        : '';
      if (!s.filter) return titles;
      const [a, b] = s.filter.split(':').map(splitRef);
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(s.name.replace(/'/g, "''"))}'!$${col(a.c)}$${a.r + 1}:$${col(b.c)}$${b.r + 1}</definedName>${titles}`;
    })
    .join('');
  const files: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    ],
    [
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets
        .map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets>${defined ? `<definedNames>${defined}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zip(files);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
