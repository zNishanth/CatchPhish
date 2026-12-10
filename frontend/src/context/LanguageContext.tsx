import React, { createContext, useContext, useEffect, useState } from "react";

export const LANG_OPTIONS: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)" },
  { code: "ta", label: "தமிழ் (Tamil)" },
  { code: "te", label: "తెలుగు (Telugu)" },
  { code: "ml", label: "മലയാളം (Malayalam)" },
  { code: "bn", label: "বাংলা (Bengali)" },
  { code: "mr", label: "मराठी (Marathi)" },
  { code: "es", label: "Español (Spanish)" },
  { code: "fr", label: "Français (French)" },
  { code: "ru", label: "Русский (Russian)" },
  { code: "ur", label: "اردو (Urdu)" },
];

const DICTS: Record<string, Record<string, string>> = {
  en: {
    nav_workbench: "Workbench",
    nav_live_feed: "Live Feed",
    nav_model_hub: "Model Hub",
    nav_settings: "Settings",
    backend_online: "Backend Online",
    backend_offline: "Offline · Model A",
    threat_workbench: "Threat Workbench",
    analyze: "Analyze",
  },
  hi: {
    nav_workbench: "वर्कबेंच",
    nav_live_feed: "लाइव फ़ीड",
    nav_model_hub: "मॉडल हब",
    nav_settings: "सेटिंग्स",
    backend_online: "बैकएंड ऑनलाइन",
    backend_offline: "ऑफ़लाइन · मॉडल A",
    threat_workbench: "थ्रेट वर्कबेंच",
    analyze: "जांचें",
  },
  kn: {
    nav_workbench: "ವರ್ಕ್‌ಬೆಂಚ್",
    nav_live_feed: "ಲೈವ್ ಫೀಡ್",
    nav_model_hub: "ಮಾಡೆಲ್ ಹಬ್",
    nav_settings: "ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    backend_online: "ಬ್ಯಾಕೆಂಡ್ ಆನ್‌ಲೈನ್",
    backend_offline: "ಆಫ್‌ಲೈನ್ · ಮಾಡೆಲ್ A",
    threat_workbench: "ಥ್ರೆಟ್ ವರ್ಕ್‌ಬೆಂಚ್",
    analyze: "ವಿಶ್ಲೇಷಿಸಿ",
  },
  ta: {
    nav_workbench: "பணிப்பலகை",
    nav_live_feed: "நேரலை ஊட்டம்",
    nav_model_hub: "மாதிரி மையம்",
    nav_settings: "அமைப்புகள்",
    backend_online: "பின்தளம் ஆன்லைன்",
    backend_offline: "ஆஃப்லைன் · மாதிரி A",
    threat_workbench: "அச்சுறுத்தல் பணிப்பலகை",
    analyze: "ஆய்வு செய்",
  },
  te: {
    nav_workbench: "వర్క్‌బెంచ్",
    nav_live_feed: "లైవ్ ఫీడ్",
    nav_model_hub: "మోడల్ హబ్",
    nav_settings: "సెట్టింగ్‌లు",
    backend_online: "బ్యాకెండ్ ఆన్‌లైన్",
    backend_offline: "ఆఫ్‌లైన్ · మోడల్ A",
    threat_workbench: "థ్రెట్ వర్క్‌బೆంచ్",
    analyze: "విశ్లేషించు",
  },
  ml: {
    nav_workbench: "വർക്ക്‌ബെഞ്ച്",
    nav_live_feed: "ലൈവ് ഫീഡ്",
    nav_model_hub: "മോഡൽ ഹബ്",
    nav_settings: "ക്രമീകരണങ്ങൾ",
    backend_online: "ബാക്കെൻഡ് ഓൺലൈൻ",
    backend_offline: "ഓഫ്‌ലൈൻ · മോഡൽ A",
    threat_workbench: "ത്രെട്ട് വർക്ക്‌ബെഞ്ച്",
    analyze: "പരിശോധിക്കുക",
  },
  bn: {
    nav_workbench: "ওয়ার্কবেঞ্চ",
    nav_live_feed: "লাইভ ফিড",
    nav_model_hub: "মডেল হাব",
    nav_settings: "সেটিংস",
    backend_online: "ব্যাকএন্ড অনলাইন",
    backend_offline: "অফলাইন · মডেল A",
    threat_workbench: "থ্রেট ওয়ার্কবেঞ্চ",
    analyze: "বিশ্লেষণ করুন",
  },
  mr: {
    nav_workbench: "वर्कबेंच",
    nav_live_feed: "लाइव्ह फीड",
    nav_model_hub: "मॉडेल हब",
    nav_settings: "सेटिंग्ज",
    backend_online: "बॅकएंड ऑनलाइन",
    backend_offline: "ऑफलाइन · मॉडेल A",
    threat_workbench: "थ्रेट वर्कबेंच",
    analyze: "तपासा",
  },
  es: {
    nav_workbench: "Banco de trabajo",
    nav_live_feed: "Feed en vivo",
    nav_model_hub: "Centro de modelos",
    nav_settings: "Configuración",
    backend_online: "Backend en línea",
    backend_offline: "Sin conexión · Modelo A",
    threat_workbench: "Banco de amenazas",
    analyze: "Analizar",
  },
  fr: {
    nav_workbench: "Atelier",
    nav_live_feed: "Flux en direct",
    nav_model_hub: "Hub de modèles",
    nav_settings: "Paramètres",
    backend_online: "Backend en ligne",
    backend_offline: "Hors ligne · Modèle A",
    threat_workbench: "Atelier des menaces",
    analyze: "Analyser",
  },
  ru: {
    nav_workbench: "Рабочая панель",
    nav_live_feed: "Лента в реальном времени",
    nav_model_hub: "Центр моделей",
    nav_settings: "Настройки",
    backend_online: "Бэкенд онлайн",
    backend_offline: "Офлайн · Модель A",
    threat_workbench: "Анализ угроз",
    analyze: "Проверить",
  },
  ur: {
    nav_workbench: "ورک بینچ",
    nav_live_feed: "لائیو فیڈ",
    nav_model_hub: "ماڈل ہب",
    nav_settings: "ترتیبات",
    backend_online: "بیک اینڈ آن لائن",
    backend_offline: "آف لائن · ماڈل A",
    threat_workbench: "خطرات کا ورک بینچ",
    analyze: "تجزیہ کریں",
  },
};

interface LangCtx {
  lang: string;
  setLang: (code: string) => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LangCtx>({
  lang: "en",
  setLang: () => {},
  t: (k) => k,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState(() => localStorage.getItem("cp_lang") || "en");

  useEffect(() => {
    localStorage.setItem("cp_lang", lang);
    document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (key: string) => DICTS[lang]?.[key] ?? DICTS.en[key] ?? key;

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
