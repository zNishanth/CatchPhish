import * as React from "react";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";

type AuthMsg =
  | { type: "key"; key: string }
  | { type: "raw"; raw: string };

export function SettingsPage() {
  const {
    backendUrl,
    setBackendUrl,
    online,
    lastCheckedAt,
    probeNow,
    token,
    userEmail,
    login,
    signup,
    logout,
  } = useBackend();
  const { t, formatTime, translateApiMessage } = useLanguage();
  const [urlDraft, setUrlDraft] = React.useState(backendUrl);
  const [mode, setMode] = React.useState<"login" | "signup">("login");
  const [email, setEmail] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [msg, setMsg] = React.useState<AuthMsg | null>(null);
  const [busy, setBusy] = React.useState(false);

  const handleSaveBackend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackendUrl(urlDraft);
    await probeNow();
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === "signup") {
        await signup(email.trim(), username.trim(), password);
        await login(email.trim(), password);
        setMsg({ type: "key", key: "settings.accountCreated" });
      } else {
        await login(email.trim(), password);
        setMsg({ type: "key", key: "settings.signedIn" });
      }
      setPassword("");
    } catch (err) {
      setMsg(
        err instanceof Error && err.message
          ? { type: "raw", raw: err.message }
          : { type: "key", key: "settings.authFailed" }
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sol-sec">
      <div className="sol-wrap" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <span className="sol-mono">{t("settings.eyebrow")}</span>
          <h1 className="sol-h2" style={{ marginTop: 4 }}>
            {t("settings.title")}
          </h1>
        </div>

        <div className="sol-grid-2">
          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 8 }}>
              {t("settings.backendTitle")}
            </div>
            <p style={{ fontSize: 13, color: "var(--sol-soft)", marginTop: 0 }}>
              {t("settings.backendDesc")}
            </p>
            <form
              onSubmit={handleSaveBackend}
              style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}
            >
              <input
                className="sol-input"
                style={{ flex: "1 1 200px" }}
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder={t("settings.backendPlaceholder")}
              />
              <button type="submit" className="sol-btn">
                {t("settings.saveProbe")}
              </button>
            </form>
            <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, flexWrap: "wrap" }}>
              <span
                className={`sol-verdict-pill ${
                  online ? "sol-verdict-safe" : "sol-verdict-suspicious"
                }`}
              >
                {online ? t("settings.connected") : t("settings.offlineFallback")}
              </span>
              {lastCheckedAt && (
                <span style={{ color: "var(--sol-muted)" }}>
                  {t("settings.lastProbe", { time: formatTime(lastCheckedAt) })}
                </span>
              )}
            </div>
          </div>

          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 8 }}>
              {t("settings.jwtTitle")}
            </div>
            {token ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <p style={{ margin: 0, fontSize: 13.5 }}>
                  {t("settings.signedInAs", {
                    email: userEmail || t("settings.authUser"),
                  })}
                </p>
                <div>
                  <button type="button" className="sol-btn sol-btn-ghost" onClick={logout}>
                    {t("settings.signOut")}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="sol-seg-wrap">
                  <button
                    type="button"
                    className="sol-seg-btn"
                    aria-pressed={mode === "login"}
                    onClick={() => setMode("login")}
                  >
                    {t("settings.signInTab")}
                  </button>
                  <button
                    type="button"
                    className="sol-seg-btn"
                    aria-pressed={mode === "signup"}
                    onClick={() => setMode("signup")}
                  >
                    {t("settings.createAccountTab")}
                  </button>
                </div>
                <input
                  className="sol-input"
                  type="email"
                  required
                  placeholder={t("settings.emailPlaceholder")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                {mode === "signup" && (
                  <input
                    className="sol-input"
                    required
                    placeholder={t("settings.usernamePlaceholder")}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                )}
                <input
                  className="sol-input"
                  type="password"
                  required
                  placeholder={t("settings.passwordPlaceholder")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="submit" className="sol-btn" disabled={busy || !online}>
                  {busy
                    ? t("settings.working")
                    : mode === "login"
                    ? t("settings.signInBtn")
                    : t("settings.registerBtn")}
                </button>
              </form>
            )}
            {msg && (
              <p style={{ fontSize: 12.5, color: "var(--sol-accent)", marginTop: 10, marginBottom: 0 }}>
                {msg.type === "key" ? t(msg.key) : translateApiMessage(msg.raw)}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
