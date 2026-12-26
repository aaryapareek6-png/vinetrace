// The rejects of one lot (owner, 23 Dec 2026: per lot, not per day). One number
// to type, or "Nothing was rejected"; weighed again later adds up. The
// percentage shows while typing. Opened from My work, Home and the belts.

import React, { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { TYPE } from '../theme/tokens';
import { FormSheet } from './FormSheet';
import { TextInputField } from './TextInputField';
import { addLotReject, getLot, getLotRejects, getLotsTogether } from '../lib/db';
import { useAuth } from '../lib/AuthContext';
import { oneAtATime } from '../lib/belt';
import { formatAmount } from '../lib/checks';
import { workNowIso } from '../lib/clock';
import { formatTimeOrTimestamp, lotCode } from '../lib/format';
import { newSurveyId } from '../lib/id';
import { cameKg, lotBalance, shares, stockOfLot } from '../lib/stock';
import { parseNumeric } from '../lib/validation';
import type { LotRejectRecord, LotRow } from '../lib/types';
import type { SyncEngineState } from '../lib/useSyncEngine';

interface Props {
  lotId: string;
  sync: SyncEngineState;
  onDone: (saved: boolean) => void;
}

export function LotRejectsSheet({ lotId, sync, onDone }: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person } = useAuth();
  const [lot, setLot] = useState<LotRow | null>(null);
  const [group, setGroup] = useState<LotRow[]>([]);
  const [before, setBefore] = useState<LotRejectRecord[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    getLot(lotId).then(setLot);
    getLotsTogether(lotId).then(setGroup);
    getLotRejects(lotId).then(setBefore);
  }, [lotId]);

  // A double tap saves one weighing.
  const save = useRef(
    oneAtATime(async (kg: number) => {
      setSaving(true);
      try {
        const now = workNowIso();
        await addLotReject({
          reject_id: newSurveyId(),
          inward_lot_id: lotId,
          kg,
          weighed_at: now,
          recorded_by: person?.full_name ?? null,
          sync_status: 'PENDING_SYNC',
          created_at: new Date().toISOString(),
        });
        await sync.refreshPendingCount();
        if (sync.isOnline) sync.syncNow();
        onDone(true);
      } finally {
        setSaving(false);
      }
    })
  ).current;

  if (!lot) return null;
  const typed = parseNumeric(text);
  const kg = typed !== null && typed >= 0.01 && typed < 1000000 ? Math.round(typed * 100) / 100 : null;
  const after = { ...lot, rejected_kg: lot.rejected_kg + (kg ?? 0) };
  const pct = shares(cameKg(lot), stockOfLot(after))?.rejected;
  const line = after.rejected_kg > 0 && pct !== undefined ? t(kg === null ? 'lotRejects.soFar' : 'lotRejects.with', { kg: formatAmount(after.rejected_kg), pct }) : null;

  return (
    <FormSheet
      visible
      title={t('lotRejects.title')}
      description={[lotCode(lot), lot.farmer_full_name].filter(Boolean).join(', ')}
      saveLabel={t('lotRejects.save')}
      saving={saving}
      onCancel={() => onDone(false)}
      onSave={() => (kg === null ? setError(t('lotRejects.badKg')) : save(kg))}
      extra={before.length === 0 && !text.trim() ? { label: t('lotRejects.none'), onPress: () => save(0) } : undefined}
    >
      {before.map((r) => (
        <Text key={r.reject_id} style={[TYPE.body, { color: colors.text }]}>
          {[formatTimeOrTimestamp(r.weighed_at), r.kg > 0 ? t('lotRejects.row', { kg: formatAmount(r.kg) }) : t('lotRejects.rowNone')].join(', ')}
        </Text>
      ))}
      <TextInputField
        label={t('lotRejects.kg')}
        value={text}
        onChangeText={(v) => {
          setText(v);
          setError(undefined);
        }}
        keyboardType="decimal-pad"
        maxLength={8}
        error={error}
      />
      {line && <Text style={[TYPE.bodyStrong, { color: colors.text }]}>{line}</Text>}
      {/* Said, never refused. */}
      {kg !== null && lotBalance([after, ...group.filter((l) => l.inward_lot_id !== lotId)], false) === 'EXTRA' && (
        <Text style={[TYPE.body, { color: colors.statusRejected }]}>{t('lotRejects.tooMuch')}</Text>
      )}
    </FormSheet>
  );
}
