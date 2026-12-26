// Who is logged in, for every screen: `can('weighing')`, `owner`, the name
// to put in "who did it" fields. See access.ts for the rules.

import React, { createContext, useContext } from 'react';
import { can as canDuty, type Duty, type Person, isAdmin } from './access';
import { setCurrentActor } from './db';

interface AuthValue {
  person: Person | null;
  can: (duty: Duty) => boolean;
  owner: boolean;
  logOut: () => void;
}

const AuthContext = createContext<AuthValue>({ person: null, can: () => false, owner: false, logOut: () => {} });

export function AuthProvider({ person, logOut, children }: { person: Person; logOut: () => void; children: React.ReactNode }) {
  // Every change-history line records who was logged in.
  setCurrentActor(person.full_name, person.person_id);
  const value: AuthValue = { person, can: (d) => canDuty(person, d), owner: isAdmin(person), logOut };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
