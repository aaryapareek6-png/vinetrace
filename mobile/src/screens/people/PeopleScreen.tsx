// Owner only: the people who can log in, and what each may do. Add a person
// (name, username, password, duties), change their duties, set a new
// password, block or unblock. Nobody is deleted: records keep their names.
// Every change is in the person's history.

import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';
import { useAuth } from '../../lib/AuthContext';
import { useEditing } from '../../lib/EditContext';
import { Page } from '../../components/Page';
import { PageTitle } from '../../components/PageTitle';
import { TextInputField } from '../../components/TextInputField';
import { ChipSelector } from '../../components/ChipSelector';
import { DutyPicker } from '../../components/DutyPicker';
import { PrimaryButton } from '../../components/PrimaryButton';
import { FieldError } from '../../components/FieldLabel';
import { ListGroup, ListRow, ListSectionHeading } from '../../components/ListRow';
import { ActionBar, actionBarButton } from '../../components/ActionBar';
import { SPACING, TYPE } from '../../theme/tokens';
import { addPerson, getPersonHistory, listPeople, setPersonPassword, updatePerson, usernameTaken } from '../../lib/db';
import { passwordFields } from '../../lib/auth';
import { dutiesOf, dutiesText, minPasswordFor, usernameProblem, type Person, isAdmin, mayChangeAdmins, mayEditPerson, normUsername } from '../../lib/access';
import { formatTimestamp } from '../../lib/format';
import { errorMessage } from '../../lib/errors';
import { SYNC_ENABLED } from '../../lib/supabase';
import { staffAdmin } from '../../lib/cloudAuth';
import { newSurveyId } from '../../lib/id';
import type { RecordEditRow } from '../../lib/editing';

type View_ = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; person: Person };

export function PeopleScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const [view, setView] = useState<View_>({ kind: 'list' });
  const [people, setPeople] = useState<Person[]>([]);
  const load = useCallback(() => listPeople().then(setPeople), []);
  const { version } = useEditing();
  useEffect(() => {
    load();
  }, [load, version]);

  if (view.kind !== 'list') {
    return (
      <PersonForm
        person={view.kind === 'edit' ? view.person : null}
        onDone={() => {
          setView({ kind: 'list' });
          load();
        }}
      />
    );
  }
  return <PeopleList people={people} onAdd={() => setView({ kind: 'add' })} onOpen={(p) => setView({ kind: 'edit', person: p })} onBack={onBack} t={t} />;
}

function PeopleList({ people, onAdd, onOpen, onBack, t }: { people: Person[]; onAdd: () => void; onOpen: (p: Person) => void; onBack: () => void; t: (k: string, v?: Record<string, string | number>) => string }) {
  const { colors } = useTheme();
  const { person: me } = useAuth();
  const summary = (p: Person) => {
    if (isAdmin(p)) return t('people.everything');
    const d = dutiesOf(p);
    return d.length ? d.map((k) => t(`duty.${k}`)).join(', ') : t('people.noDuties');
  };
  const active = people.filter((p) => p.active);
  const blocked = people.filter((p) => !p.active);
  const row = (p: Person, i: number) => (
    <ListRow
      key={p.person_id}
      first={i === 0}
      title={p.full_name}
      subtitle={`${p.username}, ${summary(p)}`}
      right={
        isAdmin(p) ? (
          <Text style={[TYPE.small, { color: colors.textMuted }]}>{t(p.is_owner ? 'people.owner' : 'people.coAdmin')}</Text>
        ) : null
      }
      // A co-admin can't open the main Admin or another co-admin.
      onPress={mayEditPerson(me, p) ? () => onOpen(p) : undefined}
    />
  );
  return (
    <>
      <Page>
        <PageTitle title={t('people.title')} description={t('people.description')} />
        <ListGroup>{active.map(row)}</ListGroup>
        <PrimaryButton label={t('people.add')} onPress={onAdd} variant="outline" style={styles.gapTop} />
        {blocked.length > 0 && (
          <>
            <ListSectionHeading title={t('people.blocked')} />
            <ListGroup>{blocked.map(row)}</ListGroup>
          </>
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onBack} variant="outline" style={actionBarButton} />
      </ActionBar>
    </>
  );
}

function PersonForm({ person, onDone }: { person: Person | null; onDone: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const { person: me } = useAuth();
  const byName = me?.full_name ?? '';
  const isOwnerRow = !!person?.is_owner;
  const self = !!person && person.person_id === me?.person_id;
  // Admin rows (main or co) have every duty: no ticks. Only the main Admin
  // turns co-admin on or off, and never for themselves.
  const [coAdmin, setCoAdmin] = useState(!!person?.is_admin);
  const adminRow = isOwnerRow || coAdmin;
  const mayToggleAdmin = mayChangeAdmins(me) && !isOwnerRow && !self;
  // Nobody blocks the main Admin or themselves.
  const mayBlock = !!person && !isOwnerRow && !self;
  const [name, setName] = useState(person?.full_name ?? '');
  const [username, setUsername] = useState(person?.username ?? '');
  const [duties, setDuties] = useState<string[]>(person ? dutiesOf(person) : []);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RecordEditRow[]>([]);

  useEffect(() => {
    if (person) getPersonHistory(person.person_id).then((h) => setHistory([...h].reverse()));
  }, [person]);

  /** Saves the form; Block and Unblock save it too, with the login switched. */
  const save = async (switchBlock = false) => {
    setError(null);
    if (!name.trim()) return setError(t('login.needName'));
    const u = usernameProblem(username);
    if (u) return setError(t(`login.username.${u}`));
    if (await usernameTaken(username, person?.person_id)) return setError(t('people.usernameTaken'));
    // With sync on, a username is the server login: fixed once made.
    if (SYNC_ENABLED && person && normUsername(username) !== person.username) return setError(t('people.usernameFixed'));
    // A new person needs a password; for an existing one it is optional (a new one).
    if (!person || password) {
      // Admins (and co-admins) need the longer minimum.
      const min = minPasswordFor(coAdmin || (person ? isAdmin(person) : false));
      if (password.length < min) return setError(t('login.passwordShort', { n: min }));
      if (password !== again) return setError(t('login.passwordsDiffer'));
    }
    setBusy(true);
    try {
      // With sync on, the server's staff list changes first (needs signal), so
      // every phone agrees on who can log in; then this phone follows.
      if (SYNC_ENABLED) {
        const problem = !person
          ? null
          : await staffAdmin({
              action: 'update',
              person_id: person.person_id,
              full_name: name.trim(),
              ...(isOwnerRow || self ? {} : { duties: dutiesText(duties) }),
              ...(mayToggleAdmin ? { is_admin: coAdmin } : {}),
              ...(switchBlock && mayBlock ? { active: !person.active } : {}),
            });
        const pwProblem = !problem && person && password ? await staffAdmin({ action: 'setPassword', person_id: person.person_id, password }) : null;
        if (problem || pwProblem) return setError(t(`login.server.${problem ?? pwProblem}`));
      }
      if (!person) {
        let person_id: string | undefined;
        if (SYNC_ENABLED) {
          person_id = newSurveyId();
          const problem = await staffAdmin({
            action: 'create', person_id, username: normUsername(username), full_name: name.trim(), password,
            duties: dutiesText(duties), is_admin: coAdmin && mayToggleAdmin,
          });
          if (problem) return setError(t(`login.server.${problem}`));
        }
        const id = await addPerson({ full_name: name, username, duties: dutiesText(duties), person_id, ...(await passwordFields(password)) }, byName);
        if (coAdmin && mayToggleAdmin) await updatePerson(id, { is_admin: 1 }, byName);
      } else {
        await updatePerson(
          person.person_id,
          {
            full_name: name.trim(),
            username,
            ...(isOwnerRow || self ? {} : { duties: dutiesText(duties) }),
            ...(mayToggleAdmin ? { is_admin: coAdmin ? 1 : 0 } : {}),
            ...(switchBlock && mayBlock ? { active: person.active ? 0 : 1 } : {}),
          },
          byName
        );
        if (password) {
          const f = await passwordFields(password);
          await setPersonPassword(person.person_id, f.password_hash, f.salt, byName);
        }
      }
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const historyText = (e: RecordEditRow) => {
    const field = t(`people.field.${e.column_name}`);
    let value = e.new_value ?? '';
    if (e.column_name === 'duties') value = value ? value.split(',').map((k) => t(`duty.${k}`)).join(', ') : t('people.noDuties');
    if (e.column_name === 'active') value = t(value === '1' ? 'people.unblocked' : 'people.blockedWord');
    if (e.column_name === 'is_admin') value = t(value === '1' ? 'people.coAdminYes' : 'people.coAdminNo');
    if (e.column_name === 'password' || e.column_name === 'added') value = '';
    return [value ? `${field}: ${value}` : field, formatTimestamp(e.edited_at), e.note].filter(Boolean).join(', ');
  };

  return (
    <>
      <Page surface>
        <PageTitle
          title={person ? person.full_name : t('people.addTitle')}
          description={person ? (person.active ? undefined : t('people.isBlocked')) : t('people.addText')}
        />
        <TextInputField label={t('login.name')} value={name} onChangeText={setName} maxLength={128} required />
        <TextInputField
          label={t('login.usernameLabel')}
          hint={t('login.usernameHint')}
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={32}
          required
        />
        {mayToggleAdmin && (
          <ChipSelector
            label={t('people.coAdmin')}
            hint={t('people.coAdminHint')}
            options={[
              { key: 'no', label: t('people.coAdminNo') },
              { key: 'yes', label: t('people.coAdminYes') },
            ]}
            selected={[coAdmin ? 'yes' : 'no']}
            onChange={(k) => setCoAdmin(k[0] === 'yes')}
          />
        )}
        {adminRow ? (
          <Text style={[TYPE.small, styles.gap, styles.gapBottom, { color: colors.textMuted }]}>{t(isOwnerRow ? 'people.ownerHasAll' : 'people.coAdminHasAll')}</Text>
        ) : self ? null : (
          <DutyPicker selected={duties} onChange={setDuties} />
        )}
        <TextInputField
          label={t(person ? 'people.newPassword' : 'login.password')}
          hint={person ? t('people.newPasswordHint') : undefined}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={128}
          required={!person}
        />
        <TextInputField label={t('login.again')} value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128} />
        {error ? <FieldError error={error} /> : null}
        {mayBlock && (
          <PrimaryButton
            label={t(person.active ? 'people.block' : 'people.unblock')}
            onPress={() => save(true)}
            disabled={busy}
            variant="outline"
            style={styles.gapTop}
          />
        )}
        {mayBlock && person?.active ? (
          <Text style={[TYPE.small, styles.gap, { color: colors.textMuted }]}>{t('people.blockHint')}</Text>
        ) : null}
        {history.length > 0 && (
          <View style={styles.history}>
            <Text style={[TYPE.label, { color: colors.text }]}>{t('edit.history')}</Text>
            {history.map((e) => (
              <Text key={e.edit_id} style={[TYPE.small, { color: colors.textMuted }]}>
                {historyText(e)}
              </Text>
            ))}
          </View>
        )}
      </Page>
      <ActionBar>
        <PrimaryButton label={t('nav.back')} onPress={onDone} variant="outline" style={actionBarButton} />
        <PrimaryButton label={t(person ? 'people.save' : 'people.addSave')} onPress={() => save()} loading={busy} style={actionBarButton} />
      </ActionBar>
    </>
  );
}

const styles = StyleSheet.create({
  gapTop: { marginTop: SPACING.md },
  gap: { marginTop: SPACING.sm },
  gapBottom: { marginBottom: SPACING.lg },
  history: { marginTop: SPACING.lg, gap: 2 },
});
