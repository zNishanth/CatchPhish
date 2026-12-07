import * as React from "react";
import { useBackend } from "../context/BackendContext";

export function ModelHubPage() {
  const { fetchModelsHub, retrainModels, online, token } = useBackend();
  const [data, setData] = React.useState<{ bootstrapped: boolean; metrics: Record<string, any>; offline?: boolean } | null>(null);
  const [fbVector, setFbVector] = React.useState<"url" | "smishing">("url");
  const [fbInput, setFbInput] = React.useState("");
  const [fbLabel, setFbLabel] = React.useState("1");
  const [retrainMsg, setRetrainMsg] = React.useState<string | null>(null);
  const [retrainBusy, setRetrainBusy] = React.useState(false);

  React.useEffect(() => {
    fetchModelsHub().then(setData);
  }, [fetchModelsHub]);

  const m = data?.metrics || {};
  const ma = m.model_a || {};
  const mb = m.model_b || {};
  const sm = m.smishing || {};
  const sc = m.scam_call || {};
  const dm = m.domain || {};
  const em = m.email || {};
  const qm = m.quishing || {};
  const coverage: Array<{ vector: string; real_data: string; approach: string; ml_trained: boolean }> = m.coverage_matrix || [];

  const handleRetrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbInput.trim()) return;
    setRetrainBusy(true);
    setRetrainMsg(null);
    try {
      const res = await retrainModels([{ vector: fbVector, input: fbInput.trim(), label: fbVector === "url" ? Number(fbLabel) : fbLabel }]);
      setRetrainMsg(`Retrain result: ${JSON.stringify(res)}`);
    } catch (err) {
      setRetrainMsg(err instanceof Error ? err.message : "Retrain failed");
    } finally {
      setRetrainBusy(false);
    }
  };

  return (
    <section className="sol-sec">
      <div className="sol-wrap" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <div>
            <span className="sol-mono">Evaluation &amp; Audit</span>
            <h1 className="sol-h2" style={{ marginTop: 4 }}>Model Hub</h1>
          </div>
          <span className="sol-status-chip">
            {data?.offline ? "Viewing bundled metrics_snapshot.json" : "Live from /api/models/"}
          </span>
        </div>

        {/* Summary cards */}
        <div className="sol-grid-4">
          <div className="sol-surface">
            <div className="sol-mono">Model A (26 URL)</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>{ma.test_metrics ? (ma.test_metrics.f1 * 100).toFixed(1) + "%" : "—"}</div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>Test F1 ({ma.winner_name}) · ROC-AUC {ma.test_metrics?.roc_auc}</div>
          </div>
          <div className="sol-surface">
            <div className="sol-mono">Model B (48 Deep)</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>{mb.test_metrics ? (mb.test_metrics.f1 * 100).toFixed(1) + "%" : "—"}</div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>Test F1 ({mb.winner_name}) · ROC-AUC {mb.test_metrics?.roc_auc}</div>
          </div>
          <div className="sol-surface">
            <div className="sol-mono">Smishing (5.9k SMS)</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>{sm.test_metrics ? (sm.test_metrics.per_class?.smishing?.recall * 100).toFixed(1) + "%" : "—"}</div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>Smishing Recall · Macro F1 {sm.test_metrics?.macro_f1}</div>
          </div>
          <div className="sol-surface">
            <div className="sol-mono">Domain (620k DNS)</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>{dm.test_with_suffix ? (dm.test_with_suffix.accuracy * 100).toFixed(1) + "%" : "—"}</div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>Group-split Acc · Top-20k FPR {dm.top20k_sanity_set?.false_positive_rate}</div>
          </div>
        </div>

        {/* Model A & B candidate comparisons + Top-1m shift */}
        <div className="sol-grid-2">
          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 10 }}>Website Models (Phishing_Legitimate_full.csv, n=10,000)</div>
            <table className="sol-table">
              <thead>
                <tr><th>Suite</th><th>Candidate</th><th>Val F1</th><th>Val ROC-AUC</th></tr>
              </thead>
              <tbody>
                {Object.entries(ma.candidates || {}).map(([name, c]: [string, any]) => (
                  <tr key={"a-" + name}>
                    <td>Model A (26)</td>
                    <td>{name}</td>
                    <td>{c.val.f1}</td>
                    <td>{c.val.roc_auc}</td>
                  </tr>
                ))}
                {Object.entries(mb.candidates || {}).map(([name, c]: [string, any]) => (
                  <tr key={"b-" + name}>
                    <td>Model B (48)</td>
                    <td>{name}</td>
                    <td>{c.val.f1}</td>
                    <td>{c.val.roc_auc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 10, marginBottom: 0 }}>
              Browser export: <strong>{ma.browser_export_type}</strong> (Test F1 {ma.browser_export_test_metrics?.f1}, LR Test F1 {ma.lr_test_metrics?.f1}). {ma.leakage_note}
            </p>
          </div>

          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 10 }}>Distribution-Shift &amp; Cross-Set Checks</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--sol-soft)", display: "flex", flexDirection: "column", gap: 8 }}>
              <li>
                <strong>Top-1m 5k URLs (Model A):</strong> Raw winner HistGB FPR = {ma.top1m_distribution_shift?.winner_raw_root_fpr ?? ma.top1m_distribution_shift?.raw_model_a_root_fpr} (root) / {ma.top1m_distribution_shift?.winner_raw_path_fpr ?? ma.top1m_distribution_shift?.raw_model_a_path_fpr} (with path); Allowlist-guarded FPR = {ma.top1m_distribution_shift?.allowlist_guarded_root_fpr}.
              </li>
              <li>
                <strong>Top-1m 20k Domains (Domain ML):</strong> Flagged {dm.top20k_sanity_set?.flagged_total} / 20,000 ({((dm.top20k_sanity_set?.false_positive_rate || 0) * 100).toFixed(2)}% FPR).
              </li>
              <li>
                <strong>Scam-Call Cross-Set (Synthetic/LLM):</strong> Hinglish Test F1={sc.hinglish?.test_metrics?.f1}, English Test F1={sc.english_conversations?.test_metrics?.f1}; Cross-set H→E F1={sc.cross_set_transfer?.train_hinglish_test_english?.f1}, E→H F1={sc.cross_set_transfer?.train_english_test_hinglish?.f1}.
              </li>
              <li>
                <strong>Email Rules Validation (n={em.rows}):</strong> Rule Precision={em.rule_validation?.precision}, Recall={em.rule_validation?.recall}, F1={em.rule_validation?.f1} (2/2 BEC caught; wide error bars due to n=200).
              </li>
              {qm.payload_model && (
                <li>
                  <strong>Quishing (Kaggle qr-code-quishing-200k, 20k decoded):</strong> Payload ML Test F1={qm.payload_model.test_metrics?.f1} (ROC-AUC {qm.payload_model.test_metrics?.roc_auc}); Image-only 263-feat ML Test F1={qm.image_model?.test_metrics?.f1} (ROC-AUC {qm.image_model?.test_metrics?.roc_auc}, group overlap={qm.group_overlap_count}).
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Honest Vector Coverage Matrix */}
        <div className="sol-surface">
          <div className="sol-mono" style={{ marginBottom: 10 }}>Honest Vector Coverage Matrix</div>
          <div style={{ overflowX: "auto" }}>
            <table className="sol-table">
              <thead>
                <tr><th>Vector</th><th>Real Training Data?</th><th>Detection Approach</th><th>ML Backed</th></tr>
              </thead>
              <tbody>
                {coverage.map((row) => (
                  <tr key={row.vector}>
                    <td><code>{row.vector}</code></td>
                    <td>{row.real_data}</td>
                    <td>{row.approach}</td>
                    <td>
                      <span className={`sol-verdict-pill ${row.ml_trained ? "sol-verdict-safe" : "sol-verdict-unknown"}`}>
                        {row.ml_trained ? "ML + Rules" : "Rules / Tiny"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Feedback Retrain */}
        <div className="sol-surface">
          <div className="sol-mono" style={{ marginBottom: 8 }}>Feedback Retrain (Validation-F1 Non-Regression Guard)</div>
          <p style={{ fontSize: 12.5, color: "var(--sol-soft)", marginTop: 0 }}>
            Submit a labeled sample to <code>POST /api/models/retrain/</code>. The candidate model only swaps in if validation F1 does not drop.
          </p>
          <form onSubmit={handleRetrain} className="sol-grid-3" style={{ alignItems: "end" }}>
            <div>
              <label className="sol-mono">Vector</label>
              <select className="sol-select" style={{ marginTop: 5 }} value={fbVector} onChange={(e) => { const v = e.target.value as "url" | "smishing"; setFbVector(v); setFbLabel(v === "url" ? "1" : "smishing"); }}>
                <option value="url">url</option>
                <option value="smishing">smishing</option>
              </select>
            </div>
            <div>
              <label className="sol-mono">Sample URL or SMS Text</label>
              <input className="sol-input" style={{ marginTop: 5 }} value={fbInput} onChange={(e) => setFbInput(e.target.value)} placeholder="https://..." />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <select className="sol-select" value={fbLabel} onChange={(e) => setFbLabel(e.target.value)}>
                {fbVector === "url" ? (
                  <>
                    <option value="1">1 (Phishing)</option>
                    <option value="0">0 (Legitimate)</option>
                  </>
                ) : (
                  <>
                    <option value="smishing">smishing</option>
                    <option value="ham">ham</option>
                    <option value="spam">spam</option>
                  </>
                )}
              </select>
              <button type="submit" className="sol-btn" disabled={!online || !token || retrainBusy}>
                {retrainBusy ? "Training..." : "Retrain"}
              </button>
            </div>
          </form>
          {(!online || !token) && (
            <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 8, marginBottom: 0 }}>
              Connect backend and sign in under Settings to trigger retraining.
            </p>
          )}
          {retrainMsg && <pre style={{ marginTop: 10, fontSize: 12, overflowX: "auto" }}>{retrainMsg}</pre>}
        </div>
      </div>
    </section>
  );
}
