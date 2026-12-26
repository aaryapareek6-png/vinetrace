// The packhouse supervisor's decision for a lot (owner, 22 Dec 2026): which
// belt or belts, how it is packed, and with or without sticker. A guide: it
// fills in "Put on belt" and the pallet card, and never blocks anything.
// Pure: `node --test` runs it.

import { packKind } from './packs.ts';
import { boxKgFromText } from './stock.ts';
import type { LotPlanRecord } from './types';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Kept as readable text, so the history reads well too. */
export const PACK_CHOICES = ['5 kg punnet', '4.5 kg punnet', '4.5 kg pouch', '5 kg pouch', '8.2 kg pouch'] as const;
export const STICKERS = ['WITH', 'WITHOUT', 'BOTH'] as const;
export type Sticker = (typeof STICKERS)[number];

const parts = (s: string | null | undefined) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

export const beltsOf = (p: Pick<LotPlanRecord, 'belts'> | null | undefined): number[] =>
  [...new Set(parts(p?.belts).map(Number))].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
export const packsOf = (p: Pick<LotPlanRecord, 'packs'> | null | undefined): string[] => parts(p?.packs);
export const joinParts = (list: Array<string | number>): string | null => list.join(', ') || null;

/** Something is decided about the packing. A lot may also only have its place in the order. */
export const isDecided = (p: Pick<LotPlanRecord, 'belts' | 'packs' | 'sticker' | 'note'> | null | undefined): boolean =>
  !!(p && (p.belts || p.packs || p.sticker || p.note));

/** Lots in the order given (owner, 25 Dec 2026); the ones without a place after them, as they stood. */
export function inRunOrder<L extends { inward_lot_id: string }>(lots: L[], plans: Record<string, Pick<LotPlanRecord, 'run_order'>>): Array<L & { turn: number | null }> {
  const place = (l: L) => plans[l.inward_lot_id]?.run_order ?? null;
  const given = lots.filter((l) => place(l) !== null).sort((a, b) => (place(a) as number) - (place(b) as number));
  // Counted again from 1: the lots before them may have been packed since.
  return [...given.map((l, i) => ({ ...l, turn: i + 1 })), ...lots.filter((l) => place(l) === null).map((l) => ({ ...l, turn: null }))];
}

/** "4.5 kg pouch" in the app's language. */
export function packLabel(pack: string, t: T): string {
  const m = /^(.*) (punnet|pouch)$/.exec(pack);
  return m ? `${m[1]} ${t(`order.style.${m[2].toUpperCase()}`).toLowerCase()}` : pack;
}

/** "Belts 1, 2, 4.5 kg pouch, With sticker"; null when nothing is decided. */
export function planText(p: LotPlanRecord | null | undefined, t: T): string | null {
  if (!p) return null;
  const belts = beltsOf(p);
  return (
    [
      belts.length ? t(belts.length > 1 ? 'plan.belts' : 'belt.name', { n: belts.join(', ') }) : null,
      packsOf(p).map((x) => packLabel(x, t)).join(', ') || null,
      p.sticker ? t(`plan.sticker.${p.sticker}`) : null,
      p.note,
    ].filter(Boolean).join(', ') || null
  );
}

/** Whether to say "make the stickers" when a lot goes on a belt: the first time, unless none are wanted. */
export function askStickers(sticker: string | null | undefined, o: { ranBefore: boolean; before: string | null | undefined }): boolean {
  if (sticker === 'WITHOUT') return false;
  return !o.ranBefore || o.before === 'WITHOUT';
}

/** What the pallet card can start with: only what the decision leaves no doubt about. */
export function cardStart(p: LotPlanRecord | null | undefined): { pack: string | null; label: 'LABELLED' | 'UNLABELLED' | null; askLabel: boolean } {
  const packs = packsOf(p);
  return {
    pack: packs.length === 1 ? packs[0] : null,
    label: p?.sticker === 'WITH' ? 'LABELLED' : p?.sticker === 'WITHOUT' ? 'UNLABELLED' : null,
    // Some with, some without: this pallet's answer is asked, not guessed.
    askLabel: p?.sticker === 'BOTH',
  };
}

/** A card that says the opposite of the decision about the sticker. */
export function stickerDiffers(p: LotPlanRecord | null | undefined, label: string | null | undefined): boolean {
  const want = cardStart(p).label;
  return !!want && !!label && want !== label;
}

/** A card packed in none of the ways decided. Says nothing when either side is unclear. */
export function packDiffers(p: LotPlanRecord | null | undefined, packageType: string): boolean {
  const same = (a: string, b: string) => packKind(a) === packKind(b) && boxKgFromText(a) === boxKgFromText(b);
  const clear = (x: string) => packKind(x) !== null && boxKgFromText(x) !== null;
  const packs = packsOf(p);
  return packs.length > 0 && packs.every(clear) && clear(packageType) && !packs.some((x) => same(x, packageType));
}
