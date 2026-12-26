// Last step of the survey (the owner's new flow, 22 Dec 2026): where the grapes go,
// sent for sampling or not, select now or at the next visit, and the date of that visit.

import React from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { StepProgress } from '../../components/StepProgress';
import { ChipSelector } from '../../components/ChipSelector';
import { MarketField } from '../../components/MarketField';
import { SendToLabField } from '../../components/SendToLabField';
import { NextVisitField } from '../../components/NextVisitField';
import { needsSample } from '../../lib/labSample';
import { localDay } from '../../lib/packing';
import { SurveyDraft } from './types';

interface Props {
  draft: SurveyDraft;
  update: (patch: Partial<SurveyDraft>) => void;
  stepIndex: number;
  totalSteps: number;
  /** This person may approve this survey. */
  mayApprove: boolean;
}

export function FinishStep({ draft, update, stepIndex, totalSteps, mayApprove }: Props) {
  const { t } = useI18n();
  const toSample = needsSample(draft.samplingStatus);
  return (
    <Page surface>
      <StepProgress current={stepIndex} total={totalSteps} title={t('step.finish.title')} />
      <MarketField
        value={{ samplingStatus: draft.samplingStatus, spray: draft.spray }}
        onChange={(m) => update(m)}
        defects={draft.defects.join(',')}
        hint={t('market.canChange')}
      />
      {toSample && <SendToLabField value={draft.toLab} onChange={(toLab) => update({ toLab })} />}
      {mayApprove && !(toSample && draft.toLab.send === 'YES') && (
        <ChipSelector
          label={t('finish.approve')}
          options={[
            { key: 'NOW', label: t('finish.approveNow') },
            { key: 'LATER', label: t('finish.approveLater') },
          ]}
          selected={draft.approval ? [draft.approval] : []}
          onChange={(k) => update({ approval: k[0] as SurveyDraft['approval'] })}
          required
        />
      )}
      <NextVisitField
        value={draft.next}
        onChange={(next) => update({ next })}
        from={localDay(draft.inspectionDate.toISOString())}
        hint={t('finish.nextHint')}
        required
      />
    </Page>
  );
}
