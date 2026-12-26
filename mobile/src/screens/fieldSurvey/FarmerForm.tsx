// Add a farmer (stage 6): saved on this phone and sent with the next sync.
// Opened from the survey's farmer search ("Not in the list?") and from the
// Farms tab. Saving hands the new farmer back, so the survey starts with
// them chosen. The MH code (with the lab sample) and the GGN (at the
// packhouse) are not asked here: the owner, 22 Dec 2026.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TYPE } from '../../theme/tokens';
import { getRecentValues, insertFarmer } from '../../lib/db';
import { FarmerProblem, farmerProblems, normalizePhone, varietyChoices } from '../../lib/farmer';
import { newSurveyId } from '../../lib/id';
import { errorMessage } from '../../lib/errors';
import { parseNumeric } from '../../lib/validation';
import { FarmerRecord } from '../../lib/types';

const PROBLEM_TEXT: Record<FarmerProblem, string> = {
  name: 'edit.required',
  phone: 'farmer.phoneError',
  village: 'edit.required',
  taluka: 'edit.required',
  district: 'edit.required',
  mhCode: 'farmer.mhTooLong',
  ggn: 'farmer.ggnError',
  acres: 'farmer.acresError',
  variety: 'edit.required',
};

export function FarmerForm({ onSaved, onCancel }: { onSaved: (f: FarmerRecord) => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [village, setVillage] = useState('');
  const [taluka, setTaluka] = useState('');
  const [district, setDistrict] = useState('Nashik');
  const [acres, setAcres] = useState('');
  const [variety, setVariety] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FarmerProblem, string>>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One typed before, on any phone, is a tap from then on.
  const [varieties, setVarieties] = useState(() => varietyChoices([]));
  useEffect(() => {
    getRecentValues('variety').then((used) => setVarieties(varietyChoices(used)));
  }, []);

  const save = async () => {
    if (saving) return;
    const f: FarmerRecord = {
      farmer_id: newSurveyId(),
      full_name: name.trim(),
      phone_number: normalizePhone(phone),
      village: village.trim(),
      taluka: taluka.trim(),
      district: district.trim(),
      mh_code: null, // given with the lab sample
      ggn_number: null, // added at the packhouse
      total_acreage: parseNumeric(acres) ?? (null as unknown as number),
      grape_variety: variety.trim(),
    };
    const e: Partial<Record<FarmerProblem, string>> = {};
    for (const p of farmerProblems({ ...f, phone_number: phone, total_acreage: parseNumeric(acres) })) e[p] = t(PROBLEM_TEXT[p]);
    setSaving(true);
    setSaveError(null);
    try {
      setErrors(e);
      if (Object.keys(e).length > 0) return;
      await insertFarmer(f);
      onSaved(f);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Page>
        <PageTitle title={t('farmer.addTitle')} />
        <TextInputField label={t('farmer.name')} required value={name} onChangeText={setName} maxLength={128} error={errors.name} />
        <TextInputField label={t('farmer.phone')} required value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={16} error={errors.phone} />
        <TextInputField label={t('farmer.village')} recent="village" required value={village} onChangeText={setVillage} maxLength={64} error={errors.village} />
        <TextInputField label={t('farmer.taluka')} recent="taluka" required value={taluka} onChangeText={setTaluka} maxLength={64} error={errors.taluka} />
        <TextInputField label={t('farmer.district')} recent="district" required value={district} onChangeText={setDistrict} maxLength={64} error={errors.district} />
        <TextInputField label={t('farmer.acres')} required value={acres} onChangeText={setAcres} keyboardType="decimal-pad" error={errors.acres} />
        <ChipSelector
          label={t('farmer.variety')}
          options={varieties.map((v) => ({ key: v, label: v }))}
          selected={varieties.filter((v) => v.toLowerCase() === variety.trim().toLowerCase())}
          onChange={(keys) => setVariety(keys[0] ?? '')}
          required
        />
        <TextInputField label={t('farmer.varietyType')} hint={t('farmer.varietyTypeHint')} value={variety} onChangeText={setVariety} maxLength={32} error={errors.variety} />
        {saveError ? <Text style={[TYPE.small, styles.error, { color: colors.statusRejected }]}>{saveError}</Text> : null}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('belt.cancel')} onPress={onCancel} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t('farmer.save')} onPress={save} loading={saving} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  error: { marginTop: SPACING.sm },
});
