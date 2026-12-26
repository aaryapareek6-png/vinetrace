// Stage 5: loading rules. Pure: no React Native, expo or database imports,
// so `node --test` can run them.

/** Approved once it has an approval time. Containers from before stage 5 have none. */
export function isApproved(c: { approved_at: string | null }): boolean {
  return !!c.approved_at;
}

export type ApprovalWarning = 'noSeal' | 'noPallets' | 'overCapacity' | 'notColdStored';

/** Asked about before approving; never blocks. */
export function approvalWarnings(
  c: { rfid_seal_number: string | null; pallet_count: number },
  capacity: number,
  notColdStored: number
): ApprovalWarning[] {
  const w: ApprovalWarning[] = [];
  if (!c.rfid_seal_number?.trim()) w.push('noSeal');
  if (c.pallet_count === 0) w.push('noPallets');
  if (c.pallet_count > capacity) w.push('overCapacity');
  if (notColdStored > 0) w.push('notColdStored');
  return w;
}

/** The packing list's Note for the mini pallet (English, like the rest of it). */
export function miniText(note: string | null): string {
  return note?.trim() ? `Mini pallet: ${note.trim()}` : 'Mini pallet';
}

// ---------------------------------------------------------------------------
// Positions in the container (owner, Dec 2026): 21 by default, changeable per
// container. Each position shows the pallet number in it.

export const DEFAULT_CAPACITY = 21;

export function capacityOf(c: { pallet_capacity?: number | null }): number {
  return c.pallet_capacity && c.pallet_capacity > 0 ? c.pallet_capacity : DEFAULT_CAPACITY;
}

export interface PositionCell<P> {
  position: number;
  pallet: P | null;
}

/** 1..capacity, plus any position past the end that holds a pallet. */
export function positionCells<P extends { pallet_position: number | null }>(capacity: number, loaded: P[]): PositionCell<P>[] {
  const at = new Map<number, P>();
  for (const p of loaded) if (p.pallet_position) at.set(p.pallet_position, p);
  const last = Math.max(capacity, ...at.keys());
  const out: PositionCell<P>[] = [];
  for (let n = 1; n <= last; n++) if (n <= capacity || at.has(n)) out.push({ position: n, pallet: at.get(n) ?? null });
  return out;
}

/** Where a pallet goes: the spot tapped, else its pallet number, else the first free spot. */
export function choosePosition(loaded: Array<{ pallet_position: number | null }>, palletNumber: string | null, tapped: number | null): number {
  const taken = new Set(loaded.map((p) => p.pallet_position));
  if (tapped && tapped > 0 && !taken.has(tapped)) return tapped;
  const wanted = /^\d+$/.test((palletNumber ?? '').trim()) ? parseInt(palletNumber as string, 10) : NaN;
  if (Number.isFinite(wanted) && wanted > 0 && !taken.has(wanted)) return wanted;
  let n = 1;
  while (taken.has(n)) n++;
  return n;
}
