// Pre-cooling room diagram (owner, Dec 2026): lanes A, B... across, spots
// 1, 2... from the door end to the fans. The Admin sets each room's size;
// the first room starts as A1 to B5. Pure: `node --test` runs it.

import type { ColdStep } from './precool.ts';

export interface RoomLayout {
  room_id: string;
  name: string;
  lanes: number;
  spots: number;
}

/** Used until the Admin saves a room: same id, so its records match later. */
export const DEFAULT_ROOM: RoomLayout = { room_id: 'room-1', name: 'Pre-cooling room 1', lanes: 2, spots: 5 };
export const MAX_LANES = 26;
export const MAX_SPOTS = 20;

export function spotGrid(room: Pick<RoomLayout, 'lanes' | 'spots'>): string[][] {
  const rows: string[][] = [];
  for (let l = 0; l < Math.min(room.lanes, MAX_LANES); l++) {
    const lane = String.fromCharCode(65 + l);
    rows.push(Array.from({ length: Math.min(room.spots, MAX_SPOTS) }, (_, i) => `${lane}${i + 1}`));
  }
  return rows;
}

export function roomProblems(r: { name: string; lanes: number; spots: number }): Array<'name' | 'lanes' | 'spots'> {
  const out: Array<'name' | 'lanes' | 'spots'> = [];
  if (!r.name.trim()) out.push('name');
  if (!Number.isInteger(r.lanes) || r.lanes < 1 || r.lanes > MAX_LANES) out.push('lanes');
  if (!Number.isInteger(r.spots) || r.spots < 1 || r.spots > MAX_SPOTS) out.push('spots');
  return out;
}

export interface RoomPallet {
  pallet_id: string;
  /** "Pallet 12, 21 Jan" for lists; `short` ("12") fits in a square. */
  label: string;
  short: string;
  /** Next step (precool.ts): finish = cooling, again / coldStore = round done, still in the room. */
  step: ColdStep | null;
  /** Spot of its latest pre-cooling round. */
  grid: string | null;
  room_id: string | null;
}

export type SpotState = 'cooling' | 'done' | 'again';
const STATE: Partial<Record<ColdStep, SpotState>> = { finish: 'cooling', coldStore: 'done', again: 'again' };

export interface Occupancy {
  spots: Record<string, Array<RoomPallet & { state: SpotState }>>;
  /** Waiting to go in (packed, not pre-cooled yet). */
  waiting: RoomPallet[];
  /** In pre-cooling for this room (or with no room) but on a spot the map does not have. */
  elsewhere: Array<RoomPallet & { state: SpotState }>;
}

/** `firstRoom`: records from before rooms (no room) count for this room. */
export function roomOccupancy(room: RoomLayout, pallets: RoomPallet[], firstRoom = false): Occupancy {
  const codes = new Set(spotGrid(room).flat());
  const out: Occupancy = { spots: {}, waiting: [], elsewhere: [] };
  for (const p of pallets) {
    if (p.step === 'start') {
      out.waiting.push(p);
      continue;
    }
    const state = p.step ? STATE[p.step] : undefined;
    if (!state) continue;
    const mine = p.room_id === room.room_id || (p.room_id === null && firstRoom);
    const here = { ...p, state };
    if (mine && p.grid && codes.has(p.grid)) (out.spots[p.grid] ??= []).push(here);
    else if (mine || p.room_id === null) out.elsewhere.push(here);
  }
  return out;
}
