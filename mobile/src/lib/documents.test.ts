import { test } from 'node:test';
import assert from 'node:assert/strict';
import { farmerDoc, lotDoc, materialsDoc, stockDoc } from './documents.ts';

const lot = {
  inward_lot_id: 'L1', harvest_id: 'H1', vehicle_number: 'MH15PR0001', crate_count: 25,
  gross_weight_kg: 530, tare_weight_kg: 1.2, net_weight_kg: 500, deduction_pct: 7,
  l_code: 'PRAC-500', lot_number: 'PRAC-500', slip_number: 'P500',
  received_timestamp: '2026-12-21T09:00:00.000Z', farmer_full_name: 'Practice Farmer',
  farmer_village: 'Pimpalgaon', farmer_ggn_number: '4059999000023', lab_name: 'Lab A',
  packed_kg: 530, unweighed_boxes: 0, rejected_kg: 0,
} as never;

const line = { pallet_id: 'P1', pallet_number: '1', boxes: 106, box_kg: 5, size_code: 'L', packed_timestamp: '2026-12-21T10:00:00.000Z', l_code: 'PRAC-500' } as never;
const container = { dispatch_id: 'C1', container_number: 'TEST1234567', loading_date: '2026-12-22', destination_market: 'Netherlands' } as never;

const all = (d: ReturnType<typeof lotDoc>) => JSON.stringify(d);

test('lot record: weight slip, grower, pallets, containers and stock', () => {
  const d = lotDoc({ lot, qc: [], lines: [line], containers: [container], made: 'Made today', company: 'VineTrace' });
  assert.equal(d.title, 'Lot record PRAC-500');
  const s = all(d);
  for (const want of ['P500', 'MH15PR0001', 'Practice Farmer', '4059999000023', 'TEST1234567', 'Netherlands', ',106,', '530 kg']) {
    assert.ok(s.includes(want), `missing ${want}`);
  }
  // The owner's over-packing case is written on the record.
  assert.match(s, /30 kg more than came in/);
});

test('lot record with nothing packed has no pallet table', () => {
  const d = lotDoc({ lot: { ...(lot as object), packed_kg: 0 } as never, qc: [], lines: [], containers: [], made: '', company: '' });
  assert.ok(!d.sections.some((s) => s.title === 'Pallets' && s.table?.rows.length));
});

test('farmer record lists lots with net weight and pallets', () => {
  const farmer = { farmer_id: 'F1', full_name: 'Practice Farmer', village: 'Pimpalgaon', mh_code: null, ggn_number: '4059999000023', phone_number: '9800000000' } as never;
  const d = farmerDoc({ farmer, surveys: [], lots: [lot], lines: [line], containers: [container], made: '', company: '' });
  assert.equal(d.title, 'Farmer record Practice Farmer');
  const s = JSON.stringify(d);
  assert.ok(s.includes('PRAC-500') && s.includes('500') && s.includes('TEST1234567'));
  // A missing MH code is said plainly, not left blank.
  assert.ok(s.includes('Not given yet'));
});

test('the lab sample reaches the lot and farmer papers', () => {
  const sample = { sample_id: 'L1', survey_id: 'S1', sample_date: '2026-12-22', reg_4b: '4B-1', mh_code: 'MH9', slip_no: 'SL-7', seal_1: 'A1', seal_2: 'A2', seal_3: null, seal_4: null, recorded_by: 'Practice' } as never;
  const farmer = { farmer_id: 'F1', full_name: 'Practice Farmer' } as never;
  const papers = [
    all(lotDoc({ lot, sample, qc: [], lines: [], containers: [], made: '', company: '' })),
    all(farmerDoc({ farmer, surveys: [], samples: [sample], lots: [], lines: [], containers: [], made: '', company: '' })),
  ];
  for (const p of papers) for (const want of ['4B-1', 'SL-7', 'A1, A2', '22 Dec 2026']) assert.ok(p.includes(want), want);
});

test('the packing decision is on the lot paper', () => {
  const plan = { belts: '1, 2', packs: '4.5 kg pouch', sticker: 'WITHOUT', note: null, recorded_by: 'Practice Lead' } as never;
  const s = all(lotDoc({ lot, plan, qc: [], lines: [], containers: [], made: '', company: '' }));
  for (const want of ['1, 2', '4.5 kg pouch', 'Without sticker', 'Practice Lead']) assert.ok(s.includes(want), want);
});

test('the gate pass is on the lot paper', () => {
  const pass = { pass_no: '0007', lab_seal: 'A9', driver_name: 'Practice Driver' } as never;
  const s = all(lotDoc({ lot, pass, qc: [], lines: [], containers: [], made: '', company: '' }));
  for (const want of ['0007', 'A9', 'Practice Driver']) assert.ok(s.includes(want), want);
});

test('stock report: totals and one row per lot', () => {
  const d = stockDoc({ groups: [[lot], [{ ...(lot as object), l_code: 'B', net_weight_kg: 1000, packed_kg: 400, rejected_kg: 10 } as never]], label: 'Last 14 days', made: '', company: '' });
  const t = d.sections.find((s) => s.table)!.table!;
  assert.equal(t.rows.length, 2);
  // Came in, packed and its %, rejected and its %, still here.
  assert.deepEqual(t.foot?.slice(-6), [1500, 930, 62, 10, 0.7, 560]);
});

test("one farmer's lots are one row of the stock report and add up on the lot paper", () => {
  const a = { ...(lot as object), inward_lot_id: 'A', l_code: 'A', farmer_id: 'F1' } as never;
  const b = { ...(lot as object), inward_lot_id: 'B', l_code: 'B', farmer_id: 'F1', packed_kg: 400 } as never;
  const t = stockDoc({ groups: [[b, a]], label: '', made: '', company: '' }).sections[0].table!;
  assert.deepEqual(t.rows, [['B, A', 'Practice Farmer', '21 Dec 2026', 1000, 930, 93, 0, 0, 70]]);
  const s = all(lotDoc({ lot: a, group: [b, a], qc: [], lines: [], containers: [], made: '', company: '' }));
  for (const want of ['B, A', '930 kg (93%)', '70 kg']) assert.ok(s.includes(want), want);
  assert.ok(!s.includes('more than came in'));
  const f = JSON.stringify(farmerDoc({ farmer: { farmer_id: 'F1', full_name: 'Practice Farmer' } as never, surveys: [], lots: [b, a], lines: [], containers: [], made: '', company: '' }));
  assert.ok(f.includes('70 kg (B, A)') && f.includes('with B'));
});

test('packing material report: stock now, then deliveries, issues and counts in the period', () => {
  const box = { material_id: 'M1', name: '5 kg box', unit: 'pcs', low_at: 500, stock: 280, short: 0, low: true, last_count_at: '2026-12-21T16:33:00.000Z', unknown_boxes: 20, used: [
    { kind: 'OUT', qty: 125, moved_at: '2026-12-21T06:00:00.000Z', pallets: 1 },
    { kind: 'OUT', qty: 96, moved_at: '2026-12-21T07:00:00.000Z', pallets: 1 },
    { kind: 'OUT', qty: 999, moved_at: '2026-11-01T07:00:00.000Z', pallets: 1 },
  ] } as never;
  const pouch = { material_id: 'M2', name: 'Pouch', unit: 'pcs', low_at: null, stock: 1200, short: 0, low: false, last_count_at: null, unknown_boxes: 0, used: [] } as never;
  const mv = (kind: string, qty: number, extra: object = {}) =>
    ({ move_id: kind + qty, material_id: 'M1', kind, qty, moved_at: '2026-12-21T16:30:00.000Z', supplier: null, slip_number: null, notes: null, recorded_by: 'VineTrace', ...extra }) as never;
  const d = materialsDoc({
    materials: [box, pouch],
    moves: [mv('IN', 5000, { supplier: 'Practice Supplier', slip_number: 'B-101' }), mv('OUT', 4700, { notes: 'Practice Buyer order' }), mv('COUNT', 280)],
    sinceIso: '2026-12-01T00:00:00.000Z',
    label: 'Last 30 days',
    company: 'VineTrace',
    made: '',
  });
  assert.equal(d.title, 'Packing material');
  const pal = d.sections.find((x) => x.title === 'Used on pallets')!.table!;
  assert.deepEqual(pal.rows.map((r) => r.slice(1)), [['5 kg box', 221, 'pcs', 2]]);
  const stock = d.sections[0].table!;
  assert.deepEqual(stock.rows[0].slice(0, 4), ['5 kg box', 'pcs', 280, 500]);
  assert.equal(stock.rows[0][5], 'Low. 20 boxes not taken off: pack or weight not known');
  assert.equal(stock.rows[1][5], '');
  const s = JSON.stringify(d);
  for (const want of ['Practice Supplier', 'B-101', 'Practice Buyer order', '5000', '4700', 'Deliveries', 'Issued or used', 'Counts']) {
    assert.ok(s.includes(want), `missing ${want}`);
  }
});
