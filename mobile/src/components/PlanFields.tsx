// How a lot is packed and with or without sticker: tap only. Used by the
// supervisor's decision and by "Put on belt" (lib/lotPlan.ts).

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ChipSelector } from './ChipSelector';
import { PACK_CHOICES, packLabel, STICKERS, type Sticker } from '../lib/lotPlan';

interface Props {
  packs: string[];
  /** Boxes of the open packing orders, when not one of the usual ones. */
  extraPacks: string[];
  sticker: Sticker | null;
  onPacks: (p: string[]) => void;
  onSticker: (s: Sticker | null) => void;
}

export function PlanFields({ packs, extraPacks, sticker, onPacks, onSticker }: Props) {
  const { t } = useI18n();
  const choices = [...new Set([...PACK_CHOICES, ...extraPacks, ...packs])];
  return (
    <>
      <ChipSelector
        label={t('plan.packs')}
        hint={t('plan.packsHint')}
        options={choices.map((k) => ({ key: k, label: packLabel(k, t) }))}
        selected={packs}
        onChange={onPacks}
        multi
      />
      <ChipSelector
        label={t('plan.sticker')}
        options={STICKERS.map((k) => ({ key: k, label: t(`plan.stickerShort.${k}`) }))}
        selected={sticker ? [sticker] : []}
        onChange={(keys) => onSticker(keys[0] === sticker ? null : (keys[0] as Sticker))}
        oneRow
      />
    </>
  );
}
