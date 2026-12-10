export type LocaleCode =
  | "en"
  | "hi"
  | "mr"
  | "ta"
  | "bn"
  | "te"
  | "kn"
  | "ml"
  | "ur"
  | "ru";

export type ScriptGroup = "latin" | "cyrillic" | "indic" | "arabic";

export interface LanguageMeta {
  code: LocaleCode;
  bcp47: string;
  autonym: string;
  dir: "ltr" | "rtl";
  scriptGroup: ScriptGroup;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: "en", bcp47: "en-US", autonym: "English", dir: "ltr", scriptGroup: "latin" },
  { code: "hi", bcp47: "hi-IN", autonym: "हिन्दी", dir: "ltr", scriptGroup: "indic" },
  { code: "mr", bcp47: "mr-IN", autonym: "मराठी", dir: "ltr", scriptGroup: "indic" },
  { code: "ta", bcp47: "ta-IN", autonym: "தமிழ்", dir: "ltr", scriptGroup: "indic" },
  { code: "bn", bcp47: "bn-IN", autonym: "বাংলা", dir: "ltr", scriptGroup: "indic" },
  { code: "te", bcp47: "te-IN", autonym: "తెలుగు", dir: "ltr", scriptGroup: "indic" },
  { code: "kn", bcp47: "kn-IN", autonym: "ಕನ್ನಡ", dir: "ltr", scriptGroup: "indic" },
  { code: "ml", bcp47: "ml-IN", autonym: "മലയാളം", dir: "ltr", scriptGroup: "indic" },
  { code: "ur", bcp47: "ur-PK", autonym: "اردو", dir: "rtl", scriptGroup: "arabic" },
  { code: "ru", bcp47: "ru-RU", autonym: "Русский", dir: "ltr", scriptGroup: "cyrillic" },
];

export const LANGUAGE_MAP: Record<LocaleCode, LanguageMeta> = SUPPORTED_LANGUAGES.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<LocaleCode, LanguageMeta>
);
