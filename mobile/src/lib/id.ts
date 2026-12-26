import * as Crypto from 'expo-crypto';

// Section 9 step 2: "Local UUID generated (e.g. loc_survey_98723)".
// This ID is generated on-device and used as the permanent primary key
// both locally and on the server — the field survey table is append-only
// (Section 9's conflict rule: mobile entry always wins, never overwritten),
// so there is no later server-side ID reassignment to reconcile.
//
// Section 8's schema defines survey_id as varchar(32) — a bare UUID with
// the dashes stripped is exactly 32 hex characters, fitting precisely.
// (An earlier "loc_survey_<timestamp>_<random>" format ran 1 character
// over the limit and failed every insert with "value too long for type
// character varying(32)".)
export function newSurveyId(): string {
  return Crypto.randomUUID().replace(/-/g, '');
}
