import * as React from "react";
import { ConfusionMatrixPanel } from "../components/ConfusionMatrixPanel";
import { FeatureImportanceChart } from "../components/FeatureImportanceChart";
import { ModelValidationChart } from "../components/ModelValidationChart";
import { useBackend } from "../context/BackendContext";
import { useLanguage } from "../context/LanguageContext";

type RetrainStatus =
  | { type: "summary"; swapped: boolean; prev: number; next: number }
  | { type: "error"; raw: string }
  | { type: "key"; key: string };

export function ModelHubPage() {
  const { fetchModelsHub, retrainModels, online, token } = useBackend();
  const { t, formatNumber, translateVector, translateApiMessage } = useLanguage();
  const [data, setData] = React.useState<{
    bootstrapped: boolean;
    metrics: Record<string, any>;
    offline?: boolean;
  } | null>(null);
  const [fbVector, setFbVector] = React.useState<"url" | "smishing">("url");
  const [fbInput, setFbInput] = React.useState("");
  const [fbLabel, setFbLabel] = React.useState("1");
  const [retrainStatus, setRetrainStatus] = React.useState<RetrainStatus | null>(null);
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
  const coverage: Array<{
    vector: string;
    real_data: string;
    approach: string;
    ml_trained: boolean;
  }> = m.coverage_matrix || [];

  const fmtScore = (val: unknown, digits = 4) =>
    typeof val === "number" && Number.isFinite(val)
      ? formatNumber(val, { minimumFractionDigits: digits, maximumFractionDigits: digits })
      : "—";

  const fmtPct = (val: unknown, digits = 1) =>
    typeof val === "number" && Number.isFinite(val)
      ? formatNumber(val * 100, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + "%"
      : "—";

  const translateCandidate = (name?: string) => {
    if (!name) return "—";
    const k = `modelhub.candidates.${name}`;
    const res = t(k);
    return res !== k ? res : name;
  };

  const handleRetrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbInput.trim()) return;
    setRetrainBusy(true);
    setRetrainStatus(null);
    try {
      const res = (await retrainModels([
        {
          vector: fbVector,
          input: fbInput.trim(),
          label: fbVector === "url" ? Number(fbLabel) : fbLabel,
        },
      ])) as Record<string, any>;
      const vecRes = res?.results?.[fbVector];
      if (vecRes) {
        setRetrainStatus({
          type: "summary",
          swapped: Boolean(vecRes.swapped),
          prev: Number(vecRes.prev_val_f1 || 0),
          next: Number(vecRes.new_val_f1 || 0),
        });
      } else if (res?.reason) {
        setRetrainStatus({ type: "error", raw: String(res.reason) });
      } else {
        setRetrainStatus({ type: "key", key: "modelhub.retrainResultLabel" });
      }
    } catch (err) {
      setRetrainStatus(
        err instanceof Error && err.message
          ? { type: "error", raw: err.message }
          : { type: "key", key: "modelhub.retrainFailed" }
      );
    } finally {
      setRetrainBusy(false);
    }
  };

  const renderRetrainStatus = () => {
    if (!retrainStatus) return null;
    if (retrainStatus.type === "summary") {
      return t("modelhub.retrainSummary", {
        swapped: retrainStatus.swapped
          ? t("modelhub.retrainLabels.phishing").replace(/[^(\s]+/, "").trim() || "1"
          : "0",
        prev: formatNumber(retrainStatus.prev, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
        next: formatNumber(retrainStatus.next, { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
      });
    }
    if (retrainStatus.type === "key") return t(retrainStatus.key);
    return translateApiMessage(retrainStatus.raw);
  };

  return (
    <section className="sol-sec">
      <div className="sol-wrap" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <span className="sol-mono">{t("modelhub.eyebrow")}</span>
            <h1 className="sol-h2" style={{ marginTop: 4 }}>
              {t("modelhub.title")}
            </h1>
          </div>
          <span className="sol-status-chip">
            {data?.offline ? t("modelhub.viewingSnapshot") : t("modelhub.liveFromApi")}
          </span>
        </div>

        {/* Summary cards */}
        <div className="sol-grid-4">
          <div className="sol-surface">
            <div className="sol-mono">{t("modelhub.cards.modelATitle")}</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
              {fmtPct(ma.test_metrics?.f1)}
            </div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>
              {t("modelhub.cards.modelASub", {
                winner: translateCandidate(ma.winner_name),
                auc: fmtScore(ma.test_metrics?.roc_auc),
              })}
            </div>
          </div>

          <div className="sol-surface">
            <div className="sol-mono">{t("modelhub.cards.modelBTitle")}</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
              {fmtPct(mb.test_metrics?.f1)}
            </div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>
              {t("modelhub.cards.modelBSub", {
                winner: translateCandidate(mb.winner_name),
                auc: fmtScore(mb.test_metrics?.roc_auc),
              })}
            </div>
          </div>

          <div className="sol-surface">
            <div className="sol-mono">{t("modelhub.cards.smishingTitle")}</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
              {fmtPct(sm.test_metrics?.per_class?.smishing?.recall)}
            </div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>
              {t("modelhub.cards.smishingSub", {
                f1: fmtScore(sm.test_metrics?.macro_f1),
              })}
            </div>
          </div>

          <div className="sol-surface">
            <div className="sol-mono">{t("modelhub.cards.domainTitle")}</div>
            <div style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
              {fmtPct(dm.test_with_suffix?.accuracy)}
            </div>
            <div style={{ fontSize: 12, color: "var(--sol-muted)" }}>
              {t("modelhub.cards.domainSub", {
                fpr: fmtScore(dm.top20k_sanity_set?.false_positive_rate),
              })}
            </div>
          </div>
        </div>

        {/* Model A & B candidate comparisons + Top-1m shift */}
        <div className="sol-grid-2">
          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 10 }}>
              {t("modelhub.websiteModelsTitle")}
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="sol-table">
                <thead>
                  <tr>
                    <th>{t("modelhub.suiteCol")}</th>
                    <th>{t("modelhub.candidateCol")}</th>
                    <th>{t("modelhub.valF1Col")}</th>
                    <th>{t("modelhub.valAucCol")}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(ma.candidates || {}).map(([name, c]: [string, any]) => (
                    <tr key={"a-" + name}>
                      <td>{t("modelhub.suiteModelA")}</td>
                      <td>{translateCandidate(name)}</td>
                      <td>{fmtScore(c.val?.f1)}</td>
                      <td>{fmtScore(c.val?.roc_auc)}</td>
                    </tr>
                  ))}
                  {Object.entries(mb.candidates || {}).map(([name, c]: [string, any]) => (
                    <tr key={"b-" + name}>
                      <td>{t("modelhub.suiteModelB")}</td>
                      <td>{translateCandidate(name)}</td>
                      <td>{fmtScore(c.val?.f1)}</td>
                      <td>{fmtScore(c.val?.roc_auc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 10, marginBottom: 0 }}>
              {t("modelhub.browserExportNote", {
                exportType: translateCandidate(ma.browser_export_type),
                exportF1: fmtScore(ma.browser_export_test_metrics?.f1),
                lrF1: fmtScore(ma.lr_test_metrics?.f1),
                leakageNote: t("modelhub.leakageNoteDefault"),
              })}
            </p>
          </div>

          <div className="sol-surface">
            <div className="sol-mono" style={{ marginBottom: 10 }}>
              {t("modelhub.distShiftTitle")}
            </div>
            <ul
              style={{
                margin: 0,
                paddingInlineStart: 18,
                fontSize: 13,
                color: "var(--sol-soft)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <li>
                {t("modelhub.distShiftUrl", {
                  rootFpr: fmtScore(
                    ma.top1m_distribution_shift?.winner_raw_root_fpr ??
                      ma.top1m_distribution_shift?.raw_model_a_root_fpr
                  ),
                  pathFpr: fmtScore(
                    ma.top1m_distribution_shift?.winner_raw_path_fpr ??
                      ma.top1m_distribution_shift?.raw_model_a_path_fpr
                  ),
                  guardedFpr: fmtScore(ma.top1m_distribution_shift?.allowlist_guarded_root_fpr),
                })}
              </li>
              <li>
                {t("modelhub.distShiftDomain", {
                  flagged: formatNumber(Number(dm.top20k_sanity_set?.flagged_total || 0)),
                  total: formatNumber(Number(dm.top20k_sanity_set?.total || 20000)),
                  pct: formatNumber((dm.top20k_sanity_set?.false_positive_rate || 0) * 100, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }),
                })}
              </li>
              <li>
                {t("modelhub.distShiftScam", {
                  hingF1: fmtScore(sc.hinglish?.test_metrics?.f1),
                  engF1: fmtScore(sc.english_conversations?.test_metrics?.f1),
                  h2eF1: fmtScore(sc.cross_set_transfer?.train_hinglish_test_english?.f1),
                  e2hF1: fmtScore(sc.cross_set_transfer?.train_english_test_hinglish?.f1),
                })}
              </li>
              <li>
                {t("modelhub.distShiftEmail", {
                  rows: formatNumber(Number(em.rows || 200)),
                  prec: fmtScore(em.rule_validation?.precision),
                  rec: fmtScore(em.rule_validation?.recall),
                  f1: fmtScore(em.rule_validation?.f1),
                  caught: formatNumber(Number(em.bec_subset?.caught_by_rules || 2)),
                  total: formatNumber(Number(em.bec_subset?.total || 2)),
                })}
              </li>
              {qm.payload_model && (
                <li>
                  {t("modelhub.distShiftQuishing", {
                    payloadF1: fmtScore(qm.payload_model.test_metrics?.f1),
                    payloadAuc: fmtScore(qm.payload_model.test_metrics?.roc_auc),
                    imgF1: fmtScore(qm.image_model?.test_metrics?.f1),
                    imgAuc: fmtScore(qm.image_model?.test_metrics?.roc_auc),
                    overlap: formatNumber(Number(qm.group_overlap_count || 0)),
                  })}
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Top Feature Importance Chart */}
        <FeatureImportanceChart
          modelAFeatures={ma.top_features || {}}
          modelBFeatures={mb.top_features || {}}
        />

        {/* Model Validation Graph (directly beneath existing charts) */}
        <ModelValidationChart metrics={m} />

        {/* Dropdown-Controlled Confusion Matrix Explorer */}
        <ConfusionMatrixPanel metrics={m} />

        {/* Honest Vector Coverage Matrix */}
        <div className="sol-surface">
          <div className="sol-mono" style={{ marginBottom: 10 }}>
            {t("modelhub.coverageTitle")}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="sol-table">
              <thead>
                <tr>
                  <th>{t("modelhub.coverageHeaders.vector")}</th>
                  <th>{t("modelhub.coverageHeaders.realData")}</th>
                  <th>{t("modelhub.coverageHeaders.approach")}</th>
                  <th>{t("modelhub.coverageHeaders.mlBacked")}</th>
                </tr>
              </thead>
              <tbody>
                {coverage.map((row) => {
                  const realKey = `modelhub.coverageRows.${row.vector}.realData`;
                  const appKey = `modelhub.coverageRows.${row.vector}.approach`;
                  const realText = t(realKey);
                  const appText = t(appKey);
                  return (
                    <tr key={row.vector}>
                      <td>
                        <strong>{translateVector(row.vector)}</strong>
                      </td>
                      <td>{realText !== realKey ? realText : row.real_data}</td>
                      <td>{appText !== appKey ? appText : row.approach}</td>
                      <td>
                        <span
                          className={`sol-verdict-pill ${
                            row.ml_trained ? "sol-verdict-safe" : "sol-verdict-unknown"
                          }`}
                        >
                          {row.ml_trained
                            ? t("modelhub.coverageStatus.mlRules")
                            : t("modelhub.coverageStatus.rulesTiny")}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Feedback Retrain */}
        <div className="sol-surface">
          <div className="sol-mono" style={{ marginBottom: 8 }}>
            {t("modelhub.retrainTitle")}
          </div>
          <p style={{ fontSize: 12.5, color: "var(--sol-soft)", marginTop: 0 }}>
            {t("modelhub.retrainDesc")}
          </p>
          <form onSubmit={handleRetrain} className="sol-grid-3" style={{ alignItems: "end" }}>
            <div>
              <label className="sol-mono" htmlFor="cp-retrain-vec">
                {t("modelhub.retrainVectorLabel")}
              </label>
              <select
                id="cp-retrain-vec"
                className="sol-select"
                style={{ marginTop: 5 }}
                value={fbVector}
                onChange={(e) => {
                  const v = e.target.value as "url" | "smishing";
                  setFbVector(v);
                  setFbLabel(v === "url" ? "1" : "smishing");
                }}
              >
                <option value="url">{translateVector("url")}</option>
                <option value="smishing">{translateVector("smishing")}</option>
              </select>
            </div>

            <div>
              <label className="sol-mono" htmlFor="cp-retrain-input">
                {t("modelhub.retrainInputLabel")}
              </label>
              <input
                id="cp-retrain-input"
                className="sol-input"
                style={{ marginTop: 5 }}
                value={fbInput}
                onChange={(e) => setFbInput(e.target.value)}
                placeholder={t("modelhub.retrainInputPlaceholder")}
              />
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <select
                className="sol-select"
                style={{ flex: "1 1 130px" }}
                value={fbLabel}
                onChange={(e) => setFbLabel(e.target.value)}
              >
                {fbVector === "url" ? (
                  <>
                    <option value="1">{t("modelhub.retrainLabels.phishing")}</option>
                    <option value="0">{t("modelhub.retrainLabels.legitimate")}</option>
                  </>
                ) : (
                  <>
                    <option value="smishing">{t("modelhub.retrainLabels.smishing")}</option>
                    <option value="ham">{t("modelhub.retrainLabels.ham")}</option>
                    <option value="spam">{t("modelhub.retrainLabels.spam")}</option>
                  </>
                )}
              </select>
              <button
                type="submit"
                className="sol-btn"
                disabled={!online || !token || retrainBusy}
              >
                {retrainBusy ? t("modelhub.retrainBusy") : t("modelhub.retrainBtn")}
              </button>
            </div>
          </form>

          {(!online || !token) && (
            <p style={{ fontSize: 12, color: "var(--sol-muted)", marginTop: 8, marginBottom: 0 }}>
              {t("modelhub.retrainConnectHint")}
            </p>
          )}
          {retrainStatus && (
            <p style={{ marginTop: 10, fontSize: 12.5, color: "var(--sol-accent)", marginBottom: 0 }}>
              {renderRetrainStatus()}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
