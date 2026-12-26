import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScore, qcRows, qcWorkbook, type QcContainerInput } from './qcCompare.ts';
import type { ClaimLot } from './claimPack.ts';
import { unzipText } from './zip.ts';

test('score: single, range and junk', () => {
  assert.deepEqual(parseScore('3'), { low: 3, high: 3 });
  assert.deepEqual(parseScore('3 / 4'), { low: 3, high: 4 });
  assert.deepEqual(parseScore('4-3'), { low: 3, high: 4 });
  assert.deepEqual(parseScore('3 to 4'), { low: 3, high: 4 });
  assert.deepEqual(parseScore(''), { low: null, high: null });
});

const lot = (id: string, code: string, farmer: string): ClaimLot => ({
  inward_lot_id: id, lot: code, received_timestamp: '2026-01-10T10:00:00', gate_pulp: 24, sample_brix: 16, net_weight_kg: 2000,
  harvest_time: '2026-01-10T06:00:00', farmer, mh_code: null, ggn: null, variety: 'Thompson Seedless', lab_sample_id: null,
  pcra_status: null, sampling_status: null, boxes: 100, qc_berries_kg: 2, qc_bunch_kg: null, rejection_level: 'LOW',
});

const input = (): QcContainerInput => ({
  container: { container_number: 'ABCU1234567', loading_date: '2026-01-12' },
  reports: [{
    importer_qc_id: 'q1', dispatch_id: 'd1', lot_ids: 'a,b,gone', report_ref: 'R-1', inspected_on: '2026-02-20', inspected_by: 'HDG',
    cartons: 200, score_low: 3, score_high: 4, storage: 'SHORT', issues: 'Berry cracking', brix_avg: 15.1, berry_mm_avg: 18, carton_kg_avg: 5.27,
    pulp_c: 1.4, firm_pct: 70, berry_drop: '0-2%', cracking: 'frequent', shrivel: '0-2%', decay: '0-2 per carton', remarks: null,
    sync_status: 'PENDING_SYNC', created_at: '2026-02-21T10:00:00Z',
  }],
  lots: [lot('a', 'L-1', 'Farmer A'), lot('b', 'L-2', 'Farmer B')],
  lines: [{ pallet_id: 'p1', inward_lot_id: 'a' }, { pallet_id: 'p2', inward_lot_id: 'a' }, { pallet_id: 'p3', inward_lot_id: 'b' }],
  pallets: [{ pallet_id: 'p1', packed_timestamp: '2026-01-11T09:00:00' }, { pallet_id: 'p2', packed_timestamp: '2026-01-10T15:00:00' }, { pallet_id: 'p3', packed_timestamp: null }],
  coldChain: [
    { pallet_id: 'p1', stage: 'PRE_COOLING', exit_temp_celsius: 1.1 },
    { pallet_id: 'p2', stage: 'PRE_COOLING', exit_temp_celsius: 2.3 },
    { pallet_id: 'p2', stage: 'COLD_STORAGE', exit_temp_celsius: 9 },
  ] as never,
  boxKg: { a: 5 },
});

test('rows: one per lot of the report, unknown lots skipped', () => {
  const rows = qcRows(input());
  assert.equal(rows.length, 2);
  const a = rows[0];
  assert.equal(a.lot, 'L-1');
  assert.equal(a.packed, '2026-01-10T15:00:00');
  assert.equal(a.pcEnd, 2.3);
  assert.equal(a.qcKg, 2);
  assert.equal(a.storage, 'Short');
  assert.equal(a.boxKg, 5);
  assert.equal(rows[1].boxKg, null);
  assert.equal(rows[1].pcEnd, null);
});

test('sheet: formulas for days, brix change, overweight and farm averages; poor score flagged', () => {
  const files = unzipText(qcWorkbook(qcRows(input()), 'test'));
  const lots = files.get('xl/worksheets/sheet1.xml')!;
  assert.match(lots, /<f>IF\(OR\(J5=&quot;&quot;,P5=&quot;&quot;\),&quot;&quot;,INT\(P5\)-INT\(J5\)\)<\/f>/);
  assert.match(lots, /<f>IF\(OR\(M5=&quot;&quot;,V5=&quot;&quot;\),&quot;&quot;,V5-M5\)<\/f>/);
  assert.match(lots, /<f>IF\(OR\(Z5=&quot;&quot;,AA5=&quot;&quot;\),&quot;&quot;,AA5\/Z5-1\)<\/f>/);
  assert.match(lots, /<c r="S5" s="19"><v>4<\/v><\/c>/);
  const farms = files.get('xl/worksheets/sheet2.xml')!;
  assert.match(farms, /AVERAGEIF\('Lots compared'!\$E:\$E,A5,'Lots compared'!\$S:\$S\)/);
  assert.match(farms, /Farmer B/);
});
