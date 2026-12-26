// What the survey found, as label and value lines. 'plants': only the plants
// and the crop (all the laboratory needs); 'all': the grapes and market too.
// Not asked or not answered: no line.

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { KeyValueRow } from './KeyValueRow';
import { COLOR_RATING_OPTIONS, DEFECT_OPTIONS, SAMPLING_STATUS_OPTIONS, SPRAY_OPTIONS } from '../data/options';
import { formatAmount } from '../lib/checks';
import { formatStoredDate } from '../lib/format';
import type { FieldSurveyRecord } from '../lib/types';

export function SurveyFacts({ survey, part }: { survey: FieldSurveyRecord; part: 'plants' | 'all' }) {
  const { t } = useI18n();
  const label = (options: Array<{ key: string; labelKey: string }>, key: string | null) => {
    const o = options.find((x) => x.key === key);
    return o ? t(o.labelKey) : key;
  };
  const num = (v: number | null) => (v === null || v === undefined ? null : formatAmount(v));
  const row = (key: string, value: string | null | undefined) => (value ? <KeyValueRow key={key} label={t(key)} value={value} /> : null);
  return (
    <>
      {part === 'all' && [
        row('review.date', formatStoredDate(survey.inspection_date)),
        row('grower.surveyor', survey.surveyor_user_id),
        row('review.brix', String(survey.pulp_brix)),
        row('review.diameter', String(survey.berry_diameter_mm)),
        row('review.color', label(COLOR_RATING_OPTIONS, survey.color_rating)),
        row('review.defects', survey.visual_defects ? survey.visual_defects.split(',').map((d) => label(DEFECT_OPTIONS, d)).join(', ') : '—'),
      ]}
      {row('plants.spacing', survey.plant_spacing)}
      {row('plants.count', num(survey.plant_count))}
      {row('plants.perVine', num(survey.plants_per_vine))}
      {row('review.bunchesPerVine', num(survey.bunches_per_vine))}
      {row('plants.totalBunches', num(survey.approx_total_bunches))}
      {row('review.yield', num(survey.estimated_yield_tons))}
      {row('review.harvestDate', survey.expected_harvest_date ? formatStoredDate(survey.expected_harvest_date) : null)}
      {part === 'all' && [
        row('market.spray', label(SPRAY_OPTIONS, survey.spray_schedule)),
        row('review.samplingStatus', label(SAMPLING_STATUS_OPTIONS, survey.sampling_status) ?? '—'),
      ]}
    </>
  );
}
