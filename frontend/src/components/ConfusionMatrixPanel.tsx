import * as React from "react";
import { useLanguage } from "../context/LanguageContext";

type VectorMatrixId =
  | "url_model_a"
  | "url_model_b"
  | "smishing"
  | "pharming"
  | "quishing_payload"
  | "quishing_image"
  | "email"
  | "scam_call"
  | "bec"
  | "clone"
  | "bulk"
  | "whaling"
  | "oauth"
  | "angler";

interface MatrixSplitData {
  matrix: number[][];
  classKeys: string[];
  support: number;
  accuracy?: number;
  precision?: number;
  recall?: number;
  f1?: number;
  macroF1?: number;
  weightedF1?: number;
  rocAuc?: number;
  prAuc?: number;
}

interface ConfusionMatrixPanelProps {
  metrics: Record<string, any>;
}

const MATRIX_OPTIONS: VectorMatrixId[] = [
  "url_model_a",
  "url_model_b",
  "smishing",
  "pharming",
  "quishing_payload",
  "quishing_image",
  "email",
  "scam_call",
  "bec",
  "clone",
  "bulk",
  "whaling",
  "oauth",
  "angler",
];

function extractSplit(obj: any, classKeys: string[]): MatrixSplitData | null {
  if (!obj || !Array.isArray(obj.confusion_matrix)) return null;
  return {
    matrix: obj.confusion_matrix as number[][],
    classKeys,
    support: Number(obj.support || 0),
    accuracy: typeof obj.accuracy === "number" ? obj.accuracy : undefined,
    precision: typeof obj.precision === "number" ? obj.precision : undefined,
    recall: typeof obj.recall === "number" ? obj.recall : undefined,
    f1: typeof obj.f1 === "number" ? obj.f1 : undefined,
    macroF1: typeof obj.macro_f1 === "number" ? obj.macro_f1 : undefined,
    weightedF1: typeof obj.weighted_f1 === "number" ? obj.weighted_f1 : undefined,
    rocAuc: typeof obj.roc_auc === "number" ? obj.roc_auc : undefined,
    prAuc: typeof obj.pr_auc === "number" ? obj.pr_auc : undefined,
  };
}

export function ConfusionMatrixPanel({ metrics }: ConfusionMatrixPanelProps) {
  const { t, formatNumber } = useLanguage();
  const [selected, setSelected] = React.useState<VectorMatrixId>("url_model_a");
  const [split, setSplit] = React.useState<"test" | "val">("test");

  const config = React.useMemo(() => {
    const ma = metrics.model_a || {};
    const mb = metrics.model_b || {};
    const sm = metrics.smishing || {};
    const dm = metrics.domain || {};
    const qm = metrics.quishing || {};
    const em = metrics.email || {};
    const sc = metrics.scam_call || {};

    switch (selected) {
      case "url_model_a":
        return {
          val: extractSplit(ma.candidates?.hist_gradient_boosting?.val, ["legitimate", "phishing"]),
          test: extractSplit(ma.test_metrics, ["legitimate", "phishing"]),
          warningKey: null,
        };
      case "url_model_b":
        return {
          val: extractSplit(mb.candidates?.hist_gradient_boosting?.val, ["legitimate", "phishing"]),
          test: extractSplit(mb.test_metrics, ["legitimate", "phishing"]),
          warningKey: null,
        };
      case "smishing":
        return {
          val: extractSplit(sm.val_metrics, ["ham", "spam", "smishing"]),
          test: extractSplit(sm.test_metrics, ["ham", "spam", "smishing"]),
          warningKey: null,
        };
      case "pharming":
        return {
          val: null,
          test: extractSplit(dm.test_with_suffix, ["normal", "generated_dga", "tunneling"]),
          warningKey: null,
        };
      case "quishing_payload":
        return {
          val: extractSplit(qm.payload_model?.val_metrics, ["legitimate", "phishing"]),
          test: extractSplit(qm.payload_model?.test_metrics, ["legitimate", "phishing"]),
          warningKey: null,
        };
      case "quishing_image":
        return {
          val: extractSplit(qm.image_model?.val_metrics, ["legitimate", "phishing"]),
          test: extractSplit(qm.image_model?.test_metrics, ["legitimate", "phishing"]),
          warningKey: null,
        };
      case "email":
        return {
          val: null,
          test: extractSplit(em.rule_validation, ["legitimate", "phishing"]),
          warningKey: "modelhub.confusionMatrix.emailSmallWarning",
        };
      case "scam_call":
        return {
          val: null,
          test: extractSplit(sc.combined_runtime_eval?.test_metrics, ["benign_call", "scam_call"]),
          warningKey: "modelhub.confusionMatrix.syntheticWarning",
        };
      default:
        return {
          val: null,
          test: null,
          warningKey: null,
        };
    }
  }, [metrics, selected]);

  const activeData = split === "val" && config.val ? config.val : config.test;
  const hasBothSplits = Boolean(config.val && config.test);

  React.useEffect(() => {
    if (split === "val" && !config.val && config.test) {
      setSplit("test");
    }
  }, [config.val, config.test, split]);

  const fmtPct = (v?: number) =>
    typeof v === "number"
      ? formatNumber(v * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"
      : null;

  const fmtNum = (v?: number) =>
    typeof v === "number"
      ? formatNumber(v, { minimumFractionDigits: 4, maximumFractionDigits: 4 })
      : null;

  const maxCell = React.useMemo(() => {
    if (!activeData) return 1;
    let m = 1;
    for (const row of activeData.matrix) {
      for (const cell of row) {
        if (cell > m) m = cell;
      }
    }
    return m;
  }, [activeData]);

  const binaryTag = (r: number, c: number, size: number) => {
    if (size !== 2) return null;
    if (r === 0 && c === 0) return t("modelhub.confusionMatrix.tn");
    if (r === 0 && c === 1) return t("modelhub.confusionMatrix.fp");
    if (r === 1 && c === 0) return t("modelhub.confusionMatrix.fn");
    return t("modelhub.confusionMatrix.tp");
  };

  return (
    <div className="sol-surface">
      <div className="sol-chart-header">
        <div>
          <span className="sol-mono">{t("modelhub.confusionMatrix.eyebrow")}</span>
          <h2 className="sol-chart-title">{t("modelhub.confusionMatrix.title")}</h2>
          <p className="sol-chart-sub">{t("modelhub.confusionMatrix.subtitle")}</p>
        </div>

        <div className="sol-cm-controls">
          <div className="sol-cm-select-wrap">
            <label htmlFor="cp-cm-select" className="sol-mono">
              {t("modelhub.confusionMatrix.selectLabel")}
            </label>
            <select
              id="cp-cm-select"
              className="sol-select"
              style={{ marginTop: 5 }}
              value={selected}
              onChange={(e) => setSelected(e.target.value as VectorMatrixId)}
            >
              {MATRIX_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {t(`modelhub.confusionMatrix.options.${opt}`)}
                </option>
              ))}
            </select>
          </div>

          {hasBothSplits && (
            <div className="sol-seg-wrap" style={{ width: "fit-content", alignSelf: "flex-end" }}>
              <button
                type="button"
                className="sol-seg-btn"
                aria-pressed={split === "test"}
                onClick={() => setSplit("test")}
              >
                {t("modelhub.confusionMatrix.splitTest")}
              </button>
              <button
                type="button"
                className="sol-seg-btn"
                aria-pressed={split === "val"}
                onClick={() => setSplit("val")}
              >
                {t("modelhub.confusionMatrix.splitVal")}
              </button>
            </div>
          )}
        </div>
      </div>

      {config.warningKey && (
        <div className="sol-cm-warning">
          {t(config.warningKey)}
        </div>
      )}

      {!activeData ? (
        <div className="sol-panel-box" style={{ marginTop: 12 }}>
          <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 6 }}>
            {t("modelhub.confusionMatrix.ruleBasedTitle")}
          </div>
          <p style={{ margin: 0, fontSize: 13, color: "var(--sol-soft)" }}>
            {t("modelhub.confusionMatrix.ruleBasedDesc", {
              vector: t(`modelhub.confusionMatrix.options.${selected}`),
            })}
          </p>
          {selected === "bec" && metrics.email?.bec_subset && (
            <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--sol-muted)" }}>
              {t("modelhub.confusionMatrix.becNote", {
                caught: formatNumber(Number(metrics.email.bec_subset.caught_by_rules || 0)),
                total: formatNumber(Number(metrics.email.bec_subset.total || 0)),
              })}
            </p>
          )}
        </div>
      ) : (
        <div className="sol-cm-body">
          {/* Metric Summary Pills */}
          <div className="sol-cm-stats">
            <span className="sol-status-chip">
              {t("modelhub.confusionMatrix.supportLabel", {
                count: formatNumber(activeData.support),
              })}
            </span>
            {fmtPct(activeData.accuracy) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.accuracy")}: <strong>{fmtPct(activeData.accuracy)}</strong>
              </span>
            )}
            {fmtPct(activeData.precision) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.precision")}: <strong>{fmtPct(activeData.precision)}</strong>
              </span>
            )}
            {fmtPct(activeData.recall) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.recall")}: <strong>{fmtPct(activeData.recall)}</strong>
              </span>
            )}
            {fmtPct(activeData.f1) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.f1")}: <strong>{fmtPct(activeData.f1)}</strong>
              </span>
            )}
            {fmtPct(activeData.macroF1) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.macroF1")}: <strong>{fmtPct(activeData.macroF1)}</strong>
              </span>
            )}
            {fmtPct(activeData.weightedF1) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.weightedF1")}: <strong>{fmtPct(activeData.weightedF1)}</strong>
              </span>
            )}
            {fmtNum(activeData.rocAuc) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.rocAuc")}: <strong>{fmtNum(activeData.rocAuc)}</strong>
              </span>
            )}
            {fmtNum(activeData.prAuc) && (
              <span className="sol-status-chip">
                {t("modelhub.confusionMatrix.prAuc")}: <strong>{fmtNum(activeData.prAuc)}</strong>
              </span>
            )}
          </div>

          {/* Heatmap Grid */}
          <div className="sol-cm-grid-scroll">
            <div className="sol-cm-axis-top">{t("modelhub.confusionMatrix.predictedAxis")}</div>
            <table className="sol-cm-table">
              <thead>
                <tr>
                  <th className="sol-cm-corner">{t("modelhub.confusionMatrix.actualAxis")}</th>
                  {activeData.classKeys.map((ck) => (
                    <th key={ck} className="sol-cm-col-head">
                      {t(`modelhub.confusionMatrix.classes.${ck}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeData.matrix.map((row, rIdx) => {
                  const rowSum = row.reduce((a, b) => a + b, 0) || 1;
                  return (
                    <tr key={activeData.classKeys[rIdx] || rIdx}>
                      <th className="sol-cm-row-head">
                        {t(`modelhub.confusionMatrix.classes.${activeData.classKeys[rIdx]}`)}
                      </th>
                      {row.map((val, cIdx) => {
                        const isDiag = rIdx === cIdx;
                        const intensity = Math.max(0.12, Math.min(0.85, val / maxCell));
                        const rowPct = (val / rowSum) * 100;
                        const tag = binaryTag(rIdx, cIdx, activeData.matrix.length);
                        return (
                          <td
                            key={cIdx}
                            className="sol-cm-cell"
                            style={{
                              background: isDiag
                                ? `rgba(16, 185, 129, ${(0.14 + intensity * 0.34).toFixed(2)})`
                                : val > 0
                                ? `rgba(239, 68, 68, ${(0.1 + intensity * 0.32).toFixed(2)})`
                                : "var(--sol-panel)",
                              borderColor: isDiag
                                ? "rgba(16, 185, 129, 0.45)"
                                : val > 0
                                ? "rgba(239, 68, 68, 0.32)"
                                : "var(--sol-line)",
                            }}
                          >
                            {tag && <div className="sol-cm-tag">{tag}</div>}
                            <div className="sol-cm-val">{formatNumber(val)}</div>
                            <div className="sol-cm-pct">
                              {formatNumber(rowPct, {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1,
                              })}%
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
