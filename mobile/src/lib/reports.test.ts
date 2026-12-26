import { test } from 'node:test';
import assert from 'node:assert/strict';
import { palletStatus, registerWorkbook, weekKey, weekOf, type RegisterDbRow } from './reports.ts';
import { unzipText } from './zip.ts';

const base: RegisterDbRow = {
  pallet_id: 'p1', pallet_number: '01', packed_timestamp: '2025-01-15T06:00:00Z', antiroom_notes: null, grade_category: 'EU_PREMIUM',
  size_code: 'L', boxes: 120, l_code: 'L-0304', lot_number: null, lot_ggn: '4000000000001', lot_mh: null, farmer_name: 'Test Farmer',
  farmer_mh: 'MH-99-00-000-001', farmer_ggn: null, grape_variety: 'Thompson Seedless', lab_sample_id: null, buyer: 'Buyer BV',
  order_country: 'EU', box_kg: 5, box_label: null, pack_style: 'PUNNET', pallet_position: 15, container_number: null,
  destination_market: null, invoice_number: null, loading_date: null, approved_at: null, pc_temp: null, pc_exit_temp: null,
  pc_in: null, pc_out: null, pc_moisture: null, cs_temp: null, cs_in: null, cs_moisture: null,
};

test('weeks run Monday to Sunday with ISO numbers', () => {
  assert.deepEqual(weekOf(new Date(2025, 0, 15)), { from: '2025-01-13', to: '2025-01-19', year: 2025, week: 3 });
  assert.deepEqual(weekOf(new Date(2024, 11, 30)), { from: '2024-12-30', to: '2025-01-05', year: 2025, week: 1 });
  assert.equal(weekOf(new Date(2025, 0, 19)).week, 3); // Sunday stays in its week
  assert.equal(weekKey('2025-01-15'), '2025-W03');
  assert.equal(weekKey(null), '');
});

test('pallet status follows the pallet along', () => {
  assert.equal(palletStatus(base), 'Packed');
  assert.equal(palletStatus({ ...base, pc_in: '2025-01-15T08:00:00Z' }), 'Pre-cooling');
  assert.equal(palletStatus({ ...base, pc_in: 'x', cs_in: 'y' }), 'Cold store');
  assert.equal(palletStatus({ ...base, container_number: 'ABCU1234567' }), 'Loaded');
  assert.equal(palletStatus({ ...base, container_number: 'ABCU1234567', approved_at: 'z' }), 'Dispatched');
});

test('register: only the chosen columns, in order; weekly totals as SUMIF', () => {
  const shipped = [
    { container_number: 'ABCU1234567', loading_date: '2025-01-15', pallet_count: 21, box_count: 2496 },
    { container_number: 'ABCU7654321', loading_date: '2025-01-16', pallet_count: 20, box_count: 2400 },
  ] as never[];
  const files = unzipText(registerWorkbook([base, { ...base, pallet_id: 'p2', pallet_number: '02', boxes: 80 }], shipped, {
    company: 'VineTrace', period: 'Week 003, 2025', columns: ['pallet', 'boxes', 'nope', 'ggn'], made: 'Made today',
  }));
  const reg = files.get('xl/worksheets/sheet1.xml')!;
  assert.match(reg, /<c r="A4" s="3" t="inlineStr"><is><t xml:space="preserve">Pallet no\.<\/t>/);
  assert.match(reg, /<c r="B4" s="3" t="inlineStr"><is><t xml:space="preserve">Boxes<\/t>/);
  assert.match(reg, /<c r="C4" s="3" t="inlineStr"><is><t xml:space="preserve">GGN<\/t>/);
  assert.doesNotMatch(reg, /D4/);
  assert.match(reg, /<f>SUM\(B5:B6\)<\/f><v>200<\/v>/);
  const sum = files.get('xl/worksheets/sheet2.xml')!;
  assert.match(sum, /<f>COUNTIF\(\$A\$5:\$A\$6,A\d+\)<\/f><v>2<\/v>/);
  assert.match(sum, /<f>SUMIF\(\$A\$5:\$A\$6,A\d+,\$H\$5:\$H\$6\)<\/f><v>4896<\/v>/);
  const lots = files.get('xl/worksheets/sheet3.xml')!;
  assert.match(lots, /L-0304/);
  assert.match(lots, /<f>SUM\(I5:I5\)<\/f><v>200<\/v>/);
});
