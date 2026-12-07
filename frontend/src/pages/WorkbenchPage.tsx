import * as React from "react";
import { useSearchParams } from "react-router-dom";
import { Arrow, Orb } from "../components/StippleCanvas";
import { useBackend } from "../context/BackendContext";
import { AnalyzePayload, AnalyzeResponse, ThreatVector } from "../lib/offlineEngine";

interface VectorMeta {
  id: ThreatVector;
  label: string;
  mode: "url" | "domain" | "text" | "email";
  badge: string;
  hint: string;
}

const VECTORS: VectorMeta[] = [
  { id: "auto", label: "Auto", mode: "url", badge: "Auto-detect", hint: "Detects URL, SMS, domain, OAuth, or email input" },
  { id: "url", label: "URL / Web", mode: "url", badge: "ML (26/48) + Rules", hint: "Model A fast path (26 URL features) or Deep Model B (48 features)" },
  { id: "smishing", label: "Smishing / Call", mode: "text", badge: "ML (5.9k) + Rules", hint: "SMS phishing classifier + synthetic call-scam signal" },
  { id: "pharming", label: "Pharming / DNS", mode: "domain", badge: "Partial ML + Rules", hint: "Generated/tunneling domain ML + homograph/punycode + deep DNS/TLS" },
  { id: "email", label: "Email", mode: "email", badge: "Rules + Tiny ML", hint: "Validated on 200 emails (rules primary, TF-IDF secondary)" },
  { id: "bec", label: "BEC", mode: "email", badge: "Rules + Tiny ML", hint: "Executive wire-transfer & display-name spoof rules" },
  { id: "clone", label: "Clone", mode: "email", badge: "Rules", hint: "Brand-cloned message & mismatched link checks" },
  { id: "bulk", label: "Bulk", mode: "email", badge: "Rules", hint: "Mass campaign & credential-lure heuristics" },
  { id: "whaling", label: "Whaling", mode: "email", badge: "Rules only", hint: "C-suite impersonation & confidential transfer rules (no ML data)" },
  { id: "oauth", label: "OAuth", mode: "url", badge: "Rules only", hint: "Authorization redirect_uri & over-privileged scope rules (no ML data)" },
  { id: "quishing", label: "Quishing", mode: "text", badge: "ML (20k QR) + Rules", hint: "Upload QR PNG/JPG or paste QR payload (Kaggle qr-code-quishing-200k)" },
  { id: "angler", label: "Angler", mode: "text", badge: "Rules only", hint: "Fake support handle & seed-phrase lure rules (no ML data)" },
];

const SAMPLES: { label: string; vector: ThreatVector; payload: AnalyzePayload }[] = [
  {
    label: "Phishing URL (SBI KYC)",
    vector: "url",
    payload: { url: "http://sbi-kyc-update.top/verify-account?id=9182", link_text: "www.sbi.co.in" },
  },
  {
    label: "Safe URL (GitHub)",
    vector: "url",
    payload: { url: "https://github.com/anthropics" },
  },
  {
    label: "Smishing SMS",
    vector: "smishing",
    payload: { text: "BankOfAmerica Alert 137943. Please follow http://bit.do/cgjK and re-activate your KYC immediately." },
  },
  {
    label: "Hinglish Scam Call",
    vector: "smishing",
    payload: { text: "Sir main Mumbai CBI cyber cell se bol raha hoon, aapke Aadhaar par digital arrest warrant hai, turant UPI transfer verify karo." },
  },
  {
    label: "DGA Domain",
    vector: "pharming",
    payload: { domain: "myomgeocygocsouc.org" },
  },
  {
    label: "BEC Wire (Email)",
    vector: "bec",
    payload: {
      subject: "Urgent Confidential Wire Transfer",
      sender_name: "CEO David Carter",
      sender_email: "david.carter@exec-finance-update.xyz",
      body: "I am in a board meeting. Please initiate an urgent SWIFT wire transfer today and do not discuss with anyone.",
    },
  },
  {
    label: "OAuth Trap",
    vector: "oauth",
    payload: { url: "https://login.example.com/oauth2/authorize?client_id=99&redirect_uri=http://token-harvest.tk/cb&scope=mail.read%20offline_access" },
  },
  {
    label: "Quishing QR",
    vector: "quishing",
    payload: { text: "Scan QR code to complete mandatory 2FA reset: http://mfa-reset-portal.xyz/qr" },
  },
];

const FAQS = [
  {
    q: "How does offline scoring work when the Django backend isn't running?",
    a: "Model A (26 URL-lexical features exported from Phishing_Legitimate_full.csv into model_url.json) runs directly in your browser in under 2 ms, paired with local URL rules and a top-domain allowlist.",
  },
  {
    q: "Which vectors are backed by real ML models vs. rules only?",
    a: "Website URLs (Phishing_Legitimate_full.csv), Smishing (Dataset_5971.csv), and generated/tunneling domains (dnsspoofing.csv) use supervised ML. Hinglish/English call-scam files are synthetic/LLM-generated and serve only as a secondary signal. Whaling, OAuth, Quishing, and Angler are strictly rules-only.",
  },
  {
    q: "Does dnsspoofing.csv detect real DNS cache poisoning?",
    a: "No. Inspection showed dnsspoofing.csv holds domain strings across 3 classes (normal, DGA/random, and long encoded tunneling subdomains). It detects machine-generated or tunneling domains, not spoofed DNS resolver packets.",
  },
  {
    q: "How does Deep Scan differ from Fast Scan?",
    a: "Fast Scan does zero network I/O. Enabling Deep Scan lets the Django backend perform an SSRF-guarded page fetch (ml/safe_fetch.py) to extract all 48 features for Model B, or run live DNS/TLS checks for pharming.",
  },
];

export function WorkbenchPage({ dark }: { dark: boolean }) {
  const { analyze, online, token, reportUrl, chainReport } = useBackend();
  const [searchParams] = useSearchParams();

  const [vector, setVector] = React.useState<ThreatVector>("auto");
  const [urlInput, setUrlInput] = React.useState("");
  const [domainInput, setDomainInput] = React.useState("");
  const [textInput, setTextInput] = React.useState("");
  const [linkText, setLinkText] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [senderName, setSenderName] = React.useState("");
  const [senderEmail, setSenderEmail] = React.useState("");
  const [qrImageBase64, setQrImageBase64] = React.useState("");
  const [qrFileName, setQrFileName] = React.useState("");
  const [deep, setDeep] = React.useState(false);

  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<AnalyzeResponse | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [actionMsg, setActionMsg] = React.useState<string | null>(null);
  const [openFaq, setOpenFaq] = React.useState<number | null>(0);
  const autoRanRef = React.useRef<string | null>(null);

  const meta = VECTORS.find((v) => v.id === vector) || VECTORS[0];

  const runScan = React.useCallback(
    async (vec: ThreatVector, payload: AnalyzePayload, useDeep: boolean) => {
      setLoading(true);
      setErr(null);
      setActionMsg(null);
      try {
        const res = await analyze(vec, payload, useDeep);
        setResult(res);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Scan failed");
      } finally {
        setLoading(false);
      }
    },
    [analyze]
  );

  // Deep link support: #/check?url=https://...
  React.useEffect(() => {
    const qUrl = searchParams.get("url");
    if (qUrl && autoRanRef.current !== qUrl) {
      autoRanRef.current = qUrl;
      setVector("url");
      setUrlInput(qUrl);
      runScan("url", { url: qUrl }, false);
    }
  }, [searchParams, runScan]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: AnalyzePayload =
      meta.mode === "url"
        ? { url: urlInput.trim(), link_text: linkText.trim() || undefined }
        : meta.mode === "domain"
        ? { domain: domainInput.trim() }
        : meta.mode === "email"
        ? { subject: subject.trim(), sender_name: senderName.trim(), sender_email: senderEmail.trim(), body: textInput.trim() }
        : { text: textInput.trim(), image_base64: vector === "quishing" && qrImageBase64 ? qrImageBase64 : undefined };

    if (!Object.values(payload).some((v) => v && v.length > 0)) {
      setErr("Enter a URL, domain, message, QR image, or email sample to analyze.");
      return;
    }
    runScan(vector, payload, deep);
  };

  const applySample = (s: (typeof SAMPLES)[number]) => {
    setVector(s.vector);
    setUrlInput(s.payload.url || "");
    setLinkText(s.payload.link_text || "");
    setDomainInput(s.payload.domain || "");
    setTextInput(s.payload.text || s.payload.body || "");
    setSubject(s.payload.subject || "");
    setSenderName(s.payload.sender_name || "");
    setSenderEmail(s.payload.sender_email || "");
    runScan(s.vector, s.payload, false);
  };

  const targetUrlForReport = urlInput.trim() || result?.vector === "url" ? urlInput.trim() : "";

  return (
    <>
      {/* Hero matching stipple-orb-landing */}
      <section className="sol-hero">
        <div className="sol-wrap sol-hero-grid">
          <div>
            <span className="sol-mono">AI + Deterministic Rules + Web3 Registry</span>
            <h1 className="sol-h1" style={{ marginTop: 10 }}>
              <span className="sol-muted">Catch phishing</span>
              <span>Before the Click</span>
            </h1>
            <p className="sol-hero-text">
              Real-time multi-vector inspection across URLs, SMS smishing, DGA/tunneling domains,
              and BEC emails — powered by dataset-trained models with full offline fallback.
            </p>
            <div className="sol-hero-cta">
              <a
                href="#workbench"
                className="sol-btn"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById("workbench")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Open Workbench
                <Arrow />
              </a>
              <span style={{ fontSize: 12.5, color: "var(--sol-soft)" }}>
                {online ? "Connected to Django API (:8000)" : "Offline mode active (Model A JSON)"}
              </span>
            </div>
          </div>
          <Orb dark={dark} />
        </div>
      </section>

      {/* Workbench */}
      <section id="workbench" className="sol-sec">
        <div className="sol-wrap">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
            <div>
              <span className="sol-mono">Multi-Vector Inspector</span>
              <h2 className="sol-h2" style={{ marginTop: 4 }}>Threat Workbench</h2>
            </div>
            <span className="sol-status-chip">
              <strong>{meta.badge}</strong>
            </span>
          </div>

          <div className="sol-surface">
            {/* Vector selector */}
            <div className="sol-seg-wrap" role="group" aria-label="Threat vector">
              {VECTORS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className="sol-seg-btn"
                  aria-pressed={vector === v.id}
                  onClick={() => {
                    setVector(v.id);
                    setErr(null);
                  }}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 12.5, color: "var(--sol-muted)", marginTop: 10, marginBottom: 14 }}>
              {meta.hint}
            </p>

            {/* Sample presets */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
              <span className="sol-mono" style={{ alignSelf: "center", marginRight: 6 }}>Samples:</span>
              {SAMPLES.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="sol-seg-btn"
                  style={{ border: "1px solid var(--sol-line2)", background: "var(--sol-paper)", height: 26, fontSize: 11.5 }}
                  onClick={() => applySample(s)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {meta.mode === "url" && (
                <div className="sol-grid-2">
                  <div>
                    <label className="sol-mono" htmlFor="cp-url">Target URL</label>
                    <input
                      id="cp-url"
                      className="sol-input"
                      style={{ marginTop: 5 }}
                      placeholder="https://example.com/login"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="sol-mono" htmlFor="cp-linktext">Visible Link Text (optional mismatch check)</label>
                    <input
                      id="cp-linktext"
                      className="sol-input"
                      style={{ marginTop: 5 }}
                      placeholder="e.g. www.hdfcbank.com"
                      value={linkText}
                      onChange={(e) => setLinkText(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {meta.mode === "domain" && (
                <div>
                  <label className="sol-mono" htmlFor="cp-domain">Domain / Hostname</label>
                  <input
                    id="cp-domain"
                    className="sol-input"
                    style={{ marginTop: 5 }}
                    placeholder="e.g. myomgeocygocsouc.org or xn--pypal-4ve.com"
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                  />
                </div>
              )}

              {meta.mode === "email" && (
                <>
                  <div className="sol-grid-3">
                    <div>
                      <label className="sol-mono" htmlFor="cp-subj">Subject</label>
                      <input id="cp-subj" className="sol-input" style={{ marginTop: 5 }} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Urgent Invoice / Wire" />
                    </div>
                    <div>
                      <label className="sol-mono" htmlFor="cp-sname">Sender Name</label>
                      <input id="cp-sname" className="sol-input" style={{ marginTop: 5 }} value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="PayPal Support" />
                    </div>
                    <div>
                      <label className="sol-mono" htmlFor="cp-semail">Sender Email</label>
                      <input id="cp-semail" className="sol-input" style={{ marginTop: 5 }} value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} placeholder="alert@secure-mail.tk" />
                    </div>
                  </div>
                  <div>
                    <label className="sol-mono" htmlFor="cp-body">Email Body</label>
                    <textarea id="cp-body" rows={3} className="sol-textarea" style={{ marginTop: 5 }} value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder="Paste email body..." />
                  </div>
                </>
              )}

              {meta.mode === "text" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <label className="sol-mono" htmlFor="cp-text">Message / Script / QR Payload</label>
                    <textarea
                      id="cp-text"
                      rows={3}
                      className="sol-textarea"
                      style={{ marginTop: 5 }}
                      placeholder="Paste SMS text, scam-call transcript, QR decoded payload, or support DM..."
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                    />
                  </div>
                  {vector === "quishing" && (
                    <div>
                      <label className="sol-mono" htmlFor="cp-qrfile">Or Upload QR Code Image (PNG / JPG — backend decodes &amp; runs 263-feat Image + Payload ML)</label>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 5 }}>
                        <input
                          id="cp-qrfile"
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setQrFileName(file.name);
                            const reader = new FileReader();
                            reader.onload = () => {
                              setQrImageBase64(typeof reader.result === "string" ? reader.result : "");
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                        {qrFileName && <span style={{ fontSize: 12, color: "var(--sol-muted)" }}>{qrFileName}</span>}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--sol-soft)", cursor: "pointer" }}>
                  <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} disabled={!online} />
                  <span>Deep Scan (Model B 48-feature SSRF page fetch / live DNS+TLS — requires backend)</span>
                </label>

                <button type="submit" className="sol-btn" disabled={loading}>
                  {loading ? "Analyzing..." : "Analyze Threat"}
                  <Arrow />
                </button>
              </div>
            </form>

            {err && (
              <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, background: "var(--sol-danger-bg)", color: "var(--sol-danger)", fontSize: 13 }}>
                {err}
              </div>
            )}

            {/* Result Panel */}
            {result && (
              <div className="sol-panel-box" style={{ marginTop: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className={`sol-verdict-pill sol-verdict-${result.verdict}`}>
                      {result.verdict}
                    </span>
                    <strong style={{ fontSize: 18 }}>Risk Score: {result.score}/100</strong>
                    <span className="sol-mono">Vector: {result.vector}</span>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span className="sol-status-chip">
                      {result.offline ? "Offline Browser Engine" : result.deep_used ? "Backend Deep Scan" : "Backend Fast+ML"}
                    </span>
                    <span className="sol-status-chip">Confidence: {(result.confidence * 100).toFixed(1)}%</span>
                  </div>
                </div>

                <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 8, marginBottom: 12 }}>
                  {result.coverage.data_note}
                </p>

                <div className="sol-grid-2">
                  <div className="sol-surface" style={{ padding: 14 }}>
                    <div className="sol-mono" style={{ marginBottom: 8 }}>Key Reasons</div>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--sol-soft)" }}>
                      {result.reasons.map((r, i) => (
                        <li key={i} style={{ marginBottom: 4 }}>{r}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="sol-surface" style={{ padding: 14 }}>
                    <div className="sol-mono" style={{ marginBottom: 8 }}>Signal Breakdown</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {result.signals.map((sig, idx) => (
                        <div key={idx} style={{ fontSize: 12.5, borderBottom: "1px dashed var(--sol-line)", paddingBottom: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <strong>{sig.name}</strong>
                            <span className="sol-mono">{sig.source} · {sig.score}</span>
                          </div>
                          <div style={{ color: "var(--sol-soft)", fontSize: 12 }}>{sig.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {targetUrlForReport && online && (
                  <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="sol-btn sol-pill sol-btn-ghost"
                      disabled={!token}
                      onClick={async () => {
                        try {
                          const r = await reportUrl(targetUrlForReport);
                          setActionMsg(r.msg);
                        } catch (e) {
                          setActionMsg(e instanceof Error ? e.message : "Report failed");
                        }
                      }}
                    >
                      Report Phishing
                    </button>
                    <button
                      type="button"
                      className="sol-btn sol-pill sol-btn-ghost"
                      disabled={!token}
                      onClick={async () => {
                        try {
                          const r = await chainReport(targetUrlForReport);
                          setActionMsg(r.already_on_chain ? `Already on-chain (${r.url_hash.slice(0, 12)}...)` : `Recorded tx: ${r.tx_hash?.slice(0, 14)}...`);
                        } catch (e) {
                          setActionMsg(e instanceof Error ? e.message : "Chain report failed");
                        }
                      }}
                    >
                      Record On-Chain
                    </button>
                    {!token && <span style={{ fontSize: 12, color: "var(--sol-muted)" }}>Sign in under Settings to submit community/chain reports.</span>}
                    {actionMsg && <span style={{ fontSize: 12.5, color: "var(--sol-accent)" }}>{actionMsg}</span>}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* How It Works (template 3-column section) */}
      <section className="sol-sec">
        <div className="sol-wrap">
          <span className="sol-mono">Architecture</span>
          <h2 className="sol-h2" style={{ marginTop: 4, marginBottom: 18 }}>How CatchPhish Works</h2>
          <div className="sol-grid-3">
            <div className="sol-surface">
              <div className="sol-mono">01 · Fast Path</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>26 URL Features + Rules</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                Identical feature extraction in Python, TypeScript, and the Gmail MV3 extension scores links in milliseconds with zero network I/O.
              </p>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">02 · Deep &amp; Text ML</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>48-Feature &amp; NLP Models</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                SSRF-guarded page fetching powers Model B (48 features), alongside calibrated Smishing TF-IDF and group-split Domain DGA/tunneling models.
              </p>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">03 · Honest Guardrails</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>Allowlist &amp; Web3 Threshold</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                Top-5k registrable-domain allowlisting protects against HTTPS distribution shift, while multi-reporter thresholds guard on-chain commits.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="sol-sec">
        <div className="sol-wrap">
          <span className="sol-mono">Transparency</span>
          <h2 className="sol-h2" style={{ marginTop: 4, marginBottom: 18 }}>Questions &amp; Model Limits</h2>
          <div className="sol-grid-2">
            {FAQS.map((item, idx) => (
              <div key={idx} className="sol-qa">
                <button type="button" onClick={() => setOpenFaq(openFaq === idx ? null : idx)}>
                  <span>{item.q}</span>
                  <span>{openFaq === idx ? "−" : "+"}</span>
                </button>
                {openFaq === idx && <p>{item.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
