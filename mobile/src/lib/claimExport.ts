// Gathers a container's claim evidence from the phone's records and hands it
// to claimPack.ts for the PDF or the Excel file.

import { getClaimColdChain, getClaimLots, getClaimOrders, getContainer, getContainerLines, getContainerPallets } from './db';
import { claimHtml, claimWorkbook, type ClaimData } from './claimPack';
import { formatTimestamp } from './format';
import { sharePdf } from './packingList';
import { safeFileName, shareFile, XLSX_UTI } from './share';
import { XLSX_MIME } from './xlsx';

export async function buildClaimData(dispatchId: string, note: string): Promise<ClaimData | null> {
  const container = await getContainer(dispatchId);
  if (!container) return null;
  const [pallets, lines, lots, coldChain, orders] = await Promise.all([
    getContainerPallets(dispatchId),
    getContainerLines(dispatchId),
    getClaimLots(dispatchId),
    getClaimColdChain(dispatchId),
    getClaimOrders(dispatchId),
  ]);
  const palletLots: Record<string, string[]> = {};
  for (const l of lines) {
    const code = l.l_code || l.lot_number || '';
    const list = (palletLots[l.pallet_id] ??= []);
    if (code && !list.includes(code)) list.push(code);
  }
  return {
    container, pallets, palletLots, lots, coldChain, ...orders, note,
    made: `Made ${formatTimestamp(new Date().toISOString())}`,
  };
}

export async function exportClaim(dispatchId: string, note: string, kind: 'pdf' | 'xlsx'): Promise<boolean> {
  const d = await buildClaimData(dispatchId, note);
  if (!d) return false;
  const name = safeFileName(`Claim pack ${d.container.container_number}`);
  if (kind === 'pdf') await sharePdf(claimHtml(d), name);
  else await shareFile(`${name}.xlsx`, claimWorkbook(d), XLSX_MIME, XLSX_UTI);
  return true;
}
