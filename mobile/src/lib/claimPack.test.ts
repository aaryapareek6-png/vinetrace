import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimFacts, claimHtml, claimWorkbook, productAge, type ClaimData, type ClaimLot } from './claimPack.ts';
import { unzipText } from './zip.ts';

const lot = (over: Partial<ClaimLot>): ClaimLot => ({
  inward_lot_id: 'l1', lot: 'L-0304', received_timestamp: '2026-01-28T10:00:00', gate_pulp: 24, sample_brix: 17, net_weight_kg: 2000,
  harvest_time: '2026-01-28T06:00:00', farmer: 'Test Farmer', mh_code: 'MH-99-00-000-001', ggn: '4000000000001', variety: 'Thompson Seedless',
  lab_sample_id: 'LAB-1', pcra_status: 'PASSED_EU', sampling_status: 'SAMPLING_EU', boxes: 120, qc_berries_kg: 3, qc_bunch_kg: 1, rejection_level: 'LOW',
  ...over,
});

const data = (over: Partial<ClaimData> = {}): ClaimData => ({
  container: {
    dispatch_id: 'd1', loading_date: '2026-02-02', loading_number: null, destination_market: 'EU', container_number: 'ABCU1234567',
    box_type: null, reefer_set_temp_celsius: 0, fresh_air_vent_cmh: null, logger_1_id: 'LG1', logger_2_id: null, rfid_seal_number: 'S1',
    phytosanitary_cert_number: null, invoice_number: 'AI-001', supervisor_name: null, bill_of_lading: 'BL123', vessel_voyage: null,
    sync_status: 'SYNCED', dispatch_timestamp: '2026-02-02T08:00:00Z', pallet_count: 1, box_count: 120,
  } as never,
  pallets: [{ pallet_id: 'p1', pallet_number: '01', pallet_position: 1, packed_timestamp: '2026-01-29T09:00:00', line_boxes: 120, pulp_temp_celsius: 22 } as never],
  palletLots: { p1: ['L-0304'] },
  lots: [lot({}), lot({ inward_lot_id: 'l2', lot: 'L-0401', harvest_time: '2026-01-31T06:00:00' })],
  coldChain: [{ cold_chain_id: 'c1', pallet_id: 'p1', stage: 'PRE_COOLING', exit_temp_celsius: 1.3, entry_time: '2026-01-29T10:00:00', exit_time: '2026-01-29T16:00:00', moisture_level: 'LOW' } as never],
  buyers: ['Buyer BV'],
  packs: ['5 kg punnet'],
  note: '',
  made: 'Made today',
  ...over,
});

test('product age: harvest to loading, oldest and newest lot', () => {
  assert.deepEqual(productAge(data().lots, '2026-02-02'), { min: 2, max: 5 });
  assert.equal(productAge(data().lots, null), null);
  assert.deepEqual(productAge([lot({ harvest_time: null, received_timestamp: '2026-01-30T10:00:00' })], '2026-02-02'), { min: 3, max: 3 });
});

test('facts skip what is not recorded', () => {
  const transport = claimFacts(data())[1][2];
  assert.ok(transport.some(([k, v]) => k === 'Bill of lading' && v === 'BL123'));
  assert.ok(!transport.some(([k]) => k === 'Vessel / voyage'));
  assert.ok(transport.some(([k, v]) => k === 'Reefer set temperature' && v === '0 °C'));
  const cooling = claimFacts(data())[2][2];
  assert.ok(cooling.some(([k, v]) => k === 'Product age at loading' && v === '2 to 5 days'));
});

test('pdf html escapes text and keeps the owner note', () => {
  const html = claimHtml(data({ note: 'Logger <late> & "warm"', lots: [lot({ farmer: 'A & B' })] }));
  assert.match(html, /A &amp; B/);
  assert.match(html, /Logger &lt;late&gt; &amp; &quot;warm&quot;/);
  assert.match(html, /ABCU1234567/);
});

test('excel: summary, pallets and lots, boxes summed', () => {
  const files = unzipText(claimWorkbook(data()));
  assert.match(files.get('xl/workbook.xml')!, /name="Summary".*name="Pallets".*name="Lots"/s);
  assert.match(files.get('xl/worksheets/sheet3.xml')!, /<f>SUM\(O5:O6\)<\/f><v>240<\/v>/);
});
