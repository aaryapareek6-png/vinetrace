import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costWorkbook, DEFAULT_MARKETS, farmerSheet, marketSheet } from './costSheet.ts';
import { workbook } from './xlsx.ts';
import { unzipText } from './zip.ts';

const today = { grapePrice: 146, usdRate: 93, eurRate: 100 };

test('market sheet: no number typed inside a formula (only 1+ for margins)', () => {
  const { sh } = marketSheet(DEFAULT_MARKETS[0], today, 'test');
  for (const [r, c] of sh.cells) {
    if (c && typeof c === 'object' && 'f' in c) {
      const stripped = c.f.replace(/\$?[A-Z]+\$?\d+/g, '').replace(/1\+/g, '');
      assert.doesNotMatch(stripped, /\d/, `${r}: ${c.f}`);
    }
  }
});

test('market sheet: total, per box and freight point at the right rows', () => {
  const { sh, rows } = marketSheet(DEFAULT_MARKETS[0], today, 'test');
  const f = (key: string) => (sh.cells.get(`B${rows[key] + 1}`) as { f: string }).f;
  assert.equal(f('total'), `B${rows.grapeCost + 1}+B${rows.packing + 1}+B${rows.clearing + 1}+B${rows.freight + 1}`);
  assert.equal(f('perBox'), `IFERROR(B${rows.total + 1}/B${rows.boxes + 1},"")`);
  assert.equal(f('freight'), `$B$${rows.freightUsd + 1}*$B$${rows.usdRate + 1}`);
});

test('farmer sheet: empty rows stay blank instead of #DIV/0!', () => {
  const sh = farmerSheet([{ date: '2026-01-20', farmer: 'Test Farmer', kg: 2500, rate: 107 }], 'test', 2);
  const x = unzipText(workbook([sh])).get('xl/worksheets/sheet1.xml')!;
  assert.match(x, /<f>IF\(C8=&quot;&quot;,&quot;&quot;,C8\*D8\+E8\)<\/f>/);
  assert.match(x, /<f>IF\(C9=&quot;&quot;,&quot;&quot;,IFERROR\(L9\/H9,&quot;&quot;\)\)<\/f>/);
  assert.match(x, /<f>SUM\(C8:C10\)<\/f>/);
});

test('cost workbook: a sheet per market plus farmer purchases', () => {
  const files = unzipText(costWorkbook(DEFAULT_MARKETS, today, [], 'test'));
  const wb = files.get('xl/workbook.xml')!;
  for (const n of ['Costs EU', 'Costs Russia', 'Costs UAE', 'Farmer purchases']) assert.match(wb, new RegExp(`name="${n}"`));
});
