import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Language = "pl" | "en";
export type Appearance = "kiln" | "ember" | "daylight" | "acidtrip";

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  appearance: Appearance;
  setAppearance: (appearance: Appearance) => void;
  t: (polish: string, english: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);
const STORAGE_KEY = "kiln-language";
const APPEARANCE_STORAGE_KEY = "kiln-appearance";

function getInitialLanguage(): Language {
  if (typeof window === "undefined") return "pl";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "pl";
  } catch (error) {
    console.error("Unable to read language preference.", error);
    return "pl";
  }
}

function getInitialAppearance(): Appearance {
  if (typeof window === "undefined") return "kiln";
  try {
    const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    return stored === "ember" || stored === "daylight" || stored === "acidtrip"
      ? stored
      : "kiln";
  } catch (error) {
    console.error("Unable to read appearance preference.", error);
    return "kiln";
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("pl");
  const [appearance, setAppearance] = useState<Appearance>("kiln");
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    setLanguage(getInitialLanguage());
    setAppearance(getInitialAppearance());
    setInitialized(true);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (description) {
      description.content =
        language === "en"
          ? "A procedural sample studio for synthesized drums, melodic one-shots, and MIDI loops in your browser."
          : "Proceduralne studio próbek — perkusja, one-shoty i pętle melodyjne w przeglądarce.";
    }
    if (initialized) {
      try {
        window.localStorage.setItem(STORAGE_KEY, language);
      } catch (error) {
        console.error("Unable to save language preference.", error);
      }
    }
  }, [language, initialized]);

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    document.documentElement.style.colorScheme = appearance === "daylight" ? "light" : "dark";
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) {
      themeColor.content =
        appearance === "daylight"
          ? "#f1eee8"
          : appearance === "ember"
            ? "#100c0a"
            : appearance === "acidtrip"
              ? "#18002a"
              : "#0c0b0a";
    }
    if (initialized) {
      try {
        window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
      } catch (error) {
        console.error("Unable to save appearance preference.", error);
      }
    }
  }, [appearance, initialized]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      appearance,
      setAppearance,
      t: (polish, english) => (language === "en" ? english : polish),
    }),
    [appearance, language],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

// The hook shares its context module with the provider to keep locale state centralized.
// eslint-disable-next-line react-refresh/only-export-components
export function useI18n() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useI18n must be used within LanguageProvider.");
  return context;
}
