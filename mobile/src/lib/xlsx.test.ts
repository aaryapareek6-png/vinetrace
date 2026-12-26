import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, unzipText, utf8 } from './zip.ts';
import { col, excelDate, put, sheet, table, workbook } from './xlsx.ts';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(utf8('123456789')), 0xcbf43926);
});

test('column letters', () => {
  assert.deepEqual([col(0), col(25), col(26), col(27), col(701), col(702)], ['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
});

test('excel dates: a day and a local time', () => {
  assert.equal(excelDate('2025-01-15'), 45672);
  assert.equal(excelDate(new Date(2025, 0, 15, 12, 0, 0)), 45672.5);
  assert.equal(excelDate('not a date'), null);
});

test('a table: header, typed cells, long codes as text, totals as SUM', () => {
  const sh = sheet('Pallets: 2025/26');
  const rows = [
    { ggn: '4059999000021', boxes: 120, date: '2025-01-15' },
    { ggn: '4059999000022', boxes: 80, date: '2025-01-16' },
  ];
  table(sh, {
    title: 'Pallet register',
    subtitle: 'Week 3',
    columns: [
      { header: 'GGN', width: 16, value: (r) => r.ggn, style: 'code' },
      { header: 'Date', width: 12, value: (r) => r.date, style: 'date' },
      { header: 'Boxes', width: 8, value: (r) => r.boxes, sum: true },
    ],
    rows,
  });
  const files = unzipText(workbook([sh]));
  for (const f of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', '_rels/.rels']) assert.ok(files.has(f), f);
  const x = files.get('xl/worksheets/sheet1.xml')!;
  assert.match(files.get('xl/workbook.xml')!, /name="Pallets  2025 26"/);
  assert.match(x, /<c r="A5" s="8" t="inlineStr"><is><t xml:space="preserve">4059999000021<\/t>/);
  assert.match(x, /<c r="B5" s="7"><v>45672<\/v><\/c>/);
  assert.match(x, /<c r="C7" s="10"><f>SUM\(C5:C6\)<\/f><v>200<\/v><\/c>/);
  assert.match(x, /<pane ySplit="4" topLeftCell="A5"/);
  assert.match(x, /<autoFilter ref="A4:C6"\/>/);
});

test('text is escaped, and odd characters dropped', () => {
  const sh = sheet('S');
  put(sh, 0, 0, 'Fresh & <Co> "BV"\u0001');
  put(sh, 1, 0, { f: 'A1&"x"' });
  const x = unzipText(workbook([sh])).get('xl/worksheets/sheet1.xml')!;
  assert.match(x, /Fresh &amp; &lt;Co&gt; &quot;BV&quot;<\/t>/);
  assert.match(x, /<f>A1&amp;&quot;x&quot;<\/f>/);
});
