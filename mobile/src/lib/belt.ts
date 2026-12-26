// The conveyor belt: a lot is put on a belt, paused, finished. Every tap is
// kept (belt_events); a lot's state is always its latest tap, never a stored
// status. No imports, so `node --test` runs it as is.

export type BeltEventKind = 'ON' | 'PAUSE' | 'FINISH';

/** One tap. seq is the order it was saved in (SQLite rowid). */
export interface BeltEventLite {
  inward_lot_id: string;
  belt_no: number;
  event: BeltEventKind;
  at: string;
  seq: number;
}

/** Where a lot stands: on one or more belts, else its latest tap. */
export interface LotBelts {
  event: BeltEventKind;
  /** The belts it is on now, lowest number first. */
  on: BeltEventLite[];
  /** The tap that says so: the latest "on" while it runs, else the latest of all. */
  tap: BeltEventLite;
}

/** Belt numbers offered. The owner's answer on how many belts is pending. */
export const BELT_COUNT = 4;

const later = (a: BeltEventLite, b: BeltEventLite) => (a.at !== b.at ? a.at > b.at : a.seq > b.seq);

/**
 * A big lot can run on several belts (owner, 22 Dec 2026). Pause stops it on its
 * own belt only; Finished ends the lot on every belt.
 */
export function lotBelts(events: BeltEventLite[]): LotBelts | null {
  if (events.length === 0) return null;
  const inOrder = [...events].sort((a, b) => (later(a, b) ? 1 : -1));
  const byBelt = new Map<number, BeltEventLite>();
  for (const e of inOrder) {
    if (e.event === 'FINISH') byBelt.clear();
    else byBelt.set(e.belt_no, e);
  }
  const on = [...byBelt.values()].filter((e) => e.event === 'ON').sort((a, b) => a.belt_no - b.belt_no);
  const tap = on.length ? on.reduce((x, y) => (later(y, x) ? y : x)) : inOrder[inOrder.length - 1];
  return { event: tap.event, on, tap };
}

/** Belt number -> the lot on it. Two lots on one belt: the later one wins. */
export function beltBoard(lots: Record<string, Pick<LotBelts, 'on'>>): Record<number, string> {
  const winner: Record<number, BeltEventLite> = {};
  for (const e of Object.values(lots).flatMap((l) => l.on)) {
    const cur = winner[e.belt_no];
    if (!cur || later(e, cur)) winner[e.belt_no] = e;
  }
  return Object.fromEntries(Object.entries(winner).map(([belt, e]) => [Number(belt), e.inward_lot_id]));
}

/** What putting a lot on some belts involves: which belts are new to it, and who is stopped there. */
export function planPutOn(
  lotId: string,
  belts: number[],
  lots: Record<string, LotBelts>
): { put: number[]; stop: Array<{ lotId: string; belt: number }>; askFinishedCheck: boolean } {
  const board = beltBoard(lots);
  const put = belts.filter((b) => board[b] !== lotId);
  return {
    put,
    stop: put.flatMap((belt) => (board[belt] ? [{ lotId: board[belt], belt }] : [])),
    askFinishedCheck: lots[lotId]?.event === 'FINISH',
  };
}

/** What the list rules need to know about a lot. */
export interface LotFlags {
  /** Latest belt tap, or null before any. */
  event: BeltEventKind | null;
  /** sent_to_packing_at is set (the first ON sets it; older lots were marked by hand). */
  sentUp: boolean;
  /** Some of its boxes are on a pallet card already. */
  onPallet: boolean;
}

/**
 * On the Packhouse tab: every lot on or paused on a belt — pallet cards fill
 * while a big lot still runs, so boxes on a pallet don't take it off — and
 * lots never tapped that are neither packed nor sent up the old way.
 */
export function listedOnPackhouse(l: LotFlags): boolean {
  if (l.event) return l.event !== 'FINISH';
  return !l.sentUp && !l.onPallet;
}

/** "Put on belt" is offered for any lot not on a belt now, except old sent-up or packed lots never tapped. */
export function canPutOnBelt(l: LotFlags): boolean {
  if (l.event) return l.event !== 'ON';
  return !l.sentUp && !l.onPallet;
}

/** Wraps a tap so a second tap while the first is still saving is ignored. */
export function oneAtATime<A extends unknown[]>(fn: (...args: A) => Promise<void>): (...args: A) => Promise<void> {
  let busy = false;
  return async (...args: A) => {
    if (busy) return;
    busy = true;
    try {
      await fn(...args);
    } finally {
      busy = false;
    }
  };
}
