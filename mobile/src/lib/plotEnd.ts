// End plot (owner, 22 Dec 2026): after a plot's last harvest the weighing
// manager closes it, and a final slip lists every weight slip with its date
// and weights, and the total. Each plot has its own rate. Closing stops the
// plot's gate passes, trips and visits everywhere (owner, 24 Dec 2026), but
// grapes already picked are still weighed, packed and on the final slip.
// Pure: `node --test` runs it.

import { keepFilled, type Doc } from './docLayout.ts';
import { farmTitle } from './farm.ts';
import { formatStoredDate } from './format.ts';
import { passState } from './gatePass.ts';
import { localDay } from './packing.ts';
import { count, kg2, paperDay, slipSteps, type T } from './weightSlipPaper.ts';
import type { SlipRow } from './slipCheck.ts';
import type { FieldSurveyWithFarmer, GatePassRow, HarvestTripRow, PlotEndRecord } from './types';

export interface Plot {
  farm: FieldSurveyWithFarmer;
  /** Oldest first. */
  slips: SlipRow[];
  crates: number;
  kg: number;
  /** null when any slip has no rate. */
  amount: number | null;
  /** Trucks sent with no trip recorded, and trips with no weight slip. */
  trucksOut: number;
  toWeigh: number;
  /** The closing, unless it was opened again. */
  end: PlotEndRecord | null;
  /** Weighed on a later day than the plot was closed. */
  late: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Plots with at least one weight slip, the latest weighed first. */
export function plotsOf(farms: FieldSurveyWithFarmer[], slips: SlipRow[], passes: GatePassRow[], trips: HarvestTripRow[], ends: PlotEndRecord[]): Plot[] {
  return farms
    .flatMap((farm) => {
      const mine = slips.filter((s) => s.survey_id === farm.survey_id).sort((a, b) => a.received_timestamp.localeCompare(b.received_timestamp));
      if (mine.length === 0) return [];
      const end = ends.find((e) => e.survey_id === farm.survey_id && !e.reopened) ?? null;
      return [{
        farm,
        slips: mine,
        crates: mine.reduce((n, s) => n + s.addedCrates, 0),
        kg: r2(mine.reduce((n, s) => n + s.net_weight_kg, 0)),
        amount: mine.some((s) => s.amount === null) ? null : r2(mine.reduce((n, s) => n + (s.amount ?? 0), 0)),
        // A pass still open when the plot was ended was not used.
        trucksOut: end ? 0 : passes.filter((p) => p.pre_harvest_id === farm.pre_harvest_id && passState(p) === 'OUT').length,
        toWeigh: trips.filter((x) => x.pre_harvest_id === farm.pre_harvest_id && !x.inward_lot_id).length,
        end,
        late: end ? mine.filter((s) => localDay(s.received_timestamp) > end.ended_date).length : 0,
      }];
    })
    .sort((a, b) => b.slips[b.slips.length - 1].received_timestamp.localeCompare(a.slips[a.slips.length - 1].received_timestamp));
}

/** What makes a slip's weight doubtful: said beside it, and before the plot is closed. */
export const toFix = (s: SlipRow) => s.problems.filter((x) => x === 'roundsDiffer' || x === 'netWrong' || x === 'sameSlip');

export type EndWarning = { key: 'trucksOut' | 'toWeigh' | 'slips' | 'early'; n: number };
/** Worth asking about before a plot is closed. */
export function endWarnings(p: Plot, day: string): EndWarning[] {
  const wrong = p.slips.filter((s) => toFix(s).length > 0).length;
  const later = p.slips.filter((s) => localDay(s.received_timestamp) > day).length;
  return ([{ key: 'trucksOut', n: p.trucksOut }, { key: 'toWeigh', n: p.toWeigh }, { key: 'slips', n: wrong }, { key: 'early', n: later }] as EndWarning[]).filter((w) => w.n > 0);
}

/**
 * The final slip: what the plot gave, slip by slip, and the total. Weight only,
 * it can go to the farmer, so it has no company name; with the rate it is ours.
 */
export function finalSlipDoc(p: Plot, o: { company: string; made: string; withRate: boolean }, t: T): Doc {
  const f = p.farm;
  const steps = p.slips.map(slipSteps);
  const sum = (pick: (x: (typeof steps)[number]) => number) => kg2(steps.reduce((n, x) => n + pick(x), 0));
  const rates = [...new Set(p.slips.map((s) => s.rate_per_kg).filter((x): x is number => !!x))];
  const line = '______________________';
  return {
    title: `${t('end.finalSlip')}, ${farmTitle(f)}`,
    subtitle: [o.withRate ? `${o.company}, ${t('paper.ourCopy')}` : null, p.end ? null : t('end.notEnded'), o.made].filter(Boolean).join(', '),
    sections: [
      {
        title: t('paper.plot'),
        pairs: keepFilled([
          [t('paper.farmer'), f.farmer_full_name],
          [t('paper.plot'), f.plot_name],
          [t('grower.village'), f.farmer_village],
          [t('grower.mobile'), f.farmer_phone_number],
          [t('grower.variety'), f.farmer_grape_variety],
          [t('trace.mhCode'), f.farmer_mh_code],
        ]),
      },
      {
        title: t('end.dates'),
        pairs: keepFilled([
          [t('end.surveyed'), formatStoredDate(f.inspection_date.slice(0, 10))],
          [t('preHarvest.scheduledDate'), f.scheduled_harvest_date ? formatStoredDate(f.scheduled_harvest_date.slice(0, 10)) : null],
          [t('end.firstSlip'), paperDay(p.slips[0].received_timestamp)],
          [t('end.lastSlip'), paperDay(p.slips[p.slips.length - 1].received_timestamp)],
          [t('end.col.ended_date'), p.end ? formatStoredDate(p.end.ended_date) : null],
          [t('end.col.note'), p.end?.note],
        ]),
      },
      {
        title: t('slips.slips'),
        table: {
          head: [t('paper.date'), t('paper.slip'), t('paper.lot'), t('paper.truck'), t('paper.crates'), t('paper.total'), t('paper.empty'), t('paper.katla'), t('paper.netShort')],
          rows: p.slips.map((s, i) => [
            paperDay(s.received_timestamp), s.slip_number, s.lot, s.vehicle_number, count(s.addedCrates),
            kg2(steps[i].gross), kg2(steps[i].empty), kg2(steps[i].katla), kg2(steps[i].net),
          ]),
          numeric: [4, 5, 6, 7, 8],
          foot: [t('end.total'), t('slips.slipCount', { n: p.slips.length }), '', '', count(p.crates), sum((x) => x.gross), sum((x) => x.empty), sum((x) => x.katla), sum((x) => x.net)],
        },
      },
      ...(o.withRate
        ? [{
            title: t('slips.amount'),
            pairs: [
              [t('purchase.ratePerKg'), rates.map(kg2).join(', ') || '—'],
              [t('slips.amount'), p.amount === null ? t('end.noRate') : kg2(p.amount)],
            ] as Array<[string, string]>,
          }]
        : []),
      { title: t('end.signatures'), pairs: [[t('paper.signFarmer'), line], [t('paper.signWeigher'), line]] },
    ],
  };
}
