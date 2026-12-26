// Who may do what. The owner gives each person any mix of duties; the owner
// has every duty plus People, Correct and backup, which are never handed out.
// Pure: `node --test` runs it.

import type { PipelineStageKey } from '../screens/review/stages';

export const DUTIES = [
  'survey',
  'approve',
  'lab',
  'buying',
  'harvest',
  'weighing',
  'belt',
  'packing',
  'cold',
  'containers',
  'farmers',
  'reports',
  'prices',
] as const;
export type Duty = (typeof DUTIES)[number];

export interface Person {
  person_id: string;
  full_name: string;
  username: string;
  /** Comma separated Duty keys. */
  duties: string;
  /** The main Admin (set up first; holds the recovery code). */
  is_owner: number;
  /** A co-admin: the same access as the main Admin, given and taken by the main Admin only. */
  is_admin?: number;
  active: number;
}

type AccessPerson = Pick<Person, 'duties' | 'is_owner'> & { is_admin?: number };

export function dutiesOf(p: Pick<Person, 'duties'>): Duty[] {
  return p.duties
    .split(',')
    .map((d) => d.trim())
    .filter((d): d is Duty => (DUTIES as readonly string[]).includes(d));
}

/** Stored form of a duty list: known keys only, in the fixed order. */
export function dutiesText(list: string[]): string {
  return DUTIES.filter((d) => list.includes(d)).join(',');
}

/** Main Admin or co-admin: every duty, plus People, Correct and backups. */
export const isAdmin = (p: { is_owner: number; is_admin?: number } | null) => !!p?.is_owner || !!p?.is_admin;

export function can(p: AccessPerson | null, duty: Duty): boolean {
  if (!p) return false;
  return isAdmin(p) || dutiesOf(p).includes(duty);
}

export const isOwner = (p: Pick<Person, 'is_owner'> | null) => !!p?.is_owner;

/** Only the main Admin makes someone a co-admin or takes it away. */
export const mayChangeAdmins = (actor: { is_owner: number } | null) => !!actor?.is_owner;

type Who = { person_id: string; is_owner: number; is_admin?: number };

/**
 * May `actor` open and change `target` on the People page? Admins manage
 * staff; only the main Admin manages co-admins; nobody manages the main
 * Admin but themselves. Everyone may change their own name and password.
 */
export function mayEditPerson(actor: Who | null, target: Who): boolean {
  if (!actor || !isAdmin(actor)) return false;
  if (actor.person_id === target.person_id) return true;
  if (target.is_owner) return false;
  if (target.is_admin) return !!actor.is_owner;
  return true;
}

/** The duty each per-farm form needs. */
export const STAGE_DUTY: Record<PipelineStageKey, Duty> = {
  preSampling: 'buying',
  purchase: 'buying',
  preHarvest: 'harvest',
  harvest: 'harvest',
  unloading: 'weighing',
  packhouseQc: 'belt',
  pallet: 'packing',
};

export type TabKey = 'home' | 'survey' | 'review' | 'packhouse' | 'search';

/** The tabs a person sees: Home and Trace always; the others when a duty uses them. */
export function tabsFor(p: AccessPerson | null): TabKey[] {
  const any = (...d: Duty[]) => d.some((x) => can(p, x));
  const tabs: TabKey[] = ['home'];
  // The farmer form is part of the survey.
  if (any('survey', 'farmers')) tabs.push('survey');
  if (any('survey', 'approve', 'lab', 'buying', 'harvest', 'weighing', 'belt', 'packing', 'farmers')) tabs.push('review');
  if (any('belt', 'packing', 'reports', 'prices')) tabs.push('packhouse');
  tabs.push('search');
  return tabs;
}

/** A username as stored and compared: trimmed, lower case. */
export const normUsername = (u: string) => u.trim().toLowerCase();

/** Letters, digits, dot, dash, underscore; 3 to 32 long. */
export function usernameProblem(u: string): 'short' | 'chars' | null {
  const n = normUsername(u);
  if (n.length < 3 || n.length > 32) return 'short';
  if (!/^[a-z0-9._-]+$/.test(n)) return 'chars';
  return null;
}

export const MIN_PASSWORD = 6;
/** Admins can see and change everything, so their passwords must be longer. */
export const MIN_ADMIN_PASSWORD = 8;
export const minPasswordFor = (admin: boolean) => (admin ? MIN_ADMIN_PASSWORD : MIN_PASSWORD);

/** Rounds of SHA-256 over salt + password: slows down guessing a copied hash. */
export const HASH_ROUNDS = 2000;

/** Salted, repeated hash. `digest` is SHA-256 as hex (expo-crypto in the app, node in tests). */
export async function hashPassword(password: string, salt: string, digest: (s: string) => Promise<string>, rounds = HASH_ROUNDS): Promise<string> {
  let h = `${salt}:${password}`;
  for (let i = 0; i < rounds; i++) h = await digest(`${salt}:${h}`);
  return h;
}

/** A recovery code people can write down: 4 groups of 4 letters and digits, no look-alikes. */
export function recoveryCode(random: (n: number) => number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    let s = '';
    for (let i = 0; i < 4; i++) s += chars[random(chars.length)];
    groups.push(s);
  }
  return groups.join('-');
}

/** As typed: spaces, dashes and case ignored. */
export const normCode = (c: string) => c.replace(/[\s-]/g, '').toUpperCase();

// ---------------------------------------------------------------------------
// Too many wrong passwords: the login (or the owner's recovery) is paused.

/** Wrong tries in a row before the pause. */
export const MAX_WRONG_TRIES = 5;
/** How long the pause lasts. */
export const LOCK_MS = 15 * 60 * 1000;
/** Wrong tries further apart than this start counting again. */
export const FAIL_WINDOW_MS = 15 * 60 * 1000;

export interface FailState {
  count: number;
  /** Time of the last wrong try (ms). */
  lastAt: number;
}
export const NO_FAILS: FailState = { count: 0, lastAt: 0 };

export function afterWrongTry(s: FailState, now: number): FailState {
  // Once paused, the next wrong try soon after the pause pauses it again.
  const gap = now - s.lastAt;
  const fresh = s.count >= MAX_WRONG_TRIES ? gap > LOCK_MS + FAIL_WINDOW_MS : gap > FAIL_WINDOW_MS;
  return { count: fresh ? 1 : s.count + 1, lastAt: now };
}

/** When the pause ends (ms), or null when the login may be tried. */
export function lockedUntil(s: FailState, now: number): number | null {
  if (s.count < MAX_WRONG_TRIES) return null;
  const until = s.lastAt + LOCK_MS;
  return now < until ? until : null;
}

// ---------------------------------------------------------------------------
// Not used for a long time: log out, so a lost or lent phone is not left open.

export const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000;

export function idleTooLong(lastActiveIso: string | null, now: number): boolean {
  if (!lastActiveIso) return false;
  return now - new Date(lastActiveIso).getTime() > IDLE_LIMIT_MS;
}
