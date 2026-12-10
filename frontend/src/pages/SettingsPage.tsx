import * as React from "react";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";

export function SettingsPage() {
  const { backendUrl, setBackendUrl, online, lastCheckedAt, probeNow, token, userEmail, login, signup, logout } = useBackend();
  const { t } = useLanguage();
  const [urlDraft, setUrlDraft] = React.useState(backendUrl);
  const [mode, setMode] = React.useState<"login" | "signup">("login");
  const [email, setEmail] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);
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
        setMsg("Account created and signed in.");
      } else {
        await login(email.trim(), password);
        setMsg("Signed in.");
      }
      setPassword("");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sol-sec">
      <div className="sol-wrap" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div>
          <span className="sol-mono">Configuration</span>
          <h1 className="sol-h2" style={{ marginTop: 4 }}>{t("nav_settings")}</h1>
        </div>

        <div className="sol-grid-2">
          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 8 }}>Report Phishing Website or Email</div>
            <p style={{ fontSize: 13, color: "var(--sol-soft)", marginTop: 0 }}>
              Submit a suspicious URL or email. It will be tested by our detector and added to the dataset if confirmed.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const val = urlDraft.trim();
                if (!val) return;
                setBusy(true);
                setMsg("Testing submission...");
                try {
                  const res = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/scan/`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ page_url: val, context: "report_check" }),
                  });
                  const data = await res.json();
                  const score = Number(data.risk_score ?? 0);
                  if (score >= 40) {
                    const headers: Record<string, string> = { "Content-Type": "application/json" };
                    if (token) headers.Authorization = `Bearer ${token}`;
                    const rep = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/report/`, {
                      method: "POST",
                      headers,
                      body: JSON.stringify({ url: val }),
                    });
                    setMsg(rep.ok ? `Confirmed fishy (${score}/100) and added to dataset.` : `Fishy (${score}/100). Sign in to submit report.`);
                  } else {
                    setMsg(`Tested (${score}/100 — Safe). Not added to phishing dataset.`);
                  }
                } catch {
                  setMsg("Could not reach backend to verify.");
                } finally {
                  setBusy(false);
                }
              }}
              style={{ display: "flex", gap: 8, marginBottom: 12 }}
            >
              <input className="sol-input" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} placeholder="https://suspicious-site.com or email text" />
              <button type="submit" className="sol-btn" disabled={busy}>Test &amp; Report</button>
            </form>
            {msg && <p style={{ margin: 0, fontSize: 12.5, color: "var(--sol-soft)" }}>{msg}</p>}
          </div>

          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 8 }}>JWT Account (Required for Reports &amp; Retrain)</div>
            {token ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <p style={{ margin: 0, fontSize: 13.5 }}>
                  Signed in as <strong>{userEmail || "authenticated user"}</strong>.
                </p>
                <div>
                  <button type="button" className="sol-btn sol-btn-ghost" onClick={logout}>Sign Out</button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="sol-seg-wrap">
                  <button type="button" className="sol-seg-btn" aria-pressed={mode === "login"} onClick={() => setMode("login")}>Sign in</button>
                  <button type="button" className="sol-seg-btn" aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>Create account</button>
                </div>
                <input className="sol-input" type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
                {mode === "signup" && (
                  <input className="sol-input" required placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
                )}
                <input className="sol-input" type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="submit" className="sol-btn" disabled={busy || !online}>
                  {busy ? "Working..." : mode === "login" ? "Sign in" : "Register"}
                </button>
              </form>
            )}
            {msg && <p style={{ fontSize: 12.5, color: "var(--sol-accent)", marginTop: 10, marginBottom: 0 }}>{msg}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
