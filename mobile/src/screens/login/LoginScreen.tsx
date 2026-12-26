// Before the app opens: set up the owner (first start only), log in, or the
// owner's recovery with the code shown at set-up.

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { RADIUS, SPACING, TYPE } from '../../theme/tokens';
import { logIn, recoverOwner, ServerProblem, setUpOwner } from '../../lib/auth';
import { SYNC_ENABLED } from '../../lib/supabase';
import { MIN_ADMIN_PASSWORD, usernameProblem, type Person } from '../../lib/access';
import { errorMessage } from '../../lib/errors';

type Mode = 'setup' | 'login' | 'recover';

export function LoginScreen({ firstStart, onIn }: { firstStart: boolean; onIn: (p: Person) => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  // With sync on, a new phone usually belongs to a company that already has
  // people: log in first; setting up the first main Admin is one tap away.
  const [mode, setMode] = useState<Mode>(firstStart && !SYNC_ENABLED ? 'setup' : 'login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set-up done: the recovery code is shown once before the app opens.
  const [shown, setShown] = useState<{ person: Person; code: string; serverUpdated?: boolean } | null>(null);

  const check = (): string | null => {
    if (mode === 'setup' && !name.trim()) return t('login.needName');
    const u = usernameProblem(username);
    if (mode !== 'login' && u) return t(`login.username.${u}`);
    // Set-up and recovery are for the main Admin: the longer Admin minimum.
    if (mode !== 'login' && password.length < MIN_ADMIN_PASSWORD) return t('login.passwordShort', { n: MIN_ADMIN_PASSWORD });
    if (mode !== 'login' && password !== again) return t('login.passwordsDiffer');
    if (mode === 'login' && (!username.trim() || !password)) return t('login.fillBoth');
    if (mode === 'recover' && !code.trim()) return t('login.needCode');
    return null;
  };

  const go = async () => {
    const problem = check();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === 'setup') {
        setShown(await setUpOwner(name, username, password));
        return;
      }
      const r = mode === 'login' ? await logIn(username, password) : await recoverOwner(username, code, password);
      if ('error' in r) {
        if (r.error === 'locked') {
          const mins = Math.max(1, Math.ceil(((r as { until: number }).until - Date.now()) / 60000));
          setError(t('login.locked', { n: mins }));
        } else setError(t(mode === 'recover' ? 'login.wrongCode' : `login.${r.error}`));
      } else if ('code' in r) {
        // Recovered: the old code is used up; show the new one once.
        setShown(r as { person: Person; code: string; serverUpdated: boolean });
      } else onIn(r.person);
    } catch (e) {
      setError(e instanceof ServerProblem ? t(`login.server.${e.code}`) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (shown) {
    return (
      <>
        <Page surface>
          <PageTitle title={t('login.codeTitle')} description={t('login.codeText')} />
          <View style={[styles.code, { borderColor: colors.borderStrong }]}>
            <Text selectable style={[TYPE.title, styles.codeText, { color: colors.text }]}>
              {shown.code}
            </Text>
          </View>
          {shown.serverUpdated === false && <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('login.serverNotUpdated')}</Text>}
        </Page>
        <ActionBar>
          <PrimaryButton label={t('login.codeDone')} onPress={() => onIn(shown.person)} style={actionBarButton} />
        </ActionBar>
      </>
    );
  }

  const title = t(`login.title.${mode}`);
  return (
    <>
      <Page surface>
        <PageTitle title={title} description={t(`login.text.${mode}`)} />
        {mode === 'setup' && <TextInputField label={t('login.name')} value={name} onChangeText={setName} maxLength={128} required />}
        <TextInputField
          label={t('login.usernameLabel')}
          hint={mode === 'login' ? undefined : t('login.usernameHint')}
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={32}
          required
        />
        {mode === 'recover' && (
          <TextInputField label={t('login.code')} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={24} required />
        )}
        <TextInputField
          label={t(mode === 'recover' ? 'login.newPassword' : 'login.password')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={128}
          required
        />
        {mode !== 'login' && (
          <TextInputField label={t('login.again')} value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128} required />
        )}
        {error ? <FieldError error={error} /> : null}
        {mode === 'login' && (
          <PrimaryButton label={t('login.forgot')} onPress={() => { setMode('recover'); setError(null); }} variant="text" style={styles.left} />
        )}
        {mode === 'recover' && (
          <PrimaryButton label={t('login.backToLogin')} onPress={() => { setMode('login'); setError(null); }} variant="text" style={styles.left} />
        )}
        {mode === 'login' && <Text style={[TYPE.small, { color: colors.textMuted }]}>{t('login.staffForgot')}</Text>}
        {SYNC_ENABLED && firstStart && mode === 'login' && (
          <PrimaryButton label={t('login.firstPhone')} onPress={() => { setMode('setup'); setError(null); }} variant="text" style={styles.left} />
        )}
        {SYNC_ENABLED && firstStart && mode === 'setup' && (
          <PrimaryButton label={t('login.backToLogin')} onPress={() => { setMode('login'); setError(null); }} variant="text" style={styles.left} />
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t(`login.go.${mode}`)} onPress={go} loading={busy} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  left: { alignSelf: 'flex-start' },
  code: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center', marginTop: SPACING.md },
  codeText: { letterSpacing: 2 },
});
