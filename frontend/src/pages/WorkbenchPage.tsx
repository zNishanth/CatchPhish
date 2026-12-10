import * as React from "react";
import { useSearchParams } from "react-router-dom";
import { RiskGauge } from "../components/RiskGauge";
import { Arrow, Orb } from "../components/StippleCanvas";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";
import { AnalyzePayload, AnalyzeResponse, ThreatVector } from "../lib/offlineEngine";

interface VectorConfig {
  id: ThreatVector;
  mode: "url" | "domain" | "text" | "email";
}

const VECTORS: VectorConfig[] = [
  { id: "auto", mode: "url" },
  { id: "url", mode: "url" },
  { id: "smishing", mode: "text" },
  { id: "pharming", mode: "domain" },
  { id: "email", mode: "email" },
  { id: "bec", mode: "email" },
  { id: "clone", mode: "email" },
  { id: "bulk", mode: "email" },
  { id: "whaling", mode: "email" },
  { id: "oauth", mode: "url" },
  { id: "quishing", mode: "text" },
  { id: "angler", mode: "text" },
];

const SAMPLES: { key: string; vector: ThreatVector; payload: AnalyzePayload }[] = [
  {
    key: "samples.phishUrl",
    vector: "url",
    payload: { url: "http://sbi-kyc-update.top/verify-account?id=9182", link_text: "www.sbi.co.in" },
  },
  {
    key: "samples.safeUrl",
    vector: "url",
    payload: { url: "https://github.com/anthropics" },
  },
  {
    key: "samples.smishingSms",
    vector: "smishing",
    payload: { text: "BankOfAmerica Alert 137943. Please follow http://bit.do/cgjK and re-activate your KYC immediately." },
  },
  {
    key: "samples.hinglishCall",
    vector: "smishing",
    payload: { text: "Sir main Mumbai CBI cyber cell se bol raha hoon, aapke Aadhaar par digital arrest warrant hai, turant UPI transfer verify karo." },
  },
  {
    key: "samples.dgaDomain",
    vector: "pharming",
    payload: { domain: "myomgeocygocsouc.org" },
  },
  {
    key: "samples.becWire",
    vector: "bec",
    payload: {
      subject: "Urgent Confidential Wire Transfer",
      sender_name: "CEO David Carter",
      sender_email: "david.carter@exec-finance-update.xyz",
      body: "I am in a board meeting. Please initiate an urgent SWIFT wire transfer today and do not discuss with anyone.",
    },
  },
  {
    key: "samples.oauthTrap",
    vector: "oauth",
    payload: { url: "https://login.example.com/oauth2/authorize?client_id=99&redirect_uri=http://token-harvest.tk/cb&scope=mail.read%20offline_access" },
  },
  {
    key: "samples.quishingQr",
    vector: "quishing",
    payload: { text: "Scan QR code to complete mandatory 2FA reset: http://mfa-reset-portal.xyz/qr" },
  },
];

const FAQ_KEYS = [
  { q: "faqs.q1", a: "faqs.a1" },
  { q: "faqs.q2", a: "faqs.a2" },
  { q: "faqs.q3", a: "faqs.a3" },
  { q: "faqs.q4", a: "faqs.a4" },
];

type LocalizedBanner =
  | { type: "key"; key: string; vars?: Record<string, string | number> }
  | { type: "raw"; raw: string };

export function WorkbenchPage({ dark }: { dark: boolean }) {
  const { analyze, online, token, reportUrl, chainReport } = useBackend();
  const {
    t,
    formatNumber,
    translateVector,
    translateVerdict,
    translateSource,
    translateReason,
    translateSignalName,
    translateSignalDetail,
    translateCoverageNote,
    translateApiMessage,
  } = useLanguage();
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
  const [errState, setErrState] = React.useState<LocalizedBanner | null>(null);
  const [actionState, setActionState] = React.useState<LocalizedBanner | null>(null);
  const [openFaq, setOpenFaq] = React.useState<number | null>(0);
  const autoRanRef = React.useRef<string | null>(null);

  const meta = VECTORS.find((v) => v.id === vector) || VECTORS[0];

  const renderBanner = (b: LocalizedBanner | null) => {
    if (!b) return null;
    if (b.type === "key") return t(b.key, b.vars);
    return translateApiMessage(b.raw);
  };

  const runScan = React.useCallback(
    async (vec: ThreatVector, payload: AnalyzePayload, useDeep: boolean) => {
      setLoading(true);
      setErrState(null);
      setActionState(null);
      try {
        const res = await analyze(vec, payload, useDeep);
        setResult(res);
      } catch (e) {
        if (e instanceof Error && e.message) {
          setErrState({ type: "raw", raw: e.message });
        } else {
          setErrState({ type: "key", key: "workbench.scanFailed" });
        }
      } finally {
        setLoading(false);
      }
    },
    [analyze]
  );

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
        ? {
            subject: subject.trim(),
            sender_name: senderName.trim(),
            sender_email: senderEmail.trim(),
            body: textInput.trim(),
          }
        : {
            text: textInput.trim(),
            image_base64: vector === "quishing" && qrImageBase64 ? qrImageBase64 : undefined,
          };

    if (!Object.values(payload).some((v) => v && v.length > 0)) {
      setErrState({ type: "key", key: "workbench.emptyError" });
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

  const targetUrlForReport = urlInput.trim() || (result?.vector === "url" ? urlInput.trim() : "");

  return (
    <>
      {/* Hero */}
      <section className="sol-hero">
        <div className="sol-wrap sol-hero-grid">
          <div>
            <span className="sol-mono">{t("hero.eyebrow")}</span>
            <h1 className="sol-h1" style={{ marginTop: 10 }}>
              <span className="sol-muted">{t("hero.titleTop")}</span>
              <span>{t("hero.titleBottom")}</span>
            </h1>
            <p className="sol-hero-text">{t("hero.subtitle")}</p>
            <div className="sol-hero-cta">
              <a
                href="#workbench"
                className="sol-btn"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById("workbench")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <span>{t("hero.cta")}</span>
                <Arrow />
              </a>
              <span style={{ fontSize: 12.5, color: "var(--sol-soft)" }}>
                {online ? t("hero.connectedApi") : t("hero.offlineMode")}
              </span>
            </div>
          </div>
          <Orb dark={dark} />
        </div>
      </section>

      {/* Workbench */}
      <section id="workbench" className="sol-sec">
        <div className="sol-wrap">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              gap: 16,
              flexWrap: "wrap",
              marginBottom: 18,
            }}
          >
            <div>
              <span className="sol-mono">{t("workbench.eyebrow")}</span>
              <h2 className="sol-h2" style={{ marginTop: 4 }}>
                {t("workbench.title")}
              </h2>
            </div>
            <span className="sol-status-chip">
              <strong>{t(`vectors.${meta.id}.badge`)}</strong>
            </span>
          </div>

          <div className="sol-surface">
            {/* Vector selector */}
            <div className="sol-seg-wrap" role="group" aria-label={t("workbench.threatVectorAria")}>
              {VECTORS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className="sol-seg-btn"
                  aria-pressed={vector === v.id}
                  onClick={() => {
                    setVector(v.id);
                    setErrState(null);
                  }}
                >
                  {t(`vectors.${v.id}.label`)}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 12.5, color: "var(--sol-muted)", marginTop: 10, marginBottom: 14 }}>
              {t(`vectors.${meta.id}.hint`)}
            </p>

            {/* Sample presets */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
              <span className="sol-mono" style={{ alignSelf: "center", marginInlineEnd: 6 }}>
                {t("workbench.samplesLabel")}
              </span>
              {SAMPLES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="sol-seg-btn"
                  style={{
                    border: "1px solid var(--sol-line2)",
                    background: "var(--sol-paper)",
                    minHeight: 28,
                    fontSize: 11.5,
                  }}
                  onClick={() => applySample(s)}
                >
                  {t(s.key)}
                </button>
              ))}
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {meta.mode === "url" && (
                <div className="sol-grid-2">
                  <div>
                    <label className="sol-mono" htmlFor="cp-url">
                      {t("workbench.targetUrlLabel")}
                    </label>
                    <input
                      id="cp-url"
                      className="sol-input"
                      style={{ marginTop: 5 }}
                      placeholder={t("workbench.targetUrlPlaceholder")}
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="sol-mono" htmlFor="cp-linktext">
                      {t("workbench.linkTextLabel")}
                    </label>
                    <input
                      id="cp-linktext"
                      className="sol-input"
                      style={{ marginTop: 5 }}
                      placeholder={t("workbench.linkTextPlaceholder")}
                      value={linkText}
                      onChange={(e) => setLinkText(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {meta.mode === "domain" && (
                <div>
                  <label className="sol-mono" htmlFor="cp-domain">
                    {t("workbench.domainLabel")}
                  </label>
                  <input
                    id="cp-domain"
                    className="sol-input"
                    style={{ marginTop: 5 }}
                    placeholder={t("workbench.domainPlaceholder")}
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                  />
                </div>
              )}

              {meta.mode === "email" && (
                <>
                  <div className="sol-grid-3">
                    <div>
                      <label className="sol-mono" htmlFor="cp-subj">
                        {t("workbench.subjectLabel")}
                      </label>
                      <input
                        id="cp-subj"
                        className="sol-input"
                        style={{ marginTop: 5 }}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder={t("workbench.subjectPlaceholder")}
                      />
                    </div>
                    <div>
                      <label className="sol-mono" htmlFor="cp-sname">
                        {t("workbench.senderNameLabel")}
                      </label>
                      <input
                        id="cp-sname"
                        className="sol-input"
                        style={{ marginTop: 5 }}
                        value={senderName}
                        onChange={(e) => setSenderName(e.target.value)}
                        placeholder={t("workbench.senderNamePlaceholder")}
                      />
                    </div>
                    <div>
                      <label className="sol-mono" htmlFor="cp-semail">
                        {t("workbench.senderEmailLabel")}
                      </label>
                      <input
                        id="cp-semail"
                        className="sol-input"
                        style={{ marginTop: 5 }}
                        value={senderEmail}
                        onChange={(e) => setSenderEmail(e.target.value)}
                        placeholder={t("workbench.senderEmailPlaceholder")}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="sol-mono" htmlFor="cp-body">
                      {t("workbench.emailBodyLabel")}
                    </label>
                    <textarea
                      id="cp-body"
                      rows={3}
                      className="sol-textarea"
                      style={{ marginTop: 5 }}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder={t("workbench.emailBodyPlaceholder")}
                    />
                  </div>
                </>
              )}

              {meta.mode === "text" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <label className="sol-mono" htmlFor="cp-text">
                      {t("workbench.textPayloadLabel")}
                    </label>
                    <textarea
                      id="cp-text"
                      rows={3}
                      className="sol-textarea"
                      style={{ marginTop: 5 }}
                      placeholder={t("workbench.textPayloadPlaceholder")}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                    />
                  </div>
                  {vector === "quishing" && (
                    <div>
                      <label className="sol-mono" htmlFor="cp-qrfile">
                        {t("workbench.qrUploadLabel")}
                      </label>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 5, flexWrap: "wrap" }}>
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
                        {qrFileName && (
                          <span style={{ fontSize: 12, color: "var(--sol-muted)" }}>{qrFileName}</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 4,
                }}
              >
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    color: "var(--sol-soft)",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={deep}
                    onChange={(e) => setDeep(e.target.checked)}
                    disabled={!online}
                  />
                  <span>{t("workbench.deepScanLabel")}</span>
                </label>

                <button type="submit" className="sol-btn" disabled={loading}>
                  <span>{loading ? t("workbench.analyzingBtn") : t("workbench.analyzeBtn")}</span>
                  <Arrow />
                </button>
              </div>
            </form>

            {errState && (
              <div
                style={{
                  marginTop: 14,
                  padding: "10px 14px",
                  borderRadius: 10,
                  background: "var(--sol-danger-bg)",
                  color: "var(--sol-danger)",
                  fontSize: 13,
                }}
              >
                {renderBanner(errState)}
              </div>
            )}

            {/* Risk Gauge + Result Panel */}
            <div className="sol-workbench-result-grid" style={{ marginTop: 18 }}>
              <RiskGauge score={result ? result.score : null} verdict={result?.verdict ?? null} />

              {result ? (
                <div className="sol-panel-box">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <span className={`sol-verdict-pill sol-verdict-${result.verdict}`}>
                        {translateVerdict(result.verdict)}
                      </span>
                      <strong style={{ fontSize: 17 }}>
                        {t("workbench.riskScore", { score: formatNumber(result.score) })}
                      </strong>
                      <span className="sol-mono">
                        {t("workbench.vectorLabel", { vector: translateVector(result.vector) })}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="sol-status-chip">
                        {result.offline
                          ? t("workbench.engineOffline")
                          : result.deep_used
                          ? t("workbench.engineDeep")
                          : t("workbench.engineFast")}
                      </span>
                      <span className="sol-status-chip">
                        {t("workbench.confidence", {
                          pct: formatNumber(result.confidence * 100, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                        })}
                      </span>
                    </div>
                  </div>

                  <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 8, marginBottom: 12 }}>
                    {translateCoverageNote(result.coverage.data_note, result.vector)}
                  </p>

                  <div className="sol-grid-2">
                    <div className="sol-surface" style={{ padding: 14 }}>
                      <div className="sol-mono" style={{ marginBottom: 8 }}>
                        {t("workbench.keyReasons")}
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingInlineStart: 18,
                          fontSize: 13,
                          color: "var(--sol-soft)",
                        }}
                      >
                        {result.reasons.map((r, i) => (
                          <li key={i} style={{ marginBottom: 4 }}>
                            {translateReason(r)}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="sol-surface" style={{ padding: 14 }}>
                      <div className="sol-mono" style={{ marginBottom: 8 }}>
                        {t("workbench.signalBreakdown")}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {result.signals.map((sig, idx) => (
                          <div
                            key={idx}
                            style={{
                              fontSize: 12.5,
                              borderBottom: "1px dashed var(--sol-line)",
                              paddingBottom: 6,
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                              <strong>{translateSignalName(sig.name)}</strong>
                              <span className="sol-mono">
                                {translateSource(sig.source)} · {formatNumber(sig.score)}
                              </span>
                            </div>
                            <div style={{ color: "var(--sol-soft)", fontSize: 12 }}>
                              {translateSignalDetail(sig.detail)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {targetUrlForReport && online && (
                    <div
                      style={{
                        marginTop: 12,
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        className="sol-btn sol-pill sol-btn-ghost"
                        disabled={!token}
                        onClick={async () => {
                          try {
                            const r = await reportUrl(targetUrlForReport);
                            setActionState({ type: "raw", raw: r.msg });
                          } catch (e) {
                            setActionState(
                              e instanceof Error && e.message
                                ? { type: "raw", raw: e.message }
                                : { type: "key", key: "workbench.reportFailed" }
                            );
                          }
                        }}
                      >
                        {t("workbench.reportPhishing")}
                      </button>
                      <button
                        type="button"
                        className="sol-btn sol-pill sol-btn-ghost"
                        disabled={!token}
                        onClick={async () => {
                          try {
                            const r = await chainReport(targetUrlForReport);
                            setActionState(
                              r.already_on_chain
                                ? {
                                    type: "key",
                                    key: "workbench.alreadyOnChain",
                                    vars: { hash: r.url_hash.slice(0, 12) },
                                  }
                                : {
                                    type: "key",
                                    key: "workbench.recordedTx",
                                    vars: { hash: r.tx_hash?.slice(0, 14) || "" },
                                  }
                            );
                          } catch (e) {
                            setActionState(
                              e instanceof Error && e.message
                                ? { type: "raw", raw: e.message }
                                : { type: "key", key: "workbench.chainFailed" }
                            );
                          }
                        }}
                      >
                        {t("workbench.recordOnChain")}
                      </button>
                      {!token && (
                        <span style={{ fontSize: 12, color: "var(--sol-muted)" }}>
                          {t("workbench.signInToReport")}
                        </span>
                      )}
                      {actionState && (
                        <span style={{ fontSize: 12.5, color: "var(--sol-accent)" }}>
                          {renderBanner(actionState)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className="sol-panel-box"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  <div className="sol-mono">{t("workbench.signalBreakdown")}</div>
                  <p style={{ margin: 0, fontSize: 13.5, color: "var(--sol-soft)" }}>
                    {t("gauge.idleHint")}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="sol-sec">
        <div className="sol-wrap">
          <span className="sol-mono">{t("workbench.archEyebrow")}</span>
          <h2 className="sol-h2" style={{ marginTop: 4, marginBottom: 18 }}>
            {t("workbench.archTitle")}
          </h2>
          <div className="sol-grid-3">
            <div className="sol-surface">
              <div className="sol-mono">{t("workbench.arch1Step")}</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>{t("workbench.arch1Title")}</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                {t("workbench.arch1Desc")}
              </p>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">{t("workbench.arch2Step")}</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>{t("workbench.arch2Title")}</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                {t("workbench.arch2Desc")}
              </p>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">{t("workbench.arch3Step")}</div>
              <h3 style={{ fontSize: 17, margin: "8px 0" }}>{t("workbench.arch3Title")}</h3>
              <p style={{ fontSize: 13, color: "var(--sol-soft)", margin: 0 }}>
                {t("workbench.arch3Desc")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="sol-sec">
        <div className="sol-wrap">
          <span className="sol-mono">{t("workbench.faqEyebrow")}</span>
          <h2 className="sol-h2" style={{ marginTop: 4, marginBottom: 18 }}>
            {t("workbench.faqTitle")}
          </h2>
          <div className="sol-grid-2">
            {FAQ_KEYS.map((item, idx) => (
              <div key={item.q} className="sol-qa">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                >
                  <span>{t(item.q)}</span>
                  <span>{openFaq === idx ? "−" : "+"}</span>
                </button>
                {openFaq === idx && <p>{t(item.a)}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
