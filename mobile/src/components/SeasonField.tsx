// "Which season": lists open on the season now; older seasons and "All
// seasons" are one tap away. Seasons run 1 August to 31 July (lib/season.ts).

import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { SelectField } from './SelectField';
import { getOldestRecordDate } from '../lib/db';
import { seasonLabel, seasonOf, seasonsBetween } from '../lib/season';
import { workNow } from '../lib/clock';

export const currentSeason = () => seasonOf(workNow());

interface Props {
  /** null: all seasons. */
  value: number | null;
  onChange: (season: number | null) => void;
}

export function SeasonField({ value, onChange }: Props) {
  const { t } = useI18n();
  const [seasons, setSeasons] = useState<number[]>([currentSeason()]);
  useEffect(() => {
    getOldestRecordDate().then((d) => setSeasons(seasonsBetween(d)));
  }, []);
  return (
    <SelectField
      label={t('season.label')}
      options={[
        ...seasons.map((y) => ({ key: String(y), label: seasonLabel(y) })),
        { key: 'all', label: t('season.all') },
      ]}
      value={value == null ? 'all' : String(value)}
      onChange={(k) => onChange(k === 'all' ? null : Number(k))}
    />
  );
}
