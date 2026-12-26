// The simple worker view (owner, 23 Dec 2026: each role sees only its own work,
// nothing more or less). Everyone who is not an Admin gets one box per job
// ticked in People and access; with one job, straight that job's work.
// Pure: `node --test` runs it.

import { can, isAdmin, type Duty } from './access.ts';

type Who = { duties: string; is_owner: number; is_admin?: number } | null;

/** What a job can open besides the work that is waiting. */
export type Tool =
  | 'newSurvey' | 'visits' | 'lab' | 'harvest' | 'slips' | 'plots' | 'belts' | 'orders'
  | 'newPallet' | 'pallets' | 'materials' | 'newContainer' | 'containers' | 'reports' | 'trace' | 'addFarmer';

export type JobGroup = 'farm' | 'factory' | 'admin';

/** In the order the grapes travel. */
const JOBS: Array<{ job: Duty; group: JobGroup; tools: Tool[] }> = [
  { job: 'survey', group: 'farm', tools: ['newSurvey', 'visits'] },
  { job: 'approve', group: 'farm', tools: [] },
  { job: 'farmers', group: 'farm', tools: ['addFarmer'] },
  { job: 'lab', group: 'farm', tools: ['lab'] },
  { job: 'buying', group: 'farm', tools: ['lab', 'slips'] },
  { job: 'harvest', group: 'farm', tools: ['harvest'] },
  { job: 'weighing', group: 'factory', tools: ['slips', 'plots'] },
  { job: 'belt', group: 'factory', tools: ['belts'] },
  { job: 'packing', group: 'factory', tools: ['newPallet', 'pallets', 'orders', 'materials'] },
  { job: 'cold', group: 'factory', tools: ['pallets'] },
  { job: 'containers', group: 'factory', tools: ['newContainer', 'containers'] },
  { job: 'reports', group: 'admin', tools: ['reports', 'slips', 'trace'] },
  { job: 'prices', group: 'admin', tools: ['slips', 'plots', 'reports'] },
];

export interface Job {
  job: Duty;
  group: JobGroup;
  tools: Tool[];
}

/** Every job there is, for ticking them in People and access. */
export const allJobs = (): Job[] => JOBS;

/** Admins and co-admins keep the full app. */
export const simpleView = (p: Who) => !!p && !isAdmin(p);

/** The whole history of a lot, farmer or container: Admins and the Reports job. */
export const mayTrace = (p: Who) => can(p, 'reports');

export function jobsOf(p: Who): Job[] {
  if (!p) return [];
  const has = (d: Duty) => can(p, d);
  // Prices only lets someone see rates: no box of its own beside a job that shows them.
  const ratesElsewhere = (['weighing', 'buying', 'reports'] as const).some(has);
  return JOBS.filter(({ job }) => {
    if (!has(job)) return false;
    if (job === 'prices') return !ratesElsewhere;
    // The survey adds farmers itself.
    if (job === 'farmers') return !has('survey');
    return true;
  });
}

/** Which of this person's jobs a piece of work belongs to: it shows once, under the job it mainly is. */
export function jobFor(duties: Duty[], jobs: Job[]): Duty | null {
  return duties.find((d) => jobs.some((j) => j.job === d)) ?? null;
}

/** A line that stands for several farms ("3 waiting for lab reports") becomes one line per farm. */
export function onePerFarm<O, T extends { key: string; detail: string; open: O; farms?: Array<{ id: string; name: string }> }>(items: T[], openFor: (item: T, surveyId: string) => O): T[] {
  return items.flatMap((it) =>
    it.farms ? it.farms.map((f) => ({ ...it, key: `${it.key}:${f.id}`, detail: f.name, open: openFor(it, f.id), farms: undefined })) : [it]
  );
}

/** The waiting work under its headings, in the order it came (most urgent first). */
export function byTitle<T extends { titleKey: string }>(items: T[]): Array<{ titleKey: string; items: T[] }> {
  const out: Array<{ titleKey: string; items: T[] }> = [];
  for (const it of items) {
    const g = out.find((x) => x.titleKey === it.titleKey);
    if (g) g.items.push(it);
    else out.push({ titleKey: it.titleKey, items: [it] });
  }
  return out;
}
