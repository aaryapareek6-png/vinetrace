// Packing floor (owner, Dec 2026): how much of a lot is packed, rejected and
// still in stock, and when more is packed than came in. Pure:
// `node --test` runs it.

import { localDay } from './packing.ts';
import { netWeightKg } from './weighing.ts';

/** A pallet usually holds 170 boxes; each pallet can say otherwise. */
export const BOXES_PER_PALLET = 170;

/** Kg may be missing up to 5% of the net weight before anything is said. */
export const MISSING_TOLERANCE = 0.05;

export interface PackedLine {
  boxes: number;
  /** Null on lines saved before box weights were kept. */
  box_kg: number | null;
}

export interface LotStock {
  packedKg: number;
  rejectedKg: number;
  /** What came in minus packed minus rejected. Below 0 when over. */
  leftKg: number;
  /** Boxes whose weight is not known (not in packedKg). */
  unweighedBoxes: number;
  /** Packed + rejected is more than came in: another lot got mixed in, or a wrong entry. */
  over: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function lotStock(cameKg: number, lines: PackedLine[], rejectedKg: number): LotStock {
  let packed = 0;
  let unweighed = 0;
  for (const l of lines) {
    if (l.box_kg && l.box_kg > 0) packed += l.boxes * l.box_kg;
    else unweighed += l.boxes;
  }
  const leftKg = r2(cameKg - packed - rejectedKg);
  return {
    packedKg: r2(packed),
    rejectedKg: r2(rejectedKg),
    leftKg,
    unweighedBoxes: unweighed,
    over: cameKg > 0 && leftKg < 0,
  };
}

/** What part of the lot was packed, rejected and is not counted yet, in %. Null when the lot has no weight. */
export function shares(cameKg: number, s: Pick<LotStock, 'packedKg' | 'rejectedKg' | 'leftKg'>): { packed: number; rejected: number; left: number } | null {
  if (!(cameKg > 0)) return null;
  const pct = (kg: number) => Math.round((kg / cameKg) * 1000) / 10;
  return { packed: pct(s.packedKg), rejected: pct(s.rejectedKg), left: pct(s.leftKg) };
}

interface CameIn {
  net_weight_kg: number;
  gross_weight_kg?: number;
  crate_count?: number;
  tare_weight_kg?: number;
}

/**
 * What really came in: the weight after empty crates, before the 7% (owner,
 * 24 Dec 2026: "gross value which is 100%, not 93%"). Slips without the
 * weighing have only the net weight.
 */
export function cameKg(l: CameIn): number {
  return Math.max(l.net_weight_kg, netWeightKg(l.gross_weight_kg ?? 0, l.crate_count ?? 0, l.tare_weight_kg ?? 0));
}

interface WeighedLot extends CameIn {
  packed_kg: number;
  unweighed_boxes: number;
  rejected_kg: number;
  /** How often rejects were weighed for it, 0 kg ("no rejects") included. */
  rejects_weighed: number;
}

const DAY = 24 * 3600 * 1000;

interface FarmerLot {
  farmer_id: string | null;
  received_timestamp: string;
}

/** Days since a fixed day, by the phone's own calendar. */
const dayNo = (iso: string) => Math.round(Date.parse(`${localDay(iso)}T00:00:00Z`) / DAY);

/**
 * One farmer's lots that came the same day, or on days right after each
 * other, are packed as one: their weight counts together (owner, 24 Dec 2026).
 * A lot with no farmer stays alone. Keeps the order given.
 */
export function lotsTogether<L extends FarmerLot>(lots: L[]): L[][] {
  const groupOf = new Map<L, number>();
  const last = new Map<string, { day: number; group: number }>();
  let n = 0;
  const byTime = [...lots].sort((a, b) => Date.parse(a.received_timestamp) - Date.parse(b.received_timestamp));
  for (const l of byTime) {
    const day = dayNo(l.received_timestamp);
    const prev = l.farmer_id ? last.get(l.farmer_id) : undefined;
    const group = prev && day - prev.day <= 1 ? prev.group : n++;
    groupOf.set(l, group);
    if (l.farmer_id) last.set(l.farmer_id, { day, group });
  }
  const out = new Map<number, L[]>();
  for (const l of lots) {
    const g = groupOf.get(l) as number;
    out.set(g, [...(out.get(g) ?? []), l]);
  }
  return [...out.values()];
}

/** Lots counted as one: what came in, and what became of it. */
export function stockOfGroup(lots: Array<CameIn & Omit<WeighedLot, 'rejects_weighed'>>): { cameKg: number } & LotStock {
  const sum = (f: (l: (typeof lots)[number]) => number) => r2(lots.reduce((s, l) => s + f(l), 0));
  const came = sum(cameKg);
  const lines: PackedLine[] = [
    { boxes: 1, box_kg: sum((l) => l.packed_kg) },
    { boxes: sum((l) => l.unweighed_boxes), box_kg: null },
  ];
  // Nothing packed yet is not one box of unknown weight.
  return { cameKg: came, ...lotStock(came, lines[0].box_kg ? lines : lines.slice(1), sum((l) => l.rejected_kg)) };
}

/**
 * EXTRA: packed + rejected is more than came in; said at once. MISSING: less
 * than the net weight by over 5%, said only once every lot is finished on the
 * belt with rejects weighed and boxes on pallets; before that something is
 * always missing.
 */
export function lotBalance(lots: WeighedLot[], finished: boolean): 'EXTRA' | 'MISSING' | null {
  const s = stockOfGroup(lots);
  if (!(s.cameKg > 0)) return null;
  if (s.over) return 'EXTRA';
  const net = lots.reduce((n, l) => n + l.net_weight_kg, 0);
  const used = s.packedKg + s.rejectedKg;
  if (finished && lots.every((l) => l.rejects_weighed > 0) && s.packedKg > 0 && s.unweighedBoxes === 0 && used < net * (1 - MISSING_TOLERANCE)) return 'MISSING';
  return null;
}

/**
 * The owner, 24 Dec 2026: nothing can be packed more than arrived, so such a pallet
 * entry is refused. `addKg` is what the entry adds. An entry that adds nothing
 * is never refused, so a wrong one can always be made smaller.
 */
export function refusedPacking(lots: WeighedLot[], addKg: number): { cameKg: number; usedKg: number; overKg: number; roomKg: number } | null {
  const s = stockOfGroup(lots);
  const overKg = r2(addKg - s.leftKg);
  if (!(s.cameKg > 0) || !(addKg > 0) || overKg <= 0) return null;
  return { cameKg: s.cameKg, usedKg: r2(s.packedKg + s.rejectedKg + addKg), overKg, roomKg: Math.max(0, s.leftKg) };
}

/** Finished on the belt in the last 3 days and its rejects not weighed yet. */
export function rejectsDue(l: { belt_event: string | null; belt_at: string | null; rejects_weighed: number }, now: Date): boolean {
  return l.belt_event === 'FINISH' && !!l.belt_at && !l.rejects_weighed && now.getTime() - Date.parse(l.belt_at) < 3 * DAY;
}

/** Came in during the last 2 days and nobody wrote that it left. */
export function truckInside(l: { truck_in_at: string | null; truck_out_at: string | null }, now: Date): boolean {
  return !!l.truck_in_at && !l.truck_out_at && now.getTime() - Date.parse(l.truck_in_at) < 2 * DAY;
}

export function stockTotals(lots: Array<{ cameKg: number } & LotStock>): { inKg: number; packedKg: number; rejectedKg: number; leftKg: number } {
  const sum = (f: (l: { cameKg: number } & LotStock) => number) => r2(lots.reduce((s, l) => s + f(l), 0));
  return { inKg: sum((l) => l.cameKg), packedKg: sum((l) => l.packedKg), rejectedKg: sum((l) => l.rejectedKg), leftKg: sum((l) => l.leftKg) };
}

export function overPallet(totalBoxes: number, capacity: number | null): boolean {
  return totalBoxes > (capacity && capacity > 0 ? capacity : BOXES_PER_PALLET);
}

/** "5 kg punnet" -> 5; "4,5" -> 4.5; no positive number -> null. */
export function boxKgFromText(text: string | null | undefined): number | null {
  const m = (text ?? '').replace(',', '.').match(/\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The stock of a lot from the figures the phone keeps (db.ts LOT_STOCK_SQL). */
export function stockOfLot(r: CameIn & { packed_kg: number; unweighed_boxes: number; rejected_kg: number }): LotStock {
  const lines: PackedLine[] = [];
  if (r.packed_kg > 0) lines.push({ boxes: 1, box_kg: r.packed_kg });
  if (r.unweighed_boxes > 0) lines.push({ boxes: r.unweighed_boxes, box_kg: null });
  return lotStock(cameKg(r), lines, r.rejected_kg);
}
