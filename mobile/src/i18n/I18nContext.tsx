import React, { createContext, useContext, useMemo, useState } from 'react';
import { Lang, translations } from './translations';
import { setFontScript } from '../theme/tokens';

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

function interpolate(str: string, vars?: Record<string, string | number>): string {
  if (!vars) return str;
  return Object.keys(vars).reduce(
    (acc, key) => acc.replace(`{${key}}`, String(vars[key])),
    str
  );
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>('en');
  // Set before children render: TYPE reads it to pick Lexend/Jost (English)
  // or the system font (Marathi). Idempotent, so safe to run during render.
  setFontScript(lang);

  const value = useMemo<I18nContextValue>(() => {
    const t = (key: string, vars?: Record<string, string | number>) => {
      const dict = translations[lang];
      // A stored choice this version has no words for (e.g. a pack style typed
      // as Other): show the stored text itself, not the lookup code.
      const fallback = key.startsWith('order.style.') ? key.slice('order.style.'.length) : key;
      const str = dict[key] ?? translations.en[key] ?? fallback;
      return interpolate(str, vars);
    };
    const toggleLang = () => setLang((prev) => (prev === 'en' ? 'mr' : 'en'));
    return { lang, setLang, toggleLang, t };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
