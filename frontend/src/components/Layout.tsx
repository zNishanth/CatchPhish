import * as React from "react";
import { Link, useLocation } from "react-router-dom";
import { Horizon, Mark } from "./StippleCanvas";
import { useBackend } from "../context/BackendContext";
import { LANG_OPTIONS, useLanguage } from "../context/LanguageContext";

interface LayoutProps {
  dark: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: "/", key: "nav_workbench" },
  { to: "/feed", key: "nav_live_feed" },
  { to: "/models", key: "nav_model_hub" },
  { to: "/settings", key: "nav_settings" },
];

export function Layout({ dark, onToggleTheme, children }: LayoutProps) {
  const { online, backendUrl } = useBackend();
  const { lang, setLang, t } = useLanguage();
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

  return (
    <div className="sol-root" data-theme={dark ? "dark" : "light"}>
      <header className="sol-nav" data-stuck={stuck ? "" : undefined}>
        <div className="sol-wrap">
          <Link to="/" className="sol-brand">
            <Mark size={20} />
            <span>catchPhish</span>
          </Link>

          <nav aria-label="Main">
            <ul className="sol-links">
              {NAV_ITEMS.map((item) => {
                const active = item.to === "/"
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
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              style={{
                background: "#14171c",
                color: "#f1f3f5",
                border: "1px solid #333",
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: 12,
              }}
            >
              {LANG_OPTIONS.map((o) => (
                <option key={o.code} value={o.code} style={{ background: "#14171c", color: "#f1f3f5" }}>
                  {o.label}
                </option>
              ))}
            </select>
            <Link to="/settings" className="sol-status-chip" title={`Backend: ${backendUrl}`}>
              <span className={`sol-status-dot ${online ? "online" : "offline"}`} />
              <span>{online ? t("backend_online") : t("backend_offline")}</span>
            </Link>
            <button
              type="button"
              className="sol-icon-btn"
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              onClick={onToggleTheme}
            >
              {dark ? (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="sol-icon-btn sol-burger"
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
            >
              <svg width="18" height="18" viewBox="0 0 18 18">
                <path d="M3 6h12M3 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <div className="sol-sheet" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="sol-brand">
              <Mark size={20} />
              <span>catchPhish</span>
            </span>
            <button type="button" className="sol-icon-btn" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
              ✕
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {NAV_ITEMS.map((item) => (
              <Link key={item.to} to={item.to} className="sol-btn sol-btn-ghost" style={{ justifyContent: "space-between" }}>
                <span>{t(item.key)}</span>
                <span>→</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <main style={{ flex: 1 }}>{children}</main>

      <footer className="sol-foot">
        <p className="sol-foot-tag">
          Deterministic rules, transparent ML models, and on-chain verification — built to be audited.
        </p>
        <Horizon dark={dark} />
        <div className="sol-wrap sol-foot-row">
          <div style={{ display: "flex", gap: 36, flexWrap: "wrap" }}>
            <div>
              <div className="sol-mono" style={{ marginBottom: 6 }}>Navigation</div>
              <div style={{ display: "flex", gap: 16, fontSize: 12.5 }}>
                {NAV_ITEMS.map((i) => (
                  <Link key={i.to} to={i.to} style={{ color: "var(--sol-soft)", textDecoration: "none" }}>
                    {t(i.key)}
                  </Link>
                ))}
              </div>
            </div>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--sol-muted)", textAlign: "right" }}>
            <div>Model A runs offline in-browser via <code>model_url.json</code>.</div>
            <div>catchPhish &copy; {new Date().getFullYear()} · Stipple Orb Template Edition</div>
          </div>
        </div>
      </footer>
    </div>
  );
}
