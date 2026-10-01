import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Language = "pl" | "en";

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (polish: string, english: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);
const STORAGE_KEY = "kiln-language";

function getInitialLanguage(): Language {
  if (typeof window === "undefined") return "pl";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "pl";
  } catch (error) {
    console.error("Unable to read language preference.", error);
    return "pl";
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("pl");
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    setLanguage(getInitialLanguage());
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

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (polish, english) => (language === "en" ? english : polish),
    }),
    [language],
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
