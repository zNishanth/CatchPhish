import * as React from "react";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";

const PHISHING_TYPES = [
  { name: "Malicious URLs / Phishing Websites", desc: "Fake or lookalike links that steal credentials." },
  { name: "Email Phishing (incl. BEC)", desc: "Fraudulent emails impersonating people or companies." },
  { name: "SMS Phishing (Smishing)", desc: "Fake KYC, payment, or delivery text messages." },
  { name: "QR Code Phishing (Quishing)", desc: "Malicious links hidden inside QR codes." },
  { name: "Domain Spoofing / DGA / DNS Anomalies", desc: "Algorithmically generated and lookalike domains." },
  { name: "Scam Call Transcripts (Vishing)", desc: "OTP theft and impersonation calls (Hinglish + English)." },
];

const ML_TECHNIQUES = [
  { label: "Models", value: "Logistic Regression, Random Forest, Histogram Gradient Boosting" },
  { label: "Text vectorization", value: "TF-IDF (SMS, email, call transcripts)" },
  { label: "Features", value: "26 lexical URL features (Model A), 48 deep webpage/network features (Model B)" },
  { label: "Complementary layer", value: "Deterministic rules for emails, homograph/punycode domains, QR payloads" },
  { label: "Validation", value: "Train/validation/test split, group-aware splitting where possible" },
];

const FEATURE_LABELS: Record<string, string> = {
  NumDash: "Number of dashes",
  NumNumericChars: "Numeric characters",
  PathLevel: "Path depth",
  NumDots: "Number of dots",
  SubdomainLevel: "Subdomain depth",
  PathLength: "Path length",
  NumSensitiveWords: "Sensitive keywords",
  QueryLength: "Query string length",
  NumQueryComponents: "Query parameters",
  NumUnderscore: "Number of underscores",
  UrlLength: "Total URL length",
  NumDashInHostname: "Dashes in hostname",
  HostnameLength: "Hostname length",
  PctExtHyperlinks: "External hyperlinks %",
};

export function ModelHubPage() {
  const { fetchModelsHub } = useBackend();
  const { t } = useLanguage();
  const [data, setData] = React.useState<{ metrics: Record<string, any> } | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    setLoading(true);
    fetchModelsHub()
      .then((res) => setData(res))
      .finally(() => setLoading(false));
  }, [fetchModelsHub]);

  const m = data?.metrics || {};
  const ma = m.model_a || {};
  const mb = m.model_b || {};
  const sm = m.smishing || {};
  const dm = m.domain || {};

  const maF1 = Number(ma.test_f1 ?? 0.923);
  const maAuc = Number(ma.test_roc_auc ?? 0.9719);
  const mbF1 = Number(mb.test_f1 ?? 0.986);
  const mbAuc = Number(mb.test_roc_auc ?? 0.9986);
  const smRec = Number(sm.recall ?? 0.901);
  const smMacro = Number(sm.macro_f1 ?? 0.9061);
  const dmAcc = Number(dm.accuracy ?? 0.935);

  const importances: Array<{ feature: string; importance: number }> = Array.isArray(ma.feature_importances)
    ? [...ma.feature_importances].sort((a, b) => b.importance - a.importance).slice(0, 12)
    : [];
  const maxImp = importances.length ? Math.max(...importances.map((x) => x.importance), 0.001) : 0.1;

  const cmObj = sm.confusion_matrix as { labels?: string[]; matrix?: number[][] } | undefined;
  const cmLabels = cmObj?.labels || [];
  const cmMatrix = cmObj?.matrix || [];
  const cmMax = cmMatrix.length ? Math.max(...cmMatrix.flat(), 1) : 1;

  const perClass = cmLabels.map((lbl, idx) => {
    const rowSum = (cmMatrix[idx] || []).reduce((a, b) => a + b, 0) || 1;
    const colSum = cmMatrix.reduce((a, r) => a + (r[idx] || 0), 0) || 1;
    const tp = cmMatrix[idx]?.[idx] || 0;
    return {
      label: lbl,
      precision: ((tp / colSum) * 100).toFixed(1),
      recall: ((tp / rowSum) * 100).toFixed(1),
    };
  });

  return (
    <section className="sol-sec">
      <div className="sol-wrap" style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div>
          <span className="sol-mono">{t("nav_model_hub")}</span>
          <h1 className="sol-h2" style={{ marginTop: 4 }}>{t("nav_model_hub")}</h1>
        </div>

        {/* Section A: Types of Phishing We Detect */}
        <div>
          <h2 className="sol-h3" style={{ marginBottom: 12 }}>Types of Phishing We Detect</h2>
          <div className="sol-grid-3" style={{ gap: 12 }}>
            {PHISHING_TYPES.map((item) => (
              <div key={item.name} className="sol-surface" style={{ padding: "14px 16px" }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{item.name}</div>
                <div style={{ fontSize: 12.5, color: "var(--sol-soft)" }}>{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Section B: Machine Learning Techniques Used */}
        <div className="sol-surface">
          <h2 className="sol-h3" style={{ marginBottom: 12 }}>Machine Learning Techniques Used</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {ML_TECHNIQUES.map((tech) => (
              <div key={tech.label} style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 13 }}>
                <span className="sol-mono" style={{ minWidth: 160, color: "var(--sol-soft)" }}>{tech.label}:</span>
                <span>{tech.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Section C: Evaluation Metrics + Dynamic Charts */}
        <div>
          <h2 className="sol-h3" style={{ marginBottom: 12 }}>Evaluation Metrics</h2>
          <div className="sol-grid-4" style={{ gap: 12 }}>
            <div className="sol-surface">
              <div className="sol-mono">URL Model A (26 features)</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{(maF1 * 100).toFixed(1)}%</div>
              <div style={{ fontSize: 12, color: "var(--sol-soft)" }}>Test F1 · ROC-AUC {maAuc.toFixed(4)}</div>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">Deep Model B (48 features)</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{(mbF1 * 100).toFixed(1)}%</div>
              <div style={{ fontSize: 12, color: "var(--sol-soft)" }}>Test F1 · ROC-AUC {mbAuc.toFixed(4)}</div>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">Smishing (SMS)</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{(smRec * 100).toFixed(1)}%</div>
              <div style={{ fontSize: 12, color: "var(--sol-soft)" }}>Recall · Macro F1 {smMacro.toFixed(4)}</div>
            </div>
            <div className="sol-surface">
              <div className="sol-mono">Domain / DNS</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{(dmAcc * 100).toFixed(1)}%</div>
              <div style={{ fontSize: 12, color: "var(--sol-soft)" }}>Accuracy</div>
            </div>
          </div>
          <p style={{ fontSize: 12, color: "var(--sol-soft)", marginTop: 10 }}>
            <strong>F1</strong> (balance of precision and recall), <strong>ROC-AUC</strong> (how well phishing is separated from legitimate), <strong>Recall</strong> (share of real phishing caught), <strong>Accuracy</strong> (overall correct predictions).
          </p>

          <div className="sol-grid-2" style={{ gap: 16, marginTop: 18 }}>
            {/* Chart A: URL Model A Feature Importance */}
            <div className="sol-surface">
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
                What the URL model looks at most: Top 12 features
              </div>
              {loading ? (
                <div style={{ fontSize: 13, color: "var(--sol-soft)" }}>Loading metrics…</div>
              ) : importances.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--sol-soft)" }}>Metrics unavailable</div>
              ) : (
                <>
                  <svg viewBox="0 0 420 300" width="100%" role="img" aria-label="URL Model A Top 12 Feature Importances">
                    {importances.map((item, i) => {
                      const y = 8 + i * 24;
                      const w = Math.max(2, (item.importance / maxImp) * 200);
                      const label = FEATURE_LABELS[item.feature] || item.feature;
                      return (
                        <g key={item.feature}>
                          <text x="4" y={y + 13} fontSize="10.5" fill="currentColor" opacity="0.88">{label}</text>
                          <rect x="155" y={y + 2} width="200" height="14" fill="currentColor" fillOpacity="0.08" rx="3" />
                          <rect x="155" y={y + 2} width={w} height="14" fill="#3b82f6" rx="3">
                            <title>{`${item.feature}: ${item.importance.toFixed(4)}`}</title>
                          </rect>
                          <text x={161 + w} y={y + 13} fontSize="10" fill="currentColor" opacity="0.85">
                            {item.importance.toFixed(3)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <p style={{ fontSize: 11.5, color: "var(--sol-soft)", margin: "6px 0 0" }}>
                    Longer bars = features that hurt accuracy most when shuffled, i.e. the ones the model relies on most.
                  </p>
                </>
              )}
            </div>

            {/* Chart B: Smishing 3x3 Confusion Matrix */}
            <div className="sol-surface">
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
                Smishing (SMS) Test Confusion Matrix
              </div>
              {loading ? (
                <div style={{ fontSize: 13, color: "var(--sol-soft)" }}>Loading metrics…</div>
              ) : cmMatrix.length === 0 ? (
                <div style={{ fontSize: 13, color: "var(--sol-soft)" }}>Metrics unavailable</div>
              ) : (
                <>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, textAlign: "center" }}>
                      <thead>
                        <tr>
                          <th style={{ padding: 6, textAlign: "left", color: "var(--sol-soft)" }}>Actual \ Pred</th>
                          {cmLabels.map((c) => (
                            <th key={c} style={{ padding: 6, textTransform: "capitalize" }}>{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {cmLabels.map((rowLbl, rIdx) => {
                          const rowSum = (cmMatrix[rIdx] || []).reduce((a, b) => a + b, 0) || 1;
                          return (
                            <tr key={rowLbl}>
                              <th style={{ padding: 6, textAlign: "left", textTransform: "capitalize" }}>{rowLbl}</th>
                              {cmLabels.map((colLbl, cIdx) => {
                                const val = cmMatrix[rIdx]?.[cIdx] ?? 0;
                                const alpha = 0.08 + (val / cmMax) * 0.72;
                                const pct = ((val / rowSum) * 100).toFixed(1);
                                return (
                                  <td
                                    key={colLbl}
                                    title={`Actual ${rowLbl}, Predicted ${colLbl}: ${val} (${pct}%)`}
                                    style={{
                                      padding: "10px 6px",
                                      border: "1px solid var(--sol-line2)",
                                      background: `rgba(59, 130, 246, ${alpha.toFixed(2)})`,
                                      fontWeight: rIdx === cIdx ? 700 : 400,
                                    }}
                                  >
                                    {val}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10, fontSize: 11.5 }}>
                    {perClass.map((pc) => (
                      <span key={pc.label} className="sol-mono" style={{ textTransform: "capitalize" }}>
                        {pc.label}: P {pc.precision}% · R {pc.recall}%
                      </span>
                    ))}
                  </div>
                  <p style={{ fontSize: 11.5, color: "var(--sol-soft)", margin: "6px 0 0" }}>
                    Diagonal cells show correct predictions; hover any cell for row percentage.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
