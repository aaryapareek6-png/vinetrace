// The weight slip on paper (owner, 22 Dec 2026): two copies on one A4 page,
// torn in half, one for the farmer. In the language the app is shown in.
// The farmer's copy never shows the rate, the amount or the company's name
// (the user, 22 Dec 2026); the office copy shows the rate when asked. Pure: `node --test` runs it.

import { esc } from './docLayout.ts';
import { formatStoredDate, formatTimestamp } from './format.ts';
import { localDay } from './packing.ts';
import type { SlipRow } from './slipCheck.ts';

export type T = (key: string, vars?: Record<string, string | number>) => string;

export const kg2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const count = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** The steps from the scale to the net weight. The net is the one on the slip, so the lines always add up to it. */
export function slipSteps(s: SlipRow): { gross: number; empty: number; after: number; katla: number; net: number } {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const gross = r2(s.addedKg);
  const empty = r2(s.addedCrates * s.tare_weight_kg);
  const after = r2(gross - empty);
  return { gross, empty, after, katla: r2(after - s.net_weight_kg), net: s.net_weight_kg };
}

export const paperTitle = (s: Pick<SlipRow, 'slip_number' | 'lot'>, t: T) => `${t('weightSlip.title')} ${s.slip_number ?? s.lot ?? ''}`.trim();

function half(s: SlipRow, company: string | null, withRate: boolean, copy: string, t: T): string {
  const f = s.farmer;
  const w = slipSteps(s);
  const pair = (k: string, v: unknown) => `<tr><th>${esc(k)}</th><td>${esc(v || '—')}</td></tr>`;
  const kg = (n: number) => esc(t('slips.kg', { n: kg2(n) }));
  const line = (k: string, v: string, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(k)}</td><td class="n">${v}</td></tr>`;
  // More rounds, more columns and smaller print, so half a page always holds them.
  const n = s.rounds.length;
  const across = n <= 24 ? 4 : n <= 60 ? 6 : 8;
  const cells = s.rounds.map((r, i) => `<td><span>${i + 1}.</span> ${esc(count(r.crates))} / ${esc(kg2(r.kg))}</td>`);
  while (cells.length % across) cells.push('<td></td>');
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += across) rows.push(`<tr>${cells.slice(i, i + across).join('')}</tr>`);
  const rounds = n ? `<p class="lab">${esc(t('paper.rounds'))}</p><table class="rounds${n > 24 ? ' small' : ''}">${rows.join('')}</table>` : '';
  const money = withRate && s.amount !== null ? line(t('purchase.ratePerKg'), esc(kg2(s.rate_per_kg ?? 0))) + line(t('slips.amount'), esc(kg2(s.amount)), 'net') : '';
  return `<div class="half">
<div class="top"><b>${esc(company ?? '')}</b><span>${esc(copy)}</span></div>
<h1>${esc(paperTitle(s, t))}</h1>
<table class="two"><tr><td><table class="meta">${pair(t('paper.farmer'), f?.full_name)}${pair(t('paper.plot'), s.plot_name)}${pair(t('grower.village'), f?.village)}${pair(t('trace.mhCode'), s.slip_mh || f?.mh_code)}</table></td>
<td><table class="meta">${pair(t('paper.date'), formatTimestamp(s.received_timestamp))}${pair(t('weightSlip.vehicleNumber'), s.vehicle_number)}${pair(t('paper.lot'), s.lot)}</table></td></tr></table>
${rounds}
<table class="sum">${line(t('weightSlip.crateCount'), esc(count(s.addedCrates)))}${line(t('slips.gross'), kg(w.gross))}${line(t('slips.tareSum', { crates: count(s.addedCrates), one: count(s.tare_weight_kg) }), `− ${kg(w.empty)}`)}${line(t('slips.after'), kg(w.after))}${line(t('slips.katla', { pct: count(s.deduction_pct ?? 0) }), `${w.katla < 0 ? '+' : '−'} ${kg(Math.abs(w.katla))}`)}${line(t('paper.net'), kg(w.net), 'net')}${money}</table>
<table class="sign"><tr><td>${esc(t('paper.signFarmer'))}</td><td>${esc(t('paper.signWeigher'))}</td></tr></table>
</div>`;
}

/** Two copies of one slip on one upright A4 page, with a line to tear along. */
export function slipPairHtml(s: SlipRow, o: { company: string; withRate: boolean }, t: T): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(paperTitle(s, t))}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  body { font-family: Helvetica, Arial, sans-serif; color: #222; font-size: 9.5pt; margin: 0; }
  .half { height: 140mm; padding: 9mm 14mm 5mm; box-sizing: border-box; overflow: hidden; position: relative; page-break-inside: avoid; }
  .cut { border-top: 0.3mm dashed #777; height: 0; }
  .top { display: flex; justify-content: space-between; }
  h1 { font-size: 14pt; margin: 1mm 0 2mm; }
  table { border-collapse: collapse; }
  .two { width: 100%; } .two > tbody > tr > td { width: 50%; padding: 0; vertical-align: top; }
  .meta th { text-align: left; font-weight: 400; color: #555; padding: 0.4mm 4mm 0.4mm 0; vertical-align: top; }
  .meta td { padding: 0.4mm 0; font-weight: 600; }
  .lab { margin: 2mm 0 0.8mm; color: #555; }
  .rounds { width: 100%; table-layout: fixed; } .rounds td { border: 0.2mm solid #999; padding: 0.6mm 1.2mm; white-space: nowrap; overflow: hidden; }
  .rounds span { color: #777; } .small td { font-size: 7pt; padding: 0.3mm 0.8mm; }
  .sum { width: 100%; margin-top: 2.5mm; } .sum td { border-bottom: 0.2mm solid #bbb; padding: 0.7mm 0; } .n { text-align: right; white-space: nowrap; }
  .net td { font-weight: 700; font-size: 11pt; }
  .sign { width: calc(100% - 28mm); position: absolute; bottom: 6mm; left: 14mm; } .sign td { width: 50%; color: #555; }
</style></head><body>${half(s, null, false, t('paper.farmerCopy'), t)}<div class="cut"></div>${half(s, o.company, o.withRate, t('paper.ourCopy'), t)}</body></html>`;
}

/** Days shown on papers. */
export const paperDay = (iso: string) => formatStoredDate(localDay(iso));
