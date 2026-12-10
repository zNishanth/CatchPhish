import * as React from "react";
import en from "../i18n/locales/en.json";
import hi from "../i18n/locales/hi.json";
import mr from "../i18n/locales/mr.json";
import ta from "../i18n/locales/ta.json";
import bn from "../i18n/locales/bn.json";
import te from "../i18n/locales/te.json";
import kn from "../i18n/locales/kn.json";
import ml from "../i18n/locales/ml.json";
import ur from "../i18n/locales/ur.json";
import ru from "../i18n/locales/ru.json";
import ja from "../i18n/locales/ja.json";
import ko from "../i18n/locales/ko.json";
import { LANGUAGE_MAP, LocaleCode, ScriptGroup, SUPPORTED_LANGUAGES } from "../i18n/types";
import {
  mapApiMessage,
  mapCoverageNote,
  mapReasonText,
  mapSignalDetail,
  mapSignalName,
} from "../i18n/backendMapper";

type Dict = Record<string, unknown>;

const LOCALES: Record<LocaleCode, Dict> = {
  en,
  hi,
  mr,
  ta,
  bn,
  te,
  kn,
  ml,
  ur,
  ru,
  ja,
  ko,
};

const STORAGE_KEY = "cp_lang";

function getByPath(obj: unknown, key: string): string | undefined {
  const parts = key.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === "string" ? cur : undefined;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    name in vars ? String(vars[name]) : `{{${name}}}`
  );
}

interface LanguageContextValue {
  lang: LocaleCode;
  setLang: (code: LocaleCode) => void;
  bcp47: string;
  dir: "ltr" | "rtl";
  scriptGroup: ScriptGroup;
  languages: typeof SUPPORTED_LANGUAGES;
  t: (key: string, vars?: Record<string, string | number>) => string;
  formatNumber: (n: number, opts?: Intl.NumberFormatOptions) => string;
  formatPercent: (val: number, isRatio?: boolean, digits?: number) => string;
  formatTime: (isoOrDate: string | number | Date) => string;
  translateVector: (vectorId: string) => string;
  translateVerdict: (verdict: string) => string;
  translateSource: (source: string) => string;
  translateReason: (reason: string) => string;
  translateSignalName: (name: string) => string;
  translateSignalDetail: (detail: string) => string;
  translateCoverageNote: (note: string, vector: string) => string;
  translateApiMessage: (msg: string) => string;
  translateFeature: (featureKey: string) => string;
}

const LanguageContext = React.createContext<LanguageContextValue | null>(null);

function resolveInitialLang(): LocaleCode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) as LocaleCode | null;
    if (saved && saved in LOCALES) return saved;
  } catch {
    // ignore storage access issues
  }
  return "en";
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = React.useState<LocaleCode>(resolveInitialLang);

  const meta = LANGUAGE_MAP[lang] || LANGUAGE_MAP.en;

  const setLang = React.useCallback((code: LocaleCode) => {
    if (!(code in LOCALES)) return;
    setLangState(code);
    try {
      localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // ignore storage errors
    }
  }, []);

  const t = React.useCallback(
    (key: string, vars?: Record<string, string | number>): string => {
      const activeDict = LOCALES[lang] || LOCALES.en;
      const val = getByPath(activeDict, key) ?? getByPath(LOCALES.en, key) ?? key;
      return interpolate(val, vars);
    },
    [lang]
  );

  // Sync <html lang>, <html dir>, script attribute, and document.title whenever language changes
  React.useEffect(() => {
    const root = document.documentElement;
    root.lang = meta.bcp47;
    root.dir = meta.dir;
    root.dataset.script = meta.scriptGroup;
    document.title = t("brand.pageTitle");
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.setAttribute("content", t("brand.metaDescription"));
  }, [meta, t]);

  const formatNumber = React.useCallback(
    (n: number, opts?: Intl.NumberFormatOptions): string => {
      if (!Number.isFinite(n)) return t("modelhub.validationGraph.naLabel");
      try {
        return new Intl.NumberFormat(meta.bcp47, opts).format(n);
      } catch {
        return String(n);
      }
    },
    [meta.bcp47, t]
  );

  const formatPercent = React.useCallback(
    (val: number, isRatio = false, digits = 1): string => {
      if (!Number.isFinite(val)) return t("modelhub.validationGraph.naLabel");
      const pct = isRatio ? val * 100 : val;
      return (
        formatNumber(pct, {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }) + "%"
      );
    },
    [formatNumber, t]
  );

  const formatTime = React.useCallback(
    (isoOrDate: string | number | Date): string => {
      const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
      if (Number.isNaN(d.getTime())) return String(isoOrDate);
      try {
        return new Intl.DateTimeFormat(meta.bcp47, {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(d);
      } catch {
        return d.toLocaleTimeString();
      }
    },
    [meta.bcp47]
  );

  const translateVector = React.useCallback(
    (vectorId: string) => {
      const k = `vectors.${vectorId}.label`;
      const res = t(k);
      return res !== k ? res : vectorId;
    },
    [t]
  );

  const translateVerdict = React.useCallback(
    (verdict: string) => {
      const k = `results.verdict.${verdict}`;
      const res = t(k);
      return res !== k ? res : verdict;
    },
    [t]
  );

  const translateSource = React.useCallback(
    (source: string) => {
      const k = `results.sources.${source}`;
      const res = t(k);
      return res !== k ? res : source;
    },
    [t]
  );

  const translateReason = React.useCallback(
    (reason: string) => mapReasonText(reason, t, formatNumber),
    [t, formatNumber]
  );

  const translateSignalName = React.useCallback(
    (name: string) => mapSignalName(name, t),
    [t]
  );

  const translateSignalDetail = React.useCallback(
    (detail: string) => mapSignalDetail(detail, t, formatNumber),
    [t, formatNumber]
  );

  const translateCoverageNote = React.useCallback(
    (note: string, vector: string) => mapCoverageNote(note, vector, t),
    [t]
  );

  const translateApiMessage = React.useCallback(
    (msg: string) => mapApiMessage(msg, t, formatNumber),
    [t, formatNumber]
  );

  const translateFeature = React.useCallback(
    (featureKey: string) => {
      const k = `features.${featureKey}`;
      const res = t(k);
      return res !== k ? res : featureKey;
    },
    [t]
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        setLang,
        bcp47: meta.bcp47,
        dir: meta.dir,
        scriptGroup: meta.scriptGroup,
        languages: SUPPORTED_LANGUAGES,
        t,
        formatNumber,
        formatPercent,
        formatTime,
        translateVector,
        translateVerdict,
        translateSource,
        translateReason,
        translateSignalName,
        translateSignalDetail,
        translateCoverageNote,
        translateApiMessage,
        translateFeature,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = React.useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used inside LanguageProvider");
  return ctx;
}
