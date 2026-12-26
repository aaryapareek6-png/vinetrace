// Exact options from Section 5, Screen 2. Section 3.4 forbids inventing
// placeholder options — these are the real values given in the spec.

export const COLOR_RATING_OPTIONS = [
  { key: 'MILKY_WHITE', labelKey: 'color.milkyWhite' },
  { key: 'LIGHT_AMBER', labelKey: 'color.lightAmber' },
  { key: 'GOLDEN_AMBER', labelKey: 'color.goldenAmber' },
  { key: 'UNIFORM_GREEN', labelKey: 'color.uniformGreen' },
];

// Section 5 lists "Sunburn, Water Berry, Sugar Crack, Powdery Mildew,
// Mealybug, None" — "None" is treated as mutually exclusive with the rest
// (a reasonable checklist convention, not stated explicitly in the spec).
export const DEFECT_OPTIONS = [
  { key: 'SUNBURN', labelKey: 'defect.sunburn' },
  { key: 'WATER_BERRY', labelKey: 'defect.waterBerry' },
  { key: 'SUGAR_CRACK', labelKey: 'defect.sugarCrack' },
  { key: 'POWDERY_MILDEW', labelKey: 'defect.powderyMildew' },
  { key: 'MEALYBUG', labelKey: 'defect.mealybug' },
  { key: 'NONE', labelKey: 'defect.none' },
];

export const PCRA_STATUS_OPTIONS: Array<{
  key: 'PENDING' | 'PASSED_EU' | 'PASSED_NON_EU' | 'FAILED';
  labelKey: string;
}> = [
  { key: 'PENDING', labelKey: 'lab.status.PENDING' },
  { key: 'PASSED_EU', labelKey: 'lab.status.PASSED_EU' },
  { key: 'PASSED_NON_EU', labelKey: 'lab.status.PASSED_NON_EU' },
  { key: 'FAILED', labelKey: 'lab.status.FAILED' },
];

// Legacy Form 02 field: "Plot guard: (Pouch, Punnet, mix)" — Section 6.
export const PLOT_GUARD_OPTIONS: Array<{ key: 'POUCH' | 'PUNNET' | 'MIX'; labelKey: string }> = [
  { key: 'POUCH', labelKey: 'plotGuard.pouch' },
  { key: 'PUNNET', labelKey: 'plotGuard.punnet' },
  { key: 'MIX', labelKey: 'plotGuard.mix' },
];

// "Expected produce quality" has no options given anywhere in the spec or
// Trello export — reusing Screen 4A's target-market grade categories
// (Section 5) rather than inventing new ones, since predicting eventual
// grade is exactly what this field is for. Flagged as an assumption.
export const EXPECTED_QUALITY_OPTIONS: Array<{
  key: 'EU_PREMIUM' | 'NON_EU_COMMERCIAL' | 'DOMESTIC' | 'LIKELY_DISCARD';
  labelKey: string;
}> = [
  { key: 'EU_PREMIUM', labelKey: 'quality.euPremium' },
  { key: 'NON_EU_COMMERCIAL', labelKey: 'quality.nonEuCommercial' },
  { key: 'DOMESTIC', labelKey: 'quality.domestic' },
  { key: 'LIKELY_DISCARD', labelKey: 'quality.likelyDiscard' },
];

// Sampling Status — real values given directly by the business owner (not
// in the written spec): whether this plot's produce is on the EU sampling
// track, or the non-EU/domestic route.
export const SAMPLING_STATUS_OPTIONS: Array<{ key: 'SAMPLING_EU' | 'SAMPLING_OTHER' | 'NON_SAMPLING'; labelKey: string }> = [
  { key: 'SAMPLING_EU', labelKey: 'samplingStatus.samplingEu' },
  { key: 'SAMPLING_OTHER', labelKey: 'samplingStatus.samplingOther' },
  { key: 'NON_SAMPLING', labelKey: 'samplingStatus.nonSampling' },
];

// Is the spray schedule followed for Europe: yes or no (owner, 23 Dec 2026).
// NOT_SEEN is on older records only.
export const SPRAY_OPTIONS: Array<{ key: 'GOOD' | 'BAD' | 'NOT_SEEN'; labelKey: string }> = [
  { key: 'GOOD', labelKey: 'spray.good' },
  { key: 'BAD', labelKey: 'spray.bad' },
  { key: 'NOT_SEEN', labelKey: 'spray.notSeen' },
];

// Screen 4A's exact target-market grades (Section 5).
export const GRADE_OPTIONS: Array<{
  key: 'EU_PREMIUM' | 'NON_EU_COMMERCIAL' | 'DOMESTIC' | 'DISCARD';
  labelKey: string;
}> = [
  { key: 'EU_PREMIUM', labelKey: 'grade.euPremium' },
  { key: 'NON_EU_COMMERCIAL', labelKey: 'grade.nonEuCommercial' },
  { key: 'DOMESTIC', labelKey: 'grade.domestic' },
  { key: 'DISCARD', labelKey: 'grade.discard' },
];
