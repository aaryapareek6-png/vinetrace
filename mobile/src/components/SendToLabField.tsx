// The surveyor sends the farm for sampling: yes or not now, and which lab.
// From there it is the laboratory's work (owner, 23 Dec 2026).

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ChipSelector } from './ChipSelector';
import { TextInputField } from './TextInputField';

export interface SendToLab {
  send: 'YES' | 'NO' | '';
  lab: string;
}
export const notSent = (): SendToLab => ({ send: '', lab: '' });

/** What still has to be answered, as a label key. */
export function sendMissing(v: SendToLab): 'send.ask' | 'send.whichLab' | null {
  if (!v.send) return 'send.ask';
  return v.send === 'YES' && !v.lab.trim() ? 'send.whichLab' : null;
}

export function SendToLabField({ value, onChange, showErrors }: { value: SendToLab; onChange: (v: SendToLab) => void; showErrors?: boolean }) {
  const { t } = useI18n();
  const missing = showErrors ? sendMissing(value) : null;
  return (
    <>
      <ChipSelector
        label={t('send.ask')}
        hint={t('send.hint')}
        options={[
          { key: 'YES', label: t('send.yes') },
          { key: 'NO', label: t('send.no') },
        ]}
        selected={value.send ? [value.send] : []}
        onChange={(k) => onChange({ ...value, send: k[0] as SendToLab['send'] })}
        required
        error={missing === 'send.ask' ? t('edit.required') : undefined}
      />
      {value.send === 'YES' && (
        <TextInputField
          label={t('send.whichLab')}
          hint={t('lab.labNameHint')}
          recent="labName"
          value={value.lab}
          onChangeText={(lab) => onChange({ ...value, lab })}
          maxLength={128}
          required
          error={missing === 'send.whichLab' ? t('edit.required') : undefined}
        />
      )}
    </>
  );
}
