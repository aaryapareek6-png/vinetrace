// The simple worker view (lib/jobs.ts), for the screens inside it: whether it
// is on, which job is open, and going straight on to another of your jobs.

import { createContext, useContext } from 'react';
import type { Duty } from './access';

interface WorkValue {
  /** Not an Admin: only their own jobs, no tabs. */
  simple: boolean;
  job: Duty | null;
  openJob: (job: Duty) => void;
}

const WorkContext = createContext<WorkValue>({ simple: false, job: null, openJob: () => {} });
export const WorkProvider = WorkContext.Provider;
export const useWork = () => useContext(WorkContext);
