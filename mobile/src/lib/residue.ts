// Lab report (spray residue) rules. Pure: no React Native imports, so
// `node --test` can run them. The note itself is drawn by
// components/ResidueWarning.tsx.

export type ResidueLevel = 'info' | 'warn' | 'danger';

/** What to say about a farm's lab report, or null when it is cleared for Europe. */
export function residueNote(
  status: string | null | undefined,
  samplingStatus?: string | null,
): { key: string; level: ResidueLevel } | null {
  switch (status) {
    case 'PASSED_EU':
      return null;
    case 'PASSED_NON_EU':
      // Going to other countries anyway: passed is passed.
      if (samplingStatus === 'SAMPLING_OTHER') return null;
      return { key: 'residue.infoNonEu', level: 'info' };
    case 'FAILED':
      return { key: 'residue.warnFailed', level: 'danger' };
    default:
      // No sample was taken (fruit not for Europe): there is no report to
      // wait for, so nothing is said (stage 6).
      if (samplingStatus === 'NON_SAMPLING') return null;
      return { key: samplingStatus === 'SAMPLING_OTHER' ? 'residue.warnPendingOther' : 'residue.warnPending', level: 'warn' };
  }
}

/** True when the lab report still needs someone to act (not just a note). */
export function residueNeedsAction(status: string | null | undefined, samplingStatus?: string | null): boolean {
  const n = residueNote(status, samplingStatus);
  return !!n && n.level !== 'info';
}

/** Cleared for Europe: lab passed for the EU. */
export function okForEurope(status: string | null | undefined): boolean {
  return status === 'PASSED_EU';
}
