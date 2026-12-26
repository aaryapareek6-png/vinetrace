import React, { createContext, useContext, useMemo, useState } from 'react';
import { THEMES, ThemeColors, ThemeName } from './tokens';

interface ThemeContextValue {
  themeName: ThemeName;
  colors: ThemeColors;
  setThemeName: (name: ThemeName) => void;
}

export const THEME_ORDER: ThemeName[] = ['lightGreen', 'white', 'darkGreen', 'black'];

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeName, setThemeName] = useState<ThemeName>('lightGreen');

  const value = useMemo<ThemeContextValue>(
    () => ({ themeName, colors: THEMES[themeName], setThemeName }),
    [themeName]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}

/** Translation key for a theme's name. */
export function themeLabelKey(name: ThemeName): string {
  return `theme.${name}`;
}

export function isDarkTheme(name: ThemeName): boolean {
  return name === 'darkGreen' || name === 'black';
}
