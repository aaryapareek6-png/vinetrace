// When a truck left the factory (owner, 23 Dec 2026). The time now is filled in;
// one tap saves it, another time can be picked.

import React, { useRef, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { TYPE } from '../theme/tokens';
import { DateTimeField } from './DateTimeField';
import { FormSheet } from './FormSheet';
import { oneAtATime } from '../lib/belt';
import { workNow } from '../lib/clock';
import { saveTruckOut } from '../lib/db';
import { formatTimeOrTimestamp } from '../lib/format';
import { comesBefore } from '../lib/order';
import type { SyncEngineState } from '../lib/useSyncEngine';

interface Props {
  lotId: string;
  /** "MH15 AB 1234, Test Farmer" */
  truck: string;
  /** When it came in. */
  since: string;
  sync: SyncEngineState;
  onDone: (saved: boolean) => void;
}

export function TruckOutSheet({ lotId, truck, since, sync, onDone }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [at, setAt] = useState(() => workNow());
  const [saving, setSaving] = useState(false);
  const save = useRef(
    oneAtATime(async (time: Date) => {
      setSaving(true);
      try {
        await saveTruckOut(lotId, time.toISOString());
        await sync.refreshPendingCount();
        if (sync.isOnline) sync.syncNow();
        onDone(true);
      } finally {
        setSaving(false);
      }
    })
  ).current;

  return (
    <FormSheet visible title={t('truck.outTitle')} description={truck} saveLabel={t('lotRejects.save')} saving={saving} onCancel={() => onDone(false)} onSave={() => save(at)}>
      <Text style={[TYPE.body, { color: colors.text }]}>{t('truck.since', { time: formatTimeOrTimestamp(since) })}</Text>
      <DateTimeField label={t('truck.out')} value={at} onChange={setAt} />
      {comesBefore(at.toISOString(), since) && (
        <Text style={[TYPE.body, { color: colors.statusRejected }]}>{t('truck.outBeforeIn', { time: formatTimeOrTimestamp(since) })}</Text>
      )}
    </FormSheet>
  );
}
