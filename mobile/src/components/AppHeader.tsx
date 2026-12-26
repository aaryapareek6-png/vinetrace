// App header: company logo on the left with a one-line status under it; on the right
// a plain-text language switch and a menu button (theme choice).
//
// Status is written out as text ("Saved on this phone", "Online, all synced",
// "Offline, 3 waiting to sync") — no coloured dots or signal bars. In cloud
// mode tapping the status line syncs now.

import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { THEME_ORDER, themeLabelKey, useTheme } from '../theme/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { OptionSheet } from './SelectField';
import { CONTENT_MAX_WIDTH, MIN_TAP_TARGET, RADIUS, SPACING, font } from '../theme/tokens';
import { ThemeName } from '../theme/tokens';

// Company logo from the company website (rasterised from the site's logo.svg).
// The on-dark copy has the charcoal letters turned white for dark headers.
const LOGO = require('../../assets/logo.png');
const LOGO_ON_DARK = require('../../assets/logo-on-dark.png');
// Source artwork is 600x180.
const LOGO_HEIGHT = 30;
const LOGO_WIDTH = (LOGO_HEIGHT * 600) / 180;

interface Props {
  syncEnabled: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  onSyncPress: () => void;
  /** Logged in: their name, and Log out. */
  personName?: string;
  onLogOut?: () => void;
}

export function AppHeader({ syncEnabled, isOnline, isSyncing, pendingCount, onSyncPress, personName, onLogOut }: Props) {
  const { colors, themeName, setThemeName } = useTheme();
  const { t, lang, toggleLang } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const status = !syncEnabled
    ? t('connectivity.localOnly')
    : isSyncing
      ? t('connectivity.syncing')
      : isOnline
        ? pendingCount > 0
          ? t('connectivity.onlinePending', { count: pendingCount })
          : t('connectivity.online')
        : t('connectivity.offline', { count: pendingCount });

  const statusText = (
    <Text style={[styles.status, font('regular'), { color: colors.headerTextMuted }]} numberOfLines={1}>
      {status}
    </Text>
  );

  return (
    <View
      style={[
        styles.header,
        { backgroundColor: colors.headerBackground, borderBottomColor: colors.headerBorder },
      ]}
    >
      <View style={styles.inner}>
        <View style={styles.titleBlock}>
          <Image
            source={colors.headerLogo === 'onDark' ? LOGO_ON_DARK : LOGO}
            style={styles.logo}
            resizeMode="contain"
            accessibilityRole="header"
            accessibilityLabel={t('app.title')}
          />
          {syncEnabled ? (
            <Pressable accessibilityRole="button" accessibilityHint={t('connectivity.tapToSync')} onPress={onSyncPress}>
              {statusText}
            </Pressable>
          ) : (
            statusText
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={lang === 'en' ? 'Switch to Marathi' : 'इंग्रजीवर स्विच करा'}
          onPress={toggleLang}
          style={({ pressed }) => [styles.headerBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.18)' }]}
        >
          <Text style={[styles.langText, font('strong'), { color: colors.headerText }]}>{lang === 'en' ? 'मराठी' : 'English'}</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('theme.button')}
          onPress={() => setMenuOpen(true)}
          style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.18)' }]}
        >
          <MaterialCommunityIcons name="palette-outline" size={22} color={colors.headerText} />
        </Pressable>

        {personName && onLogOut ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('account.button', { name: personName })}
            onPress={() => setAccountOpen(true)}
            style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.18)' }]}
          >
            <MaterialCommunityIcons name="account-circle-outline" size={24} color={colors.headerText} />
          </Pressable>
        ) : null}
      </View>

      {personName && onLogOut ? (
        <OptionSheet
          visible={accountOpen}
          title={t('account.title', { name: personName })}
          options={[{ key: 'logout', label: t('account.logOut') }]}
          value=""
          onClose={() => setAccountOpen(false)}
          onChange={() => {
            setAccountOpen(false);
            onLogOut();
          }}
        />
      ) : null}
      <OptionSheet
        visible={menuOpen}
        title={t('theme.button')}
        options={THEME_ORDER.map((name) => ({ key: name, label: t(themeLabelKey(name)) }))}
        value={themeName}
        onClose={() => setMenuOpen(false)}
        onChange={(key) => {
          setThemeName(key as ThemeName);
          setMenuOpen(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: 1, alignItems: 'center' },
  inner: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  titleBlock: { flex: 1, paddingVertical: SPACING.xs },
  logo: { height: LOGO_HEIGHT, width: LOGO_WIDTH },
  status: { fontSize: 12, marginTop: 3 },
  headerBtn: {
    minHeight: MIN_TAP_TARGET,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langText: { fontSize: 15 },
  iconBtn: {
    width: MIN_TAP_TARGET,
    height: MIN_TAP_TARGET,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
