// Container destinations that need Europe's rules (GGN, a lab report passed
// for Europe), matched in the free-text destination box. The UK, Norway and
// Switzerland are not in the EU but buy to the same rules, and the grade is
// "Europe or UK", so they count too.

const EUROPE_WORDS = [
  'europe', 'eu', 'netherlands', 'holland', 'rotterdam', 'germany', 'france', 'belgium', 'spain', 'italy',
  'poland', 'denmark', 'sweden', 'finland', 'ireland', 'austria', 'portugal', 'greece', 'czech', 'romania',
  'hungary', 'bulgaria', 'croatia', 'slovakia', 'slovenia', 'lithuania', 'latvia', 'estonia', 'luxembourg',
  'malta', 'cyprus',
  // Same rules, outside the EU.
  'uk', 'britain', 'england', 'scotland', 'wales', 'london', 'norway', 'switzerland',
];

/** Phrases of two words, checked on the whole text. */
const EUROPE_PHRASES = ['united kingdom', 'great britain'];

export function isEuDestination(destination: string | null | undefined): boolean {
  const text = (destination ?? '').toLowerCase();
  const words = text.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => EUROPE_WORDS.includes(w))) return true;
  // "U.K." and "U K" split into single letters.
  if (/(^|[^a-z])u[^a-z]*k([^a-z]|$)/.test(text)) return true;
  const joined = words.join(' ');
  return EUROPE_PHRASES.some((p) => joined.includes(p));
}
