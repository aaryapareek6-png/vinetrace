// Long lists show the first part, then "Show more", so a season with
// thousands of pallets doesn't slow the phone down by drawing every row.

import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { PrimaryButton } from './PrimaryButton';

const STEP = 100;

export function useShowMore<T>(items: T[], resetOn: unknown = null) {
  const [limit, setLimit] = useState(STEP);
  useEffect(() => setLimit(STEP), [resetOn]);
  return {
    shown: items.length > limit ? items.slice(0, limit) : items,
    more: items.length > limit ? items.length - limit : 0,
    showMore: () => setLimit((l) => l + STEP),
  };
}

export function ShowMoreButton({ more, onPress }: { more: number; onPress: () => void }) {
  const { t } = useI18n();
  if (more <= 0) return null;
  return <PrimaryButton label={t('list.showMore', { n: Math.min(more, STEP), left: more })} onPress={onPress} variant="outline" />;
}
