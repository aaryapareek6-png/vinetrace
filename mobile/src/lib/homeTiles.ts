// The tools on Home, one box per tool, in the order the grapes travel. Boxes
// of one job sit together, and a person gets only the boxes of their own jobs
// (the ones ticked in People and access). Work boxes are the
// logo green, Admins' own are white.
// Pure: `node --test` runs it.

import type { Duty } from './access';
import type { TodoOpen } from '../screens/home/todo';

export type TileKey = 'visits' | 'lab' | 'harvest' | 'plots' | 'pallets' | 'containers' | 'materials' | 'documents' | 'people' | 'slips';
export type TileGroup = { key: 'farm' | 'factory' | 'admin'; tiles: TileKey[] };

interface TileRule {
  key: TileKey;
  /** Any one of these opens it; none: Admins only. */
  duties: Duty[];
  /** Whose work it mainly is, written on the box for Admins. */
  job: Duty[];
  /** Empty until the first farm is saved. */
  farms?: boolean;
}
const GROUPS: Array<{ key: TileGroup['key']; tiles: TileRule[] }> = [
  {
    key: 'farm',
    tiles: [
      { key: 'visits', duties: ['survey'], job: ['survey'], farms: true },
      { key: 'lab', duties: ['lab', 'buying'], job: ['lab'], farms: true },
      { key: 'harvest', duties: ['harvest'], job: ['harvest'], farms: true },
    ],
  },
  {
    key: 'factory',
    tiles: [
      { key: 'plots', duties: ['weighing', 'prices'], job: ['weighing'], farms: true },
      { key: 'slips', duties: ['weighing', 'buying', 'prices', 'reports'], job: ['weighing'] },
      { key: 'materials', duties: ['packing'], job: ['packing'] },
      { key: 'pallets', duties: ['packing', 'cold'], job: ['packing', 'cold'] },
      { key: 'containers', duties: ['containers'], job: ['containers'] },
    ],
  },
  {
    key: 'admin',
    tiles: [
      { key: 'documents', duties: [], job: [] },
      { key: 'people', duties: [], job: [] },
    ],
  },
];

/** The jobs a box belongs to; empty: Admins only. */
export const jobOf = (key: TileKey): Duty[] => GROUPS.flatMap((g) => g.tiles).find((x) => x.key === key)?.job ?? [];

export function homeTiles(who: { owner: boolean; can: (d: Duty) => boolean }, hasFarms: boolean): TileGroup[] {
  return GROUPS.map((g) => ({
    key: g.key,
    tiles: g.tiles.filter((x) => (hasFarms || !x.farms) && (who.owner || x.duties.some(who.can))).map((x) => x.key),
  })).filter((g) => g.tiles.length > 0);
}

/** Jobs waiting behind each tile, from the to-do list. */
export function tileCounts(todo: Array<{ open: TodoOpen }>): Partial<Record<TileKey, number>> {
  const out: Partial<Record<TileKey, number>> = {};
  for (const { open } of todo) {
    const key = tileOf(open);
    if (key) out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

function tileOf(open: TodoOpen): TileKey | null {
  switch (open.kind) {
    case 'visits':
    case 'lab':
    case 'harvest':
      // Lines about no one farm ("some farms have no date yet") are not a job each.
      return open.surveyId ? open.kind : null;
    case 'cold':
    case 'newPallet':
      return 'pallets';
    case 'stage':
      return open.stage === 'pallet' ? 'pallets' : null;
    case 'containers':
    case 'newContainer':
      return 'containers';
    default:
      return null;
  }
}
