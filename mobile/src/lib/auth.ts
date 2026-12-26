// Logging in on this phone: owner set-up, login, staying logged in, the
// owner's recovery code. Rules are in access.ts; rows in db.ts (people).
// With sync on (supabase.ts), the server login (cloudAuth.ts) rides along:
// the phone's own check keeps offline log-in working; a person new to this
// phone, or whose password changed on another phone, logs in online once.

import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import {
  addPerson,
  countPeople,
  getPerson,
  getPersonForLogin,
  listPeople,
  getSetting,
  setPersonPassword,
  setSetting,
  savePersonFromServer,
} from './db';
import { SYNC_ENABLED } from './supabase';
import { leaveServer, serverLogIn, serverLogOut, haveServerLogIn, staffAdmin, type StaffProblem } from './cloudAuth';
import { newSurveyId } from './id';
import {
  afterWrongTry,
  type FailState,
  hashPassword,
  idleTooLong,
  lockedUntil,
  MIN_ADMIN_PASSWORD,
  NO_FAILS,
  normCode,
  normUsername,
  recoveryCode,
  type Person,
} from './access';

const SESSION = 'session.person_id';
const RECOVERY = 'owner.recovery_hash';
const LAST_ACTIVE = 'session.last_active';
const failKey = (who: string) => `login.fails.${who}`;

// Wrong tries, kept per username (and one count for the recovery code).
async function lockFor(who: string): Promise<number | null> {
  return lockedUntil(await getSetting<FailState>(failKey(who), NO_FAILS), Date.now());
}
async function noteWrongTry(who: string): Promise<void> {
  await setSetting(failKey(who), afterWrongTry(await getSetting<FailState>(failKey(who), NO_FAILS), Date.now()));
}
const clearWrongTries = (who: string) => setSetting(failKey(who), NO_FAILS);

async function startSession(personId: string): Promise<void> {
  await setSetting(SESSION, personId);
  await touchSession();
}

/** The person used the app just now (keeps the idle log-out away). */
export const touchSession = () => setSetting(LAST_ACTIVE, new Date().toISOString());

/** A new owner recovery code; the old one stops working. Returned to show once. */
async function newRecoveryCode(): Promise<string> {
  const bytes = Crypto.getRandomBytes(16);
  let i = 0;
  const code = recoveryCode((n) => bytes[i++ % bytes.length] % n);
  const salt = newSalt();
  await setSetting(RECOVERY, { salt, hash: await hashPassword(normCode(code), salt, digest) });
  return code;
}

const digest = (s: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s);
const newSalt = () => Crypto.randomUUID().replace(/-/g, '');

export async function passwordFields(password: string): Promise<{ password_hash: string; salt: string }> {
  const salt = newSalt();
  return { salt, password_hash: await hashPassword(password, salt, digest) };
}

export const needsOwnerSetup = async () => (await countPeople()) === 0;

/** A refusal from the server's staff function; `code` names the message (login.server.*). */
export class ServerProblem extends Error {
  constructor(public code: StaffProblem) {
    super(code);
  }
}

/** Create the owner; returns the recovery code to show once. */
export async function setUpOwner(fullName: string, username: string, password: string): Promise<{ person: Person; code: string }> {
  if (!(await needsOwnerSetup())) throw new Error('The main Admin is already set up.');
  if (password.length < MIN_ADMIN_PASSWORD) throw new Error(`Password: at least ${MIN_ADMIN_PASSWORD} characters.`);
  // With sync on, the company's first main Admin is made on the server first
  // (needs signal; refused if the company already has people).
  let person_id: string | undefined;
  if (SYNC_ENABLED) {
    person_id = newSurveyId();
    const problem = await staffAdmin({ action: 'bootstrap', person_id, username: normUsername(username), full_name: fullName.trim(), password });
    if (problem) throw new ServerProblem(problem);
    await serverLogIn(username, password);
  }
  const id = await addPerson({ full_name: fullName, username, duties: '', is_owner: true, person_id, ...(await passwordFields(password)) }, fullName.trim());
  const code = await newRecoveryCode();
  await startSession(id);
  return { person: (await getPerson(id))!, code };
}

export type LoginResult = { person: Person } | { error: 'wrong' | 'blocked' | 'noSignal' } | { error: 'locked'; until: number };

export async function logIn(username: string, password: string): Promise<LoginResult> {
  const who = normUsername(username);
  const until = await lockFor(who);
  if (until) return { error: 'locked', until };
  const row = await getPersonForLogin(username);
  // A person fetched from the server has no password on this phone yet ('').
  const localOk = !!row && row.password_hash !== '' && (await hashPassword(password, row.salt, digest)) === row.password_hash;
  if (!localOk && SYNC_ENABLED) {
    // New to this phone, or the password was changed on another phone.
    const s = await serverLogIn(username, password);
    if ('person' in s) {
      if (!s.person.active) {
        await serverLogOut();
        return { error: 'blocked' };
      }
      const f = await passwordFields(password);
      await savePersonFromServer(s.person, f.password_hash, f.salt);
      await clearWrongTries(who);
      await startSession(s.person.person_id);
      return { person: (await getPerson(s.person.person_id))! };
    }
    // Not known on this phone and no signal: say so instead of "wrong".
    if (s.error === 'noSignal' && (!row || row.password_hash === '')) return { error: 'noSignal' };
  }
  // The same answer for an unknown name and a wrong password.
  if (!row || !localOk) {
    await noteWrongTry(who);
    const now = await lockFor(who);
    return now ? { error: 'locked', until: now } : { error: 'wrong' };
  }
  if (!row.active) return { error: 'blocked' };
  await clearWrongTries(who);
  await startSession(row.person_id);
  if (SYNC_ENABLED) void linkServer(row.person_id, username, password);
  return { person: (await getPerson(row.person_id))! };
}

const SERVER_PROBLEM = 'server.loginProblem';

/**
 * After an offline-style log-in: get the server login for the same person in
 * the background. No signal: tried again at the next log-in. Refused (the
 * password was changed on another phone): noted, so Home can say so.
 */
async function linkServer(personId: string, username: string, password: string): Promise<void> {
  const s = await serverLogIn(username, password);
  if ('person' in s) {
    if (s.person.person_id !== personId) {
      await serverLogOut();
      await setSetting(SERVER_PROBLEM, 'notStaff');
      return;
    }
    const f = await passwordFields(password);
    await savePersonFromServer(s.person, f.password_hash, f.salt);
    await setSetting(SERVER_PROBLEM, null);
  } else if (s.error !== 'noSignal') {
    await setSetting(SERVER_PROBLEM, s.error);
  }
}

/** Why sending and fetching can't run for this person, if the server refused the login. */
export const serverLoginProblem = () => getSetting<string | null>(SERVER_PROBLEM, null);

/** The person still logged in on this phone, unless since blocked or removed. */
export async function currentPerson(): Promise<Person | null> {
  const id = await getSetting<string | null>(SESSION, null);
  if (!id) return null;
  if (idleTooLong(await getSetting<string | null>(LAST_ACTIVE, null), Date.now())) {
    await setSetting(SESSION, null);
    return null;
  }
  const p = await getPerson(id);
  if (!p || !p.active) {
    await setSetting(SESSION, null);
    return null;
  }
  return p;
}

/**
 * The practice copy on the laptop opens without a login, as the main Admin
 * (made up if there is none). Only in the development version, at the
 * laptop's own address, with no server: __DEV__ is false in every published
 * build, so there this is only currentPerson(). Log out still shows the login
 * page, until the page is opened again.
 */
export async function personAtStart(): Promise<Person | null> {
  const p = await currentPerson();
  if (p || !__DEV__ || SYNC_ENABLED || Platform.OS !== 'web') return p;
  if (!['localhost', '127.0.0.1'].includes(window.location?.hostname)) return null;
  const admin = (await listPeople()).find((x) => x.is_owner && x.active);
  const id = admin?.person_id ?? (await addPerson({ full_name: 'Practice Admin', username: 'practice', duties: '', is_owner: true, ...(await passwordFields(newSalt())) }, 'Practice'));
  await startSession(id);
  return getPerson(id);
}

export async function logOut(): Promise<void> {
  await setSetting(SESSION, null);
  // The next person on this phone must not send as this one.
  if (SYNC_ENABLED) {
    await setSetting(SERVER_PROBLEM, null);
    await leaveServer();
  }
}

/**
 * Owner forgot the password: the recovery code lets them set a new one.
 * The used code stops working and a new one is returned, to show once.
 */
export async function recoverOwner(
  username: string,
  code: string,
  newPassword: string
): Promise<{ person: Person; code: string; serverUpdated: boolean } | { error: 'wrong' } | { error: 'locked'; until: number }> {
  const until = await lockFor('recovery');
  if (until) return { error: 'locked', until };
  const row = await getPersonForLogin(username);
  const saved = await getSetting<{ salt: string; hash: string } | null>(RECOVERY, null);
  if (!row || !row.is_owner || !saved || (await hashPassword(normCode(code), saved.salt, digest)) !== saved.hash) {
    await noteWrongTry('recovery');
    const now = await lockFor('recovery');
    return now ? { error: 'locked', until: now } : { error: 'wrong' };
  }
  if (newPassword.length < MIN_ADMIN_PASSWORD) throw new Error(`Password: at least ${MIN_ADMIN_PASSWORD} characters.`);
  const f = await passwordFields(newPassword);
  await setPersonPassword(row.person_id, f.password_hash, f.salt, row.full_name);
  await clearWrongTries('recovery');
  await clearWrongTries(normUsername(username));
  const fresh = await newRecoveryCode();
  await startSession(row.person_id);
  // The server password follows, if this phone still has a server login.
  let serverUpdated = true;
  if (SYNC_ENABLED) {
    serverUpdated = (await haveServerLogIn()) && (await staffAdmin({ action: 'setPassword', person_id: row.person_id, password: newPassword })) === null;
  }
  return { person: (await getPerson(row.person_id))!, code: fresh, serverUpdated };
}
