// Custom runtime i18n layer for CatchPhish (12 languages + RTL support for Urdu).
(function (root) {
  "use strict";

  const SUPPORTED = ["en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "es", "fr", "ru", "ur"];
  const RTL = new Set(["ur"]);
  const LANG_NAMES = {
    en: "English",
    hi: "हिन्दी (Hindi)",
    kn: "ಕನ್ನಡ (Kannada)",
    ta: "தமிழ் (Tamil)",
    te: "తెలుగు (Telugu)",
    ml: "മലയാളം (Malayalam)",
    bn: "বাংলা (Bengali)",
    mr: "मराठी (Marathi)",
    es: "Español (Spanish)",
    fr: "Français (French)",
    ru: "Русский (Russian)",
    ur: "اردو (Urdu)",
  };

  let _currentLang = "en";
  let _dict = {};
  let _fallback = {};
  const _listeners = new Set();

  function detectDefaultLang() {
    try {
      const ui = (chrome.i18n.getUILanguage() || "en").toLowerCase().split("-")[0];
      return SUPPORTED.includes(ui) ? ui : "en";
    } catch (_) {
      return "en";
    }
  }

  async function loadLocale(lang) {
    const code = SUPPORTED.includes(lang) ? lang : "en";
    if (!Object.keys(_fallback).length) {
      const enRes = await fetch(chrome.runtime.getURL("locales/en.json"));
      if (enRes.ok) _fallback = await enRes.json();
    }
    if (code === "en") {
      _dict = _fallback;
    } else {
      const res = await fetch(chrome.runtime.getURL(`locales/${code}.json`));
      _dict = res.ok ? await res.json() : _fallback;
    }
    _currentLang = code;
    applyDirection(code);
    applyDomTranslations();
    _listeners.forEach((fn) => fn(code));
  }

  function applyDirection(code) {
    if (typeof document === "undefined") return;
    const dir = RTL.has(code) ? "rtl" : "ltr";
    document.documentElement.setAttribute("dir", dir);
    document.documentElement.setAttribute("lang", code);
  }

  function t(key, params = {}) {
    let str = _dict[key] ?? _fallback[key] ?? key;
    for (const [k, v] of Object.entries(params || {})) {
      str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
    return str;
  }

  function applyDomTranslations() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    });
  }

  async function init() {
    const def = detectDefaultLang();
    const st = await chrome.storage.sync.get({ language: def });
    await loadLocale(st.language);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes.language && changes.language.newValue) {
        loadLocale(changes.language.newValue);
      }
    });
  }

  async function setLanguage(lang) {
    const code = SUPPORTED.includes(lang) ? lang : "en";
    await chrome.storage.sync.set({ language: code });
    await loadLocale(code);
  }

  function onChange(fn) {
    _listeners.add(fn);
  }

  root.CatchPhishI18n = {
    SUPPORTED,
    LANG_NAMES,
    init,
    t,
    setLanguage,
    getLanguage: () => _currentLang,
    onChange,
    applyDomTranslations,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
