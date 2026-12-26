// One layout for the Documents section (owner, Dec 2026): a title, then
// sections of label/value pairs or small tables. The same document prints
// as an A4 PDF and saves as an Excel sheet. English, like the packing list.
// Pure: `node --test` runs it.

import { put, sheet, type Sheet } from './xlsx.ts';

export interface DocTable {
  head: string[];
  rows: Array<Array<string | number | null>>;
  /** Columns (by index) shown right-aligned as numbers. */
  numeric?: number[];
  /** A totals line under the table. */
  foot?: Array<string | number | null>;
}

export interface DocSection {
  title: string;
  pairs?: Array<[string, string]>;
  table?: DocTable;
  note?: string;
  /** A numbered list. */
  steps?: string[];
  /** An empty frame to draw in, or a picture (data: address) in that frame. PDF only. */
  box?: { heightMm: number; image?: string | null };
}

export interface Doc {
  title: string;
  subtitle: string;
  sections: DocSection[];
}

/** Pairs with a real value only: blank, null and "—" are left out. */
export function keepFilled(pairs: Array<[string, string | number | null | undefined]>): Array<[string, string]> {
  return pairs
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim() !== '—')
    .map(([k, v]) => [k, String(v)]);
}

const hasContent = (s: DocSection) => !!(s.pairs?.length || s.table?.rows.length || s.note || s.steps?.length || s.box);

export const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function docHtml(doc: Doc): string {
  const body = doc.sections
    .filter(hasContent)
    .map((s) => {
      const pairs = s.pairs?.length
        ? `<table class="meta">${s.pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`
        : '';
      const t = s.table;
      const num = new Set(t?.numeric ?? []);
      const cell = (v: unknown, i: number, tag: 'td' | 'th') => `<${tag}${num.has(i) ? ' class="num"' : ''}>${esc(v)}</${tag}>`;
      const tbl = t?.rows.length
        ? `<table class="list"><thead><tr>${t.head.map((h, i) => cell(h, i, 'th')).join('')}</tr></thead><tbody>${t.rows
            .map((r) => `<tr>${r.map((v, i) => cell(v, i, 'td')).join('')}</tr>`)
            .join('')}</tbody>${t.foot ? `<tfoot><tr>${t.foot.map((v, i) => cell(v, i, 'td')).join('')}</tr></tfoot>` : ''}</table>`
        : '';
      const note = s.note ? `<p class="note">${esc(s.note)}</p>` : '';
      const steps = s.steps?.length ? `<ol>${s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '';
      const pic = s.box?.image && /^data:image\//.test(s.box.image) ? `<img src="${esc(s.box.image)}">` : '';
      const box = s.box ? `<div class="box" style="height:${s.box.heightMm}mm">${pic}</div>` : '';
      const all = `<h2>${esc(s.title)}</h2>${pairs}${steps}${tbl}${box}${note}`;
      return s.box ? `<div class="keep">${all}</div>` : all;
    })
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Helvetica, Arial, sans-serif; color: #222; font-size: 10pt; margin: 0; }
  h1 { font-size: 16pt; margin: 0 0 1mm; }
  .sub { color: #555; margin: 0 0 5mm; }
  h2 { font-size: 11.5pt; margin: 6mm 0 2mm; border-bottom: 0.3mm solid #999; padding-bottom: 1mm; }
  .meta { border-collapse: collapse; }
  .meta th { text-align: left; font-weight: 600; padding: 0.8mm 6mm 0.8mm 0; color: #555; vertical-align: top; }
  .meta td { padding: 0.8mm 0; }
  .list { border-collapse: collapse; width: 100%; }
  .list th, .list td { border: 0.3mm solid #999; padding: 1mm 1.5mm; text-align: left; vertical-align: top; }
  .list th { background: #eee; font-weight: 600; }
  .list .num { text-align: right; white-space: nowrap; }
  .list tfoot td { font-weight: 600; }
  .note { color: #555; font-size: 9pt; }
  ol { margin: 0; padding-left: 6mm; }
  li { padding: 0.6mm 0; }
  .box { border: 0.3mm solid #999; text-align: center; box-sizing: border-box; }
  .box img { max-width: 100%; max-height: 100%; }
  h2, .meta, tr, .keep { page-break-inside: avoid; }
  h2 { page-break-after: avoid; }
</style></head><body>
<h1>${esc(doc.title)}</h1><p class="sub">${esc(doc.subtitle)}</p>
${body}
</body></html>`;
}

/** The same document as one Excel sheet, top to bottom. */
export function docSheet(doc: Doc): Sheet {
  const sh = sheet('Record');
  put(sh, 0, 0, { v: doc.title, s: 'title' });
  put(sh, 0, 1, { v: doc.subtitle, s: 'subtitle' });
  let r = 3;
  const widths: number[] = [];
  const widen = (c: number, v: unknown) => (widths[c] = Math.min(60, Math.max(widths[c] ?? 10, String(v ?? '').length + 2)));
  for (const s of doc.sections.filter(hasContent)) {
    put(sh, 0, r, { v: s.title, s: 'label' });
    r += 1;
    for (const [k, v] of s.pairs ?? []) {
      put(sh, 0, r, { v: k, s: 'text' });
      put(sh, 1, r, { v, s: 'text' });
      widen(0, k);
      widen(1, v);
      r += 1;
    }
    const t = s.table;
    if (t?.rows.length) {
      t.head.forEach((h, c) => {
        put(sh, c, r, { v: h, s: 'header' });
        widen(c, h);
      });
      r += 1;
      for (const row of [...t.rows, ...(t.foot ? [t.foot] : [])]) {
        row.forEach((v, c) => {
          if (v === null || v === '') return;
          put(sh, c, r, typeof v === 'number' ? { v, s: 'decimal' } : { v, s: 'text' });
          widen(c, v);
        });
        r += 1;
      }
    }
    for (const x of s.steps ?? []) {
      put(sh, 0, r, { v: x, s: 'text' });
      r += 1;
    }
    if (s.note) {
      put(sh, 0, r, { v: s.note, s: 'subtitle' });
      r += 1;
    }
    r += 1;
  }
  sh.widths = widths;
  return sh;
}
