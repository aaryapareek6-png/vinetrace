// Gathers importer QC reports and our records for the comparison sheet: one
// container, or every container that has a report.

import { getClaimColdChain, getClaimLots, getContainer, getContainerLines, getContainerPallets, getImporterQc, getLotBoxKg } from './db';
import { qcRows, qcWorkbook, type QcRow } from './qcCompare';
import { formatTimestamp } from './format';
import { safeFileName, shareFile, XLSX_UTI } from './share';
import { XLSX_MIME } from './xlsx';

async function rowsFor(dispatchId: string): Promise<QcRow[]> {
  const [container, reports] = await Promise.all([getContainer(dispatchId), getImporterQc(dispatchId)]);
  if (!container || !reports.length) return [];
  const [lots, lines, pallets, coldChain, boxKg] = await Promise.all([
    getClaimLots(dispatchId),
    getContainerLines(dispatchId),
    getContainerPallets(dispatchId),
    getClaimColdChain(dispatchId),
    getLotBoxKg(dispatchId),
  ]);
  return qcRows({ container, reports, lots, lines, pallets, coldChain, boxKg });
}

/** Share the comparison for one container, or for all (null). False when there is no report. */
export async function exportQcComparison(dispatchId: string | null, company: string): Promise<boolean> {
  let rows: QcRow[];
  let name: string;
  if (dispatchId) {
    rows = await rowsFor(dispatchId);
    name = `Importer QC ${rows[0]?.container ?? ''}`;
  } else {
    const ids = [...new Set((await getImporterQc(null)).map((r) => r.dispatch_id))];
    rows = (await Promise.all(ids.map(rowsFor))).flat();
    name = 'Importer QC season';
  }
  if (!rows.length) return false;
  const sub = `${company.trim() || 'VineTrace'}, Made ${formatTimestamp(new Date().toISOString())}`;
  await shareFile(safeFileName(`${name}.xlsx`), qcWorkbook(rows, sub), XLSX_MIME, XLSX_UTI);
  return true;
}
