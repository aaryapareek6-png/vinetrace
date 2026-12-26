// Packing material stock (owner, Dec 2026): boxes, punnets, pouches, liners...
// Each material has moves: a delivery (IN), material issued or used (OUT),
// or a count of what is really there (COUNT). A count sets the stock; moves
// after it add or take away. Moves from several phones are put in time order.
// Pure: `node --test` runs it.

import { packKind, packsPerBox } from './packs.ts';
import { boxKgFromText } from './stock.ts';

export type MoveKind = 'IN' | 'OUT' | 'COUNT';

export interface MoveLite {
  kind: MoveKind;
  qty: number;
  moved_at: string;
}

export interface MaterialStock {
  qty: number;
  /** How much more was issued than there was (stock shows 0). */
  short: number;
  lastCount: { qty: number; at: string } | null;
  /** Anything written yet. A new material has no known stock and never warns. */
  known: boolean;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function materialStock(moves: MoveLite[]): MaterialStock {
  const sorted = [...moves].sort((a, b) => (a.moved_at < b.moved_at ? -1 : a.moved_at > b.moved_at ? 1 : 0));
  let qty = 0;
  let lastCount: MaterialStock['lastCount'] = null;
  for (const m of sorted) {
    if (m.kind === 'COUNT') {
      qty = m.qty;
      lastCount = { qty: m.qty, at: m.moved_at };
    } else if (m.kind === 'IN') qty += m.qty;
    else qty -= m.qty;
  }
  qty = r2(qty);
  return { qty: Math.max(0, qty), short: qty < 0 ? -qty : 0, lastCount, known: moves.length > 0 };
}

// ---- Taken off by pallet cards (22 Dec 2026) ----
// Worked out from the pallets each time, never written as moves: correcting
// or deleting a pallet card corrects the stock, and two phones can't take
// the same pallet off twice.

export const MATERIAL_USES = ['BOX_5', 'BOX_4.5', 'BOX_8.2', 'PUNNET', 'POUCH', 'EACH_BOX'] as const;
export type MaterialUse = (typeof MATERIAL_USES)[number];

export interface PackedLine {
  pallet_id: string;
  packed_timestamp: string;
  package_type: string | null;
  boxes: number;
  box_kg: number | null;
}

/** How many of this material the boxes used; null when the card doesn't say enough to know. */
export function usedByLine(use: MaterialUse, l: PackedLine): number | null {
  if (use === 'EACH_BOX') return l.boxes;
  const kg = l.box_kg ?? boxKgFromText(l.package_type);
  if (use === 'PUNNET' || use === 'POUCH') {
    const kind = packKind(l.package_type);
    if (kind === null) return null;
    if (kind !== use) return 0;
    const n = packsPerBox(kind, kg);
    return n === null ? null : n * l.boxes;
  }
  if (kg === null) return null;
  return kg === Number(use.slice(4)) ? l.boxes : 0;
}

export interface PalletUse extends MoveLite {
  kind: 'OUT';
  pallets: number;
}

export interface AutoStock extends MaterialStock {
  /** What each pallet took off, in time order. */
  used: PalletUse[];
  /** Boxes since the last count whose use could not be worked out. */
  unknownBoxes: number;
}

/**
 * Stock from the written moves and the pallets packed since `auto_from`.
 * Pallets before the first written move are left out: nobody knows what
 * the stock was then.
 */
export function stockWithPallets(moves: MoveLite[], m: { used_for?: string | null; auto_from?: string | null }, lines: PackedLine[]): AutoStock {
  const use = MATERIAL_USES.find((u) => u === m.used_for);
  const first = moves.reduce<string | null>((a, v) => (a === null || v.moved_at < a ? v.moved_at : a), null);
  if (!use || !m.auto_from || first === null) return { ...materialStock(moves), used: [], unknownBoxes: 0 };
  const from = m.auto_from > first ? m.auto_from : first;
  const by = new Map<string, PalletUse>();
  const unknown: PackedLine[] = [];
  for (const l of lines) {
    if (l.packed_timestamp < from) continue;
    const n = usedByLine(use, l);
    if (n === null) unknown.push(l);
    else if (n > 0) {
      const u = by.get(l.pallet_id) ?? { kind: 'OUT', qty: 0, moved_at: l.packed_timestamp, pallets: 1 };
      u.qty += n;
      by.set(l.pallet_id, u);
    }
  }
  const used = [...by.values()].sort((a, b) => (a.moved_at < b.moved_at ? -1 : a.moved_at > b.moved_at ? 1 : 0));
  // A pallet saved in the same moment as a count is part of that count.
  const s = materialStock([...used, ...moves]);
  const since = s.lastCount?.at ?? '';
  return { ...s, used, unknownBoxes: unknown.reduce((n, l) => n + (l.packed_timestamp > since ? l.boxes : 0), 0) };
}

/** One row per day, for the history and the report; at the day's last pallet. */
export function usedPerDay(used: PalletUse[], day: (iso: string) => string): PalletUse[] {
  const by = new Map<string, PalletUse>();
  for (const u of used) {
    const d = by.get(day(u.moved_at));
    if (!d) by.set(day(u.moved_at), { ...u });
    else {
      d.qty += u.qty;
      d.pallets += u.pallets;
      if (u.moved_at > d.moved_at) d.moved_at = u.moved_at;
    }
  }
  return [...by.values()];
}

/** The likely use from a material's name; null when it is not clear. */
export function guessUse(name: string): MaterialUse | null {
  const box = /^\s*(5|4\.5|8\.2)\s*kg\s*(box|carton)(es|s)?\s*$/i.exec(name);
  if (box) return `BOX_${box[1]}` as MaterialUse;
  if (/punnet|clamshell/i.test(name)) return 'PUNNET';
  if (/pouch/i.test(name)) return 'POUCH';
  return null;
}

/** Pallets take off single pieces, so stock kept in rolls or bundles would go wrong. */
export function unitFits(use: MaterialUse, unit: string | null): boolean {
  return unit === null || unit === 'pcs' || (unit === 'boxes' && use.startsWith('BOX_'));
}

/** At or under the warning level. No level set: never low. */
export function isLow(qty: number, lowAt: number | null | undefined): boolean {
  return lowAt !== null && lowAt !== undefined && qty <= lowAt;
}

/** A typed quantity: "5,000" → 5000. Empty, negative or not a number → null. */
export function qtyFromText(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Usual units, and names offered when adding a material. */
export const MATERIAL_UNITS = ['pcs', 'boxes', 'rolls', 'kg', 'bundles'] as const;
export const COMMON_MATERIALS = [
  '5 kg box',
  '4.5 kg box',
  '8.2 kg box',
  '500 g punnet',
  'Pouch',
  'Carry bag',
  'Liner bag',
  'SO2 pad',
  'Corner board',
  'Strapping roll',
  'Label',
];
