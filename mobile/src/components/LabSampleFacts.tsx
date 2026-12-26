// What the laboratory filled in, with the photo of the seals and two ways to
// pass it on. Shown to the laboratory and to the person who arranges the harvest.

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { KeyValueRow } from './KeyValueRow';
import { PrimaryButton } from './PrimaryButton';
import { StoredPhoto } from './StoredPhoto';
import { FieldError } from './FieldLabel';
import { SPACING, TYPE } from '../theme/tokens';
import { labMessage, sealsOf } from '../lib/labSample';
import { sharePhoto } from '../lib/photo';
import { shareText } from '../lib/shareText';
import { farmTitle } from '../lib/farm';
import { formatStoredDate } from '../lib/format';
import { errorMessage } from '../lib/errors';
import type { FieldSurveyWithFarmer, LabSampleRecord } from '../lib/types';

export function LabSampleFacts({ farm, sample }: { farm: FieldSurveyWithFarmer; sample: LabSampleRecord }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [error, setError] = useState<string | undefined>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const photo = { local: sample.seal_photo_local_uri, url: sample.seal_photo_url };
  const hasPhoto = !!(photo.local || photo.url);
  const run = async (job: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    try {
      await job();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const yesNo = (v: number | null) => (v === null ? '—' : t(v ? 'labs.yes' : 'labs.no'));
  return (
    <>
      <KeyValueRow label={t('labs.col.slip_no')} value={sample.slip_no ?? '—'} />
      <KeyValueRow label={t('labs.col.reg_4b')} value={sample.reg_4b ?? '—'} />
      <KeyValueRow label={t('labs.col.mh_code')} value={sample.mh_code ?? farm.farmer_mh_code ?? '—'} />
      <KeyValueRow label={t('labs.seals')} value={sealsOf(sample).join(', ') || '—'} />
      <KeyValueRow label={t('labs.short.spray')} value={yesNo(sample.spray_received)} />
      <KeyValueRow label={t('labs.short.map')} value={yesNo(sample.map_received)} />
      <KeyValueRow label={t('labs.col.sample_date')} value={sample.sample_date ? formatStoredDate(sample.sample_date) : t('labs.notYet')} subdued={!sample.sample_date} />
      {hasPhoto && <StoredPhoto photo={photo} showLabel={t('labs.showSealPhoto')} />}
      <View style={styles.buttons}>
        {hasPhoto && (
          <PrimaryButton
            label={t('labs.sharePhoto')}
            onPress={() => run(() => sharePhoto(photo, `${farmTitle(farm)} ${sample.slip_no ?? ''}`.trim()))}
            variant="outline"
            disabled={busy}
          />
        )}
        <PrimaryButton
          label={t('labs.shareDetails')}
          onPress={() => run(async () => setCopied((await shareText(labMessage(farm, { ...sample, mh_code: sample.mh_code ?? farm.farmer_mh_code }, t))) === 'copied'))}
          variant="outline"
          disabled={busy}
        />
        {copied && <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('gate.copied')}</Text>}
        <FieldError error={error} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: SPACING.sm, marginTop: SPACING.md },
});
