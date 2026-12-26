import test from 'node:test';
import assert from 'node:assert/strict';
import { docHtml } from './docLayout.ts';
import { endWarnings, finalSlipDoc, plotsOf } from './plotEnd.ts';
import { checkSlips, type SlipDbRow } from './slipCheck.ts';
import { slipPairHtml, slipSteps } from './weightSlipPaper.ts';
import type { FieldSurveyWithFarmer, GatePassRow, HarvestTripRow, PlotEndRecord } from './types';

const F = { farmer_id: 'f', full_name: 'Test <Farmer>', village: 'V', phone_number: '9', mh_code: 'MH1', ggn_number: '1234567890123' };
const base: SlipDbRow = {
  inward_lot_id: 'a', received_timestamp: '2026-12-20T09:00:00.000Z', slip_number: '0457', lot: 'L1', vehicle_number: 'MH15',
  crate_count: 25, gross_weight_kg: 567.64, tare_weight_kg: 1.2, deduction_pct: 7, net_weight_kg: 500.01, slip_ggn: null, slip_mh: null,
  crates_harvested: 25, sampling_purchase_id: 'p', rate_per_kg: 100, farmer_id: 'f', rounds: [{ crates: 25, kg: 567.64 }], survey_id: 'S1', plot_name: 'Plot 1',
};
const rows = (...x: Partial<SlipDbRow>[]) => checkSlips(x.map((p, i) => ({ ...base, inward_lot_id: String(i), slip_number: String(i + 1), ...p })), [F], true);
const farm = { survey_id: 'S1', pre_harvest_id: 'H1', farmer_full_name: 'Test Farmer', plot_name: 'Plot 1', farmer_village: 'V', inspection_date: '2026-12-01', scheduled_harvest_date: '2026-12-20' } as FieldSurveyWithFarmer;
const end = (x: Partial<PlotEndRecord> = {}) => ({ plot_end_id: 'S1', survey_id: 'S1', ended_date: '2026-12-21', note: null, reopened: 0, ...x }) as PlotEndRecord;
const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.values(v).join('|')})` : k);

test('steps on the slip always add up to its net', () => {
  assert.deepEqual(slipSteps(rows({})[0]), { gross: 567.64, empty: 30, after: 537.64, katla: 37.63, net: 500.01 });
});

test('one page holds both copies, rate only when asked, names made safe', () => {
  const s = rows({})[0];
  const plain = slipPairHtml(s, { company: 'C', withRate: false }, t);
  assert.equal(plain.split('class="half"').length - 1, 2);
  assert.ok(plain.includes('paper.farmerCopy') && plain.includes('paper.ourCopy'));
  assert.ok(plain.includes('Test &lt;Farmer&gt;') && !plain.includes('<Farmer>'));
  assert.ok(!plain.includes('50,001.00') && !plain.includes('purchase.ratePerKg'));
  const [farmers, ours] = slipPairHtml(s, { company: 'Company X', withRate: true }, t).split('class="cut"></div>');
  assert.ok(ours.includes('50,001.00') && ours.includes('Company X'));
  for (const hidden of ['50,001.00', 'purchase.ratePerKg', 'slips.amount', 'Company X']) assert.ok(!farmers.includes(hidden), hidden);
});

test('slips add up under their own plot; other plots and closed ones stay apart', () => {
  const slips = rows({ received_timestamp: '2026-12-22T09:00:00.000Z' }, {}, { survey_id: 'S2' });
  const [p, ...rest] = plotsOf([farm], slips, [], [], []);
  assert.equal(rest.length, 0);
  assert.deepEqual([p.slips.map((s) => s.slip_number), p.crates, p.kg, p.amount, p.end], [['2', '1'], 50, 1000.02, 100002, null]);
  const closed = plotsOf([farm], slips, [], [], [end()])[0];
  assert.equal(closed.late, 1);
  assert.equal(plotsOf([farm], slips, [], [], [end({ reopened: 1 })])[0].end, null);
  assert.equal(plotsOf([farm], rows({ rate_per_kg: null }, {}), [], [], [])[0].amount, null);
});

test('closing asks about trucks still out, trips not weighed and wrong slips', () => {
  const passes = [{ pre_harvest_id: 'H1', cancelled: 0, harvest_id: null, inward_lot_id: null }, { pre_harvest_id: 'H1', cancelled: 1, harvest_id: null, inward_lot_id: null }] as GatePassRow[];
  const trips = [{ pre_harvest_id: 'H1', inward_lot_id: null }, { pre_harvest_id: 'H9', inward_lot_id: null }] as HarvestTripRow[];
  const p = plotsOf([farm], rows({}, { net_weight_kg: 400 }), passes, trips, [])[0];
  assert.deepEqual(endWarnings(p, '2026-12-20'), [{ key: 'trucksOut', n: 1 }, { key: 'toWeigh', n: 1 }, { key: 'slips', n: 1 }]);
  assert.deepEqual(endWarnings(plotsOf([farm], rows({}), [], [], [])[0], '2026-12-01'), [{ key: 'early', n: 1 }]);
});

test('the final slip lists every slip and the total; no money unless asked', () => {
  const p = plotsOf([farm], rows({}, { received_timestamp: '2026-12-21T09:00:00.000Z' }), [], [], [end({ note: 'Done' })])[0];
  const doc = finalSlipDoc(p, { company: 'Company X', made: 'M', withRate: false }, t);
  const table = doc.sections.find((s) => s.table)!.table!;
  assert.equal(table.rows.length, 2);
  assert.equal(table.foot!.at(-1), '1,000.02');
  assert.ok(!doc.subtitle.includes('end.notEnded'));
  const html = docHtml(doc);
  assert.ok(!html.includes('Company X'));
  assert.ok(html.includes('21 Dec 2026') && html.includes('Done') && !html.includes('1,00,002.00'));
  assert.ok(docHtml(finalSlipDoc(p, { company: 'C', made: 'M', withRate: true }, t)).includes('1,00,002.00'));
  assert.ok(finalSlipDoc({ ...p, end: null }, { company: 'C', made: 'M', withRate: false }, t).subtitle.includes('end.notEnded'));
});

test('once a plot is ended its open gate passes no longer count, trips not weighed still do; opened again they are back', () => {
  const passes = [{ pre_harvest_id: 'H1', cancelled: 0, harvest_id: null, inward_lot_id: null }] as GatePassRow[];
  const trips = [{ pre_harvest_id: 'H1', inward_lot_id: null }] as HarvestTripRow[];
  const closed = plotsOf([farm], rows({}), passes, trips, [end()])[0];
  assert.deepEqual([closed.trucksOut, closed.toWeigh], [0, 1]);
  assert.equal(plotsOf([farm], rows({}), passes, trips, [end({ reopened: 1 })])[0].trucksOut, 1);
});
