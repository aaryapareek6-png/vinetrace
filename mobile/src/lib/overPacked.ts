// The words for a pallet entry that packs more than arrived (owner, 24 Dec 2026).

import { formatAmount } from './checks';
import { lotCode } from './format';
import type { refusedPacking } from './stock';
import type { LotRow } from './types';

type T = (key: string, vars?: Record<string, string | number>) => string;

export function overPackedText(lots: LotRow[], no: NonNullable<ReturnType<typeof refusedPacking>>, t: T): string {
  return t('check.overPacked', {
    lots: lots.map(lotCode).join(', '),
    came: formatAmount(no.cameKg),
    used: formatAmount(no.usedKg),
    over: formatAmount(no.overKg),
    room: formatAmount(no.roomKg),
  });
}
