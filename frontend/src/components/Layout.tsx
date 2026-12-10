import * as React from "react";
import { Globe } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Horizon, Mark } from "./StippleCanvas";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";
import { LocaleCode } from "../i18n/types";

interface LayoutProps {
  dark: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: "/", key: "nav.workbench" },
  { to: "/feed", key: "nav.feed" },
  { to: "/models", key: "nav.models" },
  { to: "/settings", key: "nav.settings" },
];

export function Layout({ dark, onToggleTheme, children }: LayoutProps) {
  const { online, backendUrl } = useBackend();
  const { lang, setLang, dir, scriptGroup, languages, t, formatNumber } = useLanguage();
  const loc = useLocation();
  const [stuck, setStuck] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  React.useEffect(() => {
    setMenuOpen(false);
  }, [loc.pathname]);

  const yearStr = formatNumber(new Date().getFullYear(), { useGrouping: false });

  return (
    <div
      className="sol-root"
      data-theme={dark ? "dark" : "light"}
      data-script={scriptGroup}
      dir={dir}
    >
      <header className="sol-nav" data-stuck={stuck ? "" : undefined}>
        <div className="sol-wrap">
          <Link to="/" className="sol-brand">
            <Mark size={20} />
            <span>{t("brand.name")}</span>
          </Link>

          <nav aria-label={t("nav.mainAria")}>
            <ul className="sol-links">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.to === "/"
                    ? loc.pathname === "/" || loc.pathname === "/check"
                    : loc.pathname === item.to;
                return (
                  <li key={item.to}>
                    <Link to={item.to} data-active={active ? "true" : undefined}>
                      {t(item.key)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="sol-navr">
            <label className="sol-lang-wrap" title={t("nav.languageAria")}>
              <Globe size={14} className="sol-lang-icon" aria-hidden="true" />
              <select
                className="sol-lang-select"
                aria-label={t("nav.languageAria")}
                value={lang}
                onChange={(e) => setLang(e.target.value as LocaleCode)}
              >
                {languages.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.autonym}
                  </option>
                ))}
              </select>
            </label>

            <Link
              to="/settings"
              className="sol-status-chip sol-status-nav"
              title={t("nav.backendTitle", { url: backendUrl })}
            >
              <span className={`sol-status-dot ${online ? "online" : "offline"}`} />
              <span>{online ? t("nav.backendOnline") : t("nav.backendOffline")}</span>
            </Link>

            <button
              type="button"
              className="sol-icon-btn"
              aria-label={dark ? t("nav.toggleLight") : t("nav.toggleDark")}
              title={dark ? t("nav.toggleLight") : t("nav.toggleDark")}
              onClick={onToggleTheme}
            >
              {dark ? (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
                  <path
                    d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>

            <button
              type="button"
              className="sol-icon-btn sol-burger"
              aria-label={t("nav.openMenu")}
              onClick={() => setMenuOpen(true)}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M3 6h12M3 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="sol-sheet" role="dialog" aria-modal="true" aria-label={t("nav.menuAria")}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="sol-brand">
              <Mark size={20} />
              <span>{t("brand.name")}</span>
            </span>
            <button
              type="button"
              className="sol-icon-btn"
              aria-label={t("nav.closeMenu")}
              onClick={() => setMenuOpen(false)}
            >
              ✕
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="sol-btn sol-btn-ghost"
                style={{ justifyContent: "space-between" }}
              >
                <span>{t(item.key)}</span>
                <span className="sol-arrow">→</span>
              </Link>
            ))}
          </div>

          <div style={{ marginTop: 8 }}>
            <label htmlFor="cp-mobile-lang" className="sol-mono" style={{ display: "block", marginBottom: 6 }}>
              {t("nav.languageLabel")}
            </label>
            <select
              id="cp-mobile-lang"
              className="sol-select"
              value={lang}
              onChange={(e) => setLang(e.target.value as LocaleCode)}
            >
              {languages.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.autonym}
                </option>
              ))}
            </select>
          </div>

          <Link to="/settings" className="sol-status-chip" style={{ width: "fit-content" }}>
            <span className={`sol-status-dot ${online ? "online" : "offline"}`} />
            <span>{online ? t("nav.backendOnline") : t("nav.backendOffline")}</span>
          </Link>
        </div>
      )}

      <main style={{ flex: 1 }}>{children}</main>

      <footer className="sol-foot">
        <p className="sol-foot-tag">{t("nav.footerTagline")}</p>
        <Horizon dark={dark} />
        <div className="sol-wrap sol-foot-row">
          <div style={{ display: "flex", gap: 36, flexWrap: "wrap" }}>
            <div>
              <div className="sol-mono" style={{ marginBottom: 6 }}>
                {t("nav.navigationHeading")}
              </div>
              <div style={{ display: "flex", gap: 16, fontSize: 12.5, flexWrap: "wrap" }}>
                {NAV_ITEMS.map((i) => (
                  <Link
                    key={i.to}
                    to={i.to}
                    style={{ color: "var(--sol-soft)", textDecoration: "none" }}
                  >
                    {t(i.key)}
                  </Link>
                ))}
              </div>
            </div>
          </div>
          <div className="sol-foot-meta">
            <div>{t("brand.offlineModelNote")}</div>
            <div>{t("brand.copyrightEdition", { year: yearStr })}</div>
          </div>
        </div>
      </footer>
    </div>
  );
}
