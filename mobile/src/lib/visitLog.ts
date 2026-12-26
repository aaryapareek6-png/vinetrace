// Who went to which farm, and when (the owner's report, 22 Dec 2026). Nothing new
// is recorded for it: a visit is a first field survey, a repeat visit, or an
// old pre-sampling visit, under the name written on it. Pure: `node --test`.

import { keepFilled, type Doc } from './docLayout.ts';
import { formatStoredDate } from './format.ts';
import { seenEnglish, seenKeys } from './seen.ts';
import { seasonOf, seasonRange } from './season.ts';
import { addDays } from './visits.ts';
import type { FarmVisitRecord, FieldSurveyWithFarmer } from './types';

export type VisitKind = 'FIRST' | 'REPEAT' | 'SAMPLING';
/** An old pre-sampling visit, as the phone keeps it. */
export interface SamplingVisit {
  pre_sampling_id: string;
  field_survey_id: string;
  surveyor_user_id: string | null;
  sampling_date: string;
  decision_notes: string | null;
}
type Farm = Pick<
  FieldSurveyWithFarmer,
  'survey_id' | 'farmer_full_name' | 'farmer_village' | 'plot_name' | 'surveyor_user_id' | 'inspection_date' | 'pulp_brix' | 'berry_diameter_mm'
>;

export interface VisitEntry {
  id: string;
  /** Everything done there that day. */
  kinds: VisitKind[];
  /** 'YYYY-MM-DD' */
  date: string;
  who: string;
  farm: Farm;
  brix: number | null;
  berry: number | null;
  /** What was tapped, 'MEALYBUG,SUGAR_CRACK'. */
  seen?: string | null;
  notes: string | null;
}

const tidy = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');
/** The same person however the name was typed: capitals and extra spaces don't matter. */
export const personKey = (name: string | null | undefined) => tidy(name).toLowerCase();

/** One person at one farm on one day is one visit, however many forms were filled. */
function sameTrip(list: VisitEntry[]): VisitEntry[] {
  const trips = new Map<string, VisitEntry>();
  for (const e of list) {
    const key = [e.farm.survey_id, e.date, personKey(e.who)].join('|');
    const t = trips.get(key);
    if (!t) {
      trips.set(key, e);
      continue;
    }
    trips.set(key, {
      ...t,
      kinds: [...new Set([...t.kinds, ...e.kinds])],
      brix: t.brix || e.brix,
      berry: t.berry || e.berry,
      seen: [...new Set([...seenKeys(t.seen), ...seenKeys(e.seen)])].join(',') || null,
      notes: [t.notes, e.notes].filter(Boolean).join('; ') || null,
    });
  }
  return [...trips.values()];
}

/** Every farm visit, newest day first. */
export function visitLog(farms: Farm[], visits: FarmVisitRecord[], sampling: SamplingVisit[]): VisitEntry[] {
  const byId = new Map(farms.map((f) => [f.survey_id, f]));
  const out: VisitEntry[] = farms.map((f) => ({
    id: f.survey_id, kinds: ['FIRST'], date: (f.inspection_date ?? '').slice(0, 10), who: tidy(f.surveyor_user_id), farm: f,
    brix: f.pulp_brix, berry: f.berry_diameter_mm, notes: null,
  }));
  for (const v of visits) {
    const farm = byId.get(v.survey_id);
    if (!farm || v.kind !== 'VISIT') continue;
    out.push({ id: v.visit_id, kinds: ['REPEAT'], date: v.visit_date.slice(0, 10), who: tidy(v.recorded_by), farm, brix: v.pulp_brix, berry: v.berry_diameter_mm, seen: v.seen ?? null, notes: v.notes });
  }
  for (const s of sampling) {
    const farm = byId.get(s.field_survey_id);
    if (!farm) continue;
    out.push({ id: s.pre_sampling_id, kinds: ['SAMPLING'], date: s.sampling_date.slice(0, 10), who: tidy(s.surveyor_user_id), farm, brix: null, berry: null, notes: s.decision_notes });
  }
  return sameTrip(out).sort((a, b) => b.date.localeCompare(a.date) || a.farm.farmer_full_name.localeCompare(b.farm.farmer_full_name));
}

export type Period = 'WEEK' | 'MONTH' | 'SEASON' | 'DATES';
export interface LogPick {
  /** A personKey; '' for everyone. */
  person: string;
  period: Period;
  from: string;
  to: string;
}

/** First and last day of a period. No last day except for chosen dates, so a visit dated ahead still shows. */
export function periodDays(p: Pick<LogPick, 'period' | 'from' | 'to'>, today: string): { from: string; to: string | null } {
  if (p.period === 'WEEK') return { from: addDays(today, -6), to: null };
  if (p.period === 'MONTH') return { from: addDays(today, -29), to: null };
  if (p.period === 'SEASON') return { from: seasonRange(seasonOf(today)).from, to: null };
  // Picked the wrong way round: still the days between them.
  return p.from <= p.to ? { from: p.from, to: p.to } : { from: p.to, to: p.from };
}

export function inPeriod(log: VisitEntry[], days: { from: string; to: string | null }): VisitEntry[] {
  return log.filter((e) => e.date >= days.from && (days.to === null || e.date <= days.to));
}

export interface PersonVisits {
  key: string;
  name: string;
  visits: number;
  farms: number;
  days: number;
}

export function countVisits(log: VisitEntry[]): { visits: number; farms: number; days: number } {
  return { visits: log.length, farms: new Set(log.map((e) => e.farm.survey_id)).size, days: new Set(log.map((e) => e.date)).size };
}

/** One line per person, most visits first. Visits with no name come under ''. */
export function byPerson(log: VisitEntry[]): PersonVisits[] {
  const groups = new Map<string, VisitEntry[]>();
  for (const e of log) groups.set(personKey(e.who), [...(groups.get(personKey(e.who)) ?? []), e]);
  return [...groups]
    .map(([key, list]) => ({ key, name: list[0].who, ...countVisits(list) }))
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
}

const KIND: Record<VisitKind, string> = { FIRST: 'First survey', REPEAT: 'Repeat visit', SAMPLING: 'Pre-sampling visit' };

/** The list as a paper, one visit per line, oldest first like a diary. */
export function visitLogDoc(log: VisitEntry[], o: { who: string | null; days: { from: string; to: string | null }; company: string; made: string }): Doc {
  const c = countVisits(log);
  const period = o.days.to ? `${formatStoredDate(o.days.from)} to ${formatStoredDate(o.days.to)}` : `From ${formatStoredDate(o.days.from)}`;
  const people = byPerson(log);
  const rows = [...log].reverse();
  return {
    title: o.who ? `Farm visits, ${o.who}` : 'Farm visits',
    subtitle: [o.company, period, o.made].filter(Boolean).join(', '),
    sections: [
      ...(o.who
        ? [{ title: 'In all', pairs: keepFilled([['Visits', c.visits], ['Farms', c.farms], ['Days out', c.days]]) }]
        : [{
            title: 'Each person',
            table: {
              head: ['Person', 'Visits', 'Farms', 'Days out'],
              rows: people.map((p) => [p.name || 'No name written', p.visits, p.farms, p.days]),
              numeric: [1, 2, 3],
            },
          }]),
      {
        title: 'Visits',
        table: {
          head: ['Date', ...(o.who ? [] : ['Person']), 'Farmer', 'Plot', 'Village', 'Visit', 'Brix', 'Berry mm', 'What was seen'],
          rows: rows.map((e) => [
            formatStoredDate(e.date), ...(o.who ? [] : [e.who]), e.farm.farmer_full_name, e.farm.plot_name ?? '', e.farm.farmer_village ?? '',
            e.kinds.map((k) => KIND[k]).join(', '), e.brix || null, e.berry || null, seenEnglish(e) ?? '',
          ]),
          numeric: o.who ? [5, 6] : [6, 7],
        },
      },
    ],
  };
}
