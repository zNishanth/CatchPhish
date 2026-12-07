import * as React from "react";
import { useBackend } from "../context/BackendContext";

export function SettingsPage() {
  const { backendUrl, setBackendUrl, online, lastCheckedAt, probeNow, token, userEmail, login, signup, logout } = useBackend();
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
          <h1 className="sol-h2" style={{ marginTop: 4 }}>Settings &amp; Account</h1>
        </div>

        <div className="sol-grid-2">
          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 8 }}>Django Backend Connection</div>
            <p style={{ fontSize: 13, color: "var(--sol-soft)", marginTop: 0 }}>
              Auto-probes <code>/api/health/</code> every 3 s while offline and every 15 s while connected.
            </p>
            <form onSubmit={handleSaveBackend} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <input className="sol-input" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} placeholder="http://127.0.0.1:8000" />
              <button type="submit" className="sol-btn">Save &amp; Probe</button>
            </form>
            <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5 }}>
              <span className={`sol-verdict-pill ${online ? "sol-verdict-safe" : "sol-verdict-suspicious"}`}>
                {online ? "Connected" : "Offline (Model A Fallback)"}
              </span>
              {lastCheckedAt && <span style={{ color: "var(--sol-muted)" }}>Last probe: {lastCheckedAt}</span>}
            </div>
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
