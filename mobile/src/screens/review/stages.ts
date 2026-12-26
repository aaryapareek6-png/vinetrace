// Per-farm stages, opened from the survey list. After packhouse QC the work
// is no longer per farm: lots go onto pallet cards (Home, Packhouse) and
// pallets into containers (Home, Shipping).
export type PipelineStageKey =
  | 'preSampling'
  | 'purchase'
  | 'preHarvest'
  | 'harvest'
  | 'unloading'
  | 'packhouseQc'
  | 'pallet';
